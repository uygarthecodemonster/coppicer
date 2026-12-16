// One run: the map of its agents, the one that is looked at, and the line of time.
import { data } from "./data.js";
import { html } from "./html.js";
import { icon } from "./icons.js";
import { UNIT, bestFlow, crewOf, returnPath, tree, unitHeight } from "./layout.js";
import { button, isOpen, key, meter, running, sign, wireKind } from "./parts.js";
import { scaleOf, timeline } from "./timeline.js";
import { addressOf, ago, between, clock, count, eventLine, nextLine, runState, short, size, speaker, unitLine, unitState, when } from "./words.js";

const isLead = (run, step) => run.steps.some(({ under }) => under === step.id);
const redo = (run, step, options) => button(step.once && step.worked ? "ask-redo" : "redo", options.label, { ...options, run: run.id, step: step.id });

function progress({ done, total, state }) {
  if (!total || state !== "working") return null;
  const cells = Math.min(total, 12);
  return html`<span class="cells" aria-hidden="true">${Array.from({ length: cells }, (_, index) => html`<i class="${index < Math.round((done / total) * cells) && "full"}"></i>`)}</span>`;
}

/** How high an agent stands when the map leans: whoever does something, or needs something, is closer to the eye. */
const RISE = { working: 70, paused: 70, consulting: 85, asking: 100, stuck: 100, failed: 60, ok: 16, todo: 4, skipped: 4 };
const STOREY = 120;

/** One agent on the map. */
function unit(step, run, { x, y, z, width, height }, chosen) {
  const state = unitState(step, run);
  const crew = crewOf(step);
  return html`<a class="unit ${state.kind} ${chosen && "chosen"} ${step.opens && "echo"} ${step.map && "swarm"}" data-kind="${state.kind}" data-key="${step.id}" data-nav data-x="${x}" data-y="${y}" data-z="${z}" data-w="${width}" data-h="${height}" href="${step.map ?? addressOf(run, step.opens ?? step.id)}" draggable="false" ${chosen && html`aria-current="true"`}>
    <span class="name">${sign(state.kind, { lead: isLead(run, step), by: step.by })}<b>${step.title}</b></span>
    <span class="what"><em data-key="${state.label}">${state.label}</em><span class="role">${step.role ?? ""}</span></span>
    <span class="doing">${unitLine(step, run)}</span>
    ${!step.opens && html`<span class="foot">${progress(step) ?? (step.output?.size ? html`<span class="passed">${icon("database", 12)}${size(step.output.size)}</span>` : html`<span>${step.model ?? (step.by === "agent" ? "agent" : "code")}</span>`)}<span>${step.attempt > 1 && `try ${step.attempt} `}${step.startedAt && running(step.startedAt, step.endedAt)}</span></span>`}
    ${step.helpers.length > 0 && html`<span class="crew">${crew.map((helper) => html`<span class="${helper.state}" data-key="${helper.who}"><i></i><b>${helper.title}</b> ${helper.state === "working" ? (helper.now ?? helper.task) : "reported back"}</span>`)}${step.helpers.length > crew.length && html`<span><i></i>${step.helpers.length - crew.length} more</span>`}</span>`}</a>`;
}

/** A wire says who passes on how much to whom. The light reads it from here. */
const wire = ({ from, to, path }, name, kind, chosen, { size: much, title } = {}) =>
  html`<path class="wire ${kind}" data-wire="${name}" data-from="${from}" data-to="${to}" data-kind="${kind}" ${much && html`data-size="${much}"`} ${(chosen === from || chosen === to) && html`data-chosen`} d="${path}">${title && html`<title>${title}</title>`}</path>`;

