// One run: everybody from above, the one that is looked at, and the line of time.
import { data } from "./data.js";
import { html } from "./html.js";
import { icon } from "./icons.js";
import { SIZES, UNIT, bestFlow, returnPath, yard } from "./layout.js";
import { button, isOpen, key, meter, running, wireKind } from "./parts.js";
import { scaleOf, timeline } from "./timeline.js";
import { LOOKS, actOf, token } from "./token.js";
import { addressOf, ago, between, clock, count, eventLine, nextLine, runState, savedLine, short, size, speaker, unitLine, unitState, when } from "./words.js";

const redo = (run, step, options) => button(step.once && step.worked ? "ask-redo" : "redo", options.label, { ...options, run: run.id, step: step.id });

const CALM = ["ok", "todo", "skipped"];

/** Whoever works or needs something is big, whoever is done or waits is small. */
function roleOf(step, run) {
  if (step.opens) return "echo";
  if (CALM.includes(unitState(step, run).kind)) return "calm";
  return step.helpers.length > 0 ? "team" : "busy";
}

/** One agent on the map: its token, its name and what it does. */
function unit(step, run, role, { x, y, width }, chosen) {
  const { kind, label } = unitState(step, run);
  const now = kind === "working" || kind === "ok" || kind === "todo";
  return html`<a class="unit ${role} ${kind} ${chosen && "chosen"}" data-kind="${kind}" data-key="${step.id}" data-nav data-x="${x}" data-y="${y}" data-w="${width}" href="${step.map ?? addressOf(run, step.opens ?? step.id)}" draggable="false" title="${step.title}: ${unitLine(step, run)}" ${chosen && html`aria-current="true"`}>
    ${token(step, kind)}<span class="words"><b>${step.title}</b><span class="doing">${!now && html`<em>${label}</em> `}${unitLine(step, run)}</span>
    ${!CALM.includes(kind) && html`<span class="foot">${step.total > 0 && html`<span>${step.done} of ${step.total}</span>`}${step.attempt > 1 && html`<span>try ${step.attempt}</span>`}${step.startedAt && running(step.startedAt, step.endedAt)}</span>`}</span></a>`;
}

/** A wire says who passes something on to whom. */
const wire = ({ from, to, path }, name, kind, chosen, title) =>
  html`<path class="wire ${kind} ${(chosen === from || chosen === to) && "chosen"}" data-wire="${name}" data-from="${from}" data-to="${to}" d="${path}">${title && html`<title>${title}</title>`}</path>`;

let kept = { key: null, map: null };
/** The same team in the same room is drawn the same, so that is only worked out once. */
function keep(parts, make) {
  const key = JSON.stringify(parts);
  if (kept.key !== key) kept = { key, map: make() };
  return kept.map;
}

function flowMap(run, chosen, room) {
  const list = run.flow ?? run.steps;
  const steps = new Map(list.map((step) => [step.id, step]));
  const sizeOf = (step) => SIZES[roleOf(step, run)];
  const layout = keep([run.id, room, list.map((step) => [step.id, step.needs, sizeOf(step).disc])], () => bestFlow(list, room.width, room.height, UNIT, sizeOf));
  const wires = layout.wires.map((line) => {
    const source = steps.get(line.from);
    return wire(line, `${line.from}>${line.to}`, wireKind(source.output ? "ok" : source.state, steps.get(line.to).state, source.settled), chosen);
  });
  const pairs = Map.groupBy(run.backs, ({ from, to }) => `${from}>${to}`);
  const backs = [...pairs].map(([pair, list]) => {
    const [{ from, to }] = list;
    const path = returnPath(layout, from, to);
    return path && wire({ from, to, path }, pair, "back", chosen, `Sent back ${count(list.length, "time")}`);
  });
  return { width: layout.width, height: layout.height, wires: [...wires, ...backs], units: layout.nodes.map((node) => unit(steps.get(node.id), run, roleOf(steps.get(node.id), run), node, node.id === chosen)) };
}

