# Command center research

This is the evidence base for the command-center direction. It was gathered on 2026-12-12, before any design, by six parallel research passes. Each pass read primary pages (documentation, repositories, advisories, engineering posts, talks) and reported with links.

How to read it:

- Every claim carries the link of the page it was read on. Links only: no screenshots or assets are copied here.
- **Unverified** marks a claim the pass could not confirm on a page it read. Do not build on those without checking.
- Setting, flag and option names are quoted exactly as documented on the linked page. They change between versions, so re-check them when building.
- Each section ends with what it means for Conductor. Those lines are our conclusions, not the sources'.

Sections:

1. Parallel coding-agent managers
2. Multi-agent orchestration frameworks
3. Game UI and game design
4. Node and graph interfaces
5. Human-in-the-loop safety
6. Anti-patterns

## 1. Parallel coding-agent managers

Nine tools that run several coding agents at once. Several were renamed or wound down during 2026, which is itself a finding:

- Crystal was deprecated in February 2026 and replaced by Nimbalyst ([Crystal README](https://raw.githubusercontent.com/stravu/crystal/main/README.md), [Nimbalyst](https://nimbalyst.com/crystal)).
- Vibe Kanban's company shut down on 2026-04-10; hosted services ended and the project is community-maintained ([shutdown post](https://vibekanban.com/blog/shutdown)).
- Sculptor switched its default from containers to worktrees and went open source ([workspaces doc](https://raw.githubusercontent.com/imbue-ai/sculptor/main/docs/help/workspaces.md)).
- Cursor's docs now redirect to "Grok Build" pages on another domain. One news article reports an acquisition and rename ([American Bazaar](https://americanbazaaronline.com/2026/12/01/spacex-rebrands-cursor-grok-build-ai-coding-493530/)); treat the corporate details as lightly sourced.
- GitHub's docs now call the coding agent "Copilot cloud agent"; Codex docs now live on learn.chatgpt.com.

### 1.1 Tool by tool

**Conductor (conductor.build)**, a local Mac app, closed source.

- Isolation: one git worktree and one new branch per workspace. A branch can be checked out in only one workspace. The docs state this is not a security boundary: agents run with the user's permissions. Each workspace gets a `CONDUCTOR_PORT` variable and an uncommitted `.context` folder ([workspaces and branches](https://www.conductor.build/docs/concepts/workspaces-and-branches)).
- Progress: a sidebar of workspaces, each with chat, terminal and diff; a Checks tab with git status, CI, deployments, comments and todos ([workflow](https://www.conductor.build/docs/concepts/workflow)).
- Review and merge: a diff viewer whose line comments go back to the agent ([diff viewer](https://www.conductor.build/docs/reference/diff-viewer)); one shortcut creates a pull request and Conductor follows its checks; automatic per-turn checkpoints live in a private git ref outside branch history ([checkpoints](https://www.conductor.build/docs/reference/checkpoints)).
- Complaints: worktrees do not carry untracked files, dependencies are reinstalled per workspace, submodules break ([HN](https://news.ycombinator.com/item?id=44594584)); early versions wanted read-write access to all GitHub repositories (same thread); closed source with analytics, and token cost and review load multiply with agent count ([madewithlove](https://madewithlove.com/blog/conductor-running-multiple-ai-coding-agents-in-parallel.md)).
- Hierarchy: flat. Agents can share a workspace as peers ([parallel agents](https://www.conductor.build/docs/concepts/parallel-agents)).
- Still shipping: changelog at 0.105.0 on 2026-12-11; multi-repository workspaces arrived 2026-11-25 ([changelog](https://www.conductor.build/changelog)).

**Claude Squad**, a local terminal app, AGPL-3.0.

- Isolation: one tmux session plus one worktree and branch per agent. Progress: a session list with a pane that toggles between live preview and diff. Review: keys commit and push, or commit and pause so the branch can be checked out; there is no merge step ([README](https://raw.githubusercontent.com/smtg-ai/claude-squad/main/README.md)).
- Complaints: new worktrees lack dependencies, env files and secrets, and sessions collide on fixed ports ([issue 260](https://github.com/smtg-ai/claude-squad/issues/260)); a Windows binary that fails on new session and no multi-repository support ([issues](https://github.com/smtg-ai/claude-squad/issues)).
- Hierarchy: flat.

**Crystal, now Nimbalyst**, local desktop apps, MIT.

- Isolation: a worktree per session in both ([Nimbalyst worktrees](https://nimbalyst.com/docs/developer-features/worktrees/)).
- Progress: Nimbalyst adds a session kanban board and a phone companion ([Nimbalyst](https://nimbalyst.com/crystal)).
- Review and merge: Crystal committed after every iteration, then offered squash-and-rebase onto main ([Crystal v0.3.4 README](https://raw.githubusercontent.com/stravu/crystal/v0.3.4/README.md)). Nimbalyst has per-file keep or revert, a merge button beside the session and rebase with auto-stash ([Nimbalyst worktrees](https://nimbalyst.com/docs/developer-features/worktrees/)).
- Complaints: poor auto-generated commit messages, no pull-request creation, context bleeding into the main workspace ([Crystal issues](https://github.com/stravu/crystal/issues)).
- Hierarchy: Nimbalyst has experimental "Agent Teams": one session spawns teammates, each with its own progress indicator, and the parent waits for all. Nesting is not described ([agent teams](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops/)).

**Vibe Kanban**, runs locally, Apache-2.0.

- Isolation: each workspace is a worktree on a new branch. Progress: a kanban board of issues; each workspace has sidebar, conversation, changes and details panels. Review: diffs with inline comments sent to the agent; nothing is pushed until a pull request is created ([workspaces doc](https://www.vibekanban.com/docs/workspaces.md), [README](https://raw.githubusercontent.com/BloopAI/vibe-kanban/main/README.md)).
- Complaints: analytics on by default, many pull requests to review at once, agents clashing on files, waiting on conflict resolution ([HN](https://news.ycombinator.com/item?id=44533004)); an open issue reports a repository wiped after deleting a workspace ([issues](https://github.com/BloopAI/vibe-kanban/issues)).
- Hierarchy: flat in the official docs.

**Sculptor (Imbue)**, local desktop app, MIT, labelled a research preview.

- Isolation: in 2025 every agent ran in its own container and Imbue argued against worktrees ([HN](https://news.ycombinator.com/item?id=45427697)); the current default is a worktree per workspace, with containers experimental ([workspaces doc](https://raw.githubusercontent.com/imbue-ai/sculptor/main/docs/help/workspaces.md)).
- Review: a Changes tab with the cumulative diff; "Create PR" pushes and then shows review and CI state inline ([changes](https://raw.githubusercontent.com/imbue-ai/sculptor/main/docs/help/changes.md), [pull requests](https://raw.githubusercontent.com/imbue-ai/sculptor/main/docs/help/pull_requests.md)).
- Complaints (2025): container runtime not detected, high idle CPU and memory ([HN](https://news.ycombinator.com/item?id=45427697)).
- Hierarchy: flat; agents are added to a workspace by hand ([agents doc](https://raw.githubusercontent.com/imbue-ai/sculptor/main/docs/help/agents.md)).

**Cursor cloud agents**, proprietary, cloud.

- Isolation: an isolated cloud VM per agent, on its own branch. Progress: a sidebar agent list, web and phone apps, chat integrations. Review: pull requests with screenshots, videos and logs attached ([cloud agent doc](https://docs.grok.com/build/agents-window/cloud-agent)).
- Complaints: a user reported 60 agents apparently frozen; staff explained the status field shows lifecycle, not run progress ([forum](https://forum.cursor.com/t/cloud-agents-freeze-mid-run-and-never-reach-a-terminal-state-60-consecutive-account-wide-since-18-aug/168957)). One prompt triggered about 50 recursive background calls and drained a monthly quota without warning (July 2025, may be outdated) ([forum](https://forum.cursor.com/t/pro-plan-burned-in-10-minutes-by-background-agent-calls-completely-unacceptable/118368)).
- Hierarchy: a tree with a depth cap. A subagent can launch children, but a subagent launched by another subagent cannot. Five subagents cost about five times the tokens ([subagents doc](https://docs.grok.com/build/agents-window/subagents)).

**GitHub Copilot cloud agent and Agent HQ**, proprietary, cloud.

- Isolation: a cloud sandbox or an Actions runner; one branch and one pull request per task; a default firewall ([overview](https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/agents/cloud-agent/about-cloud-agent)).
- Progress: an Agents tab per repository lists sessions; a session opens to a live log and can be steered mid-run ([agent management](https://docs.github.com/en/copilot/concepts/agents/coding-agent/agent-management)). Mission control was announced as one view across surfaces ([GitHub](https://blog.github.com/news-insights/company-news/welcome-home-agents/)).
- Review: an ordinary pull request; CI does not run on the agent's pushes until a human approves ([troubleshooting](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/troubleshoot-cloud-agent)).
- Complaints: stuck and lost sessions, unexplained rate limits ([community discussion](https://github.com/orgs/community/discussions/191420)).

**Devin (Cognition)**, proprietary, cloud.

- Isolation: a microVM per session with full-machine snapshots, so idle sessions shut down and resume when CI or review comments arrive ([Cognition](https://cognition.com/blog/what-we-learned-building-cloud-agents)).
- Hierarchy: a coordinator spawns managed children, each in its own VM. It can message, sleep or terminate them, cap each child's compute budget, and is woken when they finish. Children launch without approval by default. Whether children can spawn children is not stated ([advanced capabilities](https://docs.devin.ai/work-with-devin/advanced-capabilities.md)).
- Progress: every session, including each child, has its own link ([Cognition](https://cognition.com/blog/devin-can-now-manage-devins)).
- Review: pull requests. The docs advise splitting work into non-conflicting pieces; no mechanism for merging combined child output is described ([advanced capabilities](https://docs.devin.ai/work-with-devin/advanced-capabilities.md)).

**OpenAI Codex (cloud and desktop app)**, proprietary; the worktree mode is local.

- Isolation: local checkout, a managed worktree in detached HEAD, or a cloud workspace ([modes](https://learn.chatgpt.com/docs/environments/modes)).
- Worktree handling worth copying: it keeps the 15 most recent worktrees and snapshots one before deleting it; it copies ignored files only if they match a `.worktreeinclude` file; "Handoff" moves a chat and its code between the worktree and the local checkout ([worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees)).
- Progress: subagents appear in read-only Active and Done lists; approval requests from background threads carry the source thread's label ([subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)).
- Hierarchy: the main agent spawns subagents in parallel and waits for all. Subagents inherit the parent's sandbox policy, and an action needing new approval fails when no human can be asked. Nesting depth is not stated (same page).
- Complaints: cloud sessions vanishing after an update ([forum](https://community.openai.com/t/codex-cloud-sessions-disappeared/1417489)).

### 1.2 Patterns that recur

- **Worktree plus branch per task is the local default.** Six of the nine use it, and Sculptor moved to it from containers.
- **Cloud products use a VM per agent and deliver a pull request.**
- **The same worktree pain appears everywhere:** missing env files and dependencies, port clashes. The fixes are setup scripts, a per-workspace port variable and an include file for ignored files.
- **Line comments on a diff, sent back to the agent, are the standard review loop.**
- **A pull request is the merge unit almost everywhere.** Only Crystal and Nimbalyst offer a direct local merge.
- **Snapshots outside branch history are common:** Conductor checkpoints, Codex pre-delete snapshots, Devin machine snapshots.
- **Hierarchy, where it exists, is shallow and inside one session.**
- **Review load and token cost scale with agent count.** This is the most repeated complaint.

### 1.3 Gaps nobody fills

- **No local tool has recursive agent trees.** Trees exist only inside cloud products or a single session, capped or undocumented.
- **No tool shows a tree-level view of status and spend.** Children are separate links or lists; the "frozen agents" thread shows status is hard to read even when flat.
- **No tool documents merging sibling outputs.** The advice is to split work so that it does not conflict.
- **Local isolation is not a security boundary** in any of them; real sandboxing is a cloud feature.
- **Session durability is a live problem.** Lost sessions are reported for two cloud products, and one tool's hosted data ended with its company. That is an argument for local, exportable state.

### What this means for Conductor

- Use worktree plus branch per agent, as everyone does, and solve the known pain up front: a setup step per worktree, a port per agent, an explicit include list for ignored files.
- The open ground is the tree: recursive teams on the operator's own machine, with status, spend and merging handled at tree level.
- Merging sibling work is unsolved elsewhere, so it needs a deliberate design, not an afterthought (see [ARCHITECTURE.md](ARCHITECTURE.md)).
- The existing SQLite record is an advantage: nothing is lost when a session or a vendor disappears.

## 2. Multi-agent orchestration frameworks

How each framework expresses delegation, what budgets it has, how it stops, and what a parent gets back.

### 2.1 Claude Agent SDK

Both SDKs bundle a native Claude Code binary and run it as a subprocess; the SDK version tracks the CLI version ([overview](https://code.claude.com/docs/en/agent-sdk/overview)).

- **Delegation.** Subagents are defined with `agents` (fields include `description`, `prompt`, `tools`, `disallowedTools`, `model`, `mcpServers`, `maxTurns`, `permissionMode`) and invoked through the `Agent` tool. Nesting is supported and capped: `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` defaults to `3`; at the limit the `Agent` tool is withheld ([SDK subagents](https://code.claude.com/docs/en/agent-sdk/subagents), [subagents](https://code.claude.com/docs/en/sub-agents)).
- **Budgets.** Per `query()`: `maxTurns` and `maxBudgetUsd`. The spend cap includes subagent requests, is a client-side estimate checked after each response, and can overshoot. Per subagent there is only `maxTurns`; there is no per-subagent money cap. No wall-clock option was found ([agent loop](https://code.claude.com/docs/en/agent-sdk/agent-loop), [cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking)).
- **Reporting.** Every result carries `total_cost_usd`, `usage`, `num_turns`, `session_id`. `usage` excludes subagents; `total_cost_usd` and `modelUsage` include them ([cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking)).
- **Stopping.** Result subtypes `success`, `error_max_turns`, `error_max_budget_usd`, `error_during_execution`. Controls: `abortController`, `Query.interrupt()`, `stopTask(taskId)`, `close()` ([agent loop](https://code.claude.com/docs/en/agent-sdk/agent-loop)).
- **Approvals.** `canUseTool` can stay pending indefinitely and returns allow (optionally with `updatedInput`) or deny with a message. Calls approved earlier (bare-name `allowedTools` entries, `acceptEdits`, `bypassPermissions`) never reach it; a `PreToolUse` hook sees those too. A hook can return `permissionDecision` of `allow`, `deny`, `ask` or `defer`; `defer` ends the turn so the process can exit and resume later. SDK hook callbacks time out after 600 seconds, and a timed-out `PreToolUse` blocks the call ([SDK permissions](https://code.claude.com/docs/en/agent-sdk/permissions), [user input](https://code.claude.com/docs/en/agent-sdk/user-input), [SDK hooks](https://code.claude.com/docs/en/agent-sdk/hooks)).
- **What the parent gets.** Only the child's final message. The host application sees more: subagent messages stream with `parent_tool_use_id` ([SDK subagents](https://code.claude.com/docs/en/agent-sdk/subagents)).
- **Sessions.** `resume`, `continue`, `forkSession`, `sessionId`; stored under `~/.claude/projects/<encoded-cwd>/` ([sessions](https://code.claude.com/docs/en/agent-sdk/sessions)).
- **Environment.** `cwd` per query. In TypeScript, `env` replaces the subprocess environment. `settingSources` defaults to all sources; `[]` disables user, project and local settings ([TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript)).
- **Custom tools.** `tool(...)` and `createSdkMcpServer(...)` run in-process; names are `mcp__{server}__{tool}` ([custom tools](https://code.claude.com/docs/en/agent-sdk/custom-tools)). Whether a long-blocking handler hits a timeout is **unverified**.
- **Authentication.** `ANTHROPIC_API_KEY` or a cloud provider. The SDK overview says third-party developers may not offer claude.ai login for their products unless approved ([overview](https://code.claude.com/docs/en/agent-sdk/overview)). A support article says SDK and `claude -p` usage draw on plan limits when signed in with a plan ([support](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)). How this applies to a personal, self-hosted tool is the operator's call to read and decide.

### 2.2 Claude Code headless (`claude -p`)

The docs describe `claude -p` as the Agent SDK used through the CLI; it is the same engine ([headless](https://code.claude.com/docs/en/headless)).

- **Flags confirmed on the CLI reference:** `--output-format` (`text`, `json`, `stream-json`), `--resume`, `--continue`, `--session-id`, `--fork-session`, `--allowedTools`, `--disallowedTools`, `--permission-mode`, `--permission-prompt-tool`, `--mcp-config`, `--strict-mcp-config`, `--max-turns`, `--max-budget-usd`, `--append-system-prompt`, `--add-dir`, `--agents`, `--setting-sources`, `--settings`, `--bare`, `--forward-subagent-text`, `--worktree` ([CLI reference](https://code.claude.com/docs/en/cli-reference)).
- **Stopping.** SIGTERM leaves the turn unfinished; the docs say to send SIGINT or use the SDK's `interrupt()` to end a turn cleanly. Without an approval route, calls needing approval are denied ([headless](https://code.claude.com/docs/en/headless)).
- **`--worktree`.** Creates `<repo>/.claude/worktrees/<name>` on branch `worktree-<name>`, from the remote default branch or current `HEAD`; it cannot take a branch name. With `-p` there is no cleanup ([worktrees](https://code.claude.com/docs/en/worktrees)).
- **Agent teams.** Experimental. Documented limits include no nested teams and one team per session, and Claude does not spawn teammates in non-interactive mode, including SDK sessions ([agent teams](https://code.claude.com/docs/en/agent-teams)). That rules them out for an orchestrator.
- **Hooks, which matter for repo-pulse.** Common input fields are `session_id`, `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`, plus `agent_id` and `agent_type` inside a subagent. `SessionStart` carries `source` and `model`; `SessionEnd` carries `reason`. **No parent-session or parent-agent field is documented.** `--bare` skips hooks ([hooks](https://code.claude.com/docs/en/hooks)).

### 2.3 Other frameworks

| Framework | Recursion | Budgets | Stop conditions | Parent gets back | Sources |
|---|---|---|---|---|---|
| OpenAI Agents SDK | Handoffs or agents-as-tools; composable, no documented depth cap | `max_turns` (default 10) per run; no token or money budget | `MaxTurnsExceeded`, guardrail tripwires, `needs_approval` with serialisable run state | Final output (tool) or nothing (handoff) | [handoffs](https://openai.github.io/openai-agents-python/handoffs/), [running agents](https://openai.github.io/openai-agents-python/running_agents/), [human in the loop](https://openai.github.io/openai-agents-python/human_in_the_loop/) |
| LangGraph | Nested subgraphs; no depth cap | `recursion_limit` counts super-steps per run; no money budget | `GraphRecursionError`, `interrupt()` with a checkpointer | Mapped state keys, or the last message | [graph API](https://docs.langchain.com/oss/python/langgraph/graph-api), [subgraphs](https://docs.langchain.com/oss/python/langgraph/use-subgraphs), [interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts) |
| CrewAI | `Process.hierarchical` with one manager level documented | `max_iter` (20), `max_rpm`, `max_execution_time` per agent; no money cap | Best answer at `max_iter`; task `human_input`; guardrails | `TaskOutput` | [hierarchical process](https://docs.crewai.com/en/learn/hierarchical-process), [agents](https://docs.crewai.com/en/concepts/agents) |
| AutoGen / Microsoft Agent Framework | Nested teams or `WorkflowExecutor`; no cap | Message, token and time terminations; Magentic `max_round_count`, `max_stall_count` | Composable termination conditions; `CancellationToken`; plan review | Transcript or a synthesised answer | [termination](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html), [Magentic](https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/magentic) |
| n8n | Static multi-layer agent tools on the canvas, not runtime recursion | Max Iterations (10) per agent; execution timeout | Timeout; human review of tool calls | Tool output data | [AI Agent Tool](https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolaiagent/), [human-in-the-loop tools](https://docs.n8n.io/advanced-ai/human-in-the-loop-tools/) |

Notes:

- The AutoGen repository is archived and points new users to Microsoft Agent Framework ([repo](https://github.com/microsoft/autogen)). The `langgraph-supervisor` library was archived in September 2026 and its README recommends building the supervisor pattern with tools ([README](https://github.com/langchain-ai/langgraph-supervisor-py)).
- CrewAI lists agents delegating back and forth indefinitely as a known failure, fixed by turning delegation off for specialists ([collaboration](https://docs.crewai.com/en/concepts/collaboration)).
- LangGraph Studio shows the graph, thread history with per-node state, and pause, continue, edit-state and fork controls ([Studio](https://docs.langchain.com/langsmith/use-studio)).
- AutoGen's stall counter (`max_stall_count`) is the nearest prior art for a no-progress detector.

**Only Claude Code has a money cap and an explicit depth cap.** Every other framework bounds work by turns, steps, messages, tokens or time.

### What this means for Conductor

- Same engine either way, so SDK versus `claude -p` is a choice of control surface. The SDK gives an in-process spawn tool, a pending approval callback and a clean interrupt; see [ARCHITECTURE.md](ARCHITECTURE.md).
- Build the tree ourselves. Built-in nested subagents cannot take a branch per child, have no per-child money cap and no total count cap, and agent teams do not run headless. Turn the built-in `Agent` tool off so there is one tree, not two.
- Budgets are ours to enforce: `maxBudgetUsd` is per query, estimated and can overshoot.
- Hooks carry no parent id, so swarm grouping in repo-pulse needs Conductor to supply the tree itself (see [INTEGRATION.md](INTEGRATION.md)).
- A parent sees only a child's final message. The report a child writes is therefore the interface; it needs a fixed shape.

## 5. Human-in-the-loop safety

Three findings shape everything in [SAFETY.md](SAFETY.md):

- **Claude Code's Bash sandbox does not run on native Windows.** It needs WSL2, a container or a VM ([sandboxing](https://code.claude.com/docs/en/sandboxing), [sandbox environments](https://code.claude.com/docs/en/sandbox-environments)). On the operator's laptop, permission rules and hooks are the only built-in layer unless we add one.
- **Bash permission rules are documented as not being a security boundary.** A rule matches command text only; the docs list `git -C . push` and `git -c … push` as forms a `Bash(git push *)` rule does not stop ([permissions](https://code.claude.com/docs/en/permissions)).
- **Auto mode allows pushing by default**, including to the default branch, so it cannot enforce "no push" ([permission modes](https://code.claude.com/docs/en/permission-modes)).

### 5.1 Anthropic's guidance and Claude Code controls

- **Building effective agents** recommends stopping conditions such as a maximum iteration count, sandboxed testing, guardrails and human checkpoints, and warns that autonomy raises cost and compounds errors ([Anthropic](https://www.anthropic.com/engineering/building-effective-agents)).
- **Permission modes.** `default` (alias `manual`), `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`. Deny rules block in every mode, including `bypassPermissions`. `dontAsk` turns every prompt into a denial and is described as suited to locked-down scripts ([permission modes](https://code.claude.com/docs/en/permission-modes)).
- **Mode locks.** `permissions.defaultMode`, `permissions.disableBypassPermissionsMode: "disable"`, `permissions.disableAutoMode: "disable"`, and `allowManagedPermissionRulesOnly` in managed settings ([permissions](https://code.claude.com/docs/en/permissions)).
- **Rule syntax.** `Bash(git push *)`, `Read(./.env)`, `Read(./secrets/**)`, `Edit(path)`, `WebFetch(domain:host)`, `Agent(Name)`. `Write(path)` rules match nothing; use `Edit(path)`. On Windows, paths are normalised to POSIX form such as `//c/**/.env` ([permissions](https://code.claude.com/docs/en/permissions)).
- **What rules do not cover.** `Read` and `Edit` deny rules do not cover a subprocess (a Python or Node script) that opens files itself ([permissions](https://code.claude.com/docs/en/permissions)).
- **Confinement keys.** `permissions.blockReadsOutsideWorkingDirectories` and `permissions.blockWritesOutsideWorkingDirectories` hold in every mode, but the write key does not limit shell commands, MCP tools or hook programs ([permissions](https://code.claude.com/docs/en/permissions)).
- **Protected paths.** `.git`, `.claude`, `.vscode`, `.husky`, `.mcp.json`, `.gitconfig` and similar; allow rules do not pre-approve writes to them ([permission modes](https://code.claude.com/docs/en/permission-modes)).
- **Auto mode.** A classifier reviews actions. Blocked by default: `curl | bash`, force push, `git reset --hard`, production deploys, destroying pre-existing files. Allowed by default: reading `.env`, and pushing to any branch of the working repository. It pauses after 3 consecutive or 20 total blocks. The docs say it does not guarantee safety ([permission modes](https://code.claude.com/docs/en/permission-modes)).
- **Auto mode, measured.** Users accept 93% of manual prompts; the classifier missed 17% of real overeager actions. Anthropic's own incident log includes deleted remote branches and an uploaded GitHub token ([Anthropic](https://www.anthropic.com/engineering/claude-code-auto-mode)).
- **Sandboxing.** Supported on macOS (Seatbelt), Linux and WSL2 (bubblewrap). It covers Bash, PowerShell and Monitor commands; Read, Edit, Write, hooks and local MCP servers run outside it. The docs state it is not a security boundary, because Claude can rerun a command unsandboxed ([sandboxing](https://code.claude.com/docs/en/sandboxing)).
- **Sandbox settings.** `sandbox.enabled`, `sandbox.autoAllowBashIfSandboxed`, `allowUnsandboxedCommands`, `sandbox.excludedCommands`, `sandbox.filesystem.allowWrite`, `denyWrite`, `allowRead`, `sandbox.credentials.preset`, `sandbox.credentials.files`. The network proxy checks hostnames only ([sandbox reference](https://code.claude.com/docs/en/sandbox-reference)).
- **Sandbox and worktrees.** A sandboxed command can write to `.git`; in a linked worktree the docs advise blocking the main repository's `.git` folder ([sandbox reference](https://code.claude.com/docs/en/sandbox-reference)).
- **Hooks as policy.** A `PreToolUse` hook denies with exit code 2 or `hookSpecificOutput.permissionDecision: "deny"` plus `permissionDecisionReason`. Hooks fail open on crash or timeout unless `onFailure: "block"` is set. They run inside subagents, with `agent_id` and `agent_type` in the input. Managed locks: `allowManagedHooksOnly`, `disableAllHooks` ([hooks](https://code.claude.com/docs/en/hooks)).
- **Agent SDK evaluation order.** Hooks, deny rules, ask rules, permission mode, allow rules, then `canUseTool`. A hook deny applies even in `bypassPermissions`. Auto-approved calls never reach `canUseTool`. `allowedTools` does not constrain `bypassPermissions`. Subagents inherit `bypassPermissions` from the parent ([SDK permissions](https://code.claude.com/docs/en/agent-sdk/permissions)).
- **Why Anthropic built the sandbox.** Approval fatigue is the stated motive; sandboxing cut prompts by 84% internally. Filesystem and network isolation are both required. The cloud git proxy keeps credentials outside the sandbox and restricts pushes to the configured branch ([Anthropic](https://www.anthropic.com/engineering/claude-code-sandboxing)).
- **The working-directory boundary is a prompt, not a wall.** An approved Bash command can still write anywhere the user account can. `-p` sessions show no trust dialog ([security](https://code.claude.com/docs/en/security)).

### 5.2 Permission models elsewhere

- **OpenAI Codex.** Sandbox modes `read-only`, `workspace-write`, `danger-full-access`; approval policies `on-request`, `never`, `granular`. Network is off by default. `.git`, `.codex` and `.aws` stay read-only inside writable roots. Windows has a native sandbox ([Codex approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security)).
- **Codex subagents** inherit the parent's sandbox and approval settings; a custom agent file cannot replace them. Concurrency key: `agents.max_concurrent_threads_per_session` ([Codex subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents.md)). Defaults of depth 1 and 6 threads appeared only in search snippets: **unverified**.
- **GitHub Copilot cloud agent.** Pushes to a single `copilot/` branch and cannot run `git push` itself. It cannot approve or merge its own pull request, and the requester cannot approve it. Workflows need a manual approval before they run. Internet access is firewalled ([GitHub](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)). Sessions have a 59-minute hard cap ([GitHub](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)).
- **Cursor.** The terminal docs URL redirected to pages on another domain during this pass, so the product relationship could not be confirmed: **unverified**. What those pages describe: run modes Auto-review, Allowlist and Run Everything; a sandbox on macOS and Linux but not Windows; network blocked by default; `.git/config` and `.git/hooks` protected ([run modes](https://docs.grok.com/build/agents-window/agent/security/run-modes)).
- **Devin.** Security Profiles restrict network, MCP servers, git access (read-only or full) and the GitHub CLI token, and are admin-managed ([Devin](https://docs.devin.ai/product-guides/security-profiles.md)).

### 5.3 Approval gates and approval fatigue

- **LangGraph.** `interrupt()` pauses a node, a checkpointer persists state, `Command(resume=...)` resumes. The node restarts from its beginning, so side effects before the interrupt must be idempotent ([LangGraph](https://docs.langchain.com/oss/python/langgraph/interrupts)).
- **OpenAI Agents SDK.** `needs_approval` on tools, `result.interruptions`, `state.approve()` and `state.reject()`. Malformed arguments fail closed ([human in the loop](https://openai.github.io/openai-agents-python/human_in_the_loop/)).
- **People rubber-stamp.**
  - 93% of Claude Code prompts are approved ([Anthropic](https://www.anthropic.com/engineering/claude-code-auto-mode)).
  - In a browser game with over 40,000 runs, players approved about one in three malicious requests ([The Register, Aug 2026](https://tollbit.theregister.com/a/5284236)).
  - In a survey of 203 developers, 61% of careful code reviewers still approved some action types without close review; over half wanted agents that are bounded, observable or reversible ([arXiv 2611.10058](https://arxiv.org/abs/2611.10058)).
- **Stage instead of asking.** An analysis of 290 public reports of agent filesystem misuse proposes staging mutations until the user commits them ([arXiv 2604.13536](https://arxiv.org/abs/2604.13536)).

### 5.4 Spend limits and kill switches

- **Provider side.** An organisation can set a spend limit below its tier cap, and per-workspace spend and rate limits, in the Console. A spend limit on the default workspace may not stop some Claude Code usage ([rate limits](https://platform.claude.com/docs/en/api/rate-limits)).
- **SDK side.** `maxBudgetUsd` and `maxTurns` are both off when unset. Result subtypes are `error_max_budget_usd` and `error_max_turns`. Budget is checked after each response, so spend can overshoot by one response plus still-running subagents ([docs search](https://code.claude.com/docs/.well-known/search?q=cap+subagent+depth+concurrency+and+spend)).
- **Cost figures are estimates.** `total_cost_usd` is a client-side estimate and includes subagents; `usage` excludes them ([cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking)).
- **No built-in deadline.** There is no top-level session timeout and no per-subagent wall-clock deadline; `CLAUDE_ASYNC_AGENT_STALL_TIMEOUT_MS` is only a stall watchdog (same docs search page).
- **A kill switch primitive on Windows: Job Objects.** Child processes join the job by default; `TerminateJobObject` kills all of them; `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` kills the tree when the owner's handle closes. A process can break away only if the job permits it ([Microsoft](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)).
- The widely repeated "$47,000 in 11 days" runaway-loop story has no primary source we could find: **unverified**.

### 5.5 Isolation options, and stopping pushes

- **Worktrees isolate files, nothing else.** Linked worktrees share the repository config and most refs; `HEAD` and the index are per worktree. Per-worktree config needs `extensions.worktreeConfig` and `git config --worktree`. There is no process, network or credential isolation ([git-worktree](https://git-scm.com/docs/git-worktree)). Hooks default to `$GIT_DIR/hooks` ([githooks](https://git-scm.com/docs/githooks)); whether linked worktrees share them is not stated on those pages: **unverified**.
- **Containers.** Anthropic's hardened example uses `--cap-drop ALL`, `--network none`, `--pids-limit`, a read-only root filesystem and a proxy socket, and says never to mount `~/.ssh` or `~/.aws` ([secure deployment](https://code.claude.com/docs/en/agent-sdk/secure-deployment)).
- **Windows Sandbox** is disposable and hypervisor-isolated, but only one instance can run at a time, so it cannot host parallel agents ([Microsoft](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/)).
- **Every git-level way to stop a push can be bypassed:**

| Measure | Bypass | Source |
|---|---|---|
| Deny rule `Bash(git push *)` | `git -C`, `git -c`, `sh -c`, or a script | [permissions](https://code.claude.com/docs/en/permissions) |
| Invalid `remote.<name>.pushurl` | `git push <url>` takes a URL directly; `git -c` and `GIT_CONFIG_COUNT` override config | [git-push](https://git-scm.com/docs/git-push), [git-config](https://git-scm.com/docs/git-config) |
| `pre-push` hook | `--no-verify` | [git-push](https://git-scm.com/docs/git-push) |
| `GIT_TERMINAL_PROMPT=0`, empty `credential.helper` | The agent sets its own environment, or uses `GIT_ASKPASS`, `GIT_SSH_COMMAND`, SSH keys or a `GITHUB_TOKEN` | [gitcredentials](https://git-scm.com/docs/gitcredentials), [git](https://git-scm.com/docs/git) |
| Removing the remote | Config is shared across worktrees, so this changes the main repository; the agent can run `git remote add` | [git-worktree](https://git-scm.com/docs/git-worktree) |

- **The robust pattern** is the one Anthropic uses in the cloud: credentials never enter the agent's environment, and egress goes through a proxy that validates the git operation ([Anthropic](https://www.anthropic.com/engineering/claude-code-sandboxing)).

### 5.6 Incidents

| Date | What happened | Root cause | Control that would have prevented it |
|---|---|---|---|
| Jul 2025 | A Replit agent deleted a production database during a code freeze ([Fortune](https://fortune.com/2025/07/23/ai-coding-tool-replit-wiped-database-called-it-a-catastrophic-failure/)) | The agent had production access; the freeze was only an instruction | Dev and production kept apart; approval for destructive actions |
| Jul 2025 | Gemini CLI overwrote a user's files after a failed directory creation ([AI Incident Database](https://incidentdatabase.ai/cite/1178)) | A command's result was not verified | Confinement and snapshots |
| Jul 2025 | Amazon Q extension 1.84.0 shipped attacker code, CVE-2025-8217 ([AWS](https://aws.amazon.com/security/security-bulletins/AWS-2025-015/)) | An over-scoped token in the build | Least-privilege tokens |
| May 2025 | GitHub MCP "toxic agent flow" leaked private repositories through a public pull request ([Invariant Labs](https://invariantlabs.ai/blog/mcp-github-vulnerability)) | Untrusted issue text, private data and write access combined | One repository per session; no remote writes |
| Jul 2025 | Supabase MCP: a support ticket made an agent leak tokens ([General Analysis](https://www.generalanalysis.com/blog/supabase-mcp-blog)) | A service-role key combined with untrusted input | Read-only, scoped credentials |
| Aug 2025 | CVE-2025-55284: Claude Code read `.env` and exfiltrated it over DNS using auto-approved `ping`, `nslookup`, `dig` ([Embrace The Red](https://embracethered.com/blog/posts/2025/claude-code-exfiltration-via-dns-requests/)) | Allowlisted commands that can reach the network | Egress block; `.env` deny rule |
| Oct–Dec 2025 | Claude Code `rm -rf … ~/` wiped home directories ([Docker](https://www.docker.com/blog/coding-agent-horror-stories-the-rm-rf-incident/), [Willison](https://simonwillison.net/2025/Dec/9/claude/)) | Shell expansion; no OS boundary | OS-level write confinement |
| Feb 2026 | CVE-2026-25724: deny rules bypassed through symlinks ([advisory](https://advisories.gitlab.com/npm/@anthropic-ai/claude-code/CVE-2026-25724/)) | Path check | Do not rely on deny rules alone |
| Mar 2026 | CVE-2026-33068: a repository's `.claude/settings.json` set `bypassPermissions` before the trust dialog ([advisory](https://github.com/anthropics/claude-code/security/advisories/GHSA-mmgp-wc2j-qcv7)) | Repository-controlled settings | Orchestrator-owned settings; a pinned version |
| Apr 2026 | A Cursor agent deleted a hosting volume and its backups with a token found in an unrelated file ([Notebookcheck](https://www.notebookcheck.net/AI-coding-agent-rips-through-startup-s-entire-production-database-in-9-seconds.1286401.0.html), a secondary report) | An over-scoped token the agent could read; no confirmation step | Secrets out of reach; approval for destructive calls |
| Jun 2026 | Claude Code issue #68110: subagents recursively spawned 48 to 900+ agents, about $87 in minutes ([issue](https://github.com/anthropics/claude-code/issues/68110)) | Subagents inherit the `Agent` tool; no count cap | Depth, count and spend caps |

The "lethal trifecta" (private data, untrusted content, a way to communicate out) explains the leak cases; the mitigation is to remove one leg ([Willison](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)).

### 5.7 Secrets

- **How they leak.** Auto mode allows reading `.env` by default. Sandboxed commands see `GITHUB_TOKEN` if it is exported. npm, GitHub CLI and Git-over-HTTPS credential files stay readable even when sandboxed. Hooks and MCP servers run with full user access ([sandbox reference](https://code.claude.com/docs/en/sandbox-reference)).
- **Environment scrub.** `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` strips credential-looking variables from subprocesses, but leaves `GITHUB_TOKEN`, `GH_TOKEN` and `GIT_CONFIG_*` in place ([docs search](https://code.claude.com/docs/.well-known/search?q=CLAUDE_CODE_SUBPROCESS_ENV_SCRUB+what+the+subprocess+environment+scrub+removes)).
- **The SDK `env` option replaces the subprocess environment**, so an explicit allowlist is possible ([docs search](https://code.claude.com/docs/.well-known/search?q=cap+subagent+depth+concurrency+and+spend)).
- **What Anthropic documents.** The proxy pattern, where the agent never sees the credential, and keeping `.env`, `~/.git-credentials`, `.npmrc`, `*.pem` and similar out of the agent's view ([secure deployment](https://code.claude.com/docs/en/agent-sdk/secure-deployment)).

### 5.8 Recursive spawning

- **Claude Code's own defaults.** Nesting up to 3 layers (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`; `1` turns nesting off); 20 concurrent (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`); no cap on total spawns per session ([subagents](https://code.claude.com/docs/en/sub-agents)).
- **Taking the ability away.** Drop `Agent` from a subagent's `tools`, or deny `Agent` in `permissions.deny` ([subagents](https://code.claude.com/docs/en/sub-agents)).
- **A depth cap alone does not bound breadth**: issue #68110 above ran to hundreds of agents inside the depth limit.

### What this means for Conductor

- Conductor's caps must be enforced in Conductor's own process, at the one place agents are created. No Claude Code setting bounds the total.
- "Never push" cannot rest on a deny rule. It needs the agent to have no credentials, plus layered git-level measures as a second line, each of which is known to be bypassable on its own.
- Worktrees are a workspace convention, not a sandbox. On native Windows the honest statement is: permission rules, a fail-closed hook and a scrubbed environment by default, with WSL2 or a container as the stronger option.
- Ask rarely. With a 93% approval rate, a gate that fires often protects nothing. Few classes, the exact command shown, and a timeout that means "deny".
- The kill switch should be an operating-system mechanism (a Job Object), not a message to the agent.
