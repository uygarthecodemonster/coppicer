# Safety: the limits that are not negotiable

These limits hold for every agent Coppicer starts. They are enforced by Coppicer's own code at the points where agents are created and where their tool calls pass, never by asking the model to behave. Evidence and incident references are in [RESEARCH.md](RESEARCH.md) section 5; mechanisms are in [ARCHITECTURE.md](ARCHITECTURE.md).

## What this protects against

1. **A well-meaning agent making a mistake**: deleting the wrong thing, running a command with a wider reach than it understood. This is the common case in every published incident.
2. **Runaway growth and cost**: agents spawning agents, or one agent looping.
3. **Instructions hidden in content**: text in a repository file, an issue or a web page that tries to steer an agent.

It does not try to defend against a hostile person at the operator's keyboard.

## What cannot be promised

Stated first, because a safety document that hides its gaps is worse than none.

- **A git worktree is not a sandbox.** It separates files in a folder. It does not separate processes, the network, credentials, the local database or the shared `.git` folder.
- **On native Windows, Claude Code has no built-in command sandbox.** It exists on macOS, Linux and WSL2. On the operator's laptop, a shell command that is allowed to run does so with the operator's full account rights.
- **Text rules on shell commands are not a boundary.** The Claude Code documentation says so, and lists ways around a `git push` rule.
- **Cost figures are estimates**, checked after each response. A cap can be overshot by one response for each live agent. On a plan they are not charges at all: they are what the same work would cost at API prices.

The consequence for the design: every limit below is built in layers, the shell is treated as the dangerous tool it is (few commands run without asking), and a stronger isolation mode (WSL2 with the sandbox on, or a container that mounts only the worktree, with no network and no credentials) is planned for unattended use. Until that exists, Coppicer should not be left running large teams unwatched.

## Summary

| # | Limit | Default | Ceiling | Enforced at |
|---|---|---|---|---|
| 1 | Tree depth | 3 levels | 4 | Admission |
| 2 | Agents per mission | 12 | 24 | Admission |
| 2 | Live agents | 6 per mission, 8 in total | 16 in total | Dispatcher |
| 3 | Spend per mission | $10 (by formation: $3 to $10) | $50 | Admission, Coppicer's meter, SDK cap |
| 3 | Spend per day | $25 | Set in the settings file only | Coppicer's meter |
| 3 | Tokens per mission | 10 million | 50 million | Admission, Coppicer's meter |
| 3 | Time | 2 h per mission; 30 min of running time per spawned agent | 8 h per mission | Timers in the worker |
| 3 | Turns per agent | 80 | 200 | Coppicer's count, SDK cap |
| 4 | Workspace | Own worktree only | Not configurable | Working directory, path check, command allowlist |
| 5 | Remotes | Never | Not configurable | No credentials, transport disabled, command denial, tripwire |
| 6 | Approval | Five classes ask. Agents below the lead ask their parent; only a lead asks the operator. Unanswered by the operator for 15 min means deny | Classes can be added, not removed | Fail-closed hook, recorded permissions |
| 7 | Kill switch | Always available | Not configurable | Operating-system job |
| 8 | Trace | Every tool call and decision | Not configurable | Hook and worker |
| 9 | Secrets | Never in prompts or agent environment | Not configurable | Prompt builder, environment allowlist, read denial |
| 10 | Commands to Coppicer | Only from the operator's signed-in browser | Not configurable | Loopback bind, origin check, operator session on every changing request |
| 11 | Queue runs | Off. When on: the operator's queued goals only, 3 missions, 8 h | The operator sets the bounds for each run | The queue runner in the worker |
| 12 | Usage source | The operator's Claude plan; agents use at most 60% of its window; the ChatGPT plan for workers once switched on; the API-key source is off | The share is the operator's to set | Session environment, first-message check, usage meter |

"Ceiling" is the highest value the operator can set from the interface. The mockups show a mission whose spend cap the operator raised to $15, and a global live cap raised to 16, so that the meters are visible near their limits.

**Who can change a limit.** Only the operator, in Coppicer's settings, within the ceilings. Every change is traced. The ceilings themselves, and the daily spend cap, are read from a settings file when Coppicer starts and cannot be changed from the interface at all, so that even a forged request could not raise them. An agent, a deep link, a file in a repository or a repo-pulse signal can never change one. Settings files inside a project are not loaded into agent sessions, because a repository-controlled settings file has been used to switch permissions off before the trust prompt (CVE-2026-33068).

