# Integration contract with repo-pulse

**Contract version 1. Status: proposed.**

repo-pulse watches; Conductor acts. This document is the whole agreement between them. It is deliberately small.

What was checked: on 2026-12-12 the repo-pulse repository (`../repo-pulse`, read only) was at commit `bd1784c`, with uncommitted changes to its mockup data, so its own design phase is still moving. It contains design research, a design direction and static mockups with synthetic data, and no server, API or hooks yet. So nothing here describes existing behaviour. Field names on the repo-pulse side follow its mockup data where that exists (`needs`, `repos`, `agents`) and are otherwise proposals for repo-pulse to accept or rename. Section 9 lists what must be settled when repo-pulse defines its API.

## 1. Principles

1. **Four flows, each one-way.**
   - Conductor **reads** the state of repositories from repo-pulse.
   - repo-pulse **opens** Conductor with a prefilled form, through a link.
   - repo-pulse **observes** Conductor's agent sessions, through Claude Code hooks and the markers Conductor leaves.
   - repo-pulse **reads** Conductor's status, through a read-only API, so that it can be the one place the operator monitors.
2. **Neither writes to the other.** No shared database, no calls that change state. Conductor never modifies the repo-pulse repository or its data.
3. **Neither needs the other.** Each works alone; the integration degrades to "not connected" and says so.
4. **Local only.** Both listen on `127.0.0.1`. Nothing in this contract crosses the machine boundary.
5. **Text from the other side is data.** Titles and reasons that repo-pulse relays often come from other people (pull request titles, issue text). Conductor shows them to the operator and never turns them into a prompt without confirmation.
6. **No content crosses to repo-pulse.** repo-pulse shows session metadata, never content. Conductor's markers and its status API carry ids, names, states, numbers, times and links, and no prompts, goals, commands or output.
7. **All actions stay in Conductor.** repo-pulse reads and links. It never approves, answers, starts, stops or changes anything, and Conductor offers it no request that could.

```mermaid
flowchart LR
  subgraph RP[repo-pulse: watches]
    RPUI[Dashboard]
    RPAPI[Local API]
    RPHooks[Claude Code hooks]
    RPAgents[Agents view]
  end
  subgraph C[Conductor: acts]
    CForm["/missions/new<br/>prefilled form"]
    CMap[All-projects view]
    CRun[Agent sessions]
    CMan[Swarm manifest]
    CStatus[Status API<br/>and MCP tools]
  end
  RPAPI -- "(1) read: repos, needs" --> CMap
  RPUI -- "(2) Send a team (link)" --> CForm
  CRun -- "(3) hook events + env markers" --> RPHooks --> RPAgents
  CMan -- "(3) tree structure (file, read-only)" --> RPAgents
  CStatus -- "(4) status, polled by repo-pulse" --> RPUI
```

## 2. Reading: what Conductor reads from repo-pulse

Conductor's web app and worker read repo-pulse's **local HTTP API**. Three reads and a handshake. All are `GET`; Conductor never sends anything else.

| Read | Purpose in Conductor | Fields Conductor uses |
|---|---|---|
| `GET /api/v1/meta` | Handshake | `name` (`"repo-pulse"`), `contract` (integer), `lastSyncAt` |
| `GET /api/v1/repos` | The map: one entry per project | `repo` (`owner/name`), `path` (local checkout), `defaultBranch`, `ci.state` (`pass`, `fail`, `running`, `none`), `prs`, `stalePrs`, `issues`, `needs` (count), `lastActivityAt`, `local.dirty`, `local.ahead` |
| `GET /api/v1/needs?repo=<owner/name>` | What is failing, stale or open for one project | `id`, `kind`, `severity`, `title`, `reason`, `repo`, `ref`, `ageMin` |
| `GET /api/v1/needs/<id>` | Detail for one item, when a mission was prefilled from it | The same fields, plus `url` if the item has one |

