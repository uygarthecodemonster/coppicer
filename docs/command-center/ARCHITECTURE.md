# Architecture

How real coding agents run under Coppicer, how they are isolated, how they spawn, how budgets hold, how results come back, and how the current app gets there. Evidence is in [RESEARCH.md](RESEARCH.md) sections 1, 2 and 5. Limits and their defaults are in [SAFETY.md](SAFETY.md).

Nothing here is built. Flag and option names are as documented on 2026-12-12 and must be re-checked against the pinned SDK version when building. Points that need a short experiment before they can be relied on are collected in section 9.

## 1. The shape

```mermaid
flowchart LR
  Operator([Operator])
  RP[(repo-pulse<br/>read-only)]

  subgraph Coppicer
    Web[Web app<br/>Next.js]
    DB[(SQLite / Prisma<br/>missions, tasks, steps,<br/>approvals, usage)]
    Worker[Worker<br/>single owner]
    Admission{{Admission<br/>caps and budgets}}
    Driver[Agent driver<br/>sdk or mock]
    Tools[coppicer MCP tools<br/>spawn_worker, report_result ...]
  end

  subgraph Disk[Operator's disk]
    Repo[(Project repository)]
    WT1[Worktree: lead]
    WT2[Worktree: specialist]
    WT3[Worktree: worker]
  end

  Operator --> Web
  RP -. state of repos .-> Web
  Web <--> DB
  Worker <--> DB
  Worker --> Driver
  Driver --> S1[Claude Code session] --> WT1
  Driver --> S2[Claude Code session] --> WT2
  Driver --> S3[Claude Code session] --> WT3
  S1 & S2 & S3 -- tool calls --> Tools
  Tools --> Admission --> DB
  WT1 & WT2 & WT3 --- Repo
  S1 & S2 & S3 -. hooks .-> RP
```

Three properties carry over from the current app and are kept on purpose:

- **The database is the record and the queue.** Everything that happens is a row. The worker polls; the web app reads and streams. An agent that asks for something (a child, an approval) writes a row and waits for the answer to appear.
- **One worker owns execution.** The existing worker lease means exactly one process starts and stops agents, so caps are checked in one place.
- **Mock mode needs no keys.** A mock driver replays recorded session events, so the whole tree can be exercised in tests and in the UI without a model.

## 2. How agents run: Agent SDK or `claude -p`

Both are the same engine: the SDK bundles the Claude Code binary and runs it as a subprocess, and the docs describe `claude -p` as the SDK used through the CLI. The choice is about the control surface.

| Need | Agent SDK (TypeScript) | Headless `claude -p` |
|---|---|---|
| A worktree per agent | `cwd` option per `query()` | Process working directory |
| `spawn_worker` | An in-process tool (`createSdkMcpServer`) that calls our admission code directly | A separate MCP server process named in `--mcp-config`, talking back to the worker |
| Approval gate | An in-process `PreToolUse` hook that allows, denies or defers; the session is resumed on the decision | `--permission-prompt-tool` (another MCP tool), or `defer` and `--resume` |
| Policy that cannot be skipped | `PreToolUse` hook as an in-process function | Hook as an external command |
| Per-agent budget | `maxBudgetUsd`, `maxTurns`; typed `total_cost_usd` on the result | `--max-budget-usd`, `--max-turns`; the same numbers parsed from JSON |
| Stop cleanly | `interrupt()` ends the turn; `close()` ends the session | SIGINT; SIGTERM leaves the turn unfinished |
| Resume after a restart | `resume` with the stored `session_id` | `--resume` |
| Environment | `env` replaces the subprocess environment: an allowlist | Inherits the caller's environment unless scrubbed |
| Trace | Typed message stream | `stream-json` lines to parse |
| Kill one agent | Via the SDK, then by process id | One OS process per agent |
| Language | TypeScript, as the rest of the repository | Any |

**Decision: the TypeScript Agent SDK, one `query()` per agent, inside the existing worker.**

Reasons:

1. **Admission stays in one process.** `spawn_worker` and the approval gate are ordinary functions that share the worker's database handle. With the CLI, both need a second server process and a protocol between it and the worker, which is more surface for the part that must not fail.
2. **Approvals map onto what exists.** The decision point is an in-process `PreToolUse` hook that fails closed (see [SAFETY.md](SAFETY.md) limit 6). While the operator decides, the session is parked with `defer` and resumed on the decision. The hook cannot simply stay pending: an approval may wait fifteen minutes, and an SDK hook callback may run for 600 seconds at most. It is the current `requestApproval` idea: write an `ApprovalRequest`, wait for the decision.
3. **A clean stop.** Hold and recall need the turn to end properly so the session can resume.
4. **The environment is ours to define.** An explicit allowlist is the base of the secrets rule.

What this costs, and what we do about it:

- **The SDK moves fast.** Pin the exact version, as the repository already does for models. Upgrades are their own change with the recorded tests run.
- **It is not a process boundary per agent.** The global kill switch therefore works at the operating-system level (section 7), not through the SDK.
- **The choice should stay reversible.** All SDK use sits behind one `AgentDriver` interface with planned implementations `sdk`, `mock` and `codex` (for workers on a ChatGPT plan, below), and room for `cli` if a process-per-agent model is ever needed for Claude.