const YOU = { id: "you" };
/** From here on a team is so big that whoever is done or waits gets less room. */
const BIG = 14;

function teamMap(run, chosen, room) {
  const known = new Map(run.steps.map((step) => [step.id, step]));
  const teamOf = (lead) => run.steps.filter(({ under }) => (known.has(under) ? under : null) === lead);
  const tops = teamOf(null);
  // Without one lead for all, the operator stands in the middle.
  const hub = tops.length === 1 ? tops[0] : YOU;
  const everyone = (lead) => teamOf(lead).flatMap((step) => [step, ...everyone(step.id)]);
  const team = everyone(hub === YOU ? null : hub.id);
  // Those who work get the best places, and then the newest.
  const role = (step) => (roleOf(step, run) === "calm" && team.length > BIG ? "small" : roleOf(step, run));
  const order = new Map(team.map((step, index) => [step.id, index]));
  const members = [...new Set([...team.filter((step) => !["calm", "small"].includes(role(step))), ...[...team].reverse()])].map((step) => ({ id: step.id, under: step.under, order: order.get(step.id), ...SIZES[role(step)] }));
  const { width, height, nodes, wires } = keep([run.id, hub.id, room, members], () => yard({ id: hub.id, ...SIZES.hub }, members, room.width, room.height));
  return {
    width, height,
    wires: wires.map((line) => wire(line, `${line.from}/${line.to}`, { todo: "todo", skipped: "todo", consulting: "back", working: "live" }[known.get(line.to).state] ?? "passed", chosen)),
    units: nodes.map((node) => (node.id === YOU.id
      ? html`<p class="unit hub you" data-key="you" data-x="${node.x}" data-y="${node.y}" data-w="${node.width}">${icon("target", 40)}<span class="words"><b>You</b><span class="doing">${run.steps.some((step) => step.ask || step.state === "stuck") ? "They need you" : "Not needed now"}</span></span></p>`
      : unit(known.get(node.id), run, node.id === hub.id ? "hub" : role(known.get(node.id)), node, node.id === chosen))),
  };
}