The same data through repo-pulse's **MCP server** would be `list_repos`, `list_needs` and `get_need`. Conductor's app does not need MCP for this. Agents are **not** given the repo-pulse MCP server in version 1: it would bring other people's text and the locations of problems straight into agent context without the operator seeing it.

Rules:

- **Discovery.** Conductor has one setting, the repo-pulse base URL. It calls `meta` first and compares `contract`.
- **Matching.** A repo-pulse repository and a Conductor project are the same when `owner/name` matches and the local path matches. A mismatch in path is shown, not guessed.
- **Freshness is displayed.** The map shows when repo-pulse last synced. Stale data is labelled with its age.
- **Unreachable.** Conductor keeps working from its own project list and shows "repo-pulse not connected". It retries quietly.
- **Never to an agent.** Items of kind `secret` (repo-pulse reports secrets found in uncommitted work) are never offered as a task and never placed in a prompt. Conductor shows only that such an item exists.
- **Rate.** At most one read of each list every 30 seconds, and on demand when the operator opens a project.

## 3. Opening Conductor: the deep link

repo-pulse's "Send a team" opens:

```
http://127.0.0.1:<port>/missions/new?repo=<owner/name>&task=<text>&source=repo-pulse&ref=<item-id>
```

| Parameter | Required | Meaning | Rules |
|---|---|---|---|
| `repo` | Yes | The project, as `owner/name` | Must match a project Conductor knows. Otherwise the form says so and offers to add the project; nothing is prefilled as runnable |
| `task` | Yes | A short statement of the task | Plain text, UTF-8, percent-encoded, at most 500 characters. Longer text is cut and marked as cut |
| `source` | Yes | Who built the link | The literal `repo-pulse`. Any other value is displayed as an unknown source |
| `ref` | No | The repo-pulse item id (for example `n4`) | Must match `^[A-Za-z0-9_-]{1,64}$`, or it is dropped. Stored on the mission. Conductor fetches the item's detail through the API instead of carrying it in the URL |
| `v` | No | Contract version | Defaults to `1` |

Example:

```
http://127.0.0.1:3000/missions/new?repo=northwind%2Fledger-api&task=Fix%20the%20failing%20check%20on%20main&source=repo-pulse&ref=n4
```

**What the link does: it fills in a form, and nothing else.**

- Opening the link is a `GET` that renders the form. It creates no mission, no draft, no worktree and no database row.
- A mission starts only when the operator presses the confirm button in Conductor, after choosing a formation and seeing the budget. That is a same-origin `POST` that needs the operator's session ([SAFETY.md](SAFETY.md) limit 10).
- **The source is a claim, not a proof**, because any page can build this link. The form says "Prefilled from repo-pulse, item n4" only after Conductor has fetched that item from repo-pulse itself and found that its repository matches `repo`. Otherwise it says "Prefilled by a link from an unconfirmed source". The task text is editable either way.
- No formation is preselected, so confirming always takes a deliberate choice.
- The form cannot be shown inside another page (`frame-ancestors 'none'`), so a hostile page cannot dress it up or capture a click on it.
- **The link cannot choose** a formation, a budget, a model, a base branch or any limit. Parameters with those meanings do not exist, and unknown parameters are ignored. There is no "start now" parameter and there never will be.
- The task text is shown to the operator as untrusted text. It becomes part of a prompt only as the operator leaves it.

Why this is strict: any web page can make a browser open a `127.0.0.1` address. If a `GET` could start work, a hostile page could send agents into the operator's repositories. With a form-only `GET` and a `POST` that needs the operator's session, it cannot. Conductor will also bind to the loopback address only and refuse requests whose `Host` or `Origin` is not its own. The current app does none of this yet; it is the first item of phase 1 in [ARCHITECTURE.md](ARCHITECTURE.md).

Keeping the URL small is also a privacy rule: URLs end up in browser history. The link carries a short task and an id; details are fetched by `ref`.

