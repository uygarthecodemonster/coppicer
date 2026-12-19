// The panel of a colony, which its domes open: what its workflow is for, how it goes, when it starts, who works there,
// and every button that a workflow has.
import { html } from "../html.js";
import { icon } from "../icons.js";
import { button, isOpen, meter, running } from "../parts.js";
import { times } from "../sheets.js";
import { count, daily, lasted, runState, short, when } from "../words.js";

const RESTS = ["paused", "pausing"];
/** What the tools of a camp do, here as buttons. `data-tool` says which one it is. */
const tool = (what, label, sign, kind = "") => html`<button type="button" class="${kind}" data-tool="${what}">${icon(sign)}<span>${label}</span></button>`;

const STATES = { ask: "Needs you", wrong: "Stuck", live: "At work", done: "Done", todo: "Waits" };

function person({ id, title, role, state, says, map }, path) {
  const inside = html`<i></i><b>${title}</b><span>${says || role || (state === "todo" ? "" : STATES[state])}</span>`;
  const href = map ?? (path && `${path}/${id}`);
  return html`<li class="${state}" data-key="${id}">${href ? html`<a href="${href}" title="${STATES[state]}">${inside}</a>` : html`<p>${inside}</p>`}</li>`;
}

const past = ({ id, state, startedAt, endedAt }) => html`<li class="${{ done: "done", failed: "wrong", stuck: "wrong", asking: "ask" }[state] ?? (isOpen({ state }) ? "live" : "todo")}" data-key="${id}">
  <a href="/r/${id}"><i></i><b>${runState(state)}</b><span>${when(startedAt)}${endedAt && `, ${lasted(startedAt, endedAt)}`}</span></a></li>`;

/** When it starts, with everything that changes that. */
function arrangements({ id, on, at, after, next }, name) {
  const starts = at ? daily(at).replace("every", "Every") : after ? `When ${name(after)} is done` : "Only when you start it";
  return html`<section><h3>When it starts</h3>
    <p>${on ? html`<b>${starts}</b>${next && `. Next: ${when(next)}`}` : html`<b>Switched off</b>. It doesn't start by itself.`}</p>
    <form class="row" data-do="time" data-workflow="${id}">${times(at)}<button>Save</button></form>
    <div class="row">${button("set", on ? "Switch it off" : "Switch it on", { sign: "power", workflow: id, field: "on", value: JSON.stringify(!on) })}${at && button("set", "No fixed time", { sign: "x", workflow: id, field: "at", value: "null" })}</div></section>`;
}

/** `team` is the camp as the Moon shows it, and `line` is its workflow as the first page knows it. */
export function hub(team, line, name = (id) => id) {
  const { run, steps, path, tone, sub } = team;
  const busy = Boolean(run && isOpen(run));
  const rests = busy && RESTS.includes(run.state);
  const need = steps.find(({ state }) => state === tone && (tone === "ask" || tone === "wrong"));
  const done = steps.filter(({ state }) => state === "done").length;
  return html`<div class="half"><h2>${team.name}</h2>
    ${line.about && html`<p>${line.about}</p>`}
    ${need ? html`<a class="button main ${tone}" href="${path}/${need.id}">${icon("hand")}<span>${sub}</span></a>` : html`<p class="now ${tone}"><i></i>${sub}</p>`}
    <div class="row">${!busy && tool("start", "Start", "play", "main")}${rests && tool("start", "Go on", "play", "main")}${busy && !rests && run.state !== "stuck" && tool("pause", "Pause", "pause")}${busy && tool("stop", "Stop", "power", "danger")}
      ${path && tool("telescope", "History", "clock")}${line.shelf && tool("shelf", "Shelf", "box")}${tool("workshop", "Settings", "sliders")}</div>
    <dl class="meters">${meter("Steps", done, { of: steps.length, part: steps.length > 0 ? done / steps.length : 0 })}${run?.startedAt && meter(busy ? "Time" : "Took", running(run.startedAt, run.endedAt))}${run?.tokens > 0 && meter("Tokens", short(run.tokens))}${meter("Runs", line.runs)}</dl>
    ${arrangements(line, name)}
    ${line.history.length > 0 && html`<section><h3>Latest runs</h3><ul class="crew">${line.history.slice(0, 5).map(past)}</ul></section>`}
    <div class="row">${button("put-away", "Hide or delete", { kind: "bare", sign: "trash", workflow: line.id })}</div></div>
    <section class="half"><h3>${count(steps.length, "member")}</h3><ul class="crew">${steps.map((step) => person(step, path))}</ul></section>`;
}