function flowMap(run, chosen, room) {
  const layout = bestFlow(run.flow ?? run.steps, room.width, room.height, UNIT, unitHeight);
  const steps = new Map((run.flow ?? run.steps).map((step) => [step.id, step]));
  const wires = layout.wires.map((line) => {
    const source = steps.get(line.from);
    return wire(line, `${line.from}>${line.to}`, wireKind(source.output ? "ok" : source.state, steps.get(line.to).state, source.settled), chosen, { size: source.output?.size });
  });
  const pairs = Map.groupBy(run.backs, ({ from, to }) => `${from}>${to}`);
  const backs = [...pairs].map(([pair, list]) => {
    const [{ from, to }] = list;
    const path = returnPath(layout, from, to);
    return path && wire({ from, to, path }, pair, "back", chosen, { title: `Sent back ${count(list.length, "time")}` });
  });
  return { width: layout.width, height: layout.height, place: new Map(layout.nodes.map((node) => [node.id, { ...node, z: RISE[unitState(steps.get(node.id), run).kind] ?? 0 }])), wires: [...wires, ...backs], labels: [] };
}

function teamMap(run, chosen) {
  const layout = tree(run.steps);
  const steps = new Map(run.steps.map((step) => [step.id, step]));
  const heightOf = (level) => (layout.levels.length - level) * STOREY;
  const wires = layout.wires.map((line) => {
    const { state } = steps.get(line.to);
    return wire(line, `${line.from}/${line.to}`, { todo: "todo", consulting: "back", working: "live" }[state] ?? "passed", chosen);
  });
  const you = layout.nodes.find(({ id }) => id === "you");
  const labels = [
    html`<p class="you" data-key="you" data-x="${you.x}" data-y="${you.y}" data-z="${heightOf(0)}" data-w="${you.width}" data-h="${you.height}">${icon("target", 18)}<b>You</b><em>${run.steps.some((step) => step.ask || step.state === "stuck") ? "asked" : run.state === "rest" ? "your turn" : "not needed"}</em></p>`,
    ...layout.levels.slice(1).map((level, index) => html`<p class="level" data-key="level-${index}" data-x="10" data-y="${level.top}" data-z="${heightOf(index + 1)}">Level ${index + 1}</p>`),
  ];
  return { width: layout.width, height: layout.height, place: new Map(layout.nodes.map((node) => [node.id, { ...node, z: heightOf(node.level) }])), wires, labels };
}

const EDGE = 9;
function stage(run, chosen, { lens, deep, follow, pinned }, room) {
  // The lead is connected to everybody, so its wires only stand out when the operator chose it.
  const marked = run.watched && !pinned ? null : chosen;
  const { width, height, place, wires, labels } = lens === "team" ? teamMap(run, marked) : flowMap(run, marked, room);
  const at = place.get(chosen);
  return html`<section class="stage ${deep && "deep"}" aria-label="The agents of this run" data-run="${run.id}" data-lens="${lens}" data-width="${width}" data-height="${height}" ${follow && html`data-follow`} ${pinned && html`data-pinned="${chosen}"`}>
    <div class="sky" data-own></div>
    <div class="world"><svg class="wires" width="${width}" height="${height}" aria-hidden="true">${wires}</svg>
      ${labels}<i class="frame" data-key="frame" data-x="${at.x - EDGE}" data-y="${at.y - EDGE}" data-z="${at.z}" data-w="${at.width + 2 * EDGE}" data-h="${at.height + 2 * EDGE}"></i>
      ${(lens === "team" ? run.steps : (run.flow ?? run.steps)).map((step) => unit(step, run, place.get(step.id), step.id === chosen))}<div class="parcels" data-own></div></div>
  </section>
  <div class="free">
    <div class="switch lens">${button("lens", "Flow of work", { kind: lens === "flow" ? "on" : "", sign: "workflow", hot: "f", lens: "flow" })}${button("lens", "Chain of command", { kind: lens === "team" ? "on" : "", sign: "network", hot: "c", lens: "team" })}</div>
    <div class="switch zoom">${button("deep", "3D", { tip: "See the map in 3D", kind: deep ? "on" : "", sign: "box", hot: "3" })}${button("zoom", "", { tip: "Zoom out", sign: "minus", hot: "-", by: "0.8" })}<output class="scale"></output>${button("zoom", "", { tip: "Zoom in", sign: "plus", hot: "+", by: "1.25" })}${button("fit", "Whole map", { kind: follow ? "" : "on", hot: "0" })}${button("close", "Follow", { tip: "Follow the work with the camera", kind: follow ? "on" : "", sign: "eye", hot: "g" })}</div>
    <ul class="legend"><li class="passed">passed on</li><li class="live">in use now</li>${!run.watched && html`<li class="back">sent back</li>`}</ul>
  </div>`;
}

