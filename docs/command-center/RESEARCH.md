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
- **Authentication.** An API key, a cloud provider, or a plan sign-in. Claude Code picks the first it finds in this order: cloud-provider variables, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `apiKeyHelper`, `CLAUDE_CODE_OAUTH_TOKEN`, then the subscription sign-in; a Console key saved by an earlier sign-in also comes before the subscription ([authentication](https://code.claude.com/docs/en/authentication)). The SDK's first message carries `apiKeySource`; `none` covers a plan sign-in but also a bearer token or a cloud provider ([TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript)).
- **Plan sign-in and policy.** The SDK overview says third-party developers may not offer claude.ai login for their products unless approved ([overview](https://code.claude.com/docs/en/agent-sdk/overview)). The legal page says an end user may sign in to the unmodified Claude Code binary with their own subscription, and prohibits collecting claude.ai credentials ([legal](https://code.claude.com/docs/en/legal-and-compliance)). Neither addresses one person automating their own account. A support article says SDK and `claude -p` usage draw on plan limits, and that a move to a separate allowance planned for June 2026 was paused ([support](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)); this was read through a summary and not quoted, so treat the detail as **unverified**.
- **Plan limits in the SDK.** One rolling allowance for the account. The SDK emits `rate_limit_event` with a status (`allowed`, `allowed_warning`, `rejected`), `resetsAt`, `utilization` and `overageEnabled`; the unit of `resetsAt` is not documented. No result subtype is specific to a usage limit. Paid usage credits are switched on and off in the account's settings, not from the SDK ([errors](https://code.claude.com/docs/en/errors), [costs](https://code.claude.com/docs/en/costs)). `total_cost_usd` is a client-side estimate from a bundled price table ([cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking)).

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

### 2.4 OpenAI Codex CLI as a second engine

Read in December 2026, for running some agents on a ChatGPT plan.

- **Runs without a terminal on a plan sign-in.** `codex exec` reuses the saved sign-in. Signing in with an API key is billed at API prices and not against the plan ([non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [auth](https://learn.chatgpt.com/docs/auth)). The documentation still calls API keys the default for automation.
- **Keeping a key out.** `forced_login_method = "chatgpt"` makes Codex refuse to run on a key. `CODEX_API_KEY` in the environment otherwise takes precedence over the saved sign-in ([auth](https://learn.chatgpt.com/docs/auth), [source](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/manager.rs)). `codex login status` reports whether a sign-in exists ([CLI reference](https://learn.chatgpt.com/docs/cli/reference)).
- **Output.** `--json` gives one event per line with a thread id and token counts for each turn; `codex exec resume` continues a session; `--output-schema` fixes the shape of the final answer ([non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)). A TypeScript SDK wraps the same CLI ([Codex SDK](https://learn.chatgpt.com/docs/codex-sdk)); that it reuses the plan sign-in is inferred, **unverified**.
- **Safety.** Sandbox modes `read-only`, `workspace-write`, `danger-full-access`, with a native sandbox on Windows ([Windows sandbox](https://learn.chatgpt.com/docs/windows/windows-sandbox)). `codex exec` cannot ask for approval: a request is rejected. A `PreToolUse` hook can deny but not ask, and whether hooks fire in `codex exec` is **unverified** ([hooks](https://learn.chatgpt.com/docs/hooks)). `codex app-server` does send each command for approval over JSON-RPC ([app server](https://learn.chatgpt.com/docs/app-server)).
- **Limits and credits.** Pro plans have no five-hour limit; weekly limits may apply, and no figures are published ([pricing](https://learn.chatgpt.com/docs/pricing)). After the plan's limit, usage draws on any credit balance on the account automatically; no CLI setting turns that off ([credits](https://help.openai.com/en/articles/12642688-using-credits-for-flexible-usage-in-chatgpt-freegopluspro-sora)). What `codex exec` prints at the limit is **unverified**.
- **Terms.** Nothing addresses automating the CLI on a plan sign-in for personal use. The nearest statement allows it for trusted private automation, one sign-in per machine ([CI/CD auth](https://learn.chatgpt.com/docs/auth/ci-cd-auth)).

## 3. Game UI and game design

What strategy, colony and factory games do to keep hundreds of units commandable, and the reasons their designers give. The research tool returned digests of pages, so check any wording against the source before quoting it. Nothing citable was found for Opus Magnum or the first Shapez on these themes.

### 3.1 Selection and grouping

- **StarCraft II.** Drag a box to select; Ctrl+click or double-click selects all units of that type on screen; Shift+click adds or removes one ([Blizzard](https://news.blizzard.com/en-us/article/4552955/game-guide-special-control)). Ctrl+number assigns a control group, the number recalls it, a double-press centres the camera on it, and Tab cycles subgroups inside a mixed selection ([Blizzard](https://news.blizzard.com/en-us/article/6640645/game-guide-simplified-controls)).
- **Selection limits are a design decision.** The first StarCraft capped a selection at 12; Blizzard debated at length before lifting the cap, because interface changes shift how the game plays ([Game Developer, GDC 2008](https://www.gamedeveloper.com/game-platforms/gdc-the-blizzard-approach-to-multiplayer-design)).
- **Age of Empires IV.** Ctrl+number binds a group, Tab cycles unit types, function keys select building classes, and every key can be remapped ([Age of Empires](https://www.ageofempires.com/news/aoeiv-shortcuts-revealed/)).
- **Hotkeys are what separates skill levels.** A telemetry study of 3,360 StarCraft II players found hotkey use among the strongest predictors of league ([PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0075129)).
- **Every command needs both a hotkey and a visible button**, with the key shown on the button, because players forget keys under pressure and the visible UI teaches them ([Game Developer](https://www.gamedeveloper.com/design/ui-strategy-game-design-dos-and-don-ts)).

### 3.2 Many workers' states at once

- **Idle-worker indicator.** StarCraft II shows an icon with the idle-worker count; a key cycles through them, a modifier selects all, and the icon disappears when none are idle ([Blizzard](https://news.blizzard.com/en-us/article/4552955/game-guide-special-control)). Age of Empires IV has a key for idle villagers ([Age of Empires](https://www.ageofempires.com/news/aoeiv-shortcuts-revealed/)).
- **RimWorld's colonist bar.** A top bar shows every colonist with status icons; clicking jumps to them ([RimWorld Wiki](https://rimworldwiki.com/wiki/User_interface)).
- **RimWorld's work grid.** Colonists are rows, work types are columns, cells hold priority 1 to 4. A colonist incapable of a job has no cell at all ([RimWorld Wiki](https://rimworldwiki.com/wiki/Work)).
- **Oxygen Not Included overlays.** One hotkey per lens (oxygen, power, temperature, priority), each repainting the same map with one variable ([ONI Wiki](https://oxygennotincluded.wiki.gg/wiki/Overlays)).
- **Dwarf Fortress work details.** Roles on the left, citizens on the right; each role is set to only-selected, everybody or nobody ([DF Wiki](https://dwarffortresswiki.org/index.php/Labor)).
- **Factorio.** Alt-mode toggles extra information on every entity ([Factorio Wiki](https://wiki.factorio.com/Controls)); production statistics graph production against consumption per item over selectable windows ([Factorio Wiki](https://wiki.factorio.com/Production_statistics)).

### 3.3 Resource bars

- **Supply cap.** StarCraft II's cap halts production when reached; players call it being supply capped ([Blizzard](https://news.blizzard.com/en-us/starcraft2/4488314/game-guide-supply)). How the cap warning is drawn is **unverified**.
- **Show the unit that actually constrains.** Age of Empires IV changed its population panel to show used and remaining space instead of a unit count, because some units cost several slots ([Age of Empires](https://www.ageofempires.com/news/age-of-empires-iv-winter2021-update/)).
- **Always visible.** RimWorld keeps a resource readout on screen ([RimWorld Wiki](https://rimworldwiki.com/wiki/User_interface)); Oxygen Not Included keeps a cluster with the clock, colonist count, stress and food ([Gamepressure](https://www.gamepressure.com/oxygen-not-included/main-screen/z39cfa)). One analyst criticises a strategy game for hiding counts and resources on a separate screen ([Game Developer](https://www.gamedeveloper.com/design/the-three-layers-of-control-in-strategy-games-)).

### 3.4 Alerts

- **Jump to the last alert.** In StarCraft II, Space centres the camera on the last warning; repeated presses step back through up to eight ([Blizzard](https://news.blizzard.com/en-us/article/4552955/game-guide-special-control)).
- **Severity by colour, decisions pause the game.** RimWorld's event letters are coloured by good, neutral, bad and threat; events needing a decision pause the game and open a choice window ([RimWorld Wiki](https://rimworldwiki.com/wiki/Events)). A separate list holds standing conditions that clear themselves ([RimWorld Wiki](https://rimworldwiki.com/wiki/User_interface)).
- **Aggregate and expire.** Factorio shows one slot per alert type with a count, on a timer; the warning icon on the entity itself lasts until its status changes; types can be muted ([Factorio Wiki](https://wiki.factorio.com/Alerts)).
- **Triage, not teleport.** Factorio 2.0 replaced "jump to the most important alert" with a list grouped by location, each entry pinnable ([FFF-400](https://factorio.com/blog/post/fff-400)), and a hover preview of the spot, because a small event far away is not worth a trip ([FFF-423](https://factorio.com/blog/post/fff-423)).
- **Nothing important happens off screen unannounced** ([Game Developer](https://www.gamedeveloper.com/design/ui-strategy-game-design-dos-and-don-ts)).

### 3.5 Overview and detail

- **Strategic zoom.** Supreme Commander zooms seamlessly from one unit to the whole map, where units become icons ([Wikipedia](https://en.wikipedia.org/wiki/Supreme_Commander_(video_game))); its lead designer called the zoom the key design element ([MCV](https://www.mcvuk.com/development-news/qa-chris-taylor-talks-strategy/)).
- **The overview must be operable.** Factorio 2.0's stated goal for its map view is that everything possible locally is possible from it ([FFF-380](https://factorio.com/blog/post/fff-380)).
- **Pins.** Factorio added personal bookmarks with an edge-of-screen arrow, because players lost their place ([FFF-400](https://factorio.com/blog/post/fff-400)).
- **Minimaps need care.** Age of Empires IV players found its minimap hard to follow at a glance; the fix was smaller icons and one size hierarchy ([Age of Empires](https://www.ageofempires.com/news/age-of-empires-iv-winter2021-update/)).

### 3.6 Pause and speed

- **RimWorld and Oxygen Not Included** pause on Space and have speed tiers on number keys ([RimWorld Wiki](https://rimworldwiki.com/wiki/Time), [ONI Wiki](https://oxygennotincluded.wiki.gg/wiki/Controls)).
- **Orders while paused.** In Company of Heroes 3's single-player pause, orders are queued and run on resume ([PC Gamer](https://www.pcgamer.com/company-of-heroes-3s-tactical-pause-lets-you-snatch-control-of-the-battlefield)); its designers describe it as a way to slow down when overloaded ([Xbox Wire](https://news.xbox.com/en-us/2023/09/07/company-of-heroes-3-console-interview/)).

### 3.7 Why these interfaces stay readable

- **Function readable at a glance** ([Game Developer, GDC 2008](https://www.gamedeveloper.com/game-platforms/gdc-the-blizzard-approach-to-multiplayer-design)); critical information delivered in a split-second glance, and a warning that strategy interfaces drift towards too much, for experts only ([interview with Dave Pottinger](https://wildfiregames.com/forum/topic/20194-interview-let’s-talk-rts-user-interface-part-1)).
- **State by exception.** The idle icon exists only while workers are idle; entity warnings last only while the condition holds; impossible work has no cell.
- **Layering.** Reveal detail progressively and keep commands in one place ([Game Developer](https://www.gamedeveloper.com/design/ui-strategy-game-design-dos-and-don-ts)).
- **Few enough characters to know each one** is a stated aim of RimWorld's design ([Game Developer](https://gamedeveloper.com/design/how-i-rimworld-i-fleshes-out-the-i-dwarf-fortress-i-formula)).

### 3.8 What does not transfer

- **Speed as skill.** Hotkeys transfer; rewarding actions per minute does not. A work tool must not tax the operator's hands.
- **Speed tiers.** Game time is simulated; agent time is real compute. Only pause maps over.
- **"Ignore needs" emergency modes.** Oxygen Not Included's Red Alert overrides safeguards for speed ([ONI Wiki](https://oxygennotincluded.wiki.gg/wiki/Red_Alert)). The agent equivalent, skipping tests or review, must not be a one-click global.
- **A spatial minimap.** Minimaps work because position is meaningful and stable. An agent tree has no geography.
- **One glyph per unit at far zoom, at high counts.** Aggregate into team badges instead.

### What this means for Conductor

| Game pattern | In Conductor |
|---|---|
| Idle-worker button with a count | A "Needs you" counter that cycles through waiting agents and disappears at zero |
| Space jumps to the last alert | One key walks the attention queue |
| Control groups | Saved selections of teams on number keys; double-press focuses the view |
| Type select and Tab subgroups | Select all agents in one state or role, then command them together |
| Supply cap | Agent-count and spend caps always visible as used and remaining |
| Letters versus standing alerts | Events that need a decision are separate from conditions that clear themselves |
| Aggregated, expiring alerts | "3 agents queued for a slot" is one line, and goes away by itself |
| Triage list with hover preview | Peek at an agent's last lines before switching to it |
| Strategic zoom, operable overview | Four zoom levels with the same verbs available at each |
| Overlays | One-key lenses over the same tree: state, spend, age, files touched |
| Pause with queued orders | A global hold; orders given while held run on release |

## 4. Node and graph interfaces

What makes a live, growing tree readable, and which layout suits it. Pages were read through a summarising tool plus four papers read directly.

### 4.1 What makes a growing tree readable

- **Stable positions.** Preserving the viewer's mental map means keeping orthogonal ordering (left of, above) and proximity; it matters most for diagrams that do not fit one screen ([Domrös and von Hanxleden](https://rtsys.informatik.uni-kiel.de/~biblio/downloads/papers/diagrams24b.pdf)). Online graph drawing aims for a layout that is good now and consistent with what came before ([Frishman and Tal](https://www.ee.technion.ac.il/~ayellet/Ps/OnlineGD.pdf)).
- **One growth direction.** Blender puts inputs left and outputs right ([Blender manual](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/interface/controls/nodes/parts.rst)). SpaceTree matches orientation to meaning ([SpaceTree](https://obj.umiacs.umd.edu/spacetree/2002-05.pdf)).
- **Straight, aligned edges.** A widely used Unreal style guide says to align wires, not nodes ([Allar](https://github.com/Allar/ue5-style-guide)). Git graph tools keep each branch in a fixed straight lane because it is easier to follow ([Vigier](https://pvigier.github.io/2019/05/06/commit-graph-drawing-algorithms.html)).
- **Grouping with breadcrumbs.** Unreal comment boxes move nodes together and their labels scale with zoom ([Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/comments-in-unreal-engine)); Blender node groups and ComfyUI subgraphs hide complexity behind a breadcrumb or navigation bar ([Blender manual](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/interface/controls/nodes/groups.rst), [ComfyUI](https://docs.comfy.org/interface/features/subgraph)).
- **Collapse with a summary.** SpaceTree replaces a branch that does not fit with an icon whose shape encodes its depth and size ([SpaceTree](https://obj.umiacs.umd.edu/spacetree/2002-05.pdf)). Temporal folds repeated events into one line with a count ([Temporal](https://temporal.io/blog/the-dark-magic-of-workflow-exploration)). Honeycomb shows a dependent count per parent span ([Honeycomb](https://docs.honeycomb.io/reference/honeycomb-ui/query/trace-waterfall)).
- **Colour means state, with a second signal.** Temporal uses colour plus line style (solid, dashed) for failed, retrying, pending and completed ([Temporal](https://temporal.io/blog/the-dark-magic-of-workflow-exploration)); GitHub Actions puts a status icon beside each job ([GitHub](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-the-visualization-graph)).
- **Level of detail by zoom.** Semantic zoom changes an object's appearance as well as its size: dot, box, labelled box, full text ([Pad++](https://www.cs.umd.edu/projects/hcil/pad++/papers/jvlc-96-pad/zoom-6.html)).
- **Animated transitions with stable keys.** Object constancy lets a viewer track an element through a change ([Bostock](https://bost.ocks.org/mike/constancy/)); experiments found animated transitions can improve perception of changes ([Heer and Robertson](https://idl.uw.edu/papers/animated-transitions)). FLIP animates layout changes cheaply ([Lewis](https://aerotwist.com/blog/flip-your-animations/)).

### 4.2 What goes wrong at scale

- **Spaghetti.** Unreal users describe large graphs as unreadable tangles and warn that collapsed nodes hide flow while debugging ([forum](https://forums.unrealengine.com/t/spaghetti-what-can-we-do-about-it-messy-blueprints/13336)).
- **Hairballs.** Obsidian users say the global graph cannot be acted on and becomes crowded ([forum](https://forum.obsidian.md/t/whats-the-point-of-the-graph-view-how-are-you-using-it/71316)).
- **Slow canvases.** n8n users report slowness from about 50 nodes ([forum](https://community.n8n.io/t/ui-very-slow-with-more-than-100-nodes/8236)); React Flow warns that shadows, gradients and animations hurt at high node counts ([React Flow](https://reactflow.dev/learn/advanced-use/performance)).
- **Big cards and wasted space.** Plain node-link trees leave the root side empty and can fill a screen before 100 nodes ([SpaceTree](https://obj.umiacs.umd.edu/spacetree/2002-05.pdf)). Mind-map users complain about oversized automatic spacing ([Miro](https://community.miro.com/ideas/more-compact-mind-map-adjustable-spacing-buffer-6805)).
- **Layout jumps.** Users of automatic layout report everything being rearranged after one added edge ([reaflow](https://github.com/reaviz/reaflow/discussions/239)).

### 4.3 Layout algorithm and library

| Algorithm or library | Variable node size | Stability when growing | Notes |
|---|---|---|---|
| `d3.tree` (Reingold-Tilford, Buchheim) | No | Deterministic | One node size for all ([d3](https://d3js.org/d3-hierarchy/tree)) |
| `d3-flextree` (van der Ploeg) | Yes | Deterministic | Compact with varied node heights ([paper](https://ir.cwi.nl/pub/21856), [library](https://github.com/Klortho/d3-flextree)); licence WTFPL |
| dagre | Yes | None documented | For the day the structure stops being a tree ([wiki](https://github.com/dagrejs/dagre/wiki)) |
| elkjs layered | Yes | Model-order and interactive options | Large, asynchronous, complex ([ELK](https://eclipse.dev/elk/reference/options/org-eclipse-elk-interactive.html)) |
| d3-force | Yes | Poor | Iterative; produces the hairball |

- Tidy-tree rules give predictability: no crossings, parents centred over children, identical subtrees drawn identically ([Mill](https://llimllib.github.io/pymag-trees/)).
- React Flow is a renderer with no built-in layout, MIT ([repo](https://github.com/xyflow/xyflow)). tldraw suits free-form canvases and needs a licence key in production ([tldraw](https://tldraw.dev/community/license)).

How to keep it stable (design inference from the above):

- Order children by spawn time and never re-sort. A new child is always the last sibling, so only later subtrees move, in one direction.
- Draw left to right with siblings stacked downward. Depth never moves a node sideways, and growth pushes content down like a list.
- Reserve placeholder slots when the planned child count is known.
- Key every node by agent id; animate moves; fade new nodes in at their final position.
- Keep the selected node fixed on screen by adjusting the camera after each relayout.
- Collapse finished subtrees to a count, but never one that holds a waiting or failed node.

### 4.4 When a node-link canvas is the wrong tool

- **"What is running, what needs me" is a search over attributes, not a structure question.** Airflow makes its grid the primary interface for task states and keeps the graph for dependencies ([Airflow](https://airflow.apache.org/docs/apache-airflow/3.0.6/ui.html)).
- **Indented outlines hold up.** In a controlled comparison, a file-explorer tree performed very well and no tree visualisation clearly beat it ([Kobsa](https://ics.uci.edu/~kobsa/papers/2004-InfoVis-kobsa.pdf)). An eye-tracking study found indented lists better for finding and graphs better for understanding relationships ([Fu, Noy and Storey](https://www.semantic-web-journal.net/content/eye-tracking-user-experience-evaluation-ontology-visualization-techniques-1)). Rows append, so nothing jumps.
- **Timelines answer "how long" and "stuck".** Temporal's timeline updates live and shows pending work at a glance ([Temporal](https://temporal.io/blog/the-dark-magic-of-workflow-exploration)).
- **Icicles suit cost per subtree**; treemaps did clearly worst in one comparison ([Woodburn et al.](https://ar5iv.labs.arxiv.org/html/1908.01277)).
- **Node-link is right for topology and steering**: who spawned whom, where to prune ([SpaceTree](https://obj.umiacs.umd.edu/spacetree/2002-05.pdf)).

### 4.5 Free-form versus automatic layout

- Manual placement gives control but is a burden; on a tree that grows by itself, the user cannot keep up ([Domrös and von Hanxleden](https://rtsys.informatik.uni-kiel.de/~biblio/downloads/papers/diagrams24b.pdf)).
- Automatic layout is effortless, but a naive relayout breaks the mental map.
- The middle path: automatic layout with stable ordering, plus limited overrides (collapse, focus, fit).

### What this means for Conductor

- Two synchronised views of one tree: an outline with state, for "what needs me", and a node-link tree, for structure and steering. Neither replaces the other.
- A left-to-right tidy tree with variable node sizes, children in spawn order, never re-sorted.
- No dragging of nodes in the first version.
- Small nodes. Long text belongs in a side panel.
- Colour for state only, backed by an icon and line style.
- A timeline view is the natural third lens, later.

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

- **Worktrees isolate files, nothing else.** Linked worktrees share the repository config and most refs; `HEAD` and the index are per worktree. Per-worktree config needs `extensions.worktreeConfig` and `git config --worktree`. There is no process, network or credential isolation ([git-worktree](https://git-scm.com/docs/git-worktree)). Hooks default to `$GIT_DIR/hooks` ([githooks](https://git-scm.com/docs/githooks)); those pages do not say whether linked worktrees share them. Tested on 2026-12-12 with git 2.54 on Windows: they do. A `pre-commit` hook placed in the main repository's `.git/hooks` ran for a commit made in a linked worktree, and `git rev-parse --git-path hooks` in the worktree printed the main repository's folder.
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

## 6. Anti-patterns

What to avoid, with a test for each that can be applied to a screenshot. The checklist at the end is what the mockups are reviewed against in [mockups/REVIEW.md](mockups/REVIEW.md).

### 6.1 Confusing agent and operations dashboards

| Anti-pattern | Why it hurts | Test | Do instead |
|---|---|---|---|
| A transcript wall as the main view | A transcript records what happened, not what is true now; a quiet one may be finished, stuck or waiting ([tl77](https://dev.to/tl77/parallel-agents-need-a-dashboard-not-chat-4ic3)) | Hide every log pane. Can you still state each agent's state? | One row per agent: task, state, waiting since. Logs on drill-down |
| No "what needs me now" queue | Monitoring and context switching grow with the number of agents supervised ([Olsen and Wood, CHI 2004](https://hci.rwth-aachen.de/materials/conferences/CHI2004/1p231.pdf)); tabs force a visit to each agent ([Agent Navigator](https://krishnasuraj.substack.com/p/agent-navigator-coordinate-cli-coding-agents)) | Within 3 seconds, point to every agent blocked on the human | A queue ranked by the action required ([agentis](https://dev.to/agentis/review-multiple-coding-agents-as-a-queue-of-evidence-1p62)) |
| Stuck looks the same as busy | Silence is ambiguous; repeating a failing approach is a named off-track signal ([GitHub](https://blog.github.com/ai-and-ml/github-copilot/how-to-orchestrate-agents-using-mission-control/)) | Are waiting, stalled and working visually distinct, with time since last progress? | Explicit states plus a stall rule |
| Accurate but not actionable status | Every alert should be actionable ([Google SRE](https://sre.google/sre-book/monitoring-distributed-systems/)); a measure without context means little ([Few](https://www.perceptualedge.com/articles/Whitepapers/Common_Pitfalls.pdf)) | For each status label, name the action the human takes | State, next action, evidence |
| Equal-weight panels | When everything is prominent, nothing stands out ([Few](https://www.perceptualedge.com/articles/Whitepapers/Common_Pitfalls.pdf)) | Blur the screenshot. Does one region dominate, and is it the attention queue? | One dominant region, quiet chrome |
| Notification overload | Frequent alarms desensitise people ([alarm fatigue](https://en.wikipedia.org/wiki/Alarm_fatigue)); interruptions raise stress ([Mark et al.](https://ics.uci.edu/~gmark/chi08-mark.pdf)) | List every event that interrupts. Does each need a decision now? | Interrupt only for blocked-on-you; the rest goes to an inbox ([Linear](https://linear.app/docs/inbox)) |
| Hidden cost | Fan-out multiplies spend; practitioners ask for cost-so-far as a required column ([tl77](https://dev.to/tl77/parallel-agents-need-a-dashboard-not-chat-4ic3)) | Are per-agent spend, total spend and the remaining budget visible without a click? | A cost column and a visible cap |
| No definition of done | A session's final message is only a claim; "agent finished" is not "change shipped" ([agentis](https://dev.to/agentis/review-multiple-coding-agents-as-a-queue-of-evidence-1p62)) | Does each item show what done means and checks passed? | An evidence packet: diff scope, test results, risk |
| More agents than review capacity | The number of agents one person can supervise is bounded by interaction time ([Olsen and Wood](https://hci.rwth-aachen.de/materials/conferences/CHI2004/1p231.pdf)); predicted capacity fell sharply once waiting was modelled ([Cummings and Mitchell](https://dspace.mit.edu/handle/1721.1/90280)); practitioners report landing one significant change at a time ([Willison](https://simonwillison.net/2025/Oct/5/parallel-coding-agents/)) and 5 to 7 agents as a reliable ceiling ([Paradev](https://paradev.com/blog/roadmap-to-100-agents)) | Mock 20 agents. Is review-queue depth visible, and is there a limit? | A work-in-progress limit; prepared review briefings |

### 6.2 The generic, "AI-generated" look

| Anti-pattern | Why it hurts | Test | Do instead |
|---|---|---|---|
| Purple or indigo gradients, gradient text, glow | Models sample high-probability patterns; Anthropic names purple gradients on white as a cliché ([Anthropic](https://www.claude.com/blog/improving-frontend-design-through-skills), [cookbook](https://raw.githubusercontent.com/anthropics/claude-cookbooks/main/coding/prompting_for_frontend_aesthetics.ipynb)) | Does any gradient or glow encode data? | A committed palette held in variables |
| Unthemed component-library defaults | Teams report their product looking like every other one ([forum](https://tianpan.co/forum/t/we-killed-our-design-system-for-shadcn-now-everything-looks-the-same-who-owns-the-ui/4386)) | Compare radii, greys and shadows with a stock template | Own the tokens |
| A default font with no hierarchy | The failure is absent hierarchy more than the typeface: Linear kept its typeface and raised hierarchy and density ([Linear](https://linear.app/now/how-we-redesigned-the-linear-ui)) | In greyscale, are three text levels distinguishable? | A deliberate type scale |
| Everything in rounded, shadowed cards | Cards are less scannable than lists, poor for comparison and fit fewer items ([NN/g](https://www.nngroup.com/articles/cards-component/)) | Are homogeneous items in cards? How many are visible at once? | Dense aligned rows; cards only for mixed summaries |
| Glass and blur | Text contrast varies with whatever sits behind ([NN/g](https://www.nngroup.com/articles/glassmorphism/)) | Measure text contrast over the worst background | Opaque surfaces |
| Low-contrast grey text | WCAG requires 4.5:1 for text and 3:1 for large text ([1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)), and 3:1 for components and state indicators ([1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)) | Run a contrast check on secondary text, borders and icons | Meet the ratios; show emphasis with size and position |
| Decorative colour, or colour as the only signal | Overused colour loses its power to highlight ([Few](https://www.perceptualedge.com/articles/Whitepapers/Common_Pitfalls.pdf)); industrial displays use colour only where attention is needed ([Control.com](https://control.com/technical-articles/going-gray/)); colour may not be the sole cue ([1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)) | List every hue and its meaning. Desaturate: is state still readable? | A neutral base, colour for abnormal states, plus an icon or text |
| Emoji as icons | Screen readers announce the emoji's name, not your meaning ([Pope Tech](https://blog.pope.tech/2026/04/01/making-emojis-and-icons-screen-reader-accessible/)) | Is there any emoji in the interface? | One icon set with text labels |
| Decorative charts and gauges | Gauges use much space to say little ([Few](https://www.perceptualedge.com/articles/Whitepapers/Common_Pitfalls.pdf)); a dashboard should answer a question ([Grafana](https://grafana.com/docs/grafana/latest/dashboards/build-dashboards/best-practices/)) | Write the question each chart answers and the decision it changes | A number with its target |
| Badge overload, centred layouts | Uniform emphasis gives the eye no focus ([Few](https://www.perceptualedge.com/articles/Whitepapers/Common_Pitfalls.pdf)); centred blocks align poorly ([Butterick](https://practicaltypography.com/centered-text.html)) | Count pills per row. Is body content centred? | Left-aligned rows, one emphasised element each |

What dense professional tools do instead:

- Less visual noise, strict alignment, more density, less brand colour ([Linear](https://linear.app/now/how-we-redesigned-the-linear-ui)).
- At most four display levels, the first an overview of the operator's whole span of control ([ISA-101, via Yokogawa](https://www.yokogawa.com/ca/library/resources/media-publications/isa-101-toward-a-more-effective-hmi-strategy/)).
- On a flight-strip board, position carries meaning, and offsetting a strip flags a problem ([flight progress strip](https://en.wikipedia.org/wiki/Flight_progress_strip)).

### 6.3 Game metaphors as gimmicks

| Anti-pattern | Why it hurts | Test | Do instead |
|---|---|---|---|
| Points, badges, experience, streaks | They mistake incidental features of games for what makes games work ([Bogost](http://bogost.com/writing/blog/gamification_is_bullshit/)) | Does every number map to real output: merged, passing, cost? | Real measures only |
| A map where position means nothing | Spatial memory helps when users place items themselves ([Data Mountain](https://www.microsoft.com/en-us/research/publication/data-mountain-using-spatial-memory-for-document-management/)), but spatial layouts gave no performance gain and slowed retrieval as counts rose ([Cockburn](https://www.csse.canterbury.ac.nz/andrew.cockburn/2d3d.html)) | What do x and y mean? Is position stable across reloads? | Position encodes stage, state or priority |
| Pixel-art offices, animated avatars | One such project's own author calls parts of it purely cosmetic, and it has no error state ([HackerNoon](https://hackernoon.com/i-built-a-pixel-art-village-for-my-claude-code-agents)); peripheral motion pulls attention ([NN/g](https://www.nngroup.com/articles/animation-usability/)) | Does a still frame carry the same information? | Motion only on a change that needs the human |
| Control-panel ornament | Decoration is content the viewer must process to reach the data ([Few](https://www.perceptualedge.com/articles/Whitepapers/Common_Pitfalls.pdf)); a house-metaphor desktop was discontinued within about a year ([Microsoft Bob](https://en.wikipedia.org/wiki/Microsoft_Bob)) | Delete the ornament. Is any information lost? | Keep the metaphor in structure and vocabulary, not textures |
| Juice on the wrong moments | Heavy effects lengthen tasks in utility software ([Woods](https://garden.bradwoods.io/notes/design/juice)); unskippable animation wastes time ([NN/g](https://www.nngroup.com/articles/animation-usability/)) | Does any animation block input? | Instant, small feedback on approve, deny, dispatch |
| Sound for routine events | Frequent alarms desensitise ([alarm fatigue](https://en.wikipedia.org/wiki/Alarm_fatigue)); applying this to interface sound is our inference | Does each sound map to a required decision? Is sound off by default? | At most one sound, for blocked-on-you |
| Forced tutorials | Tutorials did not improve task performance and are often skipped ([NN/g](https://www.nngroup.com/articles/mobile-app-onboarding/)) | Can a newcomer act on the first screen? | Hints in context |
| Spectacle without keyboard speed | Accelerators let experts pass the efficiency plateau ([NN/g](https://www.nngroup.com/articles/ui-accelerators/)); issuing commands is part of the per-agent interaction time ([Olsen and Wood](https://hci.rwth-aachen.de/materials/conferences/CHI2004/1p231.pdf)) | Can next-needs-me, approve, deny, open diff and stop each be done with one key, shown inline? | Single-key triage |

A caution from this repository's own history: the current app's floor view draws agents as office employees. Its notes insist every motion comes from real state, which is the right rule, but the characters themselves carry no information a row would not. The command center keeps the rule and drops the characters.

### 6.4 Mockup critique checklist

Yes or no, applied to a screenshot.

**Attention**

1. Can you tell within 3 seconds which agents need the human?
2. Are blocked-on-you items first, with a waiting-since time?
3. Are working, waiting, stalled, failed and done visually distinct?
4. Does every agent show time since it last made progress?
5. With logs hidden, is each agent's state still clear?
6. Does every status imply a next action?
7. Does each task show what done means and what has been checked?
8. Is session state separate from result state (reviewed, merged)?
9. Is review-queue depth visible?
10. Are per-agent cost, total cost and the remaining budget visible?
11. Blurred, does one region dominate, and is it the attention queue?
12. Does the layout hold at 20 agents?
13. Does every interruption require a decision now?

**Look**

14. Is colour used only for state?
15. Is state readable in greyscale, through shape or text?
16. Does body text meet 4.5:1 and large text 3:1?
17. Do icons, borders and state indicators meet 3:1?
18. Is the screen free of gradients, glows and blur that carry no data?
19. Are homogeneous items in aligned rows, not cards?
20. Does every chart answer a stated question?
21. Are there three clear text levels and no centred body content?
22. Are icons from one set, with no emoji?

**Game metaphor**

23. Does screen position mean something, and stay stable?
24. Does a still frame carry everything the animation does?
25. Is motion limited to state changes that need attention?
26. Is the screen free of points, experience, streaks and confetti?
27. Can the five most frequent actions be done by keyboard, with the keys shown?
28. Can a newcomer act without a tutorial?