## 1. Depth cap

**Rule.** A tree has at most three levels: lead, specialists, workers. An agent at the last level cannot spawn; the spawn tool is not offered to it.

**Default 3, ceiling 4.**

**Why.** Each level multiplies the number of agents and adds a layer of summarising between the work and the operator. Claude Code's own default nesting is three. The published recursion incident (issue #68110) happened inside a depth limit, which is why depth alone is not relied on.

**How.** Admission computes a child's level from its parent and refuses beyond the cap. The built-in `Agent` tool is denied in every session, so no second, uncounted tree can form.

**Weakness.** An agent could try to start `claude` itself from the shell. That command is not on the allowlist and is in the never-allowed set.

## 2. Agent-count caps

**Rule.** A mission has at most 12 agents over its lifetime. At most 6 of a mission's agents and 8 across all missions are live at once; beyond that, agents queue.

**Why.** Claude Code caps depth and concurrency but not the total number of agents, and the recursion incident reached hundreds of agents in minutes. The live cap also reflects the operator: reports of supervising parallel agents put the reliable number in single digits, and review is the bottleneck.

**How.** The total is checked in the admission transaction. The live cap is applied by the dispatcher. An agent holds a live slot while it is running or waiting for the operator's answer. One that waits for other agents does not ([CONCEPT.md](CONCEPT.md) section 5).

**Related.** When three results are waiting for review, creating another team asks for confirmation.

## 3. Spend, time and turn caps

**Rule.** A mission cannot spend more than its cap, a day cannot exceed the daily cap, and no agent or mission runs past its deadline.

| Cap | Default | Reason for the value |
|---|---|---|
| Mission spend | $10 | Enough for a lead and specialists on a contained task; small enough that a mistake is cheap |
| Daily spend | $25 | Two or three missions |
| Mission tokens | 10 million | A second meter for the same thing: input and output tokens as the session reports them, cache reads included. It is the cap that binds when sessions run on a plan and the money figure is notional |
| Mission time | 2 h | No built-in session deadline exists, so one is imposed |
| Agent time | 30 min of running time for a spawned agent | A worker that needs longer was given too large a task. A parent can ask for more, up to what the mission has left. The lead has the mission's time |
| Agent turns | 80 | A second brake on loops, independent of cost |

**How.**

- A child's budget is reserved from its parent's remainder at spawn, so the caps handed out never add up to more than the mission's cap.
- Each session also carries the SDK's own money and turn caps as a second line. Those apply to one run of a session, and a session is ended and resumed each time it waits. So Coppicer keeps the totals itself and passes only what the agent has left on every resume.
- Coppicer meters every usage update. At the mission cap, every agent in the mission is held. At the daily cap, every mission is held and none can start.
- Deadlines are timers in the worker that interrupt the session. They do not depend on the agent noticing.
- The mission's deadline is wall-clock time and stops only while the mission is held. An agent's cap counts its running time: waiting for the operator, for other agents or for a slot does not use it up, so a slow answer never times an agent out.
- Time is not handed down the way money is. Children run in parallel, so their minutes are not subtracted from their parent's.
- A mission held at a cap never resumes by itself. Only the operator raises a cap. A pause for the plan's usage limit is different: no cap was reached, and it ends when the plan's window resets (limit 12).

**A no-progress rule** sits beside the caps: the same command failing the same way three times, or ten minutes of running time with no file change and no progress on the agent's own task list, makes the agent Stuck. A loop is stopped before it reaches the money cap. The clock for this rule runs only while the agent is Working, so waiting for an approval, for children or for a slot is never a stall, and a tool call still in flight is judged by its own timeout.

**Weakness.** Spend is an estimate, and it is checked after each response. A mission can therefore pass its cap by one response for each agent that was live at that moment: up to six by default. The interface labels spend as estimated. A provider-side spend limit on a dedicated workspace is recommended as a backstop outside Coppicer.

## 4. Agents work only in their own worktree

**Rule.** An agent reads and writes inside its own worktree and nowhere else. The operator's checkout is never an agent's working directory.

**How, in layers.**