export const fileUrl = (runId, stepId, file) => `/api/runs/${runId}/files/${stepId}/${file.attempt}/${file.name}`;

function shownFile(runId, stepId, file, texts) {
  const url = fileUrl(runId, stepId, file);
  const content = {
    picture: html`<a href="${url}" target="_blank"><img src="${url}" alt="${file.title}"></a>`,
    video: html`<video src="${url}" controls preload="metadata"></video>`,
    sound: html`<audio src="${url}" controls></audio>`,
    text: html`<pre>${texts.get(url)}</pre>`,
  }[file.kind];
  return html`<figure data-key="${url}">${content}<figcaption>${file.title}<code>${file.name}</code></figcaption></figure>`;
}

const parcel = (label, from, output, files) => html`<article class="parcel"><header><em>${label}</em><b>${from}</b>${output && html`<span>${output.title}, ${size(output.size)}, ${clock(output.at, true)}</span>`}</header>
  ${output && data(output.data)}${files.length > 0 && html`<p class="files">${icon("file-text", 13)}${files.map((file) => file.title).join(", ")}</p>`}
  ${output && html`<details><summary>As JSON</summary><pre>${JSON.stringify(output.data, null, 2)}</pre></details>`}</article>`;

const TABS = [["live", "Live", "l"], ["data", "Data", "d"], ["result", "Result", "v"], ["orders", "Orders", "o"]];
/** Agents of Claude Code make no files for Coppicer: what they hand back is their result. */
const WATCHED_TABS = [["live", "Live", "l"], ["data", "Result", "v"], ["orders", "Orders", "o"]];

const tabs = {
  live({ run, step, log }) {
    const name = (id) => run.steps.find((other) => other.id === id)?.title ?? id;
    const helper = (who) => step.helpers.find((other) => other.who === who)?.title ?? "Helper";
    return html`<ol class="console" data-stick>${log.events.map((event) => html`<li class="${event.type.replace(".", "-")} ${event.result ?? ""}" data-key="${event.seq}"><time>${clock(event.at, true)}</time><span>${speaker(event) && html`<b>${helper(event.who)}</b> `}${eventLine(event, name)}</span></li>`)}${log.events.length === 0 && html`<li class="none"><span>It hasn't begun yet.</span></li>`}</ol>`;
  },
  data({ run, step, log }) {
    if (run.watched) {
      return html`<div class="scroll">${log.output ? parcel("Handed back by", step.title, log.output, []) : html`<p class="empty">${step.id === "lead" && run.watched === "session" ? "Claude's answers are in the chat itself. What its agents handed back is at each of them." : step.state === "skipped" ? "It was stopped before it handed anything back." : "It hasn't handed back anything yet."}</p>`}
        ${log.inputs.map((input) => parcel("Got from", input.from, input.output, input.files))}</div>`;
    }
    return html`<div class="scroll">${log.inputs.map((input) => parcel("In, from", input.from, input.output, input.files))}
      ${log.inputs.length === 0 && html`<p class="empty">${step.needs.length > 0 ? "Nothing has reached it yet." : "It's the first one, so nobody passes anything to it."}</p>`}
      ${log.output ? parcel("Out, from", step.title, log.output, step.files) : html`<p class="empty">It hasn't passed on anything yet.</p>`}</div>`;
  },
  result({ run, step, texts }) {
    return html`<div class="scroll">${step.checks.length > 0 && html`<ul class="checks">${step.checks.map((check) => html`<li class="${check.result}">${icon({ pass: "check", warn: "eye", fail: "x" }[check.result], 14)}<b>${check.name}</b>${check.evidence && html`<span>${check.evidence}</span>`}</li>`)}</ul>`}
      ${step.files.map((file) => shownFile(run.id, step.id, file, texts))}
      ${step.files.length + step.checks.length === 0 && html`<p class="empty">It made no files and no checks. What it passed on is under Data.</p>`}</div>`;
  },
  orders({ run, step, log }) {
    if (run.watched) {
      const whole = step.id === "lead" && run.watched === "session";
      return html`<div class="scroll"><h3>${step.by === "code" ? "Its script" : "What it was told to do"}</h3>${whole ? html`<p class="empty">You tell it in the chat. Your messages are in the log with "You".</p>` : step.by === "code" ? html`<pre class="script">${log.instructions}</pre>` : html`<p class="text">${log.instructions ?? "Nobody wrote it down."}</p>`}</div>`;
    }
    return html`<div class="scroll"><h3>What it's told to do</h3><p class="text">${log.instructions ?? "Its workflow is gone, so nobody knows anymore."}${log.instructions === "" && "This step is fixed code, so there is nothing to tell it."}</p>
      <h3>Your rules for it</h3>${log.rules.length > 0 ? html`<ul class="list">${log.rules.map((rule) => html`<li>${rule.text}</li>`)}</ul>` : html`<p class="empty">None. "Change something" makes one.</p>`}
      ${step.notes.length > 0 && html`<h3>Notes for this try</h3><ul class="list">${step.notes.map((note) => html`<li>${note}</li>`)}</ul>`}
      <p><a class="button" href="/w/${run.workflow}/settings">Change its instructions</a></p></div>`;
  },
};

