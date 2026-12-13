# Concept: the game design

Coppicer is a command center for real coding agents. The operator sends teams into their own repositories, the teams split their work into a tree, and the operator steers by exception. This document says what the game is. Evidence for each borrowed pattern is in [RESEARCH.md](RESEARCH.md) sections 3, 4 and 6.

One rule comes before the rest: **the game is in the structure and the controls, not in the decoration.** What strategy games are good at is letting one person command many units without losing track. That is the part worth taking.

## 1. The metaphor

| Game idea | In Coppicer | What is real underneath |
|---|---|---|
| **Map** | All of the operator's projects on one screen | The repositories repo-pulse knows about |
| **Territory** | One project | A git repository on disk |
| **Plot** | The place one agent works | A git worktree on its own branch |
| **Unit** | One agent | One Claude Code session, in one worktree, with one goal |
| **Team** | The tree of units working on one goal | One mission and every agent it spawned |
| **Formation** | A saved team shape | A template: roles, how far it may split, budgets |
| **Resources** | Budgets | Money, tokens, time, live slots, total agents, depth |
| **Orders** | A goal given to a team or a unit | The prompt, plus the budget it may spend |
| **Report** | What a unit hands back | A fixed-shape result: summary, status, checks run, open questions |
| **Intel** | What is failing, stale or open | Read-only signals from repo-pulse |

Unit ranks follow depth in the tree, because depth is what limits a unit:

- **Lead** (level 1) plans, splits and integrates. One per team.
- **Specialist** (level 2) owns one part and may split it once.
- **Worker** (level 3) does one thing and cannot spawn.

The interface uses the real words. Labels say project, agent, branch, worktree, diff, merge. "Territory", "unit" and "plot" are design vocabulary for this document; they explain how the screen is organised and do not need to appear on it. Words the metaphor adds are kept only where no real word exists: team, formation, hold, recall.

### Formations

A formation fixes a team's shape and its caps before anything starts, so that deploying is one decision.

| Formation | Shape | Default budget |
|---|---|---|
| Solo | One agent, no children | $3, 30 min |
| Pair | A worker and a reviewer | $5, 45 min |
| Lead + specialists | One lead, up to four specialists, each with up to three workers, inside the cap on total agents | $10, 2 h |
| Sweep | One lead, up to eight identical workers, no further splits | $10, 1 h |

The operator can save a team that worked as a new formation.

### Resources

Seven resources, always on screen as used and remaining, in the unit that actually constrains ([RESEARCH.md](RESEARCH.md) 3.3):

| Resource | Scope | Behaves like |
|---|---|---|
| Plan usage | Per usage source, shared with the operator's own work | Food shared with the player: agents stop starting at their share, and wait when the plan runs out |
| Spend | Per team and per day | Gold: runs out, and the team holds. On a plan it is a size at API prices, not money |
| Tokens | Per team | The meter that binds when nothing is billed by use |
| Time | Per team and per agent | A turn clock |
| Live slots | Per team and global | Supply: a full cap queues the next unit |
| Total agents | Per team | Population cap |
| Depth | Per team | A tech limit: at the cap, units cannot split |

Children draw from their parent's remainder. Defaults and enforcement are in [SAFETY.md](SAFETY.md).

## 2. The core verbs

Ten verbs. Each has a key and a visible button with the key on it ([RESEARCH.md](RESEARCH.md) 3.1).

| Verb | Key | What really happens | Who can do it |
|---|---|---|---|
| **Create team** | `N` | Pick a project and a formation; nothing runs yet | Operator |
| **Queue** | `Q` | Put a goal on the project's queue instead of starting it now, with its formation and budget. Nothing runs | Operator only. No agent can add, change or reorder a goal |
| **Assign goal** | `G` | Give the team its goal and budget, review, confirm. The lead starts. On a running unit the same key redirects it: the operator's message becomes the unit's next instruction | Operator |
| **Split** | `S` | A unit proposes dividing its task into parts. Each part becomes a child with a slice of the budget | The unit itself, or the operator telling a unit to split |
| **Spawn** | `W` | Add one child to a unit, in a new worktree branched from the parent's branch | A unit (through `spawn_worker`), or the operator |
| **Pause** | `P`, `H` | Hold: the unit stops at its next tool call and keeps its session. `P` holds or releases the selection (a unit, a subtree, a team); `H` holds or releases everything | Operator. Coppicer holds a team by itself when a cap is reached |
| **Approve** | `A` / `D` | Decide a gated action: approve once, approve for the team, or deny with a note that travels back to the agent | The operator, for a lead's request. A parent answers its own children, within what the operator has permitted the team |
| **Merge** | `M` | Fold a finished child's branch into its parent's branch. At the top, fold the team branch into a local branch of the operator's choice | A parent merges its own children. Only the operator merges the team result |
| **Recall** | `R` | End a unit gracefully: it writes its report, its branch and worktree are kept | Operator, or a parent recalling its own child |
| **Kill** | `X` | End the process now. No report. The worktree is kept for inspection | Operator only. A cap never kills: it holds the team or makes the agent Stuck |