**Not used: built-in nested subagents and agent teams.** Built-in subagents cannot be given a branch each, have no per-child money cap and no cap on the total count; agent teams do not run in non-interactive sessions. Coppicer builds the tree itself and turns the built-in `Agent` tool off for every session, so there is one tree, not two.

**Where usage comes from.** The operator has decided: agents run on the plans the operator already pays for, and never on API credits. Each session draws on one *usage source*:

| Source | What it draws on | State |
|---|---|---|
| `claude-plan` | The operator's Claude subscription, through Claude Code's own sign-in on this machine | The default |
| `chatgpt-plan` | The operator's ChatGPT plan, through the Codex CLI's own sign-in on this machine | Planned, for workers only (below) |
| `api-key` | A named Anthropic API key, billed by use | Off. It exists only if the operator turns it on in settings and names the key |

- **Coppicer never changes source by itself.** A plan that has run out is waited for. There is no fallback to an API key, and none to another plan.
- **Switching is a setting.** The operator sets a default source, can set one for a formation's roles (lead, specialist, worker), and can change it when assigning a goal. A change applies to agents started afterwards. A running session stays on the source it started with.
- **How an API key is kept out.** Claude Code prefers an API key over the plan sign-in whenever it finds one: the cloud-provider variables, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY` and an `apiKeyHelper` all come before the subscription, and so does a Console key saved by an earlier sign-in ([authentication](https://code.claude.com/docs/en/authentication)). So for a plan session Coppicer builds the session's environment without any of those variables (the SDK's `env` replaces the environment, as the table above shows), sets no key helper, and reads `apiKeySource` from the session's first message. Any value but `none` stops the session and tells the operator which key was found.
- **Coppicer never holds the sign-in.** It does not read, copy or store the plan's credentials. The Claude Code binary reads its own credential file, as it does when the operator uses it by hand.
- **The plan's allowance is shared with the operator.** One account has one rolling allowance, and the operator's own Claude Code use draws on it too. The SDK reports it on each session as a `rate_limit_event` with a status, a share used and a reset time. Coppicer keeps one meter for each source:
  - Above the **agents' share** of the window (60% unless the operator changes it), no new agent starts. Running agents carry on. The rest is left for the operator's own work.
  - When the plan refuses a request, every agent on that source is paused, and each resumes by itself when the window resets. This is a wait, not a cap: nothing was raised, so no decision is needed.
  - If the account has paid usage credits switched on, Coppicer says so and refuses to start plan sessions until the operator either switches them off in their Claude settings or accepts it. Coppicer cannot change that account setting itself.
- **What "spend" means on a plan.** The SDK's dollar figure is an estimate at API prices and not a bill ([cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking)). On a plan nothing is charged by use. The dollar caps still work as a measure of size, labelled "at API prices". The limits that bind are tokens, turns, time and the agents' share of the plan.
- **The ChatGPT plan, through Codex.** A second driver, `codex`, runs an agent as one `codex exec` process on the operator's ChatGPT plan ([RESEARCH.md](RESEARCH.md) 2.4). It is narrower than a Claude agent on purpose:
  - **Workers only.** A Codex agent is a leaf: it gets a goal, a worktree and a budget, and returns a report. It has no `coppicer` tools, so it cannot spawn, wait for another agent or ask its parent. Leads and specialists stay on Claude.
  - **No approvals, a sandbox instead.** `codex exec` cannot ask. The agent runs in the `workspace-write` sandbox with the network off and approvals set to never, so anything outside its worktree is refused and not requested. On native Windows this is a real sandbox, which Claude Code does not have there.
  - **The report is the final answer**, in a shape fixed with `--output-schema`. Coppicer checks it like any other report, and a blocked or failed worker is its parent's to repair (section 4).
  - **Kept off keys the same way.** Coppicer writes `forced_login_method = "chatgpt"` into the configuration it starts Codex with, and builds the process environment without `CODEX_API_KEY` or `OPENAI_API_KEY`.
  - **Its meter is cruder.** Tokens come from each turn's event. There is no dollar estimate and no share-of-window figure, so Codex agents are bounded by tokens, time and a cap on how many run at once. When the plan refuses a request, the source is paused until the time the refusal names.
  - **One risk Coppicer cannot see.** After the plan's limit, Codex draws on any credit balance on the account, and no setting on this machine turns that off. Before the source can be switched on, the operator confirms that the account holds no credits and that automatic top-up is off.
- **For the operator to confirm.** The SDK documentation restricts products that offer a claude.ai sign-in to other people, and the legal page says an end user may sign in to the unmodified Claude Code binary with their own subscription ([overview](https://code.claude.com/docs/en/agent-sdk/overview), [legal](https://code.claude.com/docs/en/legal-and-compliance)). Neither addresses one person automating their own account on their own machine, which is what this is. A help article says such use draws on the plan's limits, and that a planned move to a separate allowance was paused ([support](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)). These rules have changed before, so Coppicer reads the limits from the session's own events and assumes nothing about them.

## 3. Isolation: one worktree per agent

Each agent gets its own git worktree on its own branch. This is what every local tool does, and it is a workspace convention, not a sandbox (see [SAFETY.md](SAFETY.md) for what else is needed).

**Layout**

```
<COPPICER_HOME>/worktrees/<project>/<mission-id>/<agent>
default COPPICER_HOME: %USERPROFILE%\.coppicer
example: C:\Users\me\.coppicer\worktrees\ledger-api\m-7f3a\adapter-refunds
```

- **Outside the repository**, so the operator's checkout stays clean, file watchers and searches in the project do not see agent copies, and the path alone identifies project, mission and agent.
- **Short ids**, because Windows paths are limited and dependency folders nest deeply.
- **`<project>` is a slug Coppicer assigns** when a project is added: the repository's name, with a suffix if a repository of another owner has the same name. The full `owner/name` is in the manifest and the environment, not in the path.
- **`<agent>` is the agent's slug, unique within the mission.** A parent gives its child a short name (`refunds`). The slug is the parent's slug and the short name joined by a hyphen (`adapter-refunds`), or the short name alone directly under the lead. The lead's slug is `lead`.
- **Names are validated, never trusted**, because a model writes them and they become a folder and a git ref. A short name must match `^[a-z][a-z0-9]{1,15}$`. `team`, `lead` and the Windows device names (`con`, `nul`, `prn`, `aux`, `com1` and the like) are refused. Short names have no hyphen, so two different parents can never produce the same slug. A slug has at most 50 characters, which is three full-length names: the deepest a tree may go under its lead. A name that would make it longer is refused with the number of characters that still fit.

**Branches**

```
coppicer/<mission-id>/team          the lead's branch: the team result
coppicer/<mission-id>/<agent>       one per other agent, named by its slug
```

- The lead branches from the base ref the operator chose when assigning the goal.
- **A child branches from its parent's branch at the moment it is spawned.** The parent's uncommitted changes are not visible to the child; the tool result says so. A parent that has switched away from its own branch is refused and told to switch back, because the child would start without the parent's latest commits.
- **Coppicer's own git commands run no hooks.** They work on trees an agent may have changed and run with the worker's environment, so a checkout hook there would run with everything the worker can reach.

**Preparing a worktree** (the known pain, solved up front)

1. `git worktree add -b <branch> <path> <parent commit>`.
2. Copy only the ignored files named in the project's include list. Env files, key files and credential stores are refused on that list ([SAFETY.md](SAFETY.md) limit 9).
3. Run the project's setup command (for example an offline dependency install). It is the command the operator registered on the project, never one read from the worktree.
4. Assign a port from the project's range and pass it as `COPPICER_AGENT_PORT`.

*As built for the lead:* the mission prepares the lead's worktree before the lead starts.

- **The include list** is copied from the operator's checkout, each entry held again to the rules the settings were checked against. Only plain files up to 5 MB are copied, never a link, and never from a folder a link leads to outside the repository. In the worktree, nothing is written through a link: the branch may hold one where a folder of the list should be. A file the branch already has is the branch's and is not replaced.
- **The port** is the first in the project's range that no other agent has and nothing on the machine listens on.
- **The setup command** runs with the agent's environment, the port included, under the same rules as the check: held when the branch changed what defines it, stopped at the project's time limit. The files Coppicer just copied do not count as the agent's changes.
- **What was left out** is not a failure: a file that could not be copied, or a range with no free port, is a note, and the lead's brief lists the notes with its port. **A setup that does not pass** is: the lead is not started, because it would spend the plan on errors it cannot fix, and the account quotes the setup's last line.

**The setup and check commands run code an agent may have changed.** They read the project's manifest and scripts, and a parent agent can edit those on its branch before a child's worktree is prepared from it. So both commands run with the same scrubbed environment as an agent, not with the worker's. And Coppicer compares the files that define them (the package manifest's scripts, the lockfile, the check script) with the mission's base: if an agent changed them, the setup or check for that worktree waits for the operator's approval, in the "installing or updating dependencies" class.

**What a worktree does not isolate:** the shared `.git` folder (objects, config, and hooks: a hook in the main repository runs for commits made in any linked worktree), the local database, ports, global caches, credentials, the network. Two agents in two worktrees can still collide on anything outside the tree. That is why the demo approval in the mockups is a database migration: it is exactly the kind of action a worktree does not contain.

**How a tool call is decided.** The rules of [SAFETY.md](SAFETY.md) limits 4, 5, 6 and 9 are one function in `packages/command-center` that takes a tool call and the agent's worktree and answers allow, ask or deny, with the name of the rule that decided. The engine calls it before every tool call and the trace keeps the rule with the call.

- **File tools** are judged by the path, twice: as written and as the file system resolves it, through links, through a link whose target does not exist yet, and from the short names Windows keeps. Outside the worktree is refused for reading as well as writing. Secret files are refused by name. Git's own files, hooks, CI workflows and agent settings are refused for writing.
- **A shell command** is read into the programs it runs, the files it names and what joins them, the way bash reads it. What is never allowed is refused wherever it appears as a command, including inside text handed to another shell. Then every part must be on the list of what runs without asking, or the whole command asks. Where a `cd` may or may not have happened, the commands after it are judged from both folders. On top of that reading, the strict check (the default) lets a command run only if every part has an exact shape from a short list, so a form the reading gets wrong asks instead of running ([SAFETY.md](SAFETY.md) limit 4). `git add` of anything but named files is judged by what git lists it would stage.
- **Ask without anyone to ask is a refusal.** Approvals are not built yet, and a queue run has nobody to ask by design. The agent is told that the call needs a decision nobody can give, so that it finds another way or names the gap in its report.
- **The rules were set by reading what they did** to about 480 calls as agents write them, then attacked by independent reviewers in four rounds, each claim run again by a verifier; the strict check has had one review of its own. The tests pin both kinds of mistake: ordinary work refused, and a way out allowed.
- **To verify when the real engine is built:** the session should also run git with `safe.bareRepository=explicit`, so that a repository an agent assembles by hand is not one git would use even if a file slipped past the names.

**Clean-up.** Worktrees stay until the mission is archived. Archiving first saves what the agent's branch does not hold under `refs/coppicer/snapshots/`, then removes the worktree: changed, deleted and untracked files as a snapshot commit, and commits the agent made off its branch as they are. Files the project ignores are not saved. A worktree that holds a git repository of its own is not removed, because a snapshot cannot save its contents; the refusal names the folder. On Windows a folder that a running program still uses cannot be removed: the work is saved, the refusal says so, and archiving again finishes it. Branches are kept until the operator deletes them.

## 4. Recursive spawning: `spawn_worker`

Agents get a small set of tools from an in-process MCP server named `coppicer`. Every agent after the lead is created through the same admission: by a parent calling `spawn_worker`, or by the operator spawning under a selected agent (section 7).

| Tool | What it does |
|---|---|
| `spawn_worker` | Ask for one child. Returns at once with the child's id, or a refusal that says exactly why |
| `check_workers` | The state of the caller's own children |
| `wait_for_workers` | The caller has nothing left to do until a child reports. Coppicer parks the session and resumes it with the reports |
| `wait_for_work` | The caller needs another agent's work first, and names that agent. Coppicer parks the caller as Blocked and resumes it when that work is available |
| `answer_request` | Answer a child's request for approval or help: refuse with a note, approve under a permission the team holds, or pass it up with a recommendation |
| `merge_worker` | Merge a finished child's branch into the caller's branch, in the caller's worktree |
| `recall_worker` | End one of the caller's own children |
| `report_result` | The caller's own final report. Required to finish |

```ts
spawn_worker({
  name: string,        // short name: lower-case letters and digits; with the parent's slug it names the branch and folder
  goal: string,        // what done means, checkable
  context?: string,    // what the child needs to know: it does not see the parent's conversation
  files?: string[],    // paths the child is expected to change, for overlap warnings
  budget: { usd: number, minutes: number, tokens?: number, turns?: number },
  max_children?: number, // how many agents this child may spawn in turn; default 0; forced to 0 at the depth cap
  model?: string,      // one of the allowed pinned models
  continue_from?: string // a recalled child of the caller: the new worker starts from that child's commits
})
// -> { worker_id, branch, worktree, status: "started" | "queued" }
// -> or an error naming the cap that refused it and what would be accepted
```

**Admission** is one database transaction, in the worker, and is the single place the tree can grow:

1. The kill switch is off and the mission is not held.
2. Depth: the child's level does not exceed the cap.
3. Count: the mission's total agents is below the cap, and the parent has not used up its own allowance of children.
4. Budget: the parent's remaining money covers what is asked, and that amount is reserved from the parent. The minutes asked for are no more than the mission has left.
5. The name is valid and the slug it produces is unused in the mission; the model is on the allowed list.
6. The child runs under the project's permission rules, as its parent does. There is one set of rules for each project in the first version, and the tool has no parameter that could widen them.
7. Declared files overlap with a live sibling's: allowed, with a warning returned to the parent.

A refusal is specific, for example: "Refused: this team is at its agent cap (12 of 12). Finish or recall a worker first." The parent can then act on it.

If every check passes but no live slot is free, the child is created as **queued** and starts when a slot opens.

```mermaid
sequenceDiagram
  participant P as Parent session
  participant T as coppicer tools
  participant A as Admission (worker)
  participant D as Database
  participant C as Child session
  P->>T: spawn_worker(name, goal, budget)
  T->>A: check caps and budget
  A->>D: reserve budget, insert task (one transaction)
  A-->>T: worker_id, branch
  T-->>P: started (or a specific refusal)
  A->>C: create worktree, start session
  P->>T: wait_for_workers
  Note over P: session parked: no tokens, no live slot
  C->>T: report_result(summary, checks)
  T->>D: store report, return unspent budget to parent
  A->>P: resume with the child's report
  P->>T: merge_worker(worker_id)
