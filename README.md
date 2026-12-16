# Coppicer

A local command center for teams of Claude Code agents. You send a team into one of your own repositories. Each agent works in a git worktree of its own, and you stay the only one who can approve a risky action, merge the result or push.

**Status: early.** Two parts exist, and they aren't connected yet:

- **Workflows you can watch** ([`packages/runs`](packages/runs)) work. `pnpm start` opens a control room on your own computer, and on Windows `pnpm app` gives it an icon and a window of its own. It runs teams of agents, shows what they pass to each other, and lets you pause, answer and correct them. Three workflows come with it, two of them without AI.
- **Coding missions** ([`packages/command-center`](packages/command-center)) can't be used yet. What exists is the safety layer and the mission runner, tested against a scripted mock agent that uses no model. No real agent has run under Coppicer.

## What works today

### Workflows

- **Teams.** Agents work side by side, each gets the results it needs, and a checker can send work back to the one who made it. One workflow's result can start the next.
- **A live map** of the work and of the chain of command, with the data each agent got and passed on. You can go back to any moment of a run.
- **Steps are programs or Claude Code sessions.** Any program that reads and prints lines of JSON can be a step, as described in [its README](packages/runs/README.md).
- **Trouble.** A step that fails is tried again. One that goes silent or takes too long is ended. After the last try its lead decides, and what the lead can't solve comes to you.
- **Corrections.** You say what should be different, for this run, one agent, one team or all of them. You can take every correction back.
- **A daily start,** which is made up for if the computer was off, and an alarm when a result is late.
- **Closing is safe.** Runs continue at the next start. A step that may only happen once is never repeated by itself.

### Coding missions

There are about 300 tests that run real git in throwaway folders (two of them only on Windows).

- **Names and worktrees.** It checks agent names, branches and folders. It gives each agent a worktree of its own under `~/.coppicer/worktrees/`, on a branch named `coppicer/<mission>/<agent>` (the lead's is `coppicer/<mission>/team`). It lists a mission's worktrees, and archives a worktree with a snapshot of any unsaved work.
- **Tool rules.** Every tool call an agent makes is decided before it runs:
  - Files must stay inside the agent's worktree.
  - Nothing may contact a git remote.
  - Secrets, and the files that decide how the repository behaves, are out of reach.
  - Shell commands go through a parser and a strict allowlist: whatever it cannot read safely is refused.
  - `git add` is checked against what it would stage.
  - Whatever would need the operator's approval is refused for now, because approvals do not exist yet.
- **A scrubbed environment.** Agents' commands, and the project's own check, run with an environment built from an allowlist, in which git can reach no remote.
- **Worktree preparation.** Before an agent starts, Coppicer copies the ignored files the project lists into its worktree (plain files only, never through a link, at most 5 MB each). It also runs the setup command and gives the agent a port of its own.
- **Missions with the mock engine.** One lead agent can run a whole mission. The runner meters every response and ends the agent at its turn, token, spend or time cap. It checks the agent's report before accepting it.
- **The check.** When the lead reports done, Coppicer clears the worktree's ignored files and prepares it again. Then it runs the project's check, and accepts "done" only if the check passes. If the lead changed what defines the check (the manifest, a lockfile, the script it names), the check is held for the operator instead.
- **The ending.** A mission ends complete, complete with gaps, or not completed. Coppicer writes the account itself.

## What does not work yet

- Real Claude Code sessions in coding missions. Only the scripted mock engine exists.
- Teams in coding missions. Only a lead runs; workers spawning workers is designed but not built.
- Approvals, the kill switch, storing missions and traces, and queue runs.
- Coding missions on the page, the status API and the link from repo-pulse. They are designed in [INTEGRATION.md](docs/command-center/INTEGRATION.md) and not built.
- A stronger sandbox than the tool rules. On native Windows nothing contains a shell command once it is allowed to run.

Before the first real mission on a real repository, the whole safety layer gets one full adversarial review. That review is a milestone in the build plan ([ARCHITECTURE.md](docs/command-center/ARCHITECTURE.md) section 10).

## Safety model for coding missions, in short

The full model, including what it cannot promise, is in [SAFETY.md](docs/command-center/SAFETY.md).

- **Enforced in code, not asked of the model.** Every limit is checked where agents are created or where their tool calls pass.
- **A worktree is not a sandbox,** and text rules on shell commands are not a boundary. So the shell is treated as the dangerous tool it is: few commands run without asking, and the rules refuse what they cannot read.
- **Agents never touch a remote.** The result is a local branch with evidence. You push.
- **Caps on depth, agent count, spend, tokens, time and turns.** The ones already built stop an agent at its cap; the rest are designed.
- **Only you approve.** Agents below the lead ask their parent, and only a lead asks you. An unanswered approval is a denial. This part is designed, not built.
- **No coding mission starts by itself.** A link can prefill a form, never start one. Workflows that you add yourself may have a daily start.

## Running the tests

You need Node 22.13 or later, pnpm and git.

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The tests need no API key and no network. They make real git repositories in your temporary folder, keep your own git configuration out of them, and delete them afterwards.

## The documents

The design lives in [`docs/command-center`](docs/command-center):

- [CONCEPT.md](docs/command-center/CONCEPT.md): what it is like to use.
- [ARCHITECTURE.md](docs/command-center/ARCHITECTURE.md): how agents run, are isolated and spawn, and the build plan.
- [SAFETY.md](docs/command-center/SAFETY.md): the limits.
- [INTEGRATION.md](docs/command-center/INTEGRATION.md): the contract with repo-pulse.
- [RESEARCH.md](docs/command-center/RESEARCH.md) and [COMPETITORS.md](docs/command-center/COMPETITORS.md): the evidence and the other tools in this space.

The design was written while the project lived inside a larger private app, under the name Conductor. That app is not part of this repository.

## Licence

[MIT](LICENSE)
