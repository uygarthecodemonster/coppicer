# Integration contract with repo-pulse

**Contract version 1. Status: proposed.**

repo-pulse watches; Conductor acts. This document is the whole agreement between them. It is deliberately small.

What was checked: on 2026-12-12 the repo-pulse repository (`../repo-pulse`, read only) was at commit `bd1784c`, with uncommitted changes to its mockup data, so its own design phase is still moving. It contains design research, a design direction and static mockups with synthetic data, and no server, API or hooks yet. So nothing here describes existing behaviour. Field names on the repo-pulse side follow its mockup data where that exists (`needs`, `repos`, `agents`) and are otherwise proposals for repo-pulse to accept or rename. Section 8 lists what must be settled when repo-pulse defines its API.

## 1. Principles

1. **Three flows, each one-way.**
   - Conductor **reads** the state of repositories from repo-pulse.
   - repo-pulse **opens** Conductor with a prefilled form, through a link.
   - repo-pulse **observes** Conductor's agent sessions, through Claude Code hooks and the markers Conductor leaves.
2. **Neither writes to the other.** No shared database, no calls that change state. Conductor never modifies the repo-pulse repository or its data.
3. **Neither needs the other.** Each works alone; the integration degrades to "not connected" and says so.
4. **Local only.** Both listen on `127.0.0.1`. Nothing in this contract crosses the machine boundary.
5. **Text from the other side is data.** Titles and reasons that repo-pulse relays often come from other people (pull request titles, issue text). Conductor shows them to the operator and never turns them into a prompt without confirmation.
6. **No content crosses to repo-pulse.** repo-pulse shows session metadata, never content. Conductor's markers carry ids, names, states and times, and no prompts, goals or output.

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
  end
  RPAPI -- "(1) read: repos, needs" --> CMap
  RPUI -- "(2) Send a team (link)" --> CForm
  CRun -- "(3) hook events + env markers" --> RPHooks --> RPAgents
  CMan -- "(3) tree structure (file, read-only)" --> RPAgents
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

- It is the authority for **tree structure**: `sessionId` joins a hook event to an agent, and `parent` gives the edge.
- It lives outside every worktree, so it never shows up in a repository's status, and agents' file tools are denied it. An agent's shell is not contained ([SAFETY.md](SAFETY.md)), so repo-pulse should treat the manifest as something to display and never as a reason to act.
- It is written atomically (write a temporary file, then rename), so a reader never sees half a file.
- It carries no goal text, no prompts and no output. `mission.name` is the short name the operator gave the team.
- repo-pulse reads it and never writes it.
- It also carries each agent's `state`, so repo-pulse can show a correct tree even where hooks are unavailable.

### 4.4 How the three fit together

| Question repo-pulse has | Answered by |
|---|---|
| Is this session Conductor's? | Any of the three |
| Which mission and agent is it? | Environment variables, or the path |
| Who is its parent; what does the tree look like? | The manifest |
| What is it doing right now? | repo-pulse's own hooks; the manifest's `state` as a fallback |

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

For anything in "Your turn", repo-pulse links to Conductor: `http://127.0.0.1:<port>/missions/<mission-id>/agents/<agent-id>`. It does not act on the agent itself.

### 4.6 What Conductor does and does not do about hooks

- Conductor starts sessions so that the operator's own Claude Code hooks fire, which is how repo-pulse sees them.
- Loading the operator's settings so that hooks fire must not bring in the operator's allow rules, environment variables or MCP servers. Conductor denies every MCP tool but its own and decides every tool call in its own hook ([SAFETY.md](SAFETY.md) limit 6).
- Conductor does not install, edit or remove hooks. repo-pulse owns its hooks.
- Conductor disables Claude Code's built-in subagents in its sessions. Every node of a Conductor tree is its own session, so repo-pulse will not see nested `agent_id` values inside them.

## 5. Versioning

- The contract version is one integer. It appears in `meta.contract`, in `CONDUCTOR_CONTRACT`, in the manifest's `contract`, and optionally as `v` in the link.
- **Adding** a field, a state or a parameter does not change the version. Both sides ignore what they do not recognise.
- **Removing or renaming** anything, or changing a meaning, increases it.
- On a mismatch, the affected flow switches off and says why in plain words ("repo-pulse speaks contract 2; this Conductor speaks 1"). Neither side guesses.

## 6. Who promises what

| Conductor promises | repo-pulse promises |
|---|---|
| To send only `GET` requests to repo-pulse | To serve the reads in section 2 on the loopback address |
| To start nothing from a link without the operator's confirmation | To build links exactly as in section 3, and to add no parameters that imply action |
| To mark every session it starts, in all three ways | To key on `CONDUCTOR_MISSION_ID` and `CONDUCTOR_CONTRACT`, not on the prefix |
| To keep the manifest current and free of content | To read the manifest and never write it; to show metadata only |
| To show repo-pulse's freshness, and its absence | To send operators to Conductor for any action on an agent |
| To treat every string from repo-pulse as untrusted text | To never modify Conductor's files, database or settings |

## 7. Not in the contract

- repo-pulse starting, stopping, approving or steering agents.
- Conductor writing anything into repo-pulse.
- A shared database, shared tokens or any authentication between the two. Both are loopback-only and run as the operator; Conductor's own operator session ([SAFETY.md](SAFETY.md) limit 10) is not shared with repo-pulse, which only ever opens a form.
- Agents reading repo-pulse through MCP.
- Anything on another machine.

## 8. To settle when repo-pulse defines its API

1. The API's port and base path, and whether the field names in section 2 stand.
2. Whether `repos` reports the local path. Conductor needs it to match projects.
3. A stable address for one item, for the link back.
4. Which hook events repo-pulse relies on, so Conductor can test that they fire for its sessions.
5. The environment-variable prefix, once the name question in [COMPETITORS.md](COMPETITORS.md) is decided.
6. Whether repo-pulse wants the manifest, an API on Conductor's side, or both. The file works when Conductor is not running; an API is easier to version.

## 9. Testing the contract

Both sides test against the same fixtures and never against each other's running process:

- **Reads.** Sample responses for each endpoint, including an unreachable server, a version mismatch, an empty list and an item of kind `secret`.
- **Link.** A table of links with the expected form state: a normal link, an unknown project, over-long text, text containing markup or instructions, an unknown source, a `ref` that does not exist or belongs to another repository, a malformed `ref`, extra parameters that must be ignored, and a check that a `GET` creates nothing.
- **Marking.** A manifest schema, sample manifests for a three-level tree, and hook payloads paired with the environment a Conductor session would have.

## Appendix: the same contract from repo-pulse's side

This repository cannot write into repo-pulse, so its half is stated here for the operator to carry over.

1. **Serve** `meta`, `repos`, `needs` and one need by id, read-only, on `127.0.0.1`.
2. **Offer "Send a team"** on an item or a repository. Build the link in section 3 with a short task and the item id. Do not offer it for items of kind `secret`.
3. **In the hook**, copy `CONDUCTOR_CONTRACT`, `CONDUCTOR_MISSION_ID`, `CONDUCTOR_AGENT_ID`, `CONDUCTOR_PARENT_ID`, `CONDUCTOR_DEPTH`, `CONDUCTOR_AGENT_NAME` and `CONDUCTOR_PROJECT` from the environment onto the event when they are present.
4. **In the Agents view**, group sessions that share a mission id into one swarm. Take the tree's edges from the manifest. Fall back to the path for sessions with no environment markers.
5. **Show** the states in section 4.5, and send the operator to Conductor to act.
6. **Never write** to anything under `CONDUCTOR_HOME`.