```

**Depending on another agent's work.** A child branches from its parent when it is spawned and sees nothing that lands later. `wait_for_work` is the one way to get later work, and it is what the Blocked state means:

- The caller names an agent in the same mission. Coppicer parks the caller.
- When the named agent's branch has been merged into that agent's parent, Coppicer merges that parent's branch into the caller's worktree and resumes the caller. In the mockups, `contract` waits for `charges` to land in `adapter`.
- A conflict from that merge is the caller's to resolve, like any other.
- Coppicer refuses a wait that would close a circle of agents waiting on each other, and says so.
- If the awaited agent fails or is stopped, the waiting agent is resumed and told, so it can report instead of waiting forever.

**Requests go up the tree.** The operator answers only a team's lead; every other agent asks its parent ([SAFETY.md](SAFETY.md) limit 6).

1. The hook catches a gated call. If one of the team's recorded permissions covers it, the call is allowed and traced with that permission.
2. Otherwise the session is parked and an `ApprovalRequest` is written, addressed to the agent's parent. A lead's own request is addressed to the operator.
3. The parent receives the packet as its next message, and is resumed for it if it was waiting. It answers with `answer_request`. Coppicer refuses an approval that no recorded permission covers.
4. Passing up re-addresses the same request to the next level and adds the recommendation. From the lead it enters the operator's queue.
5. The answer is written to the request and the asking session is resumed with it. When the operator chooses "approve for the team", a command permission is recorded as well.

A parent that has failed or been stopped is skipped. A stuck or failed child reaches its parent the same way.

**Repair before report.** A problem in the tree is fixed by the agent above it, and the operator is the last resort. A parent whose child is stuck or has failed works down this list and stops at the first step that solves it:

1. **Answer.** Reply to the child with what it is missing. The child resumes.
2. **Give more.** Hand the child more time, turns or money out of the parent's own remainder.
3. **Replace.** Recall the child and spawn another for the same piece with a corrected brief. `spawn_worker` takes `continue_from`, the recalled child's id, so the replacement starts from the commits that child made. A piece gets three attempts in all, which is the existing default of `Task.maxAttempts`.
4. **Take over.** Do the piece itself, in its own worktree, merging what is usable from the child's branch.
5. **Leave it out.** Finish the rest and record the piece as a gap: what it was, why it was not done, what was tried.
6. **Pass up.** Only when its own budget covers none of these. The agent above has the same list.

Coppicer repairs what is not an agent's fault, without spending the tree's attempts:

- A session that ends unexpectedly, or a worker that restarts, is resumed from its stored session id.
- A refusal from the model service for load is retried with a growing delay.
- A worktree whose setup command failed is rebuilt once.

Each is tried three times, then the agent is marked Failed and its parent takes it from step 3.

What keeps repair from running forever: every step spends the parent's budget, a piece has three attempts, and the no-progress rule still applies to each agent. To leave room for repair, an agent that splits its task may hand out at most four fifths of what it has left. The rest is its reserve for integrating and repairing.

**Every mission ends with an account.** There are three endings and no fourth:

| Ending | Meaning |
|---|---|
| Complete | Every piece is done and Coppicer's checks passed |
| Complete with gaps | The checks passed on what was done, and the report lists each piece left undone |
| Not completed | The goal was not reached. The report says how far it got and why it stopped |

- `report_result` carries a list of gaps, and each parent's report includes its children's. A gap cannot be dropped on the way up.
- "Done" is never taken on an agent's word: Coppicer runs the checks itself (section 6), so a piece that does not pass cannot be reported as done.
- If the lead cannot write the report, because it failed or its budget ran out, Coppicer writes it from the trace: what reached the team branch, and each agent's last report and state.

This cannot promise that every goal succeeds. It promises that a mission either finishes or says exactly what is missing.

**Parking** matters for cost and for the live-slot cap. A parent waiting on children would otherwise hold a slot and could burn tokens polling. A parked session is resumed with its children's reports as the next message.

## 5. Budgets

Six caps per mission, plus a turn cap per agent. Defaults are in [SAFETY.md](SAFETY.md).

| Budget | Unit | Enforced where |
|---|---|---|
| Spend | US dollars at API prices (an estimate; nothing is billed by use on a plan) | Admission reserves it; Coppicer's own meter on every usage update; the SDK's `maxBudgetUsd` as a second line |
| Tokens | Input and output tokens, cache reads included | Admission reserves them; Coppicer's meter |
| Time | Minutes | Timers in the worker: one deadline for the mission, a running-time cap for each agent |
| Depth | Levels | Admission |
| Total agents | Count | Admission |
| Live agents | Count | The dispatcher: beyond the cap, agents queue |
| Turns | Per agent | Coppicer's own count; the SDK's `maxTurns` as a second line |

**Caps survive a resume.** The SDK applies `maxTurns` and `maxBudgetUsd` to one `query()` call, and an agent's session is ended and resumed whenever it parks, waits for an approval or is held. Coppicer therefore keeps each agent's turns and spend on its `Task` row and passes only the remainder to the SDK on each resume. Without this, every resume would hand the agent a fresh allowance.

**Inheritance.** A budget flows down and never grows:

- A child's money comes out of its parent's remainder at spawn, and its tokens the same way. `parent remaining = parent cap − parent's own spend − caps of live children − actual spend of finished children`.
- What a child does not spend returns to its parent when it reports.
- **Time is not divided**, because children run in parallel: four thirty-minute children do not cost their parent two hours. The mission has one deadline in wall-clock time, which stops only while the mission is held. Each agent also has a cap on its own running time, which counts only while its session is working, not while it waits for the operator, for other agents or for a slot. A spawned agent gets 30 minutes unless its parent asks for more, and never more than the mission has left. The lead has the mission's time.
- A child's level is its parent's plus one. At the depth cap, `max_children` is 0 and the spawn tool is not offered.
- A child's allowance of children is set by its parent and is never more than the parent's own. This is how a formation's shape holds: the lead of "Lead + specialists" may have four children, each of which may have three.