function stage(run, chosen, lens, room) {
  const { width, height, wires, units } = (lens === "team" ? teamMap : flowMap)(run, chosen, room);
  return html`<section class="stage" aria-label="The agents of this run" data-run="${run.id}" data-lens="${lens}" data-width="${width}" data-height="${height}">
    <div class="world"><svg class="wires" width="${width}" height="${height}" aria-hidden="true">${wires}</svg>${units}<div class="parcels" data-own></div></div>
  </section>
  <div class="free">
    <div class="switch lens">${button("lens", "Who is at work", { kind: lens === "team" ? "on" : "", sign: "users", hot: "c", lens: "team" })}${button("lens", "Who passes to whom", { kind: lens === "flow" ? "on" : "", sign: "workflow", hot: "f", lens: "flow" })}</div>
    <div class="switch zoom">${button("zoom", "", { tip: "Zoom out", sign: "minus", hot: "-", by: "0.8" })}<output class="scale"></output>${button("zoom", "", { tip: "Zoom in", sign: "plus", hot: "+", by: "1.25" })}${button("fit", "Show everybody", { sign: "maximize-2", hot: "0" })}</div>
    <ul class="legend">${LOOKS.map(([look, says]) => html`<li class="${look}">${says}</li>`)}<li class="note">One piece of a ring is one thing it did</li></ul>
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

const MARKS = { output: "send", "helper.ended": "check", "helper.started": "users", message: "hand", ask: "hand", answer: "check", back: "undo-2", "step.stuck": "octagon-x", file: "file-text", check: "check", "lead.asked": "users", "lead.decided": "users" };
/** The small picture in front of a line of a log: the same one that the agent wore when it did this. */
function mark(event, step) {
  if (event.type !== "activity") return html`<i class="mark-of ${event.type.replace(".", "-")}">${MARKS[event.type] && icon(MARKS[event.type], 13)}</i>`;
  const act = actOf(event.act ?? (step?.by === "code" ? "x" : "t"));
  return html`<i class="mark-of ${act.look}">${icon(act.sign, 13)}</i>`;
}

const TABS = [["live", "Live", "l"], ["data", "Data", "d"], ["result", "Result", "v"], ["orders", "Orders", "o"]];
/** Agents of Claude Code make no files for Coppicer: what they hand back is their result. */
const WATCHED_TABS = [["live", "Live", "l"], ["data", "Result", "v"], ["orders", "Orders", "o"]];

const tabs = {
  live({ run, step, log }) {
    const name = (id) => run.steps.find((other) => other.id === id)?.title ?? id;
    const helper = (who) => step.helpers.find((other) => other.who === who)?.title ?? "Helper";
    return html`<ol class="console" data-stick>${log.events.map((event) => html`<li class="${event.type.replace(".", "-")} ${event.result ?? ""}" data-key="${event.seq}"><time>${clock(event.at, true)}</time>${mark(event, step)}<span>${speaker(event) && html`<b>${helper(event.who)}</b> `}${eventLine(event, name)}</span></li>`)}${log.events.length === 0 && html`<li class="none"><span>It hasn't begun yet.</span></li>`}</ol>`;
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

/** Everything about somebody at once, for a place with enough room. What they don't have isn't named. */
const everything = (view) => html`<div class="parts"><section class="live"><h3>What it did</h3>${tabs.live(view)}</section>
    <div class="rest">${!view.run.watched && view.step.files.length + view.step.checks.length > 0 && html`<section data-key="result"><h3>Its result</h3>${tabs.result(view)}</section>`}
    <section data-key="data"><h3>${view.run.watched ? "What it handed back" : "What it got and passed on"}</h3>${tabs.data(view)}</section>
    <section data-key="orders" class="orders">${tabs.orders(view)}</section></div></div>`;

function attention(run, step, past) {
  if (past) return null;
  if (step.ask && run.watched) return html`<div class="attention asking"><h3>${step.ask.question}</h3><p>Answer it in Claude Code. Coppicer only watches this one.</p></div>`;
  if (step.ask?.pick) return html`<div class="attention asking"><h3>${step.ask.question}</h3><div class="row">${button("go", "Open the list", { kind: "main", hot: "1", path: `/w/${run.workflow}/now` })}</div></div>`;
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

/** Nobody is chosen: what all of them do, the newest on top. */
function everyone({ run, feed, past }) {
  const steps = new Map(run.steps.map((step) => [step.id, step]));
  const name = (id) => steps.get(id)?.title ?? id;
  // The script of a swarm is no agent, so it isn't counted.
  const busy = run.steps.filter(({ by }) => !run.watched || by !== "code").flatMap((step) => [...(step.state === "working" && !step.ask ? [step.acts?.at(-1) ?? (step.by === "code" ? "x" : "t")] : []), ...step.helpers.filter(({ state }) => state === "working").map(({ act }) => act)]).map((letter) => actOf(letter).look);
  const looks = LOOKS.map(([look]) => [look, busy.filter((other) => other === look).length]).filter(([, number]) => number > 0);
  const says = { look: ["looks something up", "look something up"], make: ["writes", "write"], run: ["runs something", "run something"], think: ["thinks or leads", "think or lead"] };
  return html`<aside class="side glass everyone" data-key="${run.id}">
    <header><div><h2>What everyone does</h2><p>${past ? "At that moment" : busy.length === 0 ? "Nobody is at work now. This is what they did last." : "Right now"}</p></div></header>
    ${looks.length > 0 && html`<ul class="looks">${looks.map(([look, number]) => html`<li class="${look}" data-key="${look}"><b>${number}</b> ${says[look][number === 1 ? 0 : 1]}</li>`)}</ul>`}
    <ol class="console all">${feed.filter((event) => steps.has(event.step)).map((event) => {
      const step = steps.get(event.step);
      // It's the lead who sends a helper out, not the helper.
      const who = event.type !== "helper.started" && step.helpers.find((helper) => helper.who === event.who);
      const line = eventLine(event, name);
      return html`<li class="${event.type.replace(".", "-")}" data-key="${event.step}-${event.who}-${event.seq}"><time>${clock(event.at, true)}</time>${mark(event, step)}<span><a href="${step.map ? `${step.map}${event.who ? `/${event.who}` : ""}` : addressOf(run, step.id)}">${who?.title ?? step.title}</a> ${line.length > 170 ? `${line.slice(0, 169)}…` : line}</span></li>`;
    })}${feed.length === 0 && html`<li class="none"><span>Nobody has done anything yet.</span></li>`}</ol>
    <p class="pin">Click an agent to see only its work.</p>
  </aside>`;
}

function inspector(view) {
  const { run, step, tab, past } = view;
  if (!step) return everyone(view);
  const state = unitState(step, run);
  const lead = run.steps.find(({ id }) => id === step.under);
  const shownTab = run.watched && tab === "result" ? "data" : tab;
  return html`<aside class="side glass" data-key="${run.id}-${step.id}">
    <header class="${state.kind}">${token(step, state.kind)}<div><h2>${step.title}</h2><p>${step.role}${lead && html`, answers to <a href="${addressOf(run, lead.id)}">${lead.title}</a>`}</p></div>
      <em>${state.label}</em></header>
    <dl class="meters">${run.watched ? meter("Model", step.model ?? "-") : meter("Try", step.attempt || "-")}${meter("Time", step.startedAt ? running(step.startedAt, step.endedAt) : "-")}${meter("Helpers", step.helpers.length)}${meter("Tokens", short(step.tokens))}</dl>
    ${attention(run, step, past)}
    ${view.bare ? everything(view) : html`<nav class="switch tabs" role="tablist">${(run.watched ? WATCHED_TABS : TABS).map(([id, label, hot]) => html`<button type="button" role="tab" data-do="tab" data-tab="${id}" data-hot="${hot}" aria-selected="${id === shownTab}" class="${id === shownTab && "on"}">${label}${key(hot)}</button>`)}</nav>
    ${tabs[shownTab](view)}`}
    ${!past && !run.watched && isOpen(run) && step.state === "working" && step.by === "agent" && html`<form class="say" data-do="message" data-run="${run.id}" data-step="${step.id}"><input name="text" autocomplete="off" maxlength="1000" placeholder="Tell ${step.title} something" aria-label="Tell ${step.title} something"><button>${icon("send")}</button></form>`}
    ${!past && !run.watched && commands(run, step)}
    ${step.map && html`<div class="commands"><a class="button main" href="${step.map}" data-hot="m">${icon("network")}<span>Open its map</span>${key("m")}</a></div>`}
    <p class="pin">${button("everyone", "Back to everyone", { kind: "bare", sign: "users", hot: "Escape" })}</p>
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
      <p class="run">${run.id}</p><p>${when(run.startedAt)}, ${{ hand: "started by you", schedule: "on schedule", workflow: "after another workflow", lookout: `by itself. ${run.why ?? ""}` }[run.trigger]}${choice && `, "${choice}"`}</p>${run.saved?.length > 0 && html`<p class="${run.saved.at(-1).problem ? "unsaved" : "saved"}">${savedLine(run.saved.at(-1))}</p>`}</div>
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
  return html`<div class="room ${view.past && "past"}">${!view.bare && stage(run, step?.id ?? null, view.lens, space)}${run.watched ? watchedHead(view) : head(view)}${inspector(view)}${time(view)}</div>`;
}

export const neverRan = (workflow, next, name) => html`<div class="sheet never"><h1>${workflow.name}</h1><p class="lead">${workflow.about}</p><p>It hasn't run yet. ${nextLine({ ...workflow, next }, name)}.</p>
  <div class="row">${button(workflow.choices.length > 0 ? "choose" : "start", "Start it", { kind: "main", sign: "play", hot: "s", workflow: workflow.id })}<a class="button" href="/w/${workflow.id}/settings">Settings</a></div></div>`;
