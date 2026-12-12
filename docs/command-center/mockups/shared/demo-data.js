/*
 * Synthetic demo data for the command-center mockups.
 * Every project, agent, path, command and number here is invented. Nothing is read from a real repository.
 * All three visual directions render from this one file so they can be compared like for like.
 */
(function () {
  // Fixed vocabulary of agent states. Order is the attention order: what needs the operator comes first.
  var STATES = {
    approval: { label: "Needs approval", short: "APPROVE", icon: "hand", needsYou: true },
    failed: { label: "Failed", short: "FAILED", icon: "octagon-x", needsYou: true },
    stuck: { label: "Stuck", short: "STUCK", icon: "rotate-ccw", needsYou: true },
    review: { label: "Ready to review", short: "REVIEW", icon: "git-pull-request", needsYou: true },
    capped: { label: "Paused at budget", short: "CAPPED", icon: "circle-pause", needsYou: true },
    blocked: { label: "Blocked on an agent", short: "BLOCKED", icon: "lock", needsYou: false },
    working: { label: "Working", short: "WORKING", icon: "activity", needsYou: false },
    queued: { label: "Queued for a slot", short: "QUEUED", icon: "circle-dashed", needsYou: false },
    done: { label: "Done", short: "DONE", icon: "check", needsYou: false },
    idle: { label: "No team", short: "IDLE", icon: "minus", needsYou: false }
  };

  var global = {
    clock: "14:32",
    date: "Sat 12 Dec 2026",
    speed: "running", // running | paused (pause holds every agent at its next tool call)
    spend: { usedUsd: 15.89, capUsd: 25.0, label: "Today" },
    agents: { live: 11, cap: 16 },
    needsYou: 5,
    repoPulse: { connected: true, freshness: "synced 40 s ago" }
  };

  // Territories. pulse = what repo-pulse reports about the repository (read-only signal).
  var projects = [
    {
      id: "ledger-api", owner: "northwind", name: "ledger-api", lang: "TypeScript", branch: "main",
      pulse: { ci: "failing", openPrs: 4, stalePrs: 2, issues: 9, lastCommit: "2 h ago" },
      team: "m-7f3a", state: "approval", agents: { total: 10, live: 6, needsYou: 2 }, spendUsd: 6.42,
      map: { x: 34, y: 30, size: 3 }
    },
    {
      id: "storefront", owner: "northwind", name: "storefront", lang: "TypeScript", branch: "main",
      pulse: { ci: "passing", openPrs: 2, stalePrs: 1, issues: 7, lastCommit: "5 h ago" },
      team: "m-2c81", state: "working", agents: { total: 4, live: 3, needsYou: 0 }, spendUsd: 2.15,
      map: { x: 63, y: 22, size: 2 }
    },
    {
      id: "field-notes", owner: "kestrel", name: "field-notes", lang: "React Native", branch: "develop",
      pulse: { ci: "flaky", openPrs: 1, stalePrs: 0, issues: 14, lastCommit: "yesterday" },
      team: "m-91be", state: "failed", agents: { total: 3, live: 2, needsYou: 1 }, spendUsd: 1.38,
      map: { x: 16, y: 62, size: 2 }
    },
    {
      id: "docs-site", owner: "harbor", name: "docs-site", lang: "Astro", branch: "main",
      pulse: { ci: "passing", openPrs: 0, stalePrs: 0, issues: 3, lastCommit: "3 d ago" },
      team: "m-55d0", state: "review", agents: { total: 2, live: 0, needsYou: 1 }, spendUsd: 0.94,
      map: { x: 78, y: 58, size: 1 }
    },
    {
      id: "pixel-forge", owner: "lumen", name: "pixel-forge", lang: "Rust", branch: "main",
      pulse: { ci: "passing", openPrs: 1, stalePrs: 0, issues: 5, lastCommit: "6 d ago" },
      team: "m-0e47", state: "capped", agents: { total: 3, live: 0, needsYou: 1 }, spendUsd: 5.0,
      map: { x: 50, y: 70, size: 2 }
    },
    {
      id: "tide-charts", owner: "kestrel", name: "tide-charts", lang: "Python", branch: "main",
      pulse: { ci: "passing", openPrs: 3, stalePrs: 0, issues: 2, lastCommit: "9 d ago", note: "3 dependency updates open" },
      team: null, state: "idle", agents: { total: 0, live: 0, needsYou: 0 }, spendUsd: 0,
      map: { x: 84, y: 30, size: 1 }
    },
    {
      id: "infra-scripts", owner: "harbor", name: "infra-scripts", lang: "Shell", branch: "main",
      pulse: { ci: "none", openPrs: 0, stalePrs: 0, issues: 1, lastCommit: "41 d ago", note: "stale 41 days" },
      team: null, state: "idle", agents: { total: 0, live: 0, needsYou: 0 }, spendUsd: 0,
      map: { x: 30, y: 84, size: 1 }
    }
  ];

  // Teams (one mission each). Budgets are hard caps; children draw from their parent's remainder.
  var teams = [
    {
      id: "m-7f3a", project: "ledger-api", name: "Payments migration", formation: "Lead + specialists",
      goal: "Move the payments module from PaymentsClient to LedgerClient v2 without changing public behaviour.",
      started: "13:54", elapsed: "38 m", source: "repo-pulse · failing check #412",
      budget: {
        spend: { used: 6.42, cap: 15, unit: "$" },
        tokens: { used: 4.1, cap: 10, unit: "M tok" },
        time: { used: 38, cap: 120, unit: "min" },
        agents: { used: 10, cap: 12, unit: "agents" },
        live: { used: 6, cap: 6, unit: "live" },
        depth: { used: 3, cap: 3, unit: "levels" }
      },
      teamBranch: "conductor/m-7f3a/team",
      // What the operator has permitted this team so far. A permission ends with the mission.
      permissions: [{ kind: "command", pattern: "pnpm install --frozen-lockfile --offline", given: "14:02" }]
    },
    { id: "m-2c81", project: "storefront", name: "Checkout a11y sweep", formation: "Lead + specialists", goal: "Fix keyboard and screen-reader issues in the checkout flow.", started: "14:05", elapsed: "27 m", budget: { spend: { used: 2.15, cap: 10, unit: "$" }, agents: { used: 4, cap: 12, unit: "agents" } }, counts: { working: 3, done: 1 } },
    { id: "m-91be", project: "field-notes", name: "Flaky test hunt", formation: "Lead + specialists", goal: "Find and fix the three flakiest tests on develop.", started: "13:40", elapsed: "52 m", budget: { spend: { used: 1.38, cap: 10, unit: "$" }, agents: { used: 3, cap: 12, unit: "agents" } }, counts: { working: 2, failed: 1 } },
    { id: "m-55d0", project: "docs-site", name: "Broken links", formation: "Pair", goal: "Repair every broken internal link reported by the link check.", started: "12:48", elapsed: "finished 13:31", budget: { spend: { used: 0.94, cap: 5, unit: "$" }, agents: { used: 2, cap: 12, unit: "agents" } }, counts: { done: 2 } },
    { id: "m-0e47", project: "pixel-forge", name: "Shader cache", formation: "Lead + specialists", goal: "Add an on-disk cache for compiled shaders.", started: "11:20", elapsed: "paused 12:44", budget: { spend: { used: 5.0, cap: 5, unit: "$" }, agents: { used: 3, cap: 12, unit: "agents" } }, counts: { capped: 3 } }
  ];

  // The live tree for m-7f3a: three levels (lead, specialists, sub-workers). parent = null for the lead.
  // progress = the agent's own checklist (done of total), never an invented percentage.
  var agents = [
    { id: "lead", parent: null, depth: 1, name: "lead", role: "Lead", state: "working", goal: "Plan the migration, split it, integrate the results.", model: "claude-opus-5-5", progress: [3, 6], now: "Waiting on adapter and tests; reviewing schema result", spendUsd: 1.76, tokensK: 890, elapsed: "38 m", turns: 52, files: 0, add: 0, del: 0, branch: "conductor/m-7f3a/team" },
    { id: "schema", parent: "lead", depth: 2, name: "schema", role: "Specialist", state: "done", goal: "Add ledger_v2 tables and a backfill script.", model: "claude-sonnet-5-5", progress: [5, 5], now: "Merged into the team branch at 14:09", spendUsd: 0.61, tokensK: 402, elapsed: "13 m", turns: 34, files: 4, add: 186, del: 12, branch: "conductor/m-7f3a/schema" },
    { id: "adapter", parent: "lead", depth: 2, name: "adapter", role: "Specialist", state: "working", goal: "Replace PaymentsClient with LedgerClient across the service layer.", model: "claude-sonnet-5-5", progress: [2, 5], now: "Split into charges, refunds, webhooks; integrating charges", spendUsd: 0.98, tokensK: 644, elapsed: "29 m", turns: 47, files: 3, add: 74, del: 51, branch: "conductor/m-7f3a/adapter" },
    { id: "adapter-charges", parent: "adapter", depth: 3, name: "charges", role: "Worker", state: "working", goal: "Port the charge and capture paths to LedgerClient.", model: "claude-sonnet-5-5", progress: [7, 11], now: "Editing src/payments/capture.ts", spendUsd: 0.79, tokensK: 498, elapsed: "17 m", turns: 39, files: 7, add: 241, del: 163, branch: "conductor/m-7f3a/adapter-charges" },
    { id: "adapter-refunds", parent: "adapter", depth: 3, name: "refunds", role: "Worker", state: "approval", goal: "Port the refund path and its idempotency keys to LedgerClient.", model: "claude-sonnet-5-5", progress: [5, 8], now: "Asked to run a database migration", waiting: "3 m 12 s", spendUsd: 0.87, tokensK: 512, elapsed: "14 m", turns: 41, files: 6, add: 212, del: 88, branch: "conductor/m-7f3a/adapter-refunds" },
    { id: "adapter-webhooks", parent: "adapter", depth: 3, name: "webhooks", role: "Worker", state: "queued", goal: "Port the webhook handlers to LedgerClient events.", model: "claude-sonnet-5-5", progress: [0, 0], now: "Waiting for a live slot (6 of 6 in use)", spendUsd: 0, tokensK: 0, elapsed: "queued 6 m", turns: 0, files: 0, add: 0, del: 0, branch: "conductor/m-7f3a/adapter-webhooks" },
    { id: "tests", parent: "lead", depth: 2, name: "tests", role: "Specialist", state: "working", goal: "Write contract tests that pin the public payments behaviour.", model: "claude-sonnet-5-5", progress: [2, 4], now: "Reviewing fixtures result; contract tests blocked", spendUsd: 0.52, tokensK: 351, elapsed: "26 m", turns: 28, files: 2, add: 60, del: 4, branch: "conductor/m-7f3a/tests" },
    { id: "tests-fixtures", parent: "tests", depth: 3, name: "fixtures", role: "Worker", state: "done", goal: "Record request and response fixtures for ten payment flows.", model: "claude-haiku-5-5", progress: [10, 10], now: "Merged into tests at 14:21", spendUsd: 0.18, tokensK: 286, elapsed: "11 m", turns: 22, files: 12, add: 418, del: 0, branch: "conductor/m-7f3a/tests-fixtures" },
    { id: "tests-contract", parent: "tests", depth: 3, name: "contract", role: "Worker", state: "blocked", goal: "Run the contract suite against the new adapter.", model: "claude-sonnet-5-5", progress: [1, 6], now: "Blocked until charges lands in adapter", spendUsd: 0.21, tokensK: 139, elapsed: "8 m", turns: 11, files: 1, add: 44, del: 0, branch: "conductor/m-7f3a/tests-contract" },
    { id: "docs", parent: "lead", depth: 2, name: "docs", role: "Specialist", state: "stuck", goal: "Update the runbook and CHANGELOG for the new client.", model: "claude-haiku-5-5", progress: [2, 4], now: "Same lint error three runs in a row; stopped itself", waiting: "9 m", spendUsd: 0.5, tokensK: 378, elapsed: "19 m", turns: 60, files: 2, add: 97, del: 31, branch: "conductor/m-7f3a/docs" }
  ];

  // What needs the operator, most urgent first. This is the one list that must never be empty of meaning.
  // "via" names the lead that brought an agent's request to the operator: only a lead asks the operator.
  // Direction B draws it; directions A and C predate the rule and ignore it.
  var attention = [
    { id: "at-1", kind: "approval", project: "ledger-api", team: "m-7f3a", agent: "adapter-refunds", via: "lead", title: "refunds wants to run a database migration", detail: "pnpm prisma migrate dev --name ledger_v2_refunds", age: "3 m" },
    { id: "at-3", kind: "failed", project: "field-notes", team: "m-91be", agent: "retry-harness", via: "lead", title: "retry-harness exited: build broken in its worktree", detail: "metro bundler: cannot resolve ./fixtures/slow", age: "21 m" },
    { id: "at-2", kind: "stuck", project: "ledger-api", team: "m-7f3a", agent: "docs", via: "lead", title: "docs stopped: same lint error three times", detail: "markdownlint MD013 in docs/runbook.md", age: "9 m" },
    { id: "at-4", kind: "review", project: "docs-site", team: "m-55d0", agent: null, title: "Broken links is ready to review", detail: "12 files, +88 −41, link check passing", age: "1 h" },
    { id: "at-5", kind: "capped", project: "pixel-forge", team: "m-0e47", agent: null, title: "Shader cache paused at its $5.00 cap", detail: "3 agents held; raise the cap or recall the team", age: "1 h 48 m" }
  ];

  // One agent in detail: adapter-refunds and its pending approval.
  var detail = {
    agent: "adapter-refunds",
    path: ["ledger-api", "Payments migration", "lead", "adapter", "refunds"],
    worktree: "~/.conductor/worktrees/ledger-api/m-7f3a/adapter-refunds",
    base: "conductor/m-7f3a/adapter @ 4e1c9d2",
    session: "sess_3b7e…a91f",
    checklist: [
      { text: "Read the refund path and list call sites", done: true },
      { text: "Map PaymentsClient.refund to LedgerClient.reverse", done: true },
      { text: "Port partial refunds", done: true },
      { text: "Carry idempotency keys through", done: true },
      { text: "Add refund_reversals table to the schema", done: true },
      { text: "Apply the migration to the dev database", done: false, current: true },
      { text: "Run the refund tests", done: false },
      { text: "Report back to adapter", done: false }
    ],
    approval: {
      id: "ap-118",
      asked: "14:29",
      waiting: "3 m 12 s",
      // The chain of command: the request went up one level at a time, and the lead is the one asking the operator.
      askedBy: "lead",
      chain: [
        { agent: "adapter", at: "14:29:21", verdict: "Passed up", text: "The refund tests cannot run without this table. A scratch database would also do." },
        { agent: "lead", at: "14:29:48", verdict: "Recommends approve", text: "Only the refund path needs the table, and nothing else in the team writes to ledger_dev right now." }
      ],
      teamOption: { key: "Shift A", label: "Approve for the team" },
      action: "Run a shell command",
      command: "pnpm prisma migrate dev --name ledger_v2_refunds",
      cwd: "~/.conductor/worktrees/ledger-api/m-7f3a/adapter-refunds",
      rule: "Bash(pnpm prisma migrate:*) → ask",
      riskClass: "Reaches outside the worktree",
      why: "The refund tests need the refund_reversals table. The schema file is updated; the migration has not been applied.",
      reaches: [
        "Local database ledger_dev on 127.0.0.1:5432 (shared by every worktree of this project)",
        "Creates prisma/migrations/20261212142901_ledger_v2_refunds/ inside the worktree"
      ],
      doesNot: ["Touch any remote", "Leave the machine", "Change files outside its worktree"],
      undo: "Not automatic. The database change stays if the branch is discarded.",
      options: [
        { key: "A", label: "Approve once", tone: "primary" },
        { key: "D", label: "Deny with a note", tone: "plain" },
        { key: "T", label: "Use a scratch database instead", tone: "plain" },
        { key: "P", label: "Pause agent", tone: "plain" }
      ]
    },
    trace: [
      { t: "14:29:08", kind: "ask", text: "Requested approval: pnpm prisma migrate dev --name ledger_v2_refunds" },
      { t: "14:28:51", kind: "edit", text: "Edited prisma/schema.prisma (+18 −0)" },
      { t: "14:27:40", kind: "run", text: "pnpm vitest run src/payments/refund.test.ts — 3 failed, 9 passed" },
      { t: "14:26:12", kind: "edit", text: "Edited src/payments/refund.ts (+64 −41)" },
      { t: "14:24:30", kind: "read", text: "Read src/ledger/client.ts, src/payments/idempotency.ts" },
      { t: "14:22:05", kind: "edit", text: "Edited src/payments/partial-refund.ts (+48 −22)" },
      { t: "14:18:44", kind: "note", text: "Plan: map refund → reverse, keep idempotency key format" },
      { t: "14:18:02", kind: "spawn", text: "Spawned by adapter with a $1.50 / 25 min / no-children budget" }
    ],
    diff: [
      { file: "src/payments/refund.ts", add: 64, del: 41 },
      { file: "src/payments/partial-refund.ts", add: 48, del: 22 },
      { file: "src/payments/idempotency.ts", add: 21, del: 9 },
      { file: "prisma/schema.prisma", add: 18, del: 0 },
      { file: "src/payments/refund.test.ts", add: 52, del: 16 },
      { file: "src/payments/index.ts", add: 9, del: 0 }
    ],
    budget: {
      spend: { used: 0.87, cap: 1.5, unit: "$" },
      time: { used: 11, cap: 25, unit: "min" },
      turns: { used: 41, cap: 80, unit: "turns" },
      children: { used: 0, cap: 0, unit: "children" }
    }
  };

  // Recent events across everything, newest first. One line each; the full trace lives on the agent.
  var events = [
    { t: "14:31", project: "storefront", text: "focus-trap finished: 3 files, tests passing" },
    { t: "14:29", project: "ledger-api", text: "refunds asked for approval" },
    { t: "14:26", project: "ledger-api", text: "webhooks queued: no live slot" },
    { t: "14:23", project: "ledger-api", text: "docs stopped itself after 3 identical failures" },
    { t: "14:21", project: "ledger-api", text: "fixtures merged into tests" },
    { t: "14:11", project: "field-notes", text: "retry-harness failed: build broken" },
    { t: "14:09", project: "ledger-api", text: "schema merged into the team branch" }
  ];

  // Formations: saved team shapes the operator can deploy.
  var formations = [
    { id: "solo", name: "Solo", shape: "1 agent, no children", cap: "$3 · 30 min" },
    { id: "pair", name: "Pair", shape: "Worker + reviewer", cap: "$5 · 45 min" },
    { id: "lead", name: "Lead + specialists", shape: "1 lead, up to 4 specialists, up to 3 workers each", cap: "$10 · 2 h" },
    { id: "sweep", name: "Sweep", shape: "1 lead, up to 8 identical workers, no further splits", cap: "$10 · 1 h" }
  ];

  // One project's queue and history (ledger-api). Only the operator writes to the queue; teams can suggest.
  // Direction B draws these on its project page; directions A and C predate them.
  var queued = { "ledger-api": 4, "storefront": 1, "docs-site": 2, "tide-charts": 1 };
  var queueRun = {
    project: "ledger-api", on: true, started: "13:54", ends: "21:54", away: false,
    missions: { started: 1, max: 3 }
  };
  var queue = [
    { n: 1, goal: "Remove PaymentsClient and its config once nothing imports it", formation: "Pair", cap: "$5 · 45 min", from: "you", added: "13:50", continues: "Payments migration" },
    { n: 2, goal: "Fix the flaky retry test in webhooks/retry.test.ts", formation: "Solo", cap: "$3 · 30 min", from: "repo-pulse · flaky test #398", added: "13:51" },
    { n: 3, goal: "Upgrade Prisma 5 to 6 and fix what breaks", formation: "Lead + specialists", cap: "$10 · 2 h", from: "repo-pulse · 3 dependency updates", added: "11 Dec" },
    { n: 4, goal: "Write the runbook for ledger reconciliation", formation: "Solo", cap: "$3 · 30 min", from: "you", added: "10 Dec" }
  ];
  var suggestions = [
    { text: "Add an index on ledger_entries.account_id: the export query scans the whole table", from: "Ledger export to CSV", when: "11 Dec" },
    { text: "Stream exports over 200 MB, which Ledger export to CSV left out", from: "Ledger export to CSV", when: "11 Dec" }
  ];
  // ending: complete | gaps | notdone. landed: merged | closed.
  var history = [
    { when: "12 Dec 09:10", name: "Idempotency keys for charges", formation: "Lead + specialists", by: "you", ending: "complete", landed: "merged", landedNote: "main, 12 Dec 11:02", files: 14, add: 412, del: 96, spendUsd: 7.2, took: "1 h 12 m" },
    { when: "11 Dec 22:33", name: "Ledger export to CSV", formation: "Lead + specialists", by: "queue run", ending: "gaps", gaps: 1, note: "Left out: streaming for files over 200 MB. 2 requests denied while you were away", landed: "merged", landedNote: "main, 12 Dec 08:40", files: 9, add: 301, del: 22, spendUsd: 6.1, took: "58 m" },
    { when: "11 Dec 22:24", name: "Pin Node 22 in CI and the Dockerfile", formation: "Solo", by: "queue run", ending: "complete", landed: "merged", landedNote: "main, 12 Dec 08:31", files: 3, add: 9, del: 9, spendUsd: 0.84, took: "9 m" },
    { when: "11 Dec 22:00", name: "Request ids on error responses", formation: "Solo", by: "queue run", ending: "complete", landed: "merged", landedNote: "main, 12 Dec 08:29", files: 6, add: 74, del: 12, spendUsd: 1.92, took: "24 m" },
    { when: "10 Dec 16:05", name: "Replace moment with date-fns", formation: "Pair", by: "you", ending: "notdone", note: "Stopped at its $5 cap with 31 of 58 call sites done", landed: "closed", landedNote: "branch kept", files: 31, add: 188, del: 190, spendUsd: 5.0, took: "44 m" },
    { when: "9 Dec 11:20", name: "Typed config loader", formation: "Pair", by: "you", ending: "complete", landed: "merged", landedNote: "main, 9 Dec 14:15", files: 5, add: 131, del: 64, spendUsd: 2.35, took: "31 m" }
  ];
  var lastRun = { when: "11 Dec, 22:00 to 23:31", goals: 3, complete: 2, gaps: 1, notdone: 0, denied: 2, spendUsd: 8.86, stopped: "queue empty" };

  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function childrenOf(id) { return agents.filter(function (a) { return a.parent === id; }); }

  window.DEMO = {
    STATES: STATES, global: global, projects: projects, teams: teams, agents: agents,
    attention: attention, detail: detail, events: events, formations: formations,
    queued: queued, queueRun: queueRun, queue: queue, suggestions: suggestions, history: history, lastRun: lastRun,
    project: function (id) { return byId(projects, id); },
    team: function (id) { return byId(teams, id); },
    agent: function (id) { return byId(agents, id); },
    childrenOf: childrenOf
  };
})();