So the caps handed out never add up to more than the mission's cap, and no agent is given what its parent did not have. Actual spend can still pass a cap by a small amount, as described below.

**What happens at a cap**

| Cap reached | Effect |
|---|---|
| An agent's own money, time or turns | That agent is interrupted, becomes Stuck, and its parent is told |
| The mission's money, tokens or time | Every agent in the mission is held; state "Paused at budget"; only the operator can raise the cap |
| The day's spend | Every mission is held and no new one starts |
| The agents' share of a plan's window | No new agent starts on that source; running agents carry on |
| The plan refuses a request | Every agent on that source is paused, and resumes when the window resets |
| Depth or total agents | The spawn is refused with the reason |
| Live agents | The new agent queues |

**Estimates and overshoot.** The SDK's cost figure is a client-side estimate checked after each response. An agent can therefore pass its slice by one response, and a mission can pass its cap by one response for each agent that is live at that moment (six by default). Coppicer treats its own meter as the authority, labels spend as estimated in the interface, and holds the mission at the cap even when individual agents have room left.

## 6. Results: how work flows back up

1. **Work is committed in the agent's worktree**, on its branch, by the agent.
2. **The agent reports** with `report_result`: a summary, a status (done, blocked, failed), the checks it ran with their outcomes, the gaps (each piece left undone, why, and what was tried), suggested follow-ups, and open questions. A parent sees only this report, so its shape is fixed.
3. **Coppicer verifies** before accepting "done": the worktree is clean, and the project's check command passes in that worktree. The output is stored as evidence. This runs under the rule in section 3 for commands that execute an agent's code.
   - *As built for the lead:* the check runs with the agent environment and a time limit, and a check that runs too long is stopped with everything it started. A check that does not pass (it failed, ran too long, was stopped or could not start) makes the mission not completed; the account quotes the check's last line, or says the work is not checked. If the lead changed a file that defines the check, the check is not run and the mission is not completed either: the account says the check waits for the operator's approval. Defining files are any `package.json`, lockfiles, workspace and build-tool files, the config files of the usual test runners, any file a manifest's scripts or the command name, in any letter case, and including files the project ignores. Tests the lead wrote are not such a file; they are what the check is for. When the mission prepares worktrees, the check runs on the worktree prepared again, as a new one would be: every file the project ignores (installed dependencies, build output, anything the lead left that git does not show) and Coppicer's own earlier copies are removed first, links as links without entering them, then the include list is copied afresh and the setup command runs again. So an edited package in `node_modules` or a planted ignored file cannot make the check pass, and what the check needs must come from the branch, the include list or the setup command, as in CI. If an ignored file cannot be removed (a program the lead started may still hold it), the check does not run.