1. The session's working directory is the worktree; no additional directories are granted.
2. Claude Code's settings that block reads and writes outside the working directory are switched on.
3. A hook checks the path of every file tool call after resolving links (a symlink bypass of deny rules was a real vulnerability, CVE-2026-25724) and refuses anything outside. The hook is built to fail closed. Claude Code hooks fail open by default, so the hook's body returns a denial on any error and its timeout is set to block; both are on the list to verify before building ([ARCHITECTURE.md](ARCHITECTURE.md) section 9).
4. Shell commands cannot be path-checked reliably. So only an allowlist of commands runs without asking: the project's own check, test and build commands, and local git commands. Anything else goes to approval (limit 6). As built, the list also holds a few commands that only read files (such as `ls`, `cat`, `grep`, `head`, `find`) and five that create, move or delete them (`rm`, `mkdir`, `mv`, `cp`, `touch`). Without them an agent could not shorten a long test log or delete its own scratch file, and it would ask so often that asking meant nothing. How the check reads a command:
   - Every word that may name a file is checked like a file tool call, option values included (`cp -t../..`, `--output=…`). What a command searches for is text and is not opened, so it is not checked as a file.
   - An option that writes a file, runs a program or follows links out of the folder (`sort -o`, `rg --pre`, `grep -R`) asks, and what it would write is checked first: a file that may never be written is refused, not asked about.
   - A program named by a path (`./git`) is not the program of that name. A wrapper (`time`, `env`, `xargs`, `timeout`) is judged by what it runs.
   - A `cd` counts only into a folder that exists inside the worktree. The check follows `&&` and `||` the way bash does, by how the command before ended. A `cd` that may fail (into a folder made, moved or deleted earlier in the same command, or with a redirection that may not open) leaves two places, and what follows is judged from both. A move the check cannot follow (a `cd` in a loop, `cd -P` with `..`, `pushd`) makes everything after it ask.
   - A command that changes files asks when it names a pattern, because what a pattern matches is decided when it runs, and asks for any option it is not known to take (`cp -S` makes a backup under another name). A folder that is deleted or moved is looked through for protected files; a folder that is copied is judged file by file where each file lands.
   - A command that asks and names a secret or protected file is refused, not asked: whoever approves it could not make reading a secret or changing a hook allowed.
   - A command that uses shell features the check cannot follow (a substitution, a variable, a group, a loop) is never judged by the part it could read: it asks. A here-document is read as text only in the form Claude Code writes a commit message.
   - What is never allowed (a push, a code host's tool, raising privileges, changing git's settings) is refused wherever a command that asks mentions it, and anywhere in the command when something in it can run text from elsewhere (a shell, an interpreter, `xargs`, `eval`).
5. Paths that would change how the repository behaves are protected even inside the worktree: `.git` internals, git hooks and the files hook managers read (`lefthook.yml`, `.pre-commit-config.yaml`), CI workflow files and actions, agent settings, and any file named `HEAD`, which would make its folder a repository git runs hooks from. The names count at any depth, so a protected folder cannot be built elsewhere and moved into place. A file that is a hard link to another one (package managers link files from a shared store into `node_modules`) is not written into, because that would change the other file too; deleting or moving it is fine.
6. Before and after each mission, Coppicer compares the repository's git config and hooks folder. A change is reported to the operator.

**Weakness.** Layer 4 is a judgment about commands, not a wall. An allowlisted test command runs the project's own code, which can do anything. A command is checked by the names written in it, so a pattern the shell expands (`cat *`), a search through folders (`grep -r`) or git's own history (`git log -p`) can reach a file that would be refused by name; the guard for secret files is that none is put in a worktree or committed (limit 9). The check reads a command the way bash does as far as four rounds of independent attack could tell. Each round still found real holes: 24, 30, 32, then 17 that a verifier confirmed (most from forms only injected instructions would write, one a command a well-meaning agent writes), so more should be expected; a form it still misreads would be judged by the wrong words. The fixes for the fourth round have not themselves been attacked. The same is true of the setup and check commands Coppicer runs itself: they are the operator's commands, but they execute the worktree's code. They run with the agent's scrubbed environment and are held for the operator when an agent has changed the files that define them. This is the gap the stronger isolation mode closes.