Around the verbs: `Space` jumps to the next item that needs the operator, `J` and `K` move through rows, `Enter` opens the selection, and `Shift`+`X` is the global kill switch. The three mockup directions use this one key map.

Four distinctions the interface must keep clear:

- **Hold is reversible, recall and kill are not.** Hold is the safe default for "something looks off".
- **Recall keeps the work, kill keeps only the files.** A recalled unit explains itself.
- **The operator answers leads; everyone else answers to their parent.** An agent below the lead takes its approvals and its questions to the agent above it. No agent can permit what the operator has not permitted to its team ([SAFETY.md](SAFETY.md) limit 6).
- **Merging into a real branch belongs to the operator alone.** No agent can do it, whatever its rank.

Selection works as in a strategy game: click one, drag or shift-click several, double-click to take every agent in the same state, number keys to save and recall a selection. A verb applies to the whole selection. Verbs that do not apply are shown disabled, not hidden, so the command card never rearranges itself.

## 3. The loop

### The thirty-second loop

This is what the operator does most. It must work with one hand on the keyboard.

1. **Glance.** The "Needs you" counter says how many decisions are waiting. If it is zero, there is nothing to do.
2. **Jump.** `Space` goes to the top of the queue, which is ranked by urgency. Games jump to the newest alert ([RESEARCH.md](RESEARCH.md) 3.4); ranking is a deliberate change, because here the oldest approval is the one costing the most.
3. **Read the packet.** For an approval: which agent needs it, what the agents above it recommend, the exact command, where it runs, what it reaches, what cannot be undone. For a failure: what failed, how often, the last lines. For a review: what changed and what was checked.
4. **Decide.** One key: approve, deny with a note, hold, recall, open the diff.
5. **Next.** `Space` again. When the counter is gone, look away.

### The mission loop

1. **Scout.** The map shows what repo-pulse reports: a failing check, stale pull requests, an idle project.
2. **Deploy.** Create a team, pick a formation, assign the goal, confirm the budget. Or queue the goal for later.
3. **Watch it grow.** The lead plans and splits. The tree appears as it is spawned. Nothing here needs the operator.
4. **Decide by exception.** The thirty-second loop, whenever the counter is not zero.
5. **Integrate.** Children report up; parents merge them and run their checks. The operator can hold, redirect or recall any subtree.
6. **Land.** The team result arrives as a branch and an evidence packet. The operator reviews, merges it locally, and pushes by hand if they want it on a remote.
7. **Keep the shape.** If the team worked, save it as a formation.

### The project's queue and history

Each project keeps one list of goals in two parts.

- **The queue** is what waits. A goal is in the operator's own words, with a formation and a budget, and the operator sets the order. A goal can be marked "continues the one before", which makes it start from that goal's result and not from the project's base branch.
- **The history** is everything that ran: the goal, the team, how it ended, what was left undone, the branch it produced and whether that was merged, the usage, the time, and a link to the evidence. Nothing is removed from it.
- **Only the operator writes to the queue.** A link from repo-pulse can prefill a goal, and the operator chooses "Add to queue" or "Send now". An agent cannot add a goal, change one or reorder them.
- **Agents may suggest, and nothing more.** A team that notices work outside its goal lists it in its report as a suggested follow-up. It appears with the result, and one key puts it on the queue. If the operator does nothing, it stays a line in the history.

**Running the queue.** The operator can turn on a run for a project and walk away. Coppicer then starts the queued goals one after another, inside bounds set for that run: how many missions, until when, and the usual caps. It never adds a goal. While it runs, the project shows "Queue running", how far it is, and when it ends. When the operator returns, one list says how each goal ended and what was left undone. The rules are in [SAFETY.md](SAFETY.md) limit 11.

The reason for the rules on who writes goals: a system that writes its own goals can take a project somewhere the operator never chose, one reasonable step at a time. Here every goal that runs is one the operator wrote or accepted.

### What "winning" is

A goal that lands as reviewed, passing work, inside its budget, having asked for the operator only when it had to. A mission that could not finish everything says exactly which pieces are missing and why: it ends complete, complete with gaps, or not completed, and never silently. The interface shows exactly those things at the end of a mission and nothing that is not real: no score.

## 4. Four zoom levels

Four levels and no more ([RESEARCH.md](RESEARCH.md) 6.2). Each answers one question. The same verbs work at every level, on whatever is selected ([RESEARCH.md](RESEARCH.md) 3.5).

