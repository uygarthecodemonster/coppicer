# Coppicer runs

A control room for teams of agents on your own computer. A workflow is a team: each member does one job, gets the results it needs from the others and passes on its own. Coppicer runs the team, on a schedule or by hand, and shows who works on what, what they hand each other and where it needs you.

It's plain TypeScript on Node's own modules, without runtime dependencies.

## Start it

```sh
pnpm install
pnpm start
```

It opens a page on `http://127.0.0.1:4310`. Keep the terminal open: closing it closes Coppicer. Running the command again only opens the page. Runs that were going on when Coppicer closed continue at the next start.

### As an app

On Windows, Coppicer can have an icon and run without a terminal:

```sh
pnpm app
```

This puts Coppicer on your desktop and in the start menu, and starts it when you log in, so that workflows run on time. The icon opens it in a window of its own, with Edge or Chrome. Run the same command after an update.

Closing the window doesn't stop the workflows. To stop everything, press `Ctrl K` and choose **Close Coppicer**. `pnpm app remove` takes the icons and the start at login away again.

The buttons on the page also work from a terminal, for scripts and for agents that look after your workflows:

```
node dist/main.js start <workflow> [choice]   starts it now, with one of its choices if you name it
node dist/main.js time <workflow> "01:00, 13:00"  sets when it starts by itself, as the page does
node dist/main.js set <workflow> <setting> <value>  turns one of the settings that the workflow offers
node dist/main.js again <run> <step>      lets a step start again, with a note for it as a last word if you like
node dist/main.js end <run>               stops a run
node dist/main.js stop                    closes Coppicer
```

What it says without a terminal is in `~/.coppicer/coppicer.log`.

Your own files are in `~/.coppicer`: the workflows in `workflows/`, what runs made in `runs/`, and the record in `runs.db`. `COPPICER_HOME` and `COPPICER_PORT` change the folder and the port.

When a step asks you something or can't go on, your desktop shows a message, also when the page is closed. `COPPICER_ALERTS=off` turns that off.

## The page

The page has two looks, and `G` changes between them: the Moon and the flat map. They show the same and can do the same.

### The Moon

