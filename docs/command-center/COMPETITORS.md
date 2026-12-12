# Competitors, positioning and name

Sources for every row are in [RESEARCH.md](RESEARCH.md) section 1. Facts are as read on 2026-12-12; this market changed names and owners several times in 2026, so re-check before relying on a row.

## Comparison

| Tool | Runs | Isolation | How progress is shown | Review and merge | Hierarchy | Licence | What users complain about |
|---|---|---|---|---|---|---|---|
| Conductor (conductor.build) | Local, Mac | Worktree and branch per workspace | Sidebar of workspaces; chat, terminal, diff; Checks tab | Diff comments back to the agent; pull request; per-turn checkpoints | Flat | Closed | Untracked files and dependencies missing in worktrees; closed source with analytics; cost and review load multiply |
| Claude Squad | Local, terminal | tmux session and worktree per agent | Session list with preview or diff pane | Commit and push, or pause and check out; no merge | Flat | AGPL-3.0 | No setup step for new worktrees; port clashes; Windows build fails |
| Crystal / Nimbalyst | Local, desktop | Worktree per session | Session list; kanban in Nimbalyst | Squash-rebase; merge button; per-file keep or revert | Flat; experimental teams in Nimbalyst | MIT | Crystal deprecated; weak commit messages; context bleeding |
| Vibe Kanban | Local | Worktree and branch per workspace | Kanban board; four-panel workspace | Inline comments; pull request | Flat | Apache-2.0 | Company shut down; many pull requests at once; file clashes; a wiped repository reported |
| Sculptor | Local, desktop | Worktree by default; containers experimental | Not described in the pages read | Changes tab; pull request with status inline | Flat | MIT | Resource use; research preview |
| Cursor cloud agents (source pages unverified, see [RESEARCH.md](RESEARCH.md) 5.2) | Cloud | VM and branch per agent | Sidebar, web, phone, chat | Pull request with artifacts | Tree, capped at one nested level | Proprietary | Status that shows lifecycle, not progress; a recursive run draining a quota |
| Copilot cloud agent | Cloud | Sandbox or Actions runner | Agents tab; live log; steering | Pull request; manual CI approval | Unverified | Proprietary | Stuck and lost sessions; opaque limits |
| Devin | Cloud | MicroVM per session | A link per session, children included | Pull requests; split work so it does not conflict | Coordinator and children; deeper nesting not stated | Proprietary | None recorded in this pass |
| OpenAI Codex | Cloud and local | Managed worktree or cloud workspace | Active and Done subagent lists | Handoff between a worktree and the local checkout | Subagents; depth not stated | Proprietary | Lost cloud sessions |

## What the table says

1. **No local tool has recursive agent trees.** Local tools run agents side by side; Nimbalyst has experimental teams. Trees exist only inside cloud products or a single session, capped or undocumented.
2. **Nobody shows a tree.** Where children exist they are links or lists. There is no view of a whole swarm's state and spend.
3. **Nobody merges sibling work.** The published advice is to split tasks so they cannot conflict.
4. **Almost every tool ends in a push or a pull request.** Only Crystal and Nimbalyst offer a direct local merge. That assumes the agent, or the tool on its behalf, can push.
5. **The same worktree problems recur**: missing env files and dependencies, port clashes.
6. **The loudest complaints are about attention, not capability**: too much to review, status that does not say what is happening, cost that surprises.

## What Conductor should do differently

1. **Make the tree the product.** Recursive teams on the operator's own machine, with state, spend and merging handled per subtree. This is the gap nobody fills.
2. **Design for the operator's attention before the agents' output.** One queue of what needs a decision, ranked by the action required. Everything else stays quiet. The research on supervising many agents says the operator, not the agents, is the bottleneck, so the interface should cap work in progress rather than celebrate fan-out.
3. **Treat budgets as hard resources.** Money, tokens, time, depth and agent count are caps enforced where agents are created, inherited down the tree, and always on screen. Among the tools compared, only Devin documents a compute cap for each child; the pages read describe no budget that is inherited down a tree.
4. **Never touch a remote.** Conductor's output is a local branch with an evidence packet. The operator pushes. This is stricter than every tool above and is the main safety claim.
5. **Work across all projects from one screen**, and start from what repo-pulse already knows: a failing check or a stale pull request becomes a prefilled goal.
6. **Keep a durable local record.** Missions, traces, approvals and results stay in SQLite on the operator's machine. Sessions lost to an update or a vendor shutdown are a recurring complaint elsewhere.
7. **Solve worktree setup up front**: a setup step, a port per agent and an explicit include list for ignored files, since these are known failures.
8. **Be honest about isolation.** Worktrees are not a sandbox, and on Windows Claude Code has no built-in one. Say so in the product, and offer a stronger mode instead of implying safety.