| Level | Question | Shown | Left out |
|---|---|---|---|
| **1. All projects** | Where am I needed, and what is it costing? | Each project: worst state of its agents, counts by state, spend against cap, the repo-pulse signal. Global spend, live slots and the attention queue | Individual agents' activity; any log |
| **2. One project** | What is happening in this repository? | The project's queue of goals, its running teams, and its history, each team with its state, spend and result. What repo-pulse reports for the project. Its branches and worktrees | Individual agents' activity |
| **3. One team** | What is this team doing, and which part is slow, blocked or expensive? | The team's tree: every agent's state, one line of what it is doing now, checklist progress, spend. The team's budgets. Lenses over the same tree: state, spend, age, files touched. A time lane showing when each agent started and stopped | Transcripts; diffs; other teams |
| **4. One agent** | What exactly is it asking, or what went wrong? | The approval packet or failure first. Then lineage, checklist, budget, files changed, a one-line-per-step trace. The full transcript on request | Everything else, dimmed but present |

A project with one team opens straight on that team, so levels 2 and 3 are one step. The mockups show this case: their demo project has one team, and their "one project" view is the team's tree. Direction B also draws level 2 as its own page, with the project's queue and history.

Rules across levels:

- **State bubbles up.** A project shows the most urgent state among its agents. A collapsed subtree shows counts by state and is never collapsed while it holds something waiting or failed ([RESEARCH.md](RESEARCH.md) 4.3).
- **The outline is always available.** Whatever the main view draws, the same tree can be read as indented rows, because rows are better for finding what needs attention ([RESEARCH.md](RESEARCH.md) 4.4).
- **Zooming never loses the selection.**

## 5. How waiting and failure demand attention

### A fixed vocabulary

Thirteen states, the same words and icons everywhere. Five need the operator; eight do not. This table is the one definition; the other documents refer to it.

| State | Needs the operator | Meaning | The action |
|---|---|---|---|
| Needs approval | Yes, through the lead | A gated action is waiting | Approve or deny |
| Failed | Yes, through the lead | The agent exited with an error | Read why; respawn it, recall it, or finish by hand |
| Stuck | Yes, through the lead | It stopped and waits for an answer: the same failure repeated, no progress for too long, or its own budget ran out | Reply, raise its cap, or recall |
| Ready to review | Yes | The lead reported, the checks passed, and the team's result is waiting | Review and merge |
| Paused at budget | Yes | A mission cap was reached and the whole team is held | Raise the cap or recall |
| Working | No | Its session is running | Nothing |
| Waiting on its team | No | It has nothing to do until a child reports | Nothing; it resumes itself |
| Blocked | No | It needs another agent's work, which has not reached its branch yet | Nothing; it clears itself |
| Queued | No | Admitted, and waiting for a live slot | Nothing |
| Held | No | The operator paused it | Release it when ready |
| Done | No | It reported and the report was accepted. Whether its branch has been merged is a separate fact, shown beside the state | Nothing |
| Stopped | No | Recalled or killed | Nothing; its worktree is kept |
| Idle | No | A project with no team | Optional: send a team |

Ready to review and Paused at budget describe a team; Idle describes a project; the rest describe one agent.

**Through the lead.** Below the lead, an agent that needs approval, is stuck or has failed goes to its parent first. The parent answers an approval or passes it up. It repairs a stuck or failed child itself, by answering, replacing it, taking the piece over or leaving it out as a recorded gap, and passes it up only when it can do none of these. It needs the operator, carries colour and enters the queue only when the lead brings it, or when it is the lead's own. The rule and its limits are in [SAFETY.md](SAFETY.md) limit 6. "Finished" is never inferred from silence: every state comes from an event the session or Coppicer produced.

What each state holds:

| State | Key | Stored as | Holds a live slot | Running time counts |
|---|---|---|---|---|
| Needs approval | `approval` | Task `WAITING_APPROVAL` | Yes | No |
| Failed | `failed` | Task `FAILED` | No | No |
| Stuck | `stuck` | Task `STUCK` (new) | Yes | No |
| Ready to review | `review` | Mission `REVIEW` (new) | No | No |
| Paused at budget | `capped` | Mission `HELD` (new), with the cap as its cause | No | No, and the mission's clock stops |
| Working | `working` | Task `RUNNING` | Yes | Yes |
| Waiting on its team | `waiting` | Task `PARKED` (new), waiting for its children | No | No |
| Blocked | `blocked` | Task `PARKED`, waiting for a named agent | No | No |
| Queued | `queued` | Task `QUEUED` | No | No |
| Held | `held` | Task `HELD` (new) | No | No |
| Done | `done` | Task `COMPLETED` | No | No |
| Stopped | `stopped` | Task `CANCELLED`, with recalled or killed as its cause | No | No |
| Idle | `idle` | No mission | Not applicable | Not applicable |