function attention(run, step, past) {
  if (past) return null;
  if (step.ask && run.watched) return html`<div class="attention asking"><h3>${step.ask.question}</h3><p>Answer it in Claude Code. Coppicer only watches this one.</p></div>`;
  if (step.ask) return html`<div class="attention asking"><h3>${step.ask.question}</h3><div class="row">${step.ask.options.map((option, index) => button("answer", option, { kind: "main", hot: String(index + 1), run: run.id, step: step.id, ask: step.ask.key, choice: option }))}</div></div>`;
  if (step.state === "stuck") return html`<div class="attention stuck"><h3>${step.reason}</h3><p>${step.under && step.repaired ? "Its lead already tried to solve it." : "It waits for you."}</p></div>`;
  if (step.state === "consulting") return html`<div class="attention consulting"><h3>Its lead is deciding what to do</h3><p>${step.reason}</p></div>`;
  return null;
}

function commands(run, step) {
  const working = step.state === "working";
  const ran = step.attempt > 0 && !working;
  return html`<div class="commands">
    ${button("message", "Message", { sign: "send", hot: "m", off: !(working && step.by === "agent") })}
    ${button("change", "Change something", { sign: "wrench", hot: "e", kind: step.state === "stuck" ? "main" : "", off: !ran, run: run.id, step: step.id })}
    ${redo(run, step, { label: "Do it again", sign: "rotate-ccw", hot: "r", off: !ran })}
    ${button("skip", "Skip it", { sign: "fast-forward", hot: "k", off: step.state !== "stuck", run: run.id, step: step.id })}</div>`;
}

