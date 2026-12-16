# Coppicer runs

Runs your workflows on your own computer, on a schedule or by hand, and shows them on one calm page. The page tells you when something needs you. Everything else is one click deeper.

It's plain TypeScript on Node's own modules, without runtime dependencies.

## Start it

```sh
pnpm install
pnpm start
```

It opens a page on `http://127.0.0.1:4310`. Keep the terminal open: closing it closes Coppicer. Running the command again only opens the page. Runs that were going on when Coppicer closed continue at the next start.

**Practice run** comes with it. It uses no AI and changes nothing, and it can go wrong in every way a real workflow can.

Your own files are in `~/.coppicer`: the workflows in `workflows/`, what runs made in `runs/`, and the record in `runs.db`. `COPPICER_HOME` and `COPPICER_PORT` change the folder and the port.

## Changing what goes wrong

**Change something** asks what should be different and for how long:

| You choose | What happens |
| --- | --- |
| Only this time | The step runs again with your words. Nothing is kept. |
| Always, in this step | It becomes a rule for that step. |
| Always, in all steps of the workflow | It becomes a rule for the workflow. |
| Always, in every workflow | It becomes a rule everywhere. |

Agents get the rules at the start of every step. The Rules page says whether things still went wrong after a rule, and takes it back with one click. A workflow's settings (start time, instructions, tries, limits) can be changed on the page too. Those changes are kept apart from the workflow's file, so each can be undone.

A step that is ordinary code can't follow words. For those the page gives you a note to paste into Claude Code.

## Writing a workflow

A workflow is a folder in `~/.coppicer/workflows/` with a `workflow.json` and the programs it names. See [`workflows/practice`](workflows/practice) for a complete one.

```json
{
  "id": "news",
  "name": "Morning news",
  "at": "07:30",
  "doneBy": "08:00",
  "steps": [
    { "id": "read", "title": "Read the news", "by": "agent", "program": ["node", "read.mjs"], "instructions": "Pick three stories." },
    { "id": "send", "title": "Send it", "by": "code", "program": ["python", "send.py"], "once": true }
  ]
}
```

| Setting | Meaning | Default |
| --- | --- | --- |
| `at` | Local time of the daily start. A start that was missed is made up for on the same day. | by hand |
| `doneBy` | When today's run isn't finished by then, the page says so. | no alarm |
| `by` | `agent` if the step can follow instructions and rules, else `code`. | |
| `tries` | How often a step is tried before it comes to you. | 2 |
| `quietSeconds` | A step that says nothing for this long is ended. | 300 |
| `limitMinutes` | The longest a step may take. | 60 |
| `once` | The step is never repeated by itself, for anything that posts or sends. | `false` |

A step's program talks to Coppicer with one JSON object per line. The first line on its standard input has everything it needs:

```json
{"type":"start","run":"…","workflow":"news","step":"read","attempt":1,"choice":null,"folder":"…","instructions":"…","rules":["…"],"notes":["…"],"answers":{},"earlier":{"read":["…"]}}
```

`folder` is where it puts its files, `notes` has your words for this step and what went wrong before, and `earlier` lists the files of the steps before it. Later lines can be `message`, `answer`, `pause` and `resume`.

It may print:

| Line | Meaning |
| --- | --- |
| `{"type":"activity","text":"Reading"}` | What it's doing now. |
| `{"type":"file","name":"a.png","title":"The picture"}` | A file it put in `folder`. Pictures, videos, sounds and texts are shown. |
| `{"type":"check","name":"Short enough","result":"pass"}` | `pass`, `warn` or `fail`, with `evidence` in plain words. A `fail` fails the step. |
| `{"type":"ask","key":"size","question":"How big?","options":["Small","Big"]}` | Waits for you. The answer comes as `{"type":"answer","key":"size","choice":"Big"}`. |
| `{"type":"reply","text":"Will do"}` | Its reply to your message. |
| `{"type":"problem","text":"No connection"}` | Why it failed. Follow it with an exit code other than 0. |
| `{"type":"paused"}` | It stopped because you pressed Pause. A program that can't do this is paused before the next step. |
| `{"type":"alive"}` | It's still working and has nothing to say. |

Any other output is kept as it is. The step worked if the program ends with exit code 0 and no check failed.

Two things to know about a step that is marked `once`:

- If Coppicer closes in the middle of it, nobody knows whether it finished. It isn't repeated, and the page asks you to look.
- If you do an earlier step again, a `once` step that already worked is skipped.

## Who can reach it

The server listens on this computer only. A browser gets in with a link that works once and for ten minutes; the command makes it. Requests with another host name, from another site or without the browser's cookie are refused, so a web page you visit can't start or steer anything.

A workflow's programs run as you, with your rights. They aren't in a sandbox, so only add workflows you trust. They get a short list of environment variables and none of the keys in your shell.
