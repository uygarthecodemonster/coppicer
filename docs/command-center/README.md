# Command center: phase 0

Research and design for turning Conductor into a command center for real coding agents across the operator's projects. Nothing here is built, and no application code was changed.

## The documents

| Document | What it answers |
|---|---|
| [RESEARCH.md](RESEARCH.md) | What exists, what works and what fails: six topics, every claim with a link |
| [COMPETITORS.md](COMPETITORS.md) | How nine tools compare, what to do differently, the positioning, the name clash |
| [CONCEPT.md](CONCEPT.md) | The game: metaphor, verbs and keys, the loop, four zoom levels, the state table |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How agents run, spawn, stay inside budgets and merge; what is reused; the migration path |
| [SAFETY.md](SAFETY.md) | Twelve limits, each with its default, its reason, its mechanism and its weakness |
| [INTEGRATION.md](INTEGRATION.md) | The contract with repo-pulse: what each reads from the other, one link, three markers |
| [mockups/](mockups/README.md) | Three visual directions as static pages, with [screenshots](mockups/screenshots/) |
| [mockups/REVIEW.md](mockups/REVIEW.md) | The directions scored against the research, and the recommendation |

## Where it stands

- **Recommended direction:** B, the flight strips, as the frame, with C's tree as a second lens on the team view and A's command card. Reasons and risks are in [mockups/REVIEW.md](mockups/REVIEW.md).
- **Positioning:** Conductor is a self-hosted command center where one developer sends teams of Claude Code agents into their own repositories, watches the work grow as a tree, and remains the only one who can authorise a risky action, merge the result or push.
- **Name:** "Conductor" is the name of the closest competitor. Five alternatives were checked on npm and GitHub; Fieldmarshal is recommended ([COMPETITORS.md](COMPETITORS.md)).

- **Build:** phase 1 has started. The first piece is the package `packages/command-center`: the rules for agent names, branches and folders, and the worktree manager that gives each agent a worktree of its own, lists a mission's worktrees and archives one with a snapshot of unsaved work ([ARCHITECTURE.md](ARCHITECTURE.md) section 3). On top of that, one agent can run a whole mission with the scripted mock engine: the runner meters every response and ends the agent at its turn, token, spend or time cap, checks the report before accepting it, and the mission ends complete, complete with gaps or not completed with an account Conductor writes itself ([ARCHITECTURE.md](ARCHITECTURE.md) sections 5 and 6). Every tool call is now decided by the safety rules: files stay in the agent's worktree, nothing contacts a remote, secrets and the files that decide how the repository behaves are out of reach, and what would need approval is refused until approvals exist ([ARCHITECTURE.md](ARCHITECTURE.md) section 3). A project's settings are checked before use, each problem with what to change. Agents' commands, and the project's own check, run with an environment built from an allowlist, in which git can reach no remote. When the lead reports done, Conductor runs the project's check in the lead's worktree and accepts done only if it passes; if the lead changed what defines the check (the manifest, a lockfile, the script it names), the check is held for the operator instead ([ARCHITECTURE.md](ARCHITECTURE.md) section 6). Before the lead starts, Conductor prepares its worktree: it copies the ignored files the project lists, runs the setup command and gives the lead a port; before the check, it clears every ignored file and prepares the worktree again, so the check runs on what the branch holds ([ARCHITECTURE.md](ARCHITECTURE.md) section 3). Still to come in phase 1: the engine for real Claude Code sessions on the plan sign-in, storing projects, missions and the trace in the database, approvals, and the kill switch. Before the first real mission on a real repository, the whole safety layer gets one full adversarial review ([ARCHITECTURE.md](ARCHITECTURE.md) section 10). No real agent has run.

## Decisions needed before phase 1

The five that change the most:

1. **The name.** Keep "Conductor" or rename. It sets the package scope and the environment-variable prefix in the repo-pulse contract, so it should be settled before repo-pulse builds its side.
2. **How agents sign in: decided, with one thing to confirm.** Agents run on the operator's Claude plan and never on API credits, and Conductor never switches source by itself ([SAFETY.md](SAFETY.md) limit 12). Workers can later run on the ChatGPT plan through the Codex CLI. Still for the operator to confirm: that each provider's terms allow one person to automate their own plan on their own machine. The documentation addresses products offered to others and is silent on this case ([ARCHITECTURE.md](ARCHITECTURE.md) section 2).
3. **Isolation on this Windows laptop.** Native Windows has no command sandbox, so an allowed shell command runs with the operator's full account rights and several limits are rules, not walls. The alternative is to require WSL2 or a container from the first agent, at the cost of setup ([SAFETY.md](SAFETY.md), "What cannot be promised").
4. **How work lands, and the default caps.** As designed, the result is a local branch with an evidence packet, and the operator merges and pushes by hand. The defaults are $10 a mission, $25 a day, 12 agents, depth 3. Both are choices about how much the operator wants to do personally.
5. **The interface.** Whether to accept the recommended direction, which lens the team view opens on (outline or tree), and whether to try a clickable version with demo data before any agent is wired up.

Smaller points to settle are listed where they arise: ten experiments in [ARCHITECTURE.md](ARCHITECTURE.md) section 9, and seven contract questions in [INTEGRATION.md](INTEGRATION.md) section 9.

## What was and was not checked

- The documents were reviewed once by an independent reader, who was given the files and not the author's conclusions. Its findings were fixed in commits that begin with `fix(`.
- The mockups were scored by reading screenshots. No one has used them, and nothing in them is wired.
- Names were checked on npm and GitHub only. Trademarks and domains were not.
- External links were read during the research. They were not re-checked afterwards.
- `pnpm build` and `pnpm test` were not run, because no application code changed.