function inspector(view) {
  const { run, step, log, tab, past, pinned } = view;
  const state = unitState(step, run);
  const lead = run.steps.find(({ id }) => id === step.under);
  const shownTab = run.watched && tab === "result" ? "data" : tab;
  return html`<aside class="side glass" data-key="${run.id}-${step.id}">
    <header class="${state.kind}">${sign(state.kind, { lead: isLead(run, step), by: step.by })}<div><h2>${step.title}</h2><p>${step.role}${lead && html`, answers to <a href="${addressOf(run, lead.id)}">${lead.title}</a>`}</p></div>
      <em>${state.label}</em></header>
    <dl class="meters">${run.watched ? meter("Model", step.model ?? "-") : meter("Try", step.attempt || "-")}${meter("Time", step.startedAt ? running(step.startedAt, step.endedAt) : "-")}${meter("Helpers", step.helpers.length)}${meter("Tokens", short(step.tokens))}</dl>
    ${attention(run, step, past)}
    <nav class="switch tabs" role="tablist">${(run.watched ? WATCHED_TABS : TABS).map(([id, label, hot]) => html`<button type="button" role="tab" data-do="tab" data-tab="${id}" data-hot="${hot}" aria-selected="${id === shownTab}" class="${id === shownTab && "on"}">${label}${key(hot)}</button>`)}</nav>
    ${tabs[shownTab]({ ...view, log })}
    ${!past && !run.watched && isOpen(run) && step.state === "working" && step.by === "agent" && html`<form class="say" data-do="message" data-run="${run.id}" data-step="${step.id}"><input name="text" autocomplete="off" maxlength="1000" placeholder="Tell ${step.title} something" aria-label="Tell ${step.title} something"><button>${icon("send")}</button></form>`}
    ${!past && !run.watched && commands(run, step)}
    ${step.map && html`<div class="commands"><a class="button main" href="${step.map}" data-hot="m">${icon("network")}<span>Open its map</span>${key("m")}</a></div>`}
    <p class="pin">${pinned ? html`You chose this agent. ${button("follow", "Follow the work", { kind: "bare", hot: "Escape" })}` : "Following the work. Click an agent to stay with it."}</p>
  </aside>`;
}

function otherRuns(runs, shown) {
  if (runs.length < 2) return null;
  return html`<details class="others" data-key="others"><summary>${count(runs.length, "run")}</summary><ul>${runs.map((run) => html`<li data-key="${run.id}" class="${run.state}"><a href="/r/${run.id}" ${run.id === shown && html`aria-current="page"`}>${when(run.startedAt)}</a><span>${runState(run.state)}</span>${running(run.startedAt, run.endedAt)}</li>`)}</ul></details>`;
}

/** The head of something that Claude Code does: Coppicer can show it, but not steer it. */
function watchedHead({ run, tokens, past, at, all }) {
  const busy = run.state === "working" || run.state === "asking";
  const live = run.steps.reduce((sum, step) => sum + (step.map ? step.helpers.filter(({ state }) => state === "working").length : step.state === "working" ? 1 : 0), 0);
  const swarm = run.watched === "swarm";
  const done = run.steps.filter(({ id, state }) => id !== "lead" && state === "ok").length;
  return html`<header class="head glass watched ${run.state}">
    <div class="who"><p class="state">${busy && !past && html`<i class="pulse"></i>`}${past ? "Looking back" : runState(run.state)}</p><h1>${run.name}</h1>
      <p class="about">${swarm ? html`${run.about ?? "A swarm"}, for <a href="${run.session.path}">${run.session.name}</a>` : html`Claude Code, ${run.session.project}${!busy && `, active ${ago(run.lastAt)}`}`}</p></div>
    <dl class="meters">${swarm ? html`${meter("Agents done", done, { of: run.agents, part: run.agents > 0 ? done / run.agents : 0 })}${meter("Time", past ? between(run.startedAt, at) : running(run.startedAt, run.endedAt))}` : html`${meter("Agents", run.agents)}${meter("Swarms", run.swarms)}`}${busy && meter("At work now", live)}${meter("Results", run.handoffs)}${tokens > 0 && meter(swarm ? "Tokens" : "In its head", short(tokens))}</dl>
    <div class="row">${run.earlier > 0 && button("all", `${run.earlier} earlier`, { sign: "clock", tip: "Show the earlier ones too", hot: "a" })}${all && run.earlier === 0 && !swarm && button("all", "Only the newest", { sign: "clock", hot: "a" })}
      ${swarm && html`<a class="button" href="${run.session.path}">${icon("network")}<span>The session</span></a>`}
      ${!busy && !past && button("remove", "Remove", { sign: "x", tip: "Remove it from Coppicer. Claude Code keeps it.", session: run.session.id, ...(swarm ? { swarm: run.id } : {}) })}</div></header>`;
}