What Conductor should not try to match: cloud VMs, phone apps, team collaboration, hosting, support for many agent vendors. It is a tool for one operator and one agent runtime.

## Positioning

> Conductor is a self-hosted command center where one developer sends teams of Claude Code agents into their own repositories, watches the work grow as a tree, and remains the only one who can authorise a risky action, merge the result or push.

Shorter, for a README line: **Command teams of coding agents across your projects. They split the work; you keep the keys.**

## The name clash

### The risk

"Conductor" is already the name of the closest competitor and of several larger projects in the same space.

| Existing "Conductor" | What it is | Size or status |
|---|---|---|
| conductor.build | A Mac app that runs parallel coding agents in worktrees. The same category | Actively shipping; changelog at 0.105.0 on 2026-12-11 |
| conductor-oss/conductor | Workflow and agent orchestration engine | About 32,600 GitHub stars |
| Netflix/conductor | The original of the above | About 12,700 stars |
| gemini-cli-extensions/conductor | A plugin for AI coding agents, including Claude Code | About 3,900 stars |
| microsoft/conductor | A CLI for multi-agent workflows | About 530 stars |
| claude-conductor | A Claude Code framework | About 380 stars |
| `conductor` on npm | An unrelated utility library holds the name | Taken |

Star counts are from `gh search repos conductor --match name` on 2026-12-12.

Consequences:

- **Search.** Anyone looking for this project finds the Mac app first. Its documentation and issue threads will be mistaken for ours.
- **Environment variables.** conductor.build sets `CONDUCTOR_PORT` in its workspaces. The swarm markers proposed in [INTEGRATION.md](INTEGRATION.md) are also `CONDUCTOR_*`. A machine with both tools would have two unrelated meanings under one prefix, and repo-pulse could mistake one for the other.
- **Publishing.** The npm name is unavailable; publishing would need a scope.
- **Trademark.** Not assessed. A product in the same category with the same name is the case where it matters most. This needs a real check before anything is published under the name.

While the project stays private and local, the practical cost is confusion in search results and the environment-variable overlap. If it is ever published, the name has to change.

### Alternatives

Checked on 2026-12-12 with `npm view <name>` and `gh search repos <name> --match name`. Not checked: trademarks, domain names, other package registries.

| Name | Idea | npm | GitHub (name match) | Clash |
|---|---|---|---|---|
| **Fieldmarshal** | The one who commands in the field: the operator | Free | A few small unrelated repositories, the largest with 6 stars | Low |
| **Sortiedeck** | A sortie is a dispatched mission; the deck is where they are launched from | Free | None | None found |
| **Musterfield** | Where units are mustered before a task | Free | One unrelated repository | None found |
| **Castellan** | The keeper who runs the castle while others ride out | Free | openstack/castellan, a key manager, 33 stars | Low to moderate |

Recommendation: **Fieldmarshal**. It names the operator's role, which is the point of the product, it reads as one word, and the existing uses are small and unrelated. **Crewmarshal** is the fallback if the military register is unwanted.

Names that were considered and rejected because the same idea is already in use for agent tools:

| Name | Why not |
|---|---|
| Maniple | Martian-Engineering/maniple is an MCP server for orchestrating Claude Code sessions |
| MusterDeck | An existing agent "Crew" app with public release repositories |
| SwarmDeck | Several small agent orchestrators already use it |
| Crewyard | On npm as a coordination engine for AI coding agents |
| Crewdeck | On npm as a dashboard for Claude Code agents |
| Warroom | On npm as a multi-agent coding tool |
| Rallypoint | On npm as agent coordination protocols |
| Bosun | On npm as an autonomous engineering agent manager |
| Seneschal | On npm; also a small AI workflow orchestrator on GitHub |
| Vexillum | On npm, reserved for an agent-pipeline standard |
| Agent Crew | npm name taken; two AgentCrew projects with over 200 stars each |
| Warband | The title of a published strategy game |

### If the name changes

Renaming is cheap now and expensive later. The cost today is the `@conductor/*` package scope, the UI strings, the installer scripts and the environment-variable prefix in the repo-pulse contract. The contract is not built yet, so its prefix should be decided together with the name, before repo-pulse implements it. This is the first of the decisions listed in [README.md](README.md).