Every workflow is a colony on the ground around the ship, and so is every Claude Code session that works. The colonies of one [project](#projects) stand together as a village with one colour, so the Moon stays easy to read when there are many. A ring of light shows how far a village reaches, and a line leads from the ring up to its name and what happens there.

- Astronauts are AIs and the small robots are programs. They walk around freely and go to a tool that fits their work when it's their turn. They carry results to whoever needs them next. Whoever waits for you has a yellow exclamation mark.
- You see from far away which colonies are at work. Light flows around their ring and in arches from whoever is done to whoever goes on, their domes are lit, and everybody is quick. In a colony that rests the lights are out, its ring is faint, and people sit around the lamp, nap or stroll.
- The space shuttle in the middle is home. Nobody works there, but whoever is free may walk up the ramp to its platform and spend some time in the rooms of its open hold.
- A workflow with a shelf has a rack in its colony, with one can for everything that waits there, in the colour of the colony that made it. Whoever finishes something new carries it over and puts it in, also from another workflow that saves into the same folder. A lamp blinks under what has its time already. When it is out, somebody puts it into the tube next to the rack and it flies to the Earth.
- Click the name of a village to open the page of its project. Click a colony to get closer, and its dome to go inside. Click the ship to go into the base. Both are described under [The rooms](#the-rooms).
- Click somebody in a colony to see their work. What you can do for them stands on the ground next to them. `Esc` goes back.
- Everything else is a thing on the ground, too: the radio tower for what needs you, the small rocket for the next start, the button that holds everything, the stone that leads to the workshop, and the garden and the solar panels that lead to the numbers, and the lander that leads to all projects. Each colony has buttons to start and stop it, a telescope to look back, a workbench that leads to its dials and a rack that leads to its shelf.

It needs a window of at least 900 pixels and WebGL 2. Without them the page shows the flat map.

### The rooms

The ship is the base, and each of its decks is a room about everything together. It only shows what every kind of work has. The decks at the left are the menu, and the bar on top says what starts next and whether something needs you.

| Room | What is there |
| --- | --- |
| Overview | One sentence that says whether all is well. Below it is a card for everything that needs you, in plain words and with one button, and then one line for each project: what it does now, how its last ten runs ended, and the number that matters most for it. |
| Numbers | Runs and tokens of the last two weeks, day by day and for each workflow, and what went wrong lately. |
| History | Every run, the newest first. Click one to open it. |
| Workshop | Your rules, the lever that holds everything, and the workflows you put away. |

A project has a page of its own, at `/p/<project>`: its own numbers, its workflows, and what it keeps on its shelf.

The dome of a colony has the same for one workflow: **Now** with a desk for every member and the buttons to start, pause and stop it, **History**, **Shelf**, **Numbers** with its own ones first, and **Dials**. The dials are its start times as clocks, its switches as levers and every setting of its `workflow.json` as something to turn. A change is saved at once and counts from the next step that starts.

A program of the shelf can say more about a thing for these rooms: `due` is when it goes out, and a point called `views` is how often it was seen.

The furniture is drawn by the same engine as the Moon, behind the page. A part of the page says with `data-fur` what stands there, so both always fit. With the flat map the same rooms are plain sheets, at `/base` and at `/w/<workflow>/now`.

### The flat map

The first page has every team with what each member does right now, what needs you, the traffic between agents and today's runs. Click a team to see it from above.

Every agent is a round token. The picture in it says what the agent does now, and so does its colour:

| Colour | What it does |
| --- | --- |
| Blue | Looks something up: reads a file, searches or is on the web |
| Pink | Writes or changes a file |
| Lime | Runs a command or a program |
| White | Thinks, or leads others |

The ring around the token gets one piece for each thing the agent did, so a full, colourful ring has done a lot. A check mark is done, an hourglass waits for somebody, and an amber hand waits for you. Small dots around a token are its own helpers. A square heart is a program and a round one an AI.

- **Who is at work** has the leader in the middle and everybody else around it. Whoever works is big, whoever is done is small.
- **Who passes to whom** shows the way of the results. Each one travels along its wire with its title, and amber is work that was sent back.
- The list at the side tells what everyone does, the newest on top. Click an agent to see only its work: its live log, the data it got and passed on, its files and its instructions. `Esc` goes back to everyone.
- The map always fits everybody and never moves by itself. You can drag and zoom it, and `0` shows everybody again.
- Drag over the line of time to see the run as it was at that moment, or play it again.

### What Claude Code does

Coppicer also shows the sessions of Claude Code on this computer: each one with its agents and swarms, what they do and what they hand back. It only reads Claude Code's own files, so it can't steer a session. A session that you delete in Claude disappears here as well. **Remove** hides one only in Coppicer, until somebody works in it again.

The switch on the first page shows everything, only your workflows or only Claude Code. `COPPICER_CLAUDE=off` turns this part off.

`Ctrl K` opens a bar that finds every agent, workflow and button. A sentence typed there can be told to the agent you look at, or kept as a rule.

**Small window** (`W`) stays on top of your other programs. It shows who works and lets you answer questions without opening the page. It needs Chrome or Edge.

Every button has a key. Press `?` for the list, and `Space` to go to the next thing that needs you.

The page keeps still when your system asks for less motion.

The Moon is drawn with [three.js](https://threejs.org), which is in `ui/moon` with its licence (MIT). Its typeface is Coppicer's own: `ui/fonts/pixel.py` has every letter as a small picture and makes the font file.

## Changing what goes wrong

**Change something** asks what should be different and for how long:

| You choose | What happens |
| --- | --- |
| Only this time | The step runs again with your words. Nothing is kept. |
| Always, for this agent | It becomes a rule for that step. |
| Always, for the whole team | It becomes a rule for the workflow. |
| Always, in every workflow | It becomes a rule everywhere. |

Agents get the rules at the start of every step. The Rules page says whether things still went wrong after a rule, and takes it back with one click. A workflow's settings can be changed on the page too: its start time, the instructions, tries and limits of its steps, and whatever the workflow itself offers under **What you can adjust**. Those changes are kept apart from the workflow's file, so each can be undone.

A step that is ordinary code can't follow words. For those the page gives you a note to paste into Claude Code.

## Hiding and deleting a workflow

The bin next to a workflow's **Start** button asks which of the two you want. Both are also in its settings and in the bar behind `Ctrl K`.

- **Hide** takes it off the first page, and it stops starting by itself. It waits under **hidden**, below your workflows, until you bring it back. A start that it missed isn't made up for.
- **Delete** removes its folder, all its runs with their files, and your rules and settings for it. Coppicer keeps no copy.

A workflow that is at work has to be stopped first. When you removed a workflow's folder yourself, its old runs can still be deleted under **hidden**.

## Writing a workflow

A workflow is a folder in `~/.coppicer/workflows/` with a `workflow.json` and the programs it names. [`test/practice`](test/practice) is a complete one: a team of ten that the tests use.

```json
{
  "id": "news",
  "name": "Morning news",
  "at": "07:30",
  "doneBy": "08:00",
  "steps": [
    { "id": "read", "title": "Reader", "role": "Finds stories", "by": "code", "program": ["node", "read.mjs"] },
    { "id": "pick", "title": "Editor", "role": "Lead", "by": "agent", "model": "haiku", "instructions": "Pick three stories." },
    { "id": "check", "title": "Checker", "by": "code", "program": ["node", "check.mjs"], "needs": ["read", "pick"], "under": "pick" },
    { "id": "send", "title": "Sender", "by": "code", "program": ["python", "send.py"], "once": true }
  ]
}
```

| Setting | Meaning | Default |
| --- | --- | --- |
| `at` | Local time of the daily start, or several: `["09:00", "21:00"]`. A start that was missed is made up for on the same day, but of several only the newest one. | by hand |
| `weekday` | The only day of the week on which it starts by itself: `"sunday"`. | every day |
| `doneBy` | When today's first run isn't finished by then, the page says so. | no alarm |
| `after` | The workflow whose result starts this one. Its first steps get that result. | |
| `project` | What it belongs to. Workflows with the same project are one line, one page and one village. See below. | stands alone |
| `saves` | Folders where it puts finished work, whole or seen from the workflow's own folder. See below. | none |
| `shelf` | A program that lists what the workflow keeps ready, such as finished films: `["node", "list.mjs"]`. It prints `{ "items": [{ "id", "title", "state", "note", "picture", "film" }] }`, where `state` is `ready`, `next` (it has its time), `out`, `held` or `away`. | no shelf |
| `figures` | A program that tells the workflow's own numbers. See below. | none |
| `move` | A program that gives a thing on the shelf another time. See below. | none |
| `lookout` | A program that sees whether there is something to do before the next start. See below. | none |
| `slots` | How many steps may work at the same time. | 4 |
| `needs` | The steps whose results it gets. It starts when all of them are done. | the step before it |
| `under` | The step that leads it. When it can't go on, its lead is asked before you. | you |
| `role` | What it is in its team, in a few words. | |
| `rounds` | How often it may send work back to the same step. | 3 |
| `by` | `agent` if the step can follow instructions and rules, else `code`. | |
| `tries` | How often a step is tried before it comes to you. | 2 |
| `quietSeconds` | A step that says nothing for this long is ended. | 300 |
| `limitMinutes` | The longest a step may take. | 60 |
| `once` | The step is never repeated by itself, for anything that posts or sends. | `false` |

### Projects

Workflows that belong together name the same project, such as a studio that makes films and a workflow that posts them. A name is enough, nothing has to be made first.

Coppicer knows how often a workflow ran and how it ended, but not what matters for it: how many films are ready, how many fixes wait, whether a site is up. Its own program says that, up to four numbers, the most important one first:

```json
"project": "Channel one",
"figures": ["node", "figures.mjs"]
```

```json
{ "figures": [
  { "name": "films ready", "value": 3 },
  { "name": "goes out next", "at": "2026-01-05T20:00:00Z" },
  { "name": "titles wait for you", "value": 2, "yours": true }
] }
```

`at` is a moment, which the page says as "today 21:00". `yours` marks a number that waits for you. It turns yellow, and it is the one that stands in the line of the project. The program runs in the workflow's folder when somebody looks at Coppicer and the numbers are older than five minutes, or a run ended since.

### A shelf whose things can be moved

A thing on the shelf that has its time may say `"due"` (a moment) and `"moves": true`. With `"move": ["node", "move.mjs"]` its window then gets a field for another time. The program gets the thing's id and the new moment behind its own words, and prints `{ "said": "It goes out tomorrow at 09:00" }`, or `{ "problem": "…" }` when it can't. It has 90 seconds, and it isn't called while the workflow works.

### Work that doesn't wait for a time of day

Some work begins somewhere else: you moved a post by hand, somebody opened an issue. `"lookout": ["node", "look.mjs"]` names a program that is asked every five minutes. It only looks, and prints `{}`, or `{ "start": "You moved a film" }` when there is something to do. Then a run begins, with that sentence as its reason. The same sentence twice in a row starts one run only, so a thing that a run can't settle doesn't start it again and again. It isn't asked while the workflow works, is paused, hidden or switched off.

### What you can adjust

A workflow can offer settings of its own, such as when a post goes out or how long a film may be. They stand first on its settings page, and what you choose there lies on top of the file like every other change.

```json
"settings": [
  { "id": "times", "title": "Posts go out at", "kind": "times", "value": "09:00, 21:00" },
  { "id": "video", "title": "Post the video", "kind": "switch", "value": true },
  { "id": "limit", "title": "Stop at", "about": "How much of the week may be used.", "kind": "number", "min": 10, "max": 95, "unit": "%", "value": 80 },
  { "id": "voice", "title": "Voice", "kind": "choice", "options": [{ "id": "low", "title": "A low one" }, { "id": "high", "title": "A high one" }], "value": "low" }
]
```

Every step gets the values that count now as `settings` in its first line, by their ids. `node dist/main.js set <workflow> <setting> <value>` does the same as the page.

### Finished work goes into git

A workflow that builds something names its folders: `"saves": ["~/work/reports"]`. After every step that ends well, Coppicer commits what is new in them, with the step's result as the message. When the run ends, it pushes the branch to where it belongs. It commits nothing outside these folders, leaves out what `.gitignore` names, runs your git hooks, and never forces a push. When something can't be saved, the first page says why, and the next run tries again.

### A step that is a Claude Code session

Leave out `program` and name a `model`. Coppicer then starts a `claude` session with your plan, the step's instructions and rules, and the results it needs.

| Setting | Meaning | Default |
| --- | --- | --- |
| `model` | A model name that Claude Code knows, such as `haiku` or `sonnet`. | |
| `tools` | The tools it may use, such as `["Read", "WebSearch"]`. | none |
| `folders` | Folders of your computer that its file tools may go into, such as `["~/Documents"]`. `["~"]` is your whole home folder. | only the files it's given |
| `shape` | A JSON schema. The step passes on data of that shape. | plain text |

The session loads none of your settings, plugins or connected services, and it can't ask for more rights. Its file tools never open what usually holds keys and passwords: `.env` files, `.ssh`, key files and the profiles of browsers. That doesn't hold for `Bash` and `PowerShell`: a step with one of them can do whatever you can do on this computer, so give it only to a step that can't work without it. If it leads others, it's also asked what to do when one of them fails.

### A step that is a program

A step's program talks to Coppicer with one JSON object per line. The first line on its standard input has everything it needs:

```json
{"type":"start","mode":"work","run":"…","workflow":"news","step":"check","title":"Checker","role":null,"attempt":1,"choice":null,"trigger":"schedule","folder":"…","instructions":"…","settings":{},"rules":["…"],"notes":["…"],"answers":{},"inputs":{"pick":{"title":"Three stories","data":{},"files":["…"]}},"about":null,"claude":null}
```

`folder` is where it puts its files. `inputs` has the results it needs, by the step that made them. `notes` has words for this step: yours, its lead's, and those of a step that sent the work back. Later lines can be `message`, `answer`, `pause` and `resume`.

With `"mode":"repair"` a lead is asked about the failed step in `about`. It answers with `decide` and ends.

It may print:

| Line | Meaning |
| --- | --- |
| `{"type":"output","title":"Three stories","data":{}}` | The result that it passes on. `data` is any JSON. |
| `{"type":"back","to":"pick","note":"Too long"}` | Sends the work back to a step whose result it needs. That step works again with the note, and so does everyone after it. |
| `{"type":"decide","redo":true,"note":"Use fewer"}` | A lead's answer to `repair`. With `"redo":false` the trouble goes to the next lead, and in the end to you. |
| `{"type":"helper","who":"a","title":"Scout 1","task":"…"}` | It sent out a helper. `helper-done` with `who`, `ok` and `report` ends it. `activity` and `said` can name the helper in `who`. |
| `{"type":"usage","tokens":1200,"model":"haiku"}` | What it used. |
| `{"type":"activity","text":"Reading","done":2,"total":5}` | What it's doing now. `done` and `total` are optional, and so is `act`, the kind of thing: `r` reads, `s` searches, `b` is on the web, `w` writes, `x` runs something, `a` leads others, `t` thinks. |
| `{"type":"file","name":"a.png","title":"The picture"}` | A file it put in `folder`. Pictures, videos, sounds and texts are shown. |
| `{"type":"check","name":"Short enough","result":"pass"}` | `pass`, `warn` or `fail`, with `evidence` in plain words. A `fail` fails the step. |
| `{"type":"ask","key":"size","question":"How big?","options":["Small","Big"]}` | Waits for you. The answer comes as `{"type":"answer","key":"size","choice":"Big"}`. |
| the same with `"pick":[{"id":"a","title":"Old logs","about":"The chat stays","how":"deleted","bytes":5,"part":"Safe","picked":true}]` | A list to pick from, with at most 60 things that each have their own `id`. Only `id` and `title` are needed. The first option is about the things that you picked, and the answer names them: `"picked":["a"]`. Any other option leaves all of them alone. `"danger":true` makes the button of the first one red. The list is in the room of the workflow, and everywhere else there is only a way to it. |
| `{"type":"reply","text":"Will do"}` | Its reply to your message. |
| `{"type":"problem","text":"No connection"}` | Why it failed. Follow it with an exit code other than 0. |
| `{"type":"paused"}` | It stopped because you pressed Pause. A program that can't do this is paused before the next step. |
| `{"type":"alive"}` | It's still working and has nothing to say. |

The start message says in `trigger` what started the run: `hand`, `schedule`, `workflow` or `lookout`. With `hand` you are there, so a program may ask what it wouldn't ask at night.

Any other output is kept as it is. The step worked if the program ends with exit code 0 and no check failed. Programs in JavaScript can use [`agents/step.mjs`](agents/step.mjs) for the talking.

Two things to know about a step that is marked `once`:

- If Coppicer closes in the middle of it, nobody knows whether it finished. It isn't repeated, and the page asks you to look.
- If you do an earlier step again, a `once` step that already worked is skipped.

## Who can reach it

The server listens on this computer only. A browser gets in with a link that works once and for ten minutes; the command makes it. Requests with another host name, from another site or without the browser's cookie are refused, so a web page you visit can't start or steer anything.

A workflow's programs run as you, with your rights. They aren't in a sandbox, so only add workflows you trust. They get a short list of environment variables and none of the keys in your shell.