**Port.** `<port>` is whatever Conductor is configured to listen on (3000 by default today). repo-pulse holds Conductor's base URL as one of its settings.

**Link back.** Conductor shows the stored `ref` on the mission. Once repo-pulse defines an address for an item, Conductor links to it.

## 4. Swarm marking: how repo-pulse recognises Conductor's sessions

repo-pulse learns about agent sessions from Claude Code hooks. A hook event carries `session_id`, `cwd` and `transcript_path`, and **no parent field** ([RESEARCH.md](RESEARCH.md) 2.2). So a tree cannot be rebuilt from hooks alone. Conductor therefore marks its sessions in three ways. Each is independent, and any one identifies a session as Conductor's.

### 4.1 Environment variables

Set on every session Conductor starts:

| Variable | Example | Meaning |
|---|---|---|
| `CONDUCTOR_CONTRACT` | `1` | Contract version |
| `CONDUCTOR_MISSION_ID` | `m-7f3a` | The mission (one team, one tree) |
| `CONDUCTOR_AGENT_ID` | `a-0c41` | This agent |
| `CONDUCTOR_PARENT_ID` | `a-09be` | The agent that spawned it. Empty for the lead |
| `CONDUCTOR_DEPTH` | `3` | Level in the tree; the lead is 1 |
| `CONDUCTOR_AGENT_NAME` | `adapter-refunds` | The agent's slug, unique within the mission |
| `CONDUCTOR_PROJECT` | `northwind/ledger-api` | The project, as `owner/name` |

Sessions also get `CONDUCTOR_AGENT_PORT`, the port assigned to the agent for the project's own dev server ([ARCHITECTURE.md](ARCHITECTURE.md) section 3). It is not a marker.

A hook command inherits its session's environment, so repo-pulse's hook can read these and attach them to the event. Whether variables passed through the SDK's `env` option reach hook commands has to be confirmed by experiment ([ARCHITECTURE.md](ARCHITECTURE.md) section 9); the two markers below do not depend on it.

**A known clash.** The unrelated product at conductor.build sets `CONDUCTOR_PORT` in its own workspaces. repo-pulse must therefore key on `CONDUCTOR_MISSION_ID` together with `CONDUCTOR_CONTRACT`, never on the prefix alone. If this project is renamed ([COMPETITORS.md](COMPETITORS.md)), the prefix changes with it, so the name should be settled before repo-pulse implements this section.

### 4.2 The worktree path

Every Conductor agent works in:

```
<CONDUCTOR_HOME>/worktrees/<project-slug>/<mission-id>/<agent-slug>
```

`CONDUCTOR_HOME` defaults to `.conductor` in the operator's home folder. A hook event whose `cwd` is under `<CONDUCTOR_HOME>/worktrees/` is a Conductor session, and the path gives the project's slug, the mission and the agent's slug. The slug is the repository's name, made unique by Conductor when two owners share one; the full `owner/name` is in `CONDUCTOR_PROJECT` and in the manifest. The path does not give the parent.

### 4.3 The swarm manifest

For each mission Conductor keeps one small file current:

```
<CONDUCTOR_HOME>/missions/<mission-id>/swarm.json
```

```json
{
  "contract": 1,
  "mission": { "id": "m-7f3a", "project": "northwind/ledger-api", "name": "Payments migration", "state": "running", "startedAt": "2026-12-12T13:54:00Z" },
  "agents": [
    { "id": "a-09be", "parent": null, "name": "lead", "depth": 1, "sessionId": "…", "worktree": "…/m-7f3a/lead", "branch": "conductor/m-7f3a/team", "state": "working", "startedAt": "…", "endedAt": null },
    { "id": "a-0c41", "parent": "a-0b77", "name": "adapter-refunds", "depth": 3, "sessionId": "…", "worktree": "…/m-7f3a/adapter-refunds", "branch": "conductor/m-7f3a/adapter-refunds", "state": "approval", "startedAt": "…", "endedAt": null }
  ]
}
```