The rule behind the slot column: **an agent holds a live slot while it is running or waiting for an answer to something it asked**, an approval or a reply when it is stuck.

- Waiting for other agents' work never holds a slot. If it did, a lead and four specialists waiting on their workers would use five of six slots, and a tree could starve itself.
- Waiting for an answer does hold one, on purpose, whoever has to give it. A team with unanswered questions stops growing, so the number of agents cannot run far ahead of the operator's attention ([RESEARCH.md](RESEARCH.md) 6.1).
- A failed agent gives its slot back, because nothing will resume it. A held agent gives its slot back and queues for one when released.

In the mockups' team, four working agents, one waiting for approval and one stuck hold the six slots, which is why `webhooks` is queued.

The mockups were drawn with ten of these states. Waiting on its team, Held and Stopped were added after review and are not in them yet. Directions A and C also show the earlier approval rule, in which a worker's request goes straight to the operator. Direction B was redrawn to show a request arriving through the lead.

### How they surface

- **One queue, ranked by the action required.** Approvals first, because an agent is blocked and the clock is running. Then failed and stuck. Then reviews. Then budget holds. Within a rank, oldest first. Each entry shows how long it has waited.
- **The operator hears only from leads.** A request from deeper in the tree appears once, under its lead, naming the agent that needs it.
- **State by exception.** The eight states that need nothing are grey. Only the five states that need the operator carry colour, always with an icon and a word ([RESEARCH.md](RESEARCH.md) 6.2).
- **Conditions and events are kept apart.** "3 agents queued for a slot" is a standing condition: one line, which clears itself. "refunds wants to run a migration" is an event that needs a decision ([RESEARCH.md](RESEARCH.md) 3.4).
- **Only two things interrupt.** A browser notification fires for a new approval request and for a mission reaching a cap. Everything else waits in the queue.
- **Peek before switching.** Hovering a queue entry shows the agent's last lines, so the operator can tell whether it is worth the trip ([RESEARCH.md](RESEARCH.md) 3.4).
- **Waiting has a deadline.** An unanswered approval is denied after a set time and the agent is told. A team at its budget cap stays held; it never resumes by itself. A team paused because the plan ran out resumes when the plan's window resets.
- **A stall rule makes "stuck" visible.** The same command failing the same way three times, or ten minutes of running time with no file change and no progress on the agent's own task list, moves an agent to Stuck. Only time spent Working counts, so waiting is never mistaken for a stall.
- **A limit on work awaiting review.** When three results are waiting for review, creating another team asks for confirmation. The operator's reviewing capacity is the bottleneck, so the interface says so ([RESEARCH.md](RESEARCH.md) 6.1).

## 6. Where the metaphor must not get in the way

An earlier project of the same author already taught this lesson: its floor view drew agents as office employees. The rule behind it, that every motion comes from real state, is right. The characters added nothing a row would not show. The command center keeps the rule and stops there.

| Rule | Reason |
|---|---|
| **Real things keep their real names.** Branch, worktree, commit, diff, merge, test | The operator will act on these in a terminal a minute later |
| **Position always means something, and stays put.** Projects are grouped by owner and ordered by need; tree nodes are ordered by spawn time | A map whose coordinates mean nothing is decoration, and one that reshuffles destroys the operator's memory of it |
| **No simulated time.** There is hold, and there is no fast-forward | Agent time is real compute and real money |
| **No rewards.** No points, levels, streaks, achievements or end-of-mission scores | Every number on screen must be something real: merged, passing, spent |
| **No characters.** No avatars, no faces, no idle animation | A still frame must carry everything; motion is reserved for a change that needs a decision |
| **Nothing is hidden for effect.** No fog, no reveal | The operator is accountable for what the agents do and must be able to see all of it |
| **The approval packet is plain.** Exact command in a monospace face, plain language, no theming | This is the moment where a mistake costs something |
| **The kill switch is plain and always in the same place** | It has to work when the operator is alarmed |
| **Everything is reachable as rows and by keyboard.** The map and the tree are lenses, not the only door | Lists win for finding; a broken layout must never block an action |
| **Text can be copied; paths open in the editor; a terminal opens in the worktree** | The operator will often finish something by hand |
| **Sound is off by default.** At most one sound, for a new approval request | Routine sounds are tuned out within a day |
| **No tutorial.** The first screen can be acted on | Tutorials are skipped |
| **The metaphor never costs speed.** No transition blocks input | Triage should take seconds |
| **No override of safety for speed.** There is no "ignore approvals" mode | The game equivalent exists to be a risk the player chooses; here the risk is the operator's repositories |

When a game idea and one of these rules disagree, the rule wins.