4. **The parent is resumed** with the report. It calls `merge_worker`, and Coppicer runs the merge inside the parent's worktree. A conflict stays in the parent's worktree for the parent to resolve; it is a coding agent with the context to do so. If it cannot within its budget, it becomes Stuck and the operator decides.
5. **This repeats up the tree.** The lead's branch is the team branch.
6. **The lead reports; the mission becomes Ready to review.** The operator gets one evidence packet: the ending (complete, complete with gaps, or not completed), the gaps, the diff against the base, each agent's report, checks run, spend.
7. **The operator lands it.** By default Coppicer leaves the team branch in place and the operator merges it. Merging into a branch that is currently checked out happens only if that checkout is clean, and only on the operator's confirmation. Nothing is pushed.

**How a report is read.** A model writes the report, so the check on it is the gate between what an agent says and what the operator is shown:

- It is read generously where the meaning is plain: letter case, other spellings of a field, a check written as one line ("pnpm test: passed (42 tests)").
- It is refused where the meaning is not plain, with every problem named at once and what to write instead. A status such as "partial"; a check line with two verdicts, a negation or a bare count ("3 failed, 10 passed", "not passed"); a gap without a reason.
- Nothing that reads like work left undone is dropped. A field Coppicer does not know, such as `known_issues` or `TODO`, is refused and pointed to `gaps`, because leaving it out would turn "done, except" into "done".
- "Done" beside a failed check is refused. Leaving the check out of the next report does not help: a later "done" must show it passed or name a gap.
- "Done" is refused while files are uncommitted or the agent is off its branch. The refusal lists the files and the command.
- An agent that stops without an accepted report is told what is missing, twice. After that it ends as Failed, and the reason says whether it never reported or its report was refused.
- A report stands once it is accepted, whatever ends the session afterwards. A report that arrives after a stop does not count.