**Known to get through, as of the fourth round.** Each of these is allowed without asking by the rules' own reading (the "interpreted" mode below); the strict check, the default, changes the first:
- Names the command does not write. `grep -r`, `rg`, `cat *` and `git log -p` read a secret file the command does not name. In strict mode these forms ask. Staging is checked against the real state: before `git add -A`, `git add .` or `git add` of a folder is allowed, Coppicer asks git which untracked files it would stage, reading the ignore rules the agent's own git reads (not the operator's global ones), and refuses if one is a secret, naming it. It asks when an earlier command on the same line changed files (`rm .gitignore && git add -A`), and when a file would be staged through a link to a folder outside. The guards for the rest are that no secret is copied into a worktree (limit 9) and that the operator's `.gitignore` covers what is there.
- Git replaying history. `git cherry-pick`, `git revert` and `git merge` write what a commit holds, which can include a protected file, and that cannot be judged from the command. The check after each mission (layer 6, and the hooks comparison) is what sees it.
- The project's listed commands, which run code in the worktree that the agent may have written.

And these ask, so with nobody to ask they are refused, but a lead that holds the class permission for other commands could approve them: a forbidden command written so that the search for it does not recognise it (`bash -c 'gi""t push'`), and commands whose effect the check did not follow. Layers 1 and 2 of limit 5 (no credentials, every git transport refused through the environment) are what stops a push approved this way; they hold once sessions run with the agent environment, which is built but not yet used by a real session.

