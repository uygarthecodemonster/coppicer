# Mockup review

Three directions, the same three views, the same synthetic data. This file scores each direction against the checklist in [RESEARCH.md section 6.4](../RESEARCH.md#64-mockup-critique-checklist), says what each one gets right and wrong, and recommends one.

## Recommendation

**Build direction B, the flight strips, as the frame. Take the tree from direction C as a second lens on the project view, and the command card from direction A in place of B's selection bar. Drop the map.**

The reasons are in [Why B](#why-b). The main risk of this choice is in [What could make this wrong](#what-could-make-this-wrong).

## How the review was done

- All eighteen screenshots in `screenshots/` were read against the 28 questions. They were taken by `screenshot.cjs` at 1440 by 900 in both themes; the run reported no page errors, no network requests and no horizontal overflow.
- Question 11 was tested by blurring every screenshot and looking at which region stays visible.
- The mockups are static. Nothing was tested with a person, no key is wired, and nothing moves. Questions that need behaviour (12, 24, 25, 27) are answered from the layout, and say so.
- After the scoring, an independent review of the documents changed some rules and the demo data was corrected to match (queue order, two formations, one key, one figure). The screenshots were retaken and re-read; no score changed.
- Contrast was measured only for direction B, on rendered text, by the script its author ran: 4.5:1 or better in both themes. Directions A and C were not measured, and no direction had its icons and borders measured. Questions 16 and 17 are therefore open for A and C.

## The screenshots

| View | A, tactical map | B, flight strips | C, living tree |
|---|---|---|---|
| All projects | [light](screenshots/a-tactical-map-overview-light.png), [dark](screenshots/a-tactical-map-overview-dark.png) | [light](screenshots/b-flight-strips-overview-light.png), [dark](screenshots/b-flight-strips-overview-dark.png) | [light](screenshots/c-living-tree-overview-light.png), [dark](screenshots/c-living-tree-overview-dark.png) |
| One project, live tree | [light](screenshots/a-tactical-map-project-light.png), [dark](screenshots/a-tactical-map-project-dark.png) | [light](screenshots/b-flight-strips-project-light.png), [dark](screenshots/b-flight-strips-project-dark.png) | [light](screenshots/c-living-tree-project-light.png), [dark](screenshots/c-living-tree-project-dark.png) |
| One agent, approval | [light](screenshots/a-tactical-map-agent-light.png), [dark](screenshots/a-tactical-map-agent-dark.png) | [light](screenshots/b-flight-strips-agent-light.png), [dark](screenshots/b-flight-strips-agent-dark.png) | [light](screenshots/c-living-tree-agent-light.png), [dark](screenshots/c-living-tree-agent-dark.png) |

The project view is where the three differ most:

**A, tactical map**

![Direction A, project view](screenshots/a-tactical-map-project-light.png)

**B, flight strips**

![Direction B, project view](screenshots/b-flight-strips-project-dark.png)

**C, living tree**

![Direction C, project view](screenshots/c-living-tree-project-dark.png)

## Scores

Yes, partly or no, for the direction as a whole. Where the views differ, the note says which.

### Attention

| # | Question | A | B | C | Note |
|---|---|---|---|---|---|
| 1 | Who needs the human, within 3 seconds | yes | yes | yes | All three keep a "Needs you" queue and a count in the top bar on every view |
| 2 | Blocked-on-you first, with a waiting time | yes | yes | yes | B also shows the age of the oldest item in the queue header |
| 3 | Working, waiting, stalled, failed, done distinct | yes | yes | yes | Icon, word and colour together in all three |
| 4 | Time since last progress on every agent | no | partly | no | A and C show run time, and a waiting time only on flagged agents. B's time lane shows when each agent ran and stopped, but states no "last progress" figure |
| 5 | State clear with logs hidden | yes | yes | yes | |
| 6 | Every status implies a next action | partly | yes | partly | B prints the actions on every queue item (open, reply, respawn, review diff, raise cap). A and C show them on the first item only |
| 7 | What done means, and what was checked | partly | partly | partly | All show a checklist count and the agent's own list. None states the acceptance test or what Conductor verified |
| 8 | Session state apart from result state | no | yes | no | Only B has a result column: merged into which branch and when, or unmerged on its own branch |
| 9 | Review-queue depth visible | no | no | no | The limit of three unreviewed results in [SAFETY.md](../SAFETY.md) has no meter anywhere |
| 10 | Cost per agent, total, and what remains | yes | yes | yes | B alone prints what is left ("$8.58 left") beside what is spent |
| 11 | Blurred, the attention queue dominates | partly | partly | no | See [the blur test](#the-blur-test) |
| 12 | Holds at 20 agents | no | partly | no | A fits five plots in a row. C fits five full nodes in a column. B needs 46 px a row, so 20 agents scroll, which a list survives and a drawing does not |
| 13 | Every interruption needs a decision now | yes | yes | yes | All three separate the queue from a "no action needed" list. B's "Standing" list sits directly under the queue and could be read as part of it |

### Look

| # | Question | A | B | C | Note |
|---|---|---|---|---|---|
| 14 | Colour only for state | yes | yes | yes | B is the strictest: the field is grey and every coloured mark is a state |
| 15 | State readable in greyscale | yes | yes | yes | Every state has its own icon and its own word |
| 16 | Text contrast 4.5:1 and 3:1 | not measured | yes | not measured | In C's agent view the dimmed tree chips look close to the limit |
| 17 | Icons and borders 3:1 | not measured | not measured | not measured | |
| 18 | No gradients, glows or blur without data | partly | yes | partly | None has a gradient, glow or shadow. A's chart-paper grid and C's dotted plot background carry no data |
| 19 | Like items in aligned rows, not cards | no | yes | no | A's plots and C's nodes are cards. That is the cost of drawing the tree |
| 20 | Every chart answers a stated question | yes | partly | partly | B's time lane has a small legend and no stated question. C's small trees for the four teams without agent data are drawn from counts, not from a real tree |
| 21 | Three text levels, nothing centred | partly | partly | partly | Each uses four or more levels. C centres the empty-plot text |
| 22 | One icon set, no emoji | yes | yes | yes | Lucide throughout |

### Game metaphor

| # | Question | A | B | C | Note |
|---|---|---|---|---|---|
| 23 | Position means something and stays put | partly | partly | yes | A's regions group projects by owner, but where a project sits inside a region means nothing. B sorts projects by need, so rows move when state changes; its outline is stable. C's columns are depth and its order is spawn order, at every zoom level |
| 24 | A still frame carries everything | yes | yes | yes | True by default: no direction has any motion |
| 25 | Motion only for state changes that need attention | not shown | not shown | not shown | Motion is undesigned in all three |
| 26 | No points, experience, streaks, confetti | yes | yes | yes | |
| 27 | Five most frequent actions on keys, keys shown | yes | yes | yes | Shown, not wired. All three now use the key map in [CONCEPT.md](../CONCEPT.md) |
| 28 | A newcomer can act without a tutorial | partly | partly | partly | A's command card names every verb and says why a dashed one is unavailable. C has a "Reading the sheet" legend on the overview, and none on the agent view. B is the densest and explains the least |

### Count

| | A | B | C |
|---|---|---|---|
| Yes | 13 | 17 | 13 |
| Partly | 7 | 8 | 7 |
| No | 5 | 1 | 6 |
| Not measured or not shown | 3 | 2 | 3 |

The count treats every question as equal, which they are not. It is a summary of the tables, not the argument.

### The blur test

Each screenshot was blurred until no text could be read.

- **All projects.** In B the only saturated shapes left are the state blocks down the left edge of the queue, so the queue wins. In A the eye is split between the coloured project rings on the map and the first queue item. In C colour is spread over seven cards and the queue, and nothing wins.
- **One project.** In none of the three does the queue win. In A the selected plot and the stuck plot outweigh it. In B the selection band across the outline outweighs it, and that band marks what is selected, not what needs the operator. In C the node that needs approval is the strongest shape on the screen, and the queue is second: the right thing is loudest, but not in the queue.
- **One agent.** In all three the approval header is the strongest shape, as it should be.

## Direction A, the tactical map

Projects are territories on a chart, agents are units on plots, and a command bar is fixed along the bottom.

**What works**

- The command card. Nine verbs in a fixed three-by-three grid, each with its key, each either available or dashed with a short reason ("no child budget", "depth 3 of 3"). [RESEARCH.md section 3.1](../RESEARCH.md) found that every command needs a key and a visible button with the key on it, because the visible button is what teaches the key. A's card does that for all nine verbs at once, and it is the most learnable control surface of the three.
- Selection is the organising idea. The bottom band always describes the selected territory or unit, with its budgets, so the caps are in view whenever a verb is.
- The project view reads as ranks: lead, specialists, workers in three rows, with each plot labelled by its worktree.
- The approval view states what the command reaches, what it does not, and that undo is not automatic.

**What does not**

- The map invents a geography. A repository has no position, so the place of a project on the chart means nothing (question 23), and seven projects use a full screen that a table uses a third of. This is the "map where position means nothing" entry in [RESEARCH.md section 6.3](../RESEARCH.md), where the cited study found that spatial layouts slowed retrieval as the number of items rose.
- The bottom band costs 182 px on every view, including the agent view, where it repeats what the page above it already says.
- Five plots fill a row. A sweep of eight workers does not fit, and the default cap is twelve agents.
- Result state is missing: a done plot does not say whether its branch was merged.
- It is the direction most likely to drift into decoration. Chart paper and contour rings are harmless here, but they are the first step toward art that carries no data.

## Direction B, the flight strips

Dense rows on a quiet field, the queue down the left edge, an outline of the team with a time lane.

**What works**

- The queue is the heaviest thing on the overview, and every item carries its own actions and keys. This is the loop in [CONCEPT.md](../CONCEPT.md): Space, decide, next.
- The overview is a table sorted by what needs the operator, with one row for each project: repo-pulse's signal, the team, its state, agents by state, spend against cap. A project without a team has "Send a team" in the row. Twenty projects fit.
- It is the only direction that separates what an agent is doing from what happened to its work (question 8). "Done" and "merged into the team branch at 14:09" are different facts, and only B shows both.
- The time lane shows when each agent ran, stopped and queued, which is the nearest any direction comes to "time since last progress".
- Multi-selection and saved groups (`Ctrl`+`1` to `9`) are in the layout. Two workers are selected in the project view, and the verb bar says why Split and Spawn are off.
- The approval view has a "what each answer does" table, and says that no answer by 14:44 means deny.
- Colour is state and nothing else, and text contrast was measured.

**What does not**

- It does not look like a tree. The outline is a tree, but indentation does not show growth, and the brief asks for "a living tree I can see and steer". This is B's real weakness.
- It is the least game-like to look at. The game is in the loop and the keys, not in the picture, and that claim is untested.
- On the project view the queue is a narrow column, and the selection band outweighs it.
- The time lane has no stated question, and its legend is small.
- Project rows move when state changes, because the table is sorted by need.
- A newcomer gets the least help.
- Two things in the approval view are not in the demo data and are not yet in the design documents: the wording of the "what each answer does" table, and "the 14:44 deadline is suspended" when the agent is paused. Both are reasonable, and both need a decision before they are built.

## Direction C, the living tree

The tree as a drawing that grows from left to right, at three levels of detail.

**What works**

- The tree is the picture. Columns are depth, order is spawn order, connectors carry state (solid for working, dashed for queued or blocked, broken for failed, orange for "needs you"). The depth cap is a drawn line that the tree visibly reaches.
- The same shape at every zoom level. The overview shows each team as a small tree, the project view as full nodes, the agent view as the same tree dimmed with one node opened in place. This is semantic zoom as [RESEARCH.md section 4](../RESEARCH.md) describes it, and it is the only direction where position is fully stable (question 23).
- It is the only direction that shows what the positioning claims: work growing as a tree. No tool in [COMPETITORS.md](../COMPETITORS.md) shows that.
- The approval opens inside the tree, so the operator never loses where the agent sits.
- The overview has a legend for states, connectors, formations and keys.

**What does not**

- It does not hold at the caps. Five full nodes fill a column at 1440 by 900. Twelve agents need the compact node, and 24 need scrolling in two directions.
- Nodes are cards, so nothing aligns down the screen. Comparing spend or progress across ten agents means reading ten cards.
- Tree and queue compete for the eye on the overview, and the queue column is 296 px wide.
- No result state: "merged" appears only in a node's status sentence.
- Only the first queue item carries its actions.
- The small trees for the four teams without agent data are drawn from counts, so they are illustrations, not data.
- At 1280 wide the approval body scrolls inside its panel.

## Why B

1. **It wins on the job the operator does most.** The thirty-second loop in [CONCEPT.md](../CONCEPT.md) is: see what needs you, decide, move on. B's queue is the heaviest region on the overview, every item carries its actions, and the table behind it is sorted by need. A and C make the operator look at a picture first.
2. **It is the only one that holds at the limits in [SAFETY.md](../SAFETY.md).** Twelve agents in a mission and sixteen live across missions fit in rows. They do not fit on plots or as full nodes.
3. **It shows result state.** Whether work was merged is the fact that decides if a mission is finished, and the other two do not show it.
4. **Its weaknesses can be fixed by adding. The others' cannot.** B lacks a tree picture and a learnable verb surface; C and A have exactly those, and both fit inside B's frame. A's map and C's card layout are structural: fixing them means replacing them.
5. **The research points this way.** [RESEARCH.md section 4.4](../RESEARCH.md) cites studies in which indented lists were better for finding things and graphs better for understanding relationships, and concludes with two synchronised views of one tree: an outline for "what needs me" and a drawing for structure and steering. [Section 6.2](../RESEARCH.md) adds that cards are worse than rows for comparing like items. B puts the outline first and leaves room for the drawing where it earns its place.

### What to take from the others

- **From C, the tree as a lens on the project view.** One toggle switches the outline for C's left-to-right tree: same agents, same selection, same verbs. The tree is the view for structure and for steering a subtree; the outline is the view for comparing and for many agents. C's small tree also fits in B's overview as one column, drawn from real data only.
- **From C, the drawn depth cap and the stateful connectors.** Both make a limit visible before it is hit.
- **From A, the command card.** It replaces B's selection bar: nine verbs in fixed places, each with its key, each saying why it is unavailable. It appears when something is selected, not as a permanent band.
- **From A, the "reaches" and "does not" lists in the approval.** B has them as well; A's wording is the plainest.
- **Not the map.** Projects stay a sorted table.

### What all three still owe

These fail in every direction and go into the first build, whichever direction is chosen:

1. Time since last progress on every agent (question 4). The stall rule in [SAFETY.md](../SAFETY.md) depends on that figure, so it should be on screen.
2. A meter for the review queue against its limit of three (question 9).
3. What done means for each agent, and what Conductor checked (question 7).
4. Actions on every queue item, not just the first (question 6). B already does this.
5. Motion (question 25). Nothing moves in any mockup. The rule in [CONCEPT.md](../CONCEPT.md) is that motion is reserved for a change that needs a decision; it needs designing, with a reduced-motion fallback.
6. Measured contrast for icons and borders (question 17).
7. A first-run state: no projects, no teams, no keys learned (question 28).
8. A test with more data: twenty projects, a twelve-agent mission, three missions at once.
9. The states added after the mockups were drawn: Waiting on its team, Held and Stopped ([CONCEPT.md](../CONCEPT.md) section 5). The mockups show ten of the thirteen.
10. The approval chain. A and C show a worker asking the operator directly. Under the rule adopted afterwards ([SAFETY.md](../SAFETY.md) limit 6), the request arrives from the lead, names the worker, carries what each agent above it recommended, and offers "approve for the team" among the answers. B was redrawn to show this after the scoring: its queue says which lead is asking, its outline says who passed a request up, and its approval view puts each answer beside what it does. The scores above were not redone for the redrawn views.
11. A project with several teams. The mockups' project has one. B now draws the project level as its own page; A and C do not.
12. What was decided after the mockups: the project's queue and history, a running queue, the three endings of a mission with its gaps, and the plan-usage meter. B has a page for the first three, drawn after the scoring and not scored. The plan-usage meter is drawn nowhere: the mockups show dollars as the main resource, and on a plan the main one is the agents' share of the plan's window.

## What could make this wrong

- **B may not feel like commanding anything.** The brief asks for a strategy game, not an operations console. The argument that the feeling comes from the loop, the keys and the selection is from the research, and no one has tried it. The cheapest test is a clickable version of B's project view with the tree lens and the command card, driven by the demo data, before any agent is wired up. If the operator ends up living in the tree lens, the default should flip to it, which makes the result C's project view inside B's frame.
- **The choice of default lens is a preference, not a finding.** Outline first or tree first on the project view is listed as an open question for the operator.
- **A single reviewer scored these.** The scores were made by the author of the brief the mockups were built from, reading screenshots. A second reading by someone who has not seen the documents would be worth more than refining these tables.