- It carries **tree structure**: `sessionId` joins a hook event to an agent, and `parent` gives the edge. It is the tree response of the status API (section 5) written to disk, so repo-pulse still has the last known tree when Conductor is not running.
- It lives outside every worktree, so it never shows up in a repository's status, and agents' file tools are denied it. An agent's shell is not contained ([SAFETY.md](SAFETY.md)), so repo-pulse should treat the manifest as something to display and never as a reason to act.
- It is written atomically (write a temporary file, then rename), so a reader never sees half a file.
- It carries no goal text, no prompts and no output. `mission.name` is the short name the operator gave the team.
- repo-pulse reads it and never writes it.
- It also carries each agent's `state`, so repo-pulse can show a correct tree even where hooks are unavailable.

### 4.4 How the markers and the status API fit together

| Question repo-pulse has | Answered by |
|---|---|
| Is this session Conductor's? | Any of the three |
| Which mission and agent is it? | Environment variables, or the path |
| Who is its parent; what does the tree look like? | The status API; the manifest when Conductor is not running |
| What is it doing right now? | repo-pulse's own hooks for activity; the status API for its state |
| Does anything need the operator? | The status API's `attention` list, and nothing else |

### 4.5 States

Conductor's state keys are defined in [CONCEPT.md](CONCEPT.md) section 5. repo-pulse's research settled on four words: Working, Your turn, Finished and Uncertain. A possible mapping, with "Waiting on its team" and "Paused" as suggested additions:

| Conductor state | Suggested display in repo-pulse |
|---|---|
| `working` | Working |
| `approval`, `review`, `capped` | Your turn |
| `failed`, `stuck` | Your turn (error) |
| `queued`, `blocked`, `waiting` | Waiting on its team |
| `held` | Paused |
| `done` | Finished |
| `stopped` | Finished (stopped) |
| No manifest entry, or the manifest is older than its mission's last hook event | Uncertain |

An agent below the lead takes its approvals and questions to its parent first ([SAFETY.md](SAFETY.md) limit 6). So an agent's `approval`, `stuck` or `failed` state does not by itself mean "Your turn": the `attention` list of the status API says what is waiting for the operator. For anything in it, repo-pulse shows the item's `link` into Conductor. It does not act on the agent itself.

### 4.6 What Conductor does and does not do about hooks

- Conductor starts sessions so that the operator's own Claude Code hooks fire, which is how repo-pulse sees them.
- Loading the operator's settings so that hooks fire must not bring in the operator's allow rules, environment variables or MCP servers. Conductor denies every MCP tool but its own and decides every tool call in its own hook ([SAFETY.md](SAFETY.md) limit 6).
- Conductor does not install, edit or remove hooks. repo-pulse owns its hooks.
- A worker that runs on the Codex CLI fires no Claude Code hooks. repo-pulse sees it through the status API and the manifest only.
- Conductor disables Claude Code's built-in subagents in its sessions. Every node of a Conductor tree is its own session, so repo-pulse will not see nested `agent_id` values inside them.

## 5. Status: what repo-pulse reads from Conductor

repo-pulse is the one place the operator monitors everything. So Conductor serves its own state through a small, read-only status API for repo-pulse to poll, and through MCP tools that return the same data. Hooks (section 4) still tell repo-pulse what a session is doing from one tool call to the next. The status API is the authority for what Conductor itself decides: missions, trees, budgets, what is waiting for the operator, and how things ended.

### 5.1 The reads

Base path `/api/status/v1`. Six reads, all `GET`. Every response is JSON and carries `contract` and `generatedAt`.