Merging sibling work is the part no other tool documents. The design here leans on three things: children declare the files they expect to touch, a parent merges children one at a time in spawn order, and the agent that split the work is the one that integrates it.

## 7. Stopping and steering

| Level | Mechanism |
|---|---|
| Hold one agent, a subtree or a mission | A flag in the database; the `PreToolUse` hook stops the session at its next tool call; `interrupt()` ends the turn. The session is kept and can resume |
| Recall | A message asking for a final report, then `close()` |
| Kill one agent | `close()`, then terminate its process by id if it is still alive |
| **Global kill switch** | A launcher owns an operating-system job that contains the worker and every agent process, and terminates it. On Windows this is a Job Object with kill-on-close. On restart every task that was running is marked killed and nothing resumes by itself |

**A verb on a parent applies to its subtree.**

- Hold, recall and kill of an agent apply to every agent below it. Children are stopped first, deepest first, so no agent is left running with nobody to report to.
- An agent cannot report while it has live children. `report_result` is refused and names the children still running; the agent must merge or recall them first.
- When an agent fails, its children are held, not stopped. Their work may be worth keeping, and the operator decides.
- A stopped child's unspent budget returns to its nearest living ancestor, or to the mission.

**Steering.** The operator's other orders reach an agent the way a child's report does: as the next message of its session.