**The strict check (the default).** Every round's holes came from the same place: the rules *interpret* commands (git's option parsing, how `cd` moves, what a pattern or a wrapper reaches), and each interpretation can be wrong in a new way. The strict check *recognises* instead. After the rules have allowed a shell command, it still asks unless every part has a shape on a short list: one of the project's commands as registered, with plain words added and only output settings such as `CI=1` in front; `git status`, `diff`, `log`, `show`, `blame`, `add`, `commit -m`, `branch`, `rev-parse`, `ls-files`, `mv`, `rm`, `restore --staged`, `reset` and a few listings, each with options from its own list; reading files with `cat`, `head`, `tail`, `wc`, `sort`, `cut`, `ls`, `diff` and non-recursive `grep`; changing them with `mkdir`, `touch`, `rm`, `mv` and `cp`; `cd` into one folder. Files are plain words: no pattern, nothing from the home folder or a drive. Loops, conditions and groups ask. What asks says what to use instead, usually the Grep, Glob or Read tool.
- What it buys: the class of hole every round found closes by construction, because a form nobody listed is never allowed, however it is misread. The rules' own reading still runs first, so everything they refuse stays refused.
- What it costs: over the 478 calls the rules were tuned on, 25 of the 163 they allow now ask (15%): searches (`grep -r`, `rg`, `find`, `git grep`), patterns (`ls src/*.ts`, `cat *`), git that replays history (`merge`, `cherry-pick`, `revert`), `git -C`, and variables other than output settings in front of a command. A command that asks only because of its form is not searched for forbidden words, since the rules already read it; `grep -rn "git push" docs` asks rather than being refused.
- The mode is a setting of the rules (`shell`: `strict` or `interpreted`). Relax it only once the stronger isolation mode exists. It matters most where a lead holds a class permission and decides asks for the operator.
- Reviewed once, by fresh reviewers given the code: they confirmed 14 findings. Four were holes: a pattern in an option's value or in grep's search slot got past the shapes, and `git add` could be made to stage a secret four ways (an ignore file only the operator's global config names, names listed from a subfolder, an earlier command on the line, a linked folder). All four and the read-only forms that asked without need are fixed. Left as they are: `git rm -r --cached .` is refused (`git rm -r --cached src` works); `git log -p -3` asks while `git show HEAD`, which prints a whole commit, runs. The fixes have not themselves been attacked; they are in the full review of the safety layer that comes before the first real mission ([ARCHITECTURE.md](ARCHITECTURE.md) section 10).

## 5. Agents never push or touch remotes

**Rule.** No agent runs any git operation that contacts a remote: no push, fetch, pull, clone or remote edit. No agent uses a hosting CLI or API. Getting work onto a remote is the operator's action, by hand.

**Why.** Every published way an agent damaged something beyond its machine went through a remote or a credential. Keeping the result local makes the worst case a bad branch on the operator's disk. It is also where Coppicer differs from the tools compared in [COMPETITORS.md](COMPETITORS.md), nearly all of which end in a push or a pull request.

**How, in layers.** Each layer alone is known to be bypassable; that is documented in [RESEARCH.md](RESEARCH.md) 5.5.

1. **No credentials in reach.** The session environment is an allowlist: no hosting tokens, no SSH agent socket, no askpass program. Git is pointed at a Coppicer-owned config with no credential helper, and terminal prompts are off.
2. **Transport disabled.** The session's environment forbids every transport protocol, through the one setting git puts above any config file (an empty `GIT_ALLOW_PROTOCOL`): a repository whose own config allows a protocol is still refused. The operator's repository config is not modified. Coppicer's own git commands in worktrees run with the same allowlisted environment and with the file-system monitor off, because a repository's config can name programs git starts by itself.
3. **Commands denied.** The hook refuses any git invocation whose subcommand contacts a remote, and any use of git's per-command config override, which is how layer 2 would be undone. Hosting CLIs are refused.
4. **A tripwire.** Coppicer records the remote-tracking refs when a mission starts and checks them when it ends. Any change means something contacted a remote, and is reported.

**Weakness.** On native Windows, credentials stored by the operating system and SSH keys on disk remain readable by any process of the operator's account. Layers 1 to 3 hide and refuse; they do not remove. Only the stronger isolation mode, where the credentials are not present at all, is robust. Branch protection on the remote is the operator's own last line.

## 6. Risky actions need the operator's approval

**Rule.** Actions in the classes below wait for a decision. The operator is asked only by the lead of a team. Agents below the lead ask their parent, and every approval traces back to a permission the operator gave. A request the operator has not answered in 15 minutes is denied, and the agent is told.

| Runs without asking | Asks | Never allowed |
|---|---|---|
| Reading and editing files in the worktree | Installing or updating dependencies | Anything that contacts a git remote |
| The project's listed check, test and build commands | Any network access: fetching a URL, calling an API | Reading env files, keys or credential stores |
| Local git: status, diff, add, commit, log, merging a child | Anything that reaches outside the worktree: a database, containers, other folders | Writing outside the worktree |
| Coppicer's own tools | Rewriting history or discarding work: hard reset, clean, rebase | Changing git config, hooks or Coppicer's own files |
| | Any shell command not on the allowlist | Starting another agent outside `spawn_worker`; raising privileges |

**Other MCP servers and inherited settings.** Sessions load the operator's own Claude Code settings so that repo-pulse's hooks fire. Those settings can also carry allow rules, environment variables and MCP servers, for example a hosting server with a token. None of that is passed on. Every MCP tool except Coppicer's own is denied, the operator's allow rules are not honoured because Coppicer's hook decides every call, and the settings' environment block does not widen the allowlist.

**Why so few classes.** People approve what they are asked: 93% of Claude Code permission prompts are accepted, and in a browser game with over 40,000 runs, players approved about one in three malicious requests. A gate that fires often protects nothing. So most actions are either safe enough to run or not allowed at all, and the middle column is kept short.

**The chain of command.** The operator decided that they answer only the agent at the top of a tree, and that every agent below it gets its approvals and answers from above.

- **A request goes up one level at a time.** A worker's gated action goes to its specialist, a specialist's to the lead, the lead's to the operator. The packet is the same at every level, and no agent can rewrite it on the way.
- **A parent can refuse, or pass it up.** It refuses with a note when the action is not needed or a safer way exists; it knows the plan, which the operator does not. Otherwise it passes the request up with a one-line recommendation of its own.
- **A parent can approve only what the operator has already permitted to the team.** No agent can give what it does not hold. Without this rule a lead could avoid asking for its own risky action by handing it to a child and approving it there, and the operator's gate on leads would mean nothing.
- **Permissions come from the operator, go to the lead, and cover the lead's whole team.** There are two kinds:
  - *A command permission*: this command pattern, in this project, until the mission ends. Coppicer matches it itself, so no agent's judgment is involved. The operator gives one by choosing "approve for the team" on a request.
  - *A class permission*: the lead decides each request in one of the five classes by itself. The operator gives it when assigning the goal, or later. None is given by default.
- **A class permission removes the operator's gate for that class in that mission, for the lead as well as its team.** There is no way to let a lead approve something for a child and still have to ask for itself.
- **Nothing in the "never allowed" column can be permitted**, by anyone, in any way.
- **No permission outlives its mission**, and none carries over to another mission or project.
- **Problems take the same route, and are repaired before they are reported.** A stuck or failed agent is its parent's to fix: answer it, hand it more of the parent's own budget, replace it, take the piece over, or leave the piece out and record the gap. Passing it up comes last ([ARCHITECTURE.md](ARCHITECTURE.md) section 4). The operator hears of it when the lead has none of these left, and otherwise reads about it in the result.
- **The operator can still step in anywhere.** Opening any agent shows its pending request, and the operator can answer it directly.
- **Time limits.** If a parent has not answered within five minutes of its own running time, the request is passed up for it. A request that reaches the operator is denied after 15 minutes, and the answer travels back down.

**What this buys, and what it costs.** The operator is asked once for each kind of thing a team needs, not once for each agent. That matters, because a gate that fires often is approved without reading. The cost is that a model now stands between a request and the operator. A lead can refuse something the operator would have allowed. With a class permission a lead can allow something the operator would have refused, including because text it read steered it. So class permissions are off by default, every decision a lead makes is traced with its reason, and the stronger isolation mode matters most for a team that holds one.

**What the operator sees** (the approval packet in the mockups): which agent needs it and which lead is asking, the exact command, the directory it runs in, the rule that caught it, the class of risk, what it reaches and does not reach, whether it can be undone, the agent's stated reason, what each agent above it recommended, and how long it has waited. The agents' reasons are shown as their claims, below the facts.

**Choices**, for a request that reaches the operator. Approve once; approve for the team until the mission ends, which records a command permission; deny with a note that travels back down to the agent; hold the agent. Where a safer way to do the same thing is known (in the mockups, a scratch database in place of the shared one), it is offered as a further choice, and it is a denial with that note already written. There is no "always allow": no permission outlives its mission.

**How.** The decision point is a hook on every tool call, running in the worker, failing closed. It allows, denies with a reason, or parks the session while an `ApprovalRequest` waits in the database. The request survives a worker restart. Before anyone is asked, the hook checks the team's recorded permissions. A lead or a specialist answers through one of Coppicer's tools, and Coppicer refuses an approval that no recorded permission covers. Permission modes that skip prompts are never used, and the automatic mode is never used because it allows pushing by default.

**While waiting,** the agent spends nothing and keeps its live slot, so a team with unanswered questions does not keep growing. Which states hold a slot is defined in [CONCEPT.md](CONCEPT.md) section 5.

## 7. A global kill switch

**Rule.** One control stops every agent at once. It is on every screen, in the same place, and it does not depend on any agent cooperating.

**Default.** Always present. It needs a deliberate gesture (press and hold), not a confirmation dialog.

**How.**

- A small launcher starts the worker inside an operating-system job and holds the job's handle. The worker and every agent process belong to that job. The switch terminates the job. On Windows this is a Job Object set to kill its processes when closed and to forbid breaking away, so the agents also die if the launcher or the worker dies.
- The switch does not need the worker to respond. The web app writes a stop file, and the launcher watches for it.
- Everything that was running is marked killed: by the launcher when the job ends, and checked again by the worker when it next starts. **Nothing resumes by itself**, including after a restart.
- Worktrees and branches are kept for inspection.
- The switch also works without the web app: the same stop file, and a script on disk that writes it.

**Softer controls**, for when the operator is unsure rather than alarmed: hold one agent, a subtree, a mission, or everything. A hold stops each session at its next tool call and can be released.

**Weakness.** The job forbids breaking away, so a child process cannot leave it by asking. A process started through another service, such as a scheduled task or a container daemon, would be outside the job. Those commands are not on the allowlist.

## 8. Everything is traced

**Rule.** Every tool call, every decision about it, every spawn, every budget event and every operator action is recorded where the operator can read it and no agent has a tool to alter it.

| Recorded | With |
|---|---|
| Each tool call | Agent, parent, time, tool, input, decision (allowed, denied, asked) and the rule, duration, result summary |
| Each spawn request | The request, each admission check, the outcome |
| Each approval | Exactly what was shown, the decision, when, any note |
| Budget and state changes | Before and after, and the cause |
| Limit changes, holds, the kill switch | When and what |

**How.** Rows in the `Step`, `ApprovalRequest` and `UsageCharge` tables, in a database outside every worktree. Agents have no tool that writes them, and the database file is denied to their file tools. A shell command is not contained, which is the weakness named under limit 10. Full transcripts stay in Claude Code's own session files and are linked from the trace.

**Retention.** Kept until the operator deletes it. The trace is local and is not sent anywhere.

**Privacy of the trace itself.** Command output can contain secrets. Payloads pass a secret scanner and are redacted before they are stored or shown.

## 9. Secrets never enter agent prompts

**Rule.** No credential, key or token is ever placed in a prompt, and none is available in an agent's environment or readable through its tools.

**How.**

1. **Prompts are built from named, non-secret parts only**: the operator's goal, project and path names, the formation's text, a parent's context note. Settings marked secret in the existing settings table are never read by the prompt builder.
2. **The environment is an allowlist.** Sessions start with only what the tools need to run. The model credential the runtime itself needs is scrubbed from the commands the agent runs, using Claude Code's subprocess environment scrub.
3. **Secret files are out of reach.** Env files, key files, package-registry credentials and credential stores are denied to file tools, and are never copied into a worktree. A project that needs configuration to run its tests gets an operator-provided file with test-only values.
4. **Untrusted text is treated as data.** A task that arrives by deep link, and anything read from repo-pulse, is shown to the operator and confirmed before it becomes part of a prompt.
5. **No way out.** Network access asks (limit 6) and remotes are closed (limit 5). An agent that reads something it should not have still has no unapproved way to send it. This removes one leg of the "lethal trifecta" of private data, untrusted content and outside communication.

**Weakness.** A script the agent runs can open files directly, past file-tool rules. Commands that can reach the network include ordinary-looking ones (a DNS lookup was used to exfiltrate an env file in CVE-2025-55284), which is why the allowlist is short and specific instead of a list of things to block.

## 10. Only the operator can command Coppicer

**Rule.** Every request that changes anything (starting a mission, answering an approval, raising a cap, releasing a hold, merging, changing a setting) is accepted only from the operator's own signed-in browser session. An agent cannot approve its own request. A lead's answer to its team is not a request to this interface: it is a tool call, which Coppicer checks against the permissions the operator recorded (limit 6).

**Why.** Limits 6 and 7 mean nothing if the thing they wait for can be forged. So the web app must check who is calling: its routes for creating missions and deciding approvals must accept nothing merely because it reached the port. Two callers matter:

- **An agent's own commands.** An allowlisted test or build command runs the project's code, which can send a request to `127.0.0.1` and approve the request its own agent is waiting on.
- **Any web page.** A page in the operator's browser can send a simple cross-site request to a local address without asking.

**How, in layers.**

1. **Loopback only.** The web app listens on `127.0.0.1`, not on every interface.
2. **Host and origin are checked** on every request. A request whose `Host` is not Coppicer's own address, or whose `Origin` is another site, is refused. This stops other pages and DNS rebinding.
3. **An operator session.** On first start Coppicer prints a one-time pairing code in the terminal it was started from. Entering it in the browser sets a session cookie (HTTP-only, same-site strict). Coppicer stores only a hash. Every changing request needs the session; reads of content need it too. The one exception is the status API that repo-pulse polls ([INTEGRATION.md](INTEGRATION.md) section 5): it is read-only, carries no content, and has its own token, which can do nothing else.
4. **Nothing of the session is in an agent's reach by design.** It is not in the environment, not in a file Coppicer writes, and not in any prompt.
5. **Decisions are traced with their origin.** An approval or a cap change records the session that made it, so a decision that did not come from the interface stands out.

**Weakness.** This closes the cheap paths, not every path. On native Windows a shell command runs with the operator's account rights, so code an agent runs could in principle read the browser's cookie store or write to Coppicer's database file directly. Both are denied to file tools and are in the never-allowed set for shell commands, but that is a rule about commands, not a wall. The stronger isolation mode, where the agent's processes cannot reach the database, the browser profile or the loopback port, is what makes this limit robust.

## 11. Queue runs: working while the operator is away

**Rule.** A queue run starts the goals the operator queued, in the operator's order, inside bounds the operator set when turning it on. It adds no goal, reorders nothing, raises no cap and lands nothing.

**Default.** Off. The operator turns a run on for one project, and sets:

| Bound | Default | Reason for the value |
|---|---|---|
| Missions in this run | 3 | The limit on work awaiting review. More than three unread results is work nobody is checking |
| End time | 8 hours from the start | A night, or a working day away |
| Usage | The daily cap, unchanged | A run gets no allowance of its own |

**Reason.** The operator wants work to continue while they are away, and fears a system that steers the project by itself. So the run does only what was written down beforehand ([CONCEPT.md](CONCEPT.md) section 3). Every mission in it is one the operator worded, sized and ordered.

**How.**

- One goal at a time in a project. The next starts when the mission before it has ended: ready to review, not completed, or stopped.
- A goal starts from the project's base branch. A goal marked "continues the one before" starts from that result, and only if that mission ended complete with its checks passing. Otherwise it is skipped, stays on the queue, and says why.
- Every other limit in this document applies unchanged, to every mission in the run.
- **Approvals when nobody is there.** Turning a run on can mark the operator as away. A request that reaches the operator is then denied at once with a fixed note ("the operator is away: find a way that does not need this, or leave it and say so") and does not wait 15 minutes. Permissions the operator gave beforehand still apply. Without the mark, the usual 15 minutes apply.
- Results collect as branches with their evidence. Nothing is merged into the operator's branches and nothing is pushed.
- **A run stops** when the queue is empty, when a bound is reached, when a cap holds a mission, or on Hold or the kill switch. It does not start again by itself after any of these.
- **On return** the operator gets one list for the run: each goal as complete, complete with gaps, or not completed, with what was left undone, which requests were denied, what was skipped, and the usage. It is the project's history, filtered to the run.

**Weakness.**

- Nobody is watching. On native Windows an allowed command runs with the operator's account rights ("What cannot be promised"). The stronger isolation mode is what makes an unwatched run sound. Until it exists, turning a run on shows this and asks for confirmation each time, and small formations are the sensible choice.
- "Continues the one before" builds on work nobody has reviewed, so a mistake in the first goal is carried into the second. It is off unless the operator marks it.
- Denying at once means more pieces are left undone than if the operator had been there to answer. The report lists each one.

## 12. Usage comes only from the accounts the operator chose

**Rule.** An agent draws on the usage source the operator set for it, and on nothing else. Coppicer never moves a session, a mission or a queue run to another source, and never uses an API key that the operator did not turn on and name.

**Default.** The operator's Claude plan. The API-key source is off.

**Reason.** The operator has no API credits to spend on this, and the keys on this machine belong to other projects. A tool that quietly falls back to a key when a plan runs out would spend money nobody agreed to.

**How.** ([ARCHITECTURE.md](ARCHITECTURE.md) section 2.)

- A plan session's environment is built without any API key, token or cloud-provider variable, and with no key helper.
- The session's first message names the credential in use. If it is a key, the session is stopped before it does any work.
- Above the agents' share of the plan's window (60%), no new agent starts, so the operator's own use of the same plan is not starved.
- When the plan refuses a request, the agents on it are paused until the window resets, and then resume. A queue run waits with them and carries on, unless its end time passes first.
- Paid usage credits on the account are detected and block plan sessions until the operator switches them off or accepts them.
- The ChatGPT plan is a second source, for workers only, run through the Codex CLI in its own sandbox. It is forced onto the plan sign-in and started without any key in its environment.

**Weakness.**

- The agents' share is read from what the plan reports after each response, so several agents answering at once can pass it before the next one is refused a start.
- Whether usage credits are on is the account's setting. Coppicer can see it and refuse; it cannot switch it off.
- The check on the first message catches a key Claude Code found by itself. It cannot catch code that an agent runs, which could call any service with any key that code can reach. Limit 9 keeps keys out of the agent's environment; on native Windows that is a rule and not a wall.
- On the ChatGPT plan, usage past the plan's limit is taken from any credit balance on the account, and Coppicer can neither see that balance nor stop it. The source stays off until the operator confirms that there are no credits and that automatic top-up is off.
- A Codex worker cannot ask for approval. What its sandbox refuses is simply not done, and it reports the piece as blocked.
- The plan's rules belong to its provider and can change.

## Nothing starts by itself

A coding mission starts only when the operator confirms it in Coppicer, or when the operator has turned on a queue run and it is that goal's turn (limit 11). A deep link from repo-pulse fills in a form and stops there. There are no scheduled coding missions, and nobody but the operator writes a goal.

Workflows (`packages/runs`) are something else: programs the operator put in their own workflows folder. Those may start at a set time every day. They run with the operator's rights and outside these limits, so a workflow must not be a way to start a coding mission.

A workflow's step can also be a Claude Code session. It gets only the tools its workflow file names, none by default, and it loads no settings, plugins or connected services. That is a list of tools and not a sandbox: a step that is given `Bash` can do what the operator can.

## Checking that the limits hold

Each limit gets recorded tests before any live run: a refused spawn at each cap, a budget stop, a denied path, a denied remote command in each of its known disguises, an approval that times out, a kill, and a changing request refused for a missing session, a foreign origin and a foreign host. The denial rules are run over a set of at least thirty realistic commands, and what they reject and what they pass is read by a person. A rule that is too strict stops work; one that is too loose is the incident.