| Read | Returns |
|---|---|
| `GET /meta` | `name` (`"conductor"`), `contract`, whether everything is on hold, whether the kill switch was used, the global budgets, each usage source with the share of its window used and when it resets, and how many items are waiting for the operator |
| `GET /missions` | Missions, newest first, each with its status, progress, last-progress time, budgets and result. Filters: `project=<owner/name>`, `state=<list>`, `since=<time>` |
| `GET /missions/<mission-id>` | One mission, with the same fields |
| `GET /missions/<mission-id>/tree` | The team's tree: every agent, with its parent |
| `GET /attention` | Everything waiting for the operator: approvals, questions, failures, results to review, budget holds |
| `GET /queues` | For each project: how many goals are queued, whether a queue run is on, how far it is, when it ends, and a fixed code for why the last run stopped |

What the operator asked to see, and where it is:

| Wanted in repo-pulse | Read |
|---|---|
| Missions for each project, with status, progress and last-progress time | `missions?project=` |
| Team and swarm trees | `missions/<id>/tree` |
| Budgets, used against the limit | `budgets` on each mission; the global ones in `meta` |
| Pending approvals and questions | `attention` |
| Failed, stalled and completed missions, with results | `missions?state=failed,stalled,completed`, each with `result` |
| A link into Conductor for each of these | `link` on every object |

### 5.2 Fields

**A mission**

| Field | Meaning |
|---|---|
| `id`, `project`, `name`, `formation` | The mission id, the project as `owner/name`, the short name the operator gave the team, the formation |
| `state` | `running`, `held`, `capped`, `review`, `completed`, `failed` or `stopped`. `completed` means the operator has accepted or closed the result |
| `stalled` | True for a running mission in which an agent is stuck, or in which nothing has progressed for ten minutes of running time. It can be used as a value of the `state` filter |
| `startedAt`, `endedAt`, `lastProgressAt` | Times |
| `progress` | `agentsDone`, `agentsTotal`, `stepsDone`, `stepsTotal`, counted from the agents' own task lists |
| `needsOperator` | How many items of this mission are in `attention` |
| `budgets` | `spendUsd`, `tokens`, `minutes`, `agents`, `liveAgents`, `depth`, each as `{ "used": …, "limit": … }`. Spend is marked `estimated` |
| `result` | Present once the mission is ready to review or has ended |
| `link` | The mission's page in Conductor |

**A result**: `outcome` (`ready_to_review`, `merged`, `closed_unmerged`, `failed`, `stopped`), `reason` (a fixed code such as `lead_failed`, `budget_cap`, `recalled`, `killed`), `gaps` (how many pieces of the goal were left undone), `branch`, `base`, `filesChanged`, `additions`, `deletions`, `checks` (`passed`, `failed`), `spendUsd`, `endedAt`, and a `link` to the evidence in Conductor.

**An agent in a tree**: the fields of a manifest entry (section 4.3), plus `role`, `lastProgressAt`, `progress`, `spendUsd` and `link`. The manifest is this response written to disk.

**An attention item**

| Field | Meaning |
|---|---|
| `id`, `kind` | `kind` is `approval`, `question`, `failed`, `review` or `capped` |
| `mission`, `project` | Where it belongs |
| `agent`, `askedBy` | The agent that needs it, and the lead that brought it to the operator. Only a lead asks the operator ([SAFETY.md](SAFETY.md) limit 6) |
| `riskClass` | For an approval: which of the five classes |
| `since`, `expiresAt` | How long it has waited, and when an unanswered approval will be denied |
| `title` | One line that Conductor composes from fixed wording, for example "Approval: a shell command that reaches outside the worktree" |
| `link` | The page in Conductor where the operator answers it |

```json
{
  "contract": 1,
  "generatedAt": "2026-12-12T14:32:10Z",
  "items": [
    { "id": "ap-118", "kind": "approval", "mission": "m-7f3a", "project": "northwind/ledger-api",
      "agent": "a-0c41", "askedBy": "a-09be", "riskClass": "outside-worktree",
      "since": "2026-12-12T14:29:08Z", "expiresAt": "2026-12-12T14:44:08Z",
      "title": "Approval: a shell command that reaches outside the worktree",
      "link": "http://127.0.0.1:3000/attention/ap-118" }
  ]
}
```