- **Assign goal on a running agent (redirect).** The operator's text is delivered at once if the agent is waiting, or after `interrupt()` ends its current turn if it is working. It is traced as an operator message. The agent's budget does not change.
- **Reply to a Stuck agent.** The same mechanism. The agent leaves Stuck and resumes.
- **Split.** A message asking the agent to divide its task. The agent still creates each child through `spawn_worker`.
- **Spawn by the operator.** The operator fills in the same fields as `spawn_worker` under a selected agent. The request passes the same admission, and the parent learns of its new child in its next message.

No order from the operator bypasses admission, the approval gate or a cap.

## 8. Reuse: mapping the existing schema

The current app is a mission runner with traces, approvals, artifacts and cost accounting. Most of it is what a command center needs.

| Existing | Role in the command center | Change |
|---|---|---|
| `Mission` | One team's goal | Add: kind (coding), project, formation, base ref, team branch, caps, a source ref (for repo-pulse), held-at. The existing `source` field gains the value `REPO_PULSE`. Statuses add `HELD` and `REVIEW` |
| `Task` | **One agent in the tree** | Add: parent task, level, name, worktree path, branch, base commit, session id, caps, allowance of children, last-progress time. Statuses add `PARKED`, `STUCK` and `HELD`; a recalled or killed agent is `CANCELLED` with its cause. The mapping from each state to its status is the second table in [CONCEPT.md](CONCEPT.md) section 5. The existing `dependsOn` field records what a blocked agent waits for. `maxAttempts` is 1 for coding agents: the existing default of 3 would rerun a failed agent without anyone deciding to |
| `Step` | The trace: one row per tool call, result, model call, log line | No schema change. Payloads are truncated and point to the session transcript for the full text |
| `ApprovalRequest` | The approval gate | The existing `context` field carries the packet (tool, command, working directory, rule, risk class). Add an expiry time and the status `EXPIRED`. Add who the request is addressed to (an agent or the operator), the agent it started from, and the recommendations added on the way up |
| `Artifact` | Evidence: the report, check output, diff summary | No change |
| `UsageCharge` | Actual usage per model call | No change |
| `Agent` registry | Holds the one new agent | **One new file**, `coding-agent.agent.ts`, as the repository rule requires |
| `RuntimeSetting` | The limits the operator can change within their ceilings; kill-switch state | New keys only. The ceilings and the daily spend cap come from a settings file read at start ([SAFETY.md](SAFETY.md)) |
| Worker lease, durable polling queue, SSE stream | Unchanged | The stream gains tree events |
| `requestApproval` and the approval checkpoint | The same pause-and-resume idea | Reused for tool approvals, with one change. Today a rejection cancels the whole mission. For a coding agent a denial returns to that agent with the operator's note, and the mission carries on |
| Planner, DAG | Not used for coding missions: the lead agent plans | Untouched |

What is new:

- A **`Project`** model: owner and name, path, default branch, setup command, check command, include list, port range, enabled.
- A **`Formation`** model: the saved team shapes.
- A **`QueueItem`** model: a goal waiting in a project's queue, with its formation, caps, position, where it came from, and whether it continues the item before it. When it starts it points at its mission. The history needs no model of its own: it is the project's missions, which are already kept, plus the gaps and suggested follow-ups from each lead's report.
- A **`Permission`** model: what the operator has permitted a team (a command pattern or a class of action), when, and for which mission. It ends with the mission.
- **A queue runner** in the worker, with a **`QueueRun`** model: the project, the bounds the operator set, when it started, and why it stopped. It starts the next `QueueItem` as an ordinary mission through the same admission as any other, with `Mission.source` set to `QUEUE` ([SAFETY.md](SAFETY.md) limit 11).
- **The `AgentDriver`** with its `sdk` and `mock` implementations, and the `coppicer` tool server.
- **Admission** and the budget meter.
- **Usage sources**: a setting for the default source and for each role, a meter for each source fed by the sessions' own limit events, and the check that stops a plan session that found an API key.
- **An operator session on the web app.** Before any agent runs, the app binds to the loopback address, checks `Host` and `Origin`, and requires the operator's session on every request that changes something ([SAFETY.md](SAFETY.md) limit 10).
- **Runtime task creation in the dispatcher.** Today tasks come only from a plan. The tree needs tasks created while the mission runs. This is the one change to the core, made once; after it, the rule "adding an agent is one file" still holds.
- **A read-only status API and its MCP tools**, for repo-pulse to poll ([INTEGRATION.md](INTEGRATION.md) section 5): missions, trees, budgets and what is waiting, with no content and no request that changes anything.
- **Web routes**: the all-projects view, a project view with its queue and history, a team view, an agent view, and `/missions/new` for the deep link in [INTEGRATION.md](INTEGRATION.md).

## 9. To verify before building