function head({ run, runs, workflow, tokens, past, latest, at }) {
  const done = run.steps.filter(({ state }) => state === "ok" || state === "skipped").length;
  const live = run.steps.filter(({ state }) => state === "working").reduce((sum, step) => sum + 1 + step.helpers.filter((helper) => helper.state === "working").length, 0);
  const everyone = run.steps.reduce((sum, step) => sum + 1 + step.helpers.length, 0);
  const resting = run.state === "paused" || run.state === "pausing";
  const choice = workflow?.choices.find(({ id }) => id === run.choice)?.title;
  return html`<header class="head glass ${run.state}">
    <div class="who"><p class="state">${isOpen(run) && !past && html`<i class="pulse"></i>`}${past ? "Looking back" : runState(run.state)}</p><h1>${workflow?.name ?? run.name}</h1>
      <p class="run">${run.id}</p><p>${when(run.startedAt)}, ${{ hand: "started by you", schedule: "on schedule", workflow: "after another workflow" }[run.trigger]}${choice && `, "${choice}"`}</p></div>
    <dl class="meters">${meter("Steps", done, { of: run.steps.length, part: done / run.steps.length })}${meter("Time", past ? between(run.startedAt, at) : running(run.startedAt, run.endedAt))}${run.backs.length > 0 && meter("Sent back", run.backs.length, { kind: "warm" })}${meter("Agents at work", live, { of: everyone, part: live / everyone })}${meter("Hand-offs", run.handoffs)}${tokens > 0 && meter("Tokens", short(tokens))}</dl>
    <div class="row">${!past && isOpen(run) && run.state !== "stuck" && button(resting ? "resume" : "pause", resting ? "Go on" : "Pause", { kind: "main", sign: resting ? "play" : "pause", hot: "p", run: run.id })}
      ${!past && isOpen(run) && button("stop", "Stop", { kind: "danger", sign: "power", hot: "x", run: run.id })}
      ${!isOpen(run) && latest && workflow && button(workflow.choices.length > 0 ? "choose" : "start", "Start again", { kind: "main", sign: "play", hot: "s", workflow: workflow.id })}
      ${!latest && html`<a class="button" href="/w/${run.workflow}">Newest run</a>`}
      ${otherRuns(runs, run.id)}${workflow && html`<a class="button" href="/w/${workflow.id}/settings" aria-label="Settings" title="Settings">${icon("sliders")}</a>`}</div></header>`;
}

function time({ run, history, endedAt, at, step, playing }) {
  const to = endedAt ?? new Date().toISOString();
  const scale = scaleOf(history.spans, run.startedAt, to);
  return html`<section class="time glass" data-from="${run.startedAt}" data-to="${to}"><header><h2>Time</h2>
      ${button("play", playing ? "Stop" : "Play it again", { sign: playing ? "pause" : "play", hot: "t" })}
      ${at ? html`<b class="back-then">${between(run.startedAt, at)} of ${between(run.startedAt, to)}</b>${button("now", "Back to now", { kind: "main", sign: "activity", hot: "n" })}` : html`<p>Drag over the lanes to look back</p>`}</header>
    <div class="lanes-box">${timeline({ steps: run.steps, history, from: run.startedAt, to, at, selected: step?.id, scale, narrow: window.innerWidth < 700 })}</div></section>`;
}

export function room(view) {
  const { run, step, size: space } = view;
  return html`<div class="room ${view.past && "past"}">${stage(run, step.id, view, space)}${run.watched ? watchedHead(view) : head(view)}${inspector(view)}${time(view)}</div>`;
}

export const neverRan = (workflow, next, name) => html`<div class="sheet"><h1>${workflow.name}</h1><p class="lead">${workflow.about}</p><p>It hasn't run yet. ${nextLine({ ...workflow, next }, name)}.</p>
  <div class="row">${button(workflow.choices.length > 0 ? "choose" : "start", "Start it", { kind: "main", sign: "play", hot: "s", workflow: workflow.id })}<a class="button" href="/w/${workflow.id}/settings">Settings</a></div></div>`;