### 5.3 Links into Conductor

Every object carries `link`, so repo-pulse never has to build an address itself.

| To | Address |
|---|---|
| Everything that is waiting | `/attention` |
| One approval or question | `/attention/<item-id>` |
| A project | `/projects/<project-slug>` |
| A mission | `/missions/<mission-id>` |
| An agent | `/missions/<mission-id>/agents/<agent-id>` |
| A result and its evidence | `/missions/<mission-id>/result` |

A link opens a page and changes nothing, like the link in section 3. An approval is answered only when the operator presses a button in Conductor, in their own signed-in session.

### 5.4 The same data as MCP tools

Conductor also serves an MCP server named `conductor-status`, at `/mcp/status` on the same port, with the same token.

| Tool | Same as |
|---|---|
| `get_status` | `GET /meta` |
| `list_missions` | `GET /missions`, with the same filters |
| `get_mission` | `GET /missions/<mission-id>` |
| `get_tree` | `GET /missions/<mission-id>/tree` |
| `list_attention` | `GET /attention` |
| `list_queues` | `GET /queues` |

- One tool for each read, with the same parameters and the same JSON.
- It has no tool that changes anything.
- It is a different server from the `conductor` tools that agents use to spawn workers ([ARCHITECTURE.md](ARCHITECTURE.md) section 4), and it is never given to Conductor's own agents.

### 5.5 Rules

- **Read-only.** Every status address accepts `GET` and nothing else. There is no request, and no tool, that approves, answers, starts, stops or changes anything. All actions stay in Conductor.
- **No content.** Responses carry ids, names, states, numbers, times, fixed-wording titles and links. They never carry a command, a goal, a prompt, a question's wording, a report's text, output or file contents. To read those, the operator follows the link.
- **Loopback only**, with the same `Host` check as the rest of Conductor.
- **A read token.** Conductor shows a status token in its settings, and the operator enters it in repo-pulse. It is sent in the `Authorization` header, never in an address. It opens these reads and nothing else, and it is not the operator's session. It keeps other local programs, and Conductor's own agents, from casually reading the state of every mission. Like limit 10 in [SAFETY.md](SAFETY.md), it is not a wall on native Windows.
- **Polling.** repo-pulse asks; Conductor never calls repo-pulse. At most one request every 5 seconds for `meta` and `attention`, and every 15 seconds for the others. Responses carry an `ETag`, so an unchanged read costs almost nothing.
- **Freshness is displayed.** repo-pulse shows the age of what it last read. When Conductor is not running it says so, and falls back to the manifests for the last known trees.
- **History.** Missions that ended more than 30 days ago are listed only when `since` asks for them.

## 6. Versioning

- The contract version is one integer. It appears in `meta.contract` on both sides, in the `v1` of the status API's path, in `CONDUCTOR_CONTRACT`, in the manifest's `contract`, and optionally as `v` in the link.
- **Adding** a field, a state or a parameter does not change the version. Both sides ignore what they do not recognise.
- **Removing or renaming** anything, or changing a meaning, increases it.
- On a mismatch, the affected flow switches off and says why in plain words ("repo-pulse speaks contract 2; this Conductor speaks 1"). Neither side guesses.

## 7. Who promises what