Short experiments, each small enough for one sitting. None needs a full agent run.

1. Creating a Windows Job Object around the worker from a launcher, with breakaway forbidden, and confirming that every agent process dies with it, including when the worker has hung.
2. That a `PreToolUse` hook returning `defer` ends the session cleanly, that the resume after the operator's decision runs exactly the call that was approved and no other, and that a denial reaches the agent with the operator's note.
3. That the hook fails closed. Hooks are documented to fail open on a crash or a timeout unless told otherwise, so the hook body returns a denial on any error and its timeout is set to block. Test it by making the hook throw, and by making it hang.
4. Whether a tool handler that returns quickly and a session that is resumed later behave as section 4 assumes, including resume from a restarted worker.
5. Which `settingSources` keep the operator's own hooks firing (needed for repo-pulse) while ignoring settings files inside the project, and whether the project's `CLAUDE.md` is still read. Also that the operator's allow rules, environment block and MCP servers do not reach the session along with the hooks.
6. Whether environment variables set through `env` reach hook commands.
7. That a session started with the scrubbed environment finds the plan sign-in, reports `apiKeySource` as `none`, and reports it before the first request to the model. Also what it reports when a Console key was saved by an earlier sign-in.
8. What `rate_limit_event` carries in real use: how often it arrives, what the share used is measured against, and the unit of the reset time.
9. For the `codex` driver: that `codex exec` on the plan sign-in refuses to start when a key is forced on it, what it prints when the plan's limit is reached, and that the `workspace-write` sandbox on this Windows build stops a write outside the worktree.
10. Path lengths for a real project's dependencies under the worktree layout on Windows.

## 10. Migration path

Each phase is a set of small branches off `main`, and leaves `main` green. Each ends with something the operator can use.

```mermaid
flowchart TD
  P0["Phase 0: design<br/>(this branch)"]
  P1["Phase 1: one agent, one worktree<br/>operator session on the local API,<br/>Project model, coding-agent file,<br/>mock and sdk drivers, plan usage source, trace,<br/>approval gate, per-agent budget, kill switch"]
  P2["Phase 2: the tree<br/>spawn_worker and admission,<br/>budget inheritance, parking,<br/>requests up the tree, repair before report,<br/>merge_worker, outline view"]
  P3["Phase 3: the command center<br/>all-projects view, attention queue,<br/>formations, selection and keys,<br/>project queue and history,<br/>repo-pulse read, deep link, swarm marks,<br/>status API for repo-pulse"]
  P4["Phase 4: hardening<br/>stronger isolation mode, queue runs,<br/>codex driver for the ChatGPT plan,<br/>stall rule tuning, timeline lens,<br/>landing flows"]

  R["Milestone: full adversarial review<br/>of the whole safety layer"]

  P0 -->|operator settles the decisions<br/>listed in README.md| P1
  P1 -->|safety layer complete| R
  R -->|one real agent finishes a small task<br/>under every limit in SAFETY.md| P2
  P2 -->|a three-level mock tree and<br/>one approved small live tree| P3
  P3 -->|operator runs it daily| P4
```

| Phase | Adds | Proof before moving on |
|---|---|---|
| 1 | One agent in one worktree, with the full safety set | Recorded tests of the driver path: a normal run, a denied action, a budget stop, a kill, a restart. Tests that the local API refuses a changing request without the operator's session. One minimal live run, proposed with a cost estimate and run only if approved |
| 2 | Spawning, inheritance, merging | Recorded tests of a three-level tree, including a refused spawn at each cap, a merge conflict, and a child failing while siblings continue |
| 3 | The interface chosen from the mockups, and the repo-pulse contract | The mockup checklist applied to the real screens; contract tests on both sides |
| 4 | A stronger isolation mode and the lenses that were deferred | A review of real approvals: how many fired, how many were denied |

Phase 1 comes first because every limit in [SAFETY.md](SAFETY.md) can be built and tested on a single agent. Spawning is added only on top of limits that already hold.

**Milestone: a full adversarial review of the whole safety layer, before the first real mission on a real repository.** During the build each piece got at most one review; from worktree preparation on, pieces are built without a review round of their own, so this one covers everything together, by fresh reviewers given the code and the threat model in [SAFETY.md](SAFETY.md), each finding run again by a verifier. It covers:

- the tool rules: paths, secrets, the files that decide how the repository behaves, and the shell reading;
- the strict shell check;
- the `git add` check against what git would stage;
- worktree preparation: the include copy, the setup command and the ports;
- the four fixes from the strict check's review that have not been attacked since: patterns in an option's value or in grep's search slot, `git add` after an earlier command on the same line changed files, ignore rules only the operator's global git config names, and names listed from a subfolder.
- how the rules differ by operating system, which the first runs on Linux showed: git stages a link to a folder as a link outside Windows and reads through a junction on Windows, a backslash path is a network path only on Windows, and outside Windows a tracked link that leads out of the worktree can be staged without an ask and is not cleared before the check.

Its real holes are fixed and the rest recorded in SAFETY.md before any real mission runs, including the minimal live run of phase 1's proof.

The verification rules in `AGENTS.md` apply throughout: recorded end-to-end tests with realistic, messy output; every rejection says what to fix; one bad agent never fails the mission; an independent review before merging; no live run without approval and an estimate.
