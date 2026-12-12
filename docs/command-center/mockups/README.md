# Command center mockups

Static HTML, no build step and no server. Open [index.html](index.html) in a browser.

Three visual directions show the same three views from the same data, so they can be compared like for like:

| Folder | Direction |
|---|---|
| `a-tactical-map/` | Projects as territories on a chart, agents as units on plots, a fixed command bar |
| `b-flight-strips/` | Dense rows on a quiet field, colour only for what needs the operator, an outline with a time lane |
| `c-living-tree/` | The tree as a drawing that grows left to right, at three levels of detail |

Each has `overview.html` (all projects), `project.html` (one project with its live team tree) and `agent.html` (one agent with its approval request). Direction B shows that request arriving through the team's lead, which is the rule in [SAFETY.md](../SAFETY.md) limit 6. A and C were drawn before that rule and show the worker asking the operator directly.

Direction B has a fourth page, `queue.html`: one project with its queue of goals, a running queue run, what teams suggested, and its history with how each goal ended ([CONCEPT.md](../CONCEPT.md) section 3, [SAFETY.md](../SAFETY.md) limit 11). Its other pages name all four zoom levels in the top bar. A and C do not have this page. Add `?theme=light` or `?theme=dark` to the address, or use the toggle on the page.

The critique against the research, and the recommendation, are in [REVIEW.md](REVIEW.md). The screenshots it refers to are in `screenshots/`.

## What is shared

| File | What it is |
|---|---|
| `shared/demo-data.js` | The synthetic data: seven invented projects, five teams, a ten-agent tree three levels deep, an attention queue, one pending approval |
| `shared/icons.js` | The icons the mockups use, from Lucide |
| `shared/fonts.css`, `shared/fonts/` | Open-licence fonts, latin subset |

Nothing here is real. No project, path, command or figure comes from an actual repository.

## Licences

- Fonts: Barlow, Barlow Condensed, IBM Plex Sans, IBM Plex Mono, Archivo, JetBrains Mono, DM Mono. All SIL Open Font License 1.1; each family's licence is in `shared/fonts/`.
- Icons: Lucide, ISC licence, in `shared/LICENSE-lucide.txt`.
- No art, logo, typeface or screenshot from any game or product is used.

## Retaking the screenshots

The script needs `playwright-core`, which is not a dependency of this workspace. Install it anywhere outside the repository and point `NODE_PATH` at it:

```bash
npm install --prefix /path/to/scratch playwright-core
NODE_PATH=/path/to/scratch/node_modules node docs/command-center/mockups/screenshot.cjs
```

It writes twenty files (three directions, three views, two themes, plus B's queue page) at 1440 by 900 into `screenshots/`, and fails if a page logs an error, requests anything from the network or is wider than the viewport.