| Conductor promises | repo-pulse promises |
|---|---|
| To send only `GET` requests to repo-pulse | To serve the reads in section 2 on the loopback address |
| To start nothing from a link without the operator's confirmation | To build links exactly as in section 3, and to add no parameters that imply action |
| To mark every session it starts, in all three ways | To key on `CONDUCTOR_MISSION_ID` and `CONDUCTOR_CONTRACT`, not on the prefix |
| To keep the manifest current and free of content | To read the manifest and never write it; to show metadata only |
| To serve the status reads in section 5, read-only and free of content, with a working link on every object | To send only `GET` requests to Conductor, no faster than section 5 allows |
| To show repo-pulse's freshness, and its absence | To show the age of Conductor's status, and to send the operator to Conductor for every action |
| To treat every string from repo-pulse as untrusted text | To never modify Conductor's files, database or settings |

## 8. Not in the contract

- repo-pulse starting, stopping, approving or steering agents.
- Conductor writing anything into repo-pulse.
- A shared database, or any credential that can change something. The one credential between the two is the read-only status token (section 5). Conductor's operator session ([SAFETY.md](SAFETY.md) limit 10) is never shared with repo-pulse.
- Conductor notifying repo-pulse: no push, webhooks or callbacks. repo-pulse polls.
- Agents reading repo-pulse through MCP.
- Anything on another machine.

## 9. To settle when repo-pulse defines its API

1. The API's port and base path, and whether the field names in section 2 stand.
2. Whether `repos` reports the local path. Conductor needs it to match projects.
3. A stable address for one item, for the link back.
4. Which hook events repo-pulse relies on, so Conductor can test that they fire for its sessions.
5. The environment-variable prefix, once the name question in [COMPETITORS.md](COMPETITORS.md) is decided.
6. Whether repo-pulse should show text that agents wrote, such as a question's wording or a result's summary. Version 1 leaves it out of the status API and links to Conductor; including it would have repo-pulse display untrusted text.
7. Whether the polling limits in section 5 suit repo-pulse's own refresh.

## 10. Testing the contract

Both sides test against the same fixtures and never against each other's running process:

- **Reads.** Sample responses for each endpoint, including an unreachable server, a version mismatch, an empty list and an item of kind `secret`.
- **Link.** A table of links with the expected form state: a normal link, an unknown project, over-long text, text containing markup or instructions, an unknown source, a `ref` that does not exist or belongs to another repository, a malformed `ref`, extra parameters that must be ignored, and a check that a `GET` creates nothing.
- **Status.** Sample responses for each read: no missions, a three-level tree, a stalled mission, a failed one, one ready to review, an approval that came up through a lead, a missing or wrong token, a contract mismatch, and Conductor not running. A check that no response contains a command, a goal or text an agent wrote, and that no status address accepts anything but `GET`. The MCP tools are tested against the same samples.
- **Marking.** A manifest schema, sample manifests for a three-level tree, and hook payloads paired with the environment a Conductor session would have.

## Appendix: the same contract from repo-pulse's side

This repository cannot write into repo-pulse, so its half is stated here for the operator to carry over.

1. **Serve** `meta`, `repos`, `needs` and one need by id, read-only, on `127.0.0.1`.
2. **Offer "Send a team"** on an item or a repository. Build the link in section 3 with a short task and the item id. Do not offer it for items of kind `secret`.
3. **In the hook**, copy `CONDUCTOR_CONTRACT`, `CONDUCTOR_MISSION_ID`, `CONDUCTOR_AGENT_ID`, `CONDUCTOR_PARENT_ID`, `CONDUCTOR_DEPTH`, `CONDUCTOR_AGENT_NAME` and `CONDUCTOR_PROJECT` from the environment onto the event when they are present.
4. **Poll** Conductor's status API with the read token, no faster than section 5 allows. Show missions, trees, budgets and the attention list in the one monitoring view, each with its age and its link into Conductor.
5. **In the Agents view**, group sessions that share a mission id into one swarm. Take the tree from the status API, or from the manifest when Conductor is not running. Fall back to the path for sessions with no environment markers.
6. **Show** the states in section 4.5, take "Your turn" from the attention list, and send the operator to Conductor to act.
7. **Never write** to anything under `CONDUCTOR_HOME`, and never send Conductor anything but a `GET`.
