// The rooms: the base in the ship, where everything about all workflows is, and the dome of every colony, where its own
// things are. Each room is a page like any other. On the Moon the furniture is drawn behind it: a part says with `data-fur`
// what stands there, and with `data-bit` which of its pieces have a place of their own.
import { html } from "./html.js";
import { keptOf, waitingOf } from "./kept.js";
import { coloursOf, nextOf, stateOf } from "./moon/teams.js";
import { button, isOpen, running } from "./parts.js";
import { file, item } from "./shelf.js";
import { ago, clock, count, runState, short, when } from "./words.js";

/** The decks of the ship and the floors of a dome: the part of the address, the name, and what the deck looks like. */
const BASE = [["control", html`Mission <br>control`], ["shelves", "Shelves"], ["numbers", "Numbers"], ["history", "History"], ["workshop", "Workshop"], ["crew", "Crew"]];
const DOME = [["now", "Now"], ["history", "History"], ["shelf", "Shelf", "shelves"], ["numbers", "Numbers"], ["dials", "Dials", "workshop"]];
const TITLES = { control: "Mission control", shelves: "Shelves", numbers: "Numbers", history: "History", workshop: "Workshop", crew: "Crew", now: "Now", shelf: "Shelf", dials: "Dials" };
export const isBaseRoom = (id) => BASE.some(([room]) => room === id);
export const isDomeRoom = (id) => DOME.some(([room]) => room === id);

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const sameDay = (a, b) => a.toDateString() === b.toDateString();
/** A moment that comes: "Today 21:00", "Mon 09:00". */
function soon(value, now = new Date()) {
  const date = new Date(value);
  const day = sameDay(date, now) ? "Today" : sameDay(date, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)) ? "Tomorrow" : DAYS[date.getDay()];
  return `${day} ${clock(date)}`;
}
/** A moment that was: the time if it was today, the day if it was this week, and the date before that. */
function past(value, now = new Date()) {
  const date = new Date(value);
  if (sameDay(date, now)) return clock(date);
  return now - date < 6 * 86_400_000 ? `${DAYS[date.getDay()]} ${clock(date)}` : `${date.getDate()} ${date.toLocaleString("en-GB", { month: "short" })}`;
}
const took = (seconds) => (seconds === null || seconds === undefined ? "" : seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`);
const share = (good, over) => (over > 0 ? `${Math.round((good / over) * 100)}%` : "");
const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);
const viewsOf = (items) => (items ?? []).reduce((sum, { points }) => sum + (points.find(({ name }) => name === "views")?.value ?? 0), 0);
const dot = (colour) => html`<svg class="q" width="14" height="14" aria-hidden="true"><rect width="14" height="14" fill="${colour}"></rect></svg>`;
const plate = (action, label, data = {}, kind = "d") => button(action, label, { kind: `plate ${kind}`, ...data });
/** The people of the floor: each one is a colour, what they do, whether it is a program, and what they carry. */
const crowd = (people, desks = false) => html`<i class="crowd" data-fur="crowd" data-desks="${desks ? "yes" : "no"}" data-people="${JSON.stringify(people)}"></i>`;

/** A bar for every day, the newest at the right. `parts` are the numbers that stand on each other, with their colour. */
function bars(days, parts, high = 60) {
  const most = Math.max(1, ...days.map((day) => parts.reduce((sum, [pick]) => sum + pick(day), 0)));
  return html`<svg class="bars" viewBox="0 0 ${days.length * 12} ${high}" preserveAspectRatio="none" aria-hidden="true">${days.map((day, i) => {
    let foot = high;
    return parts.map(([pick, tone]) => {
      const tall = Math.round((pick(day) / most) * (high - 4));
      foot -= tall;
      return tall > 0 && html`<rect x="${i * 12 + 1}" y="${foot}" width="10" height="${tall}" class="${tone}"></rect>`;
    });
  })}</svg>`;
}
const RUNS = [[({ good }) => good, "g"], [({ runs, good }) => runs - good, "o"]];
const TOKENS = [[({ tokens }) => tokens, "i"]];

function nowOf({ run, nodes, on, at, after }) {
  if (run && isOpen(run)) {
    if (run.state === "asking") return html`<span class="y">asks you</span>`;
    if (run.state === "stuck") return html`<span class="o">stuck</span>`;
    if (["paused", "pausing"].includes(run.state)) return html`<span class="y">paused</span>`;
    const busy = nodes.find(({ state }) => state === "working");
    return html`<span class="g">works${busy && `: ${busy.title}`}</span>`;
  }
  if (!on) return html`<span class="m">switched off</span>`;
  return at || after ? "rests" : html`<span class="m">by hand</span>`;
}

/** The room with its bar, its menu and what is in it. */
function frame({ home, tone, crumbs, decks, here, root, back, lift = "" }, content) {
  const next = nextOf(home);
  const shelves = home.workflows.filter(({ shelf }) => shelf);
  const ready = shelves.reduce((sum, { id }) => sum + (waitingOf(id) ?? 0), 0);
  const needs = home.needs.length;
  return html`<div class="inside" data-tone="${tone}">
  <header class="strip" data-fur="strip"><a class="plate d" href="${back}" title="Esc">‹ Moon</a>
    <b>${crumbs.map(([label, href], i) => html`${i > 0 && html`<i>›</i>`}${href ? html`<a href="${href}">${label}</a>` : label}`)}</b>
    <a class="chip" href="/base/numbers">Tokens today <u>${short(home.tokensToday)}</u></a>
    ${home.hold ? html`<a class="chip" href="/base/workshop">Everything <u>waits</u></a>` : next && html`<a class="chip" href="/w/${next.id}/now">Next start <u>${clock(next.next)}</u> ${next.name}</a>`}
    ${shelves.length > 0 && html`<a class="chip" href="/base/shelves">Ready <u>${ready}</u></a>`}
    ${needs > 0 ? html`<button type="button" class="chip alarm" data-do="next-need">Needs you <u>${needs}</u></button>` : html`<span class="chip ok">Needs you <u>nothing</u></span>`}</header>
  <nav class="decks" data-fur="decks" aria-label="Rooms">${decks.map(([id, label, look]) => html`<a href="${root}/${id}" data-bit data-deck="${look ?? id}" data-on="${id === here ? "yes" : "no"}" data-lift="${lift}" ${id === here && html`aria-current="page"`}>${label}</a>`)}</nav>
  <main class="hall ${here} ${root === "/base" ? "ship" : "dome"}">${content}</main></div>`;
}

// ---- the base

function control({ home, numbers, colours }) {
  const by = new Map(numbers.workflows.map((one) => [one.id, one]));
  const rows = home.workflows.map((line) => ({ line, n: by.get(line.id), ready: line.shelf ? waitingOf(line.id) : undefined, views: line.shelf ? viewsOf(keptOf(line.id)) : 0 }));
  const seen = rows.some(({ views }) => views > 0);
  const kept = rows.some(({ line }) => line.shelf);
  const sum = (pick) => rows.reduce((total, row) => total + (pick(row) ?? 0), 0);
  const going = home.workflows.filter(({ shelf }) => shelf).flatMap(({ id }) => (keptOf(id) ?? []).filter(({ state }) => state === "next").map((one) => ({ ...one, workflow: id })))
    .sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9")).slice(0, 4);
  const most = Math.max(1, ...numbers.days.map(({ tokens }) => tokens));
  const people = home.workflows.slice(0, 6).map(({ id, run }) => [colours.get(id), run && isOpen(run) ? "work" : "stand", 0, 0]);
  return html`<section class="screen table" data-fur="screen"><table><thead><tr><th>Workflow</th><th class="l">Now</th><th>Next</th><th>Runs</th><th>Good</th><th>Time</th><th>Tokens</th>${kept && html`<th>Ready</th>`}${seen && html`<th>Views</th>`}</tr></thead>
    <tbody>${rows.map(({ line, n, ready, views }) => html`<tr data-key="${line.id}"><td><a href="/w/${line.id}/now">${dot(colours.get(line.id))}<span class="w">${line.name}</span></a></td><td class="l">${nowOf(line)}</td><td>${line.on && line.next && clock(line.next)}</td>
      <td>${n?.runs}</td><td>${n && share(n.good, n.over)}</td><td>${took(n?.seconds)}</td><td>${n && short(n.tokens)}</td>${kept && html`<td>${ready}</td>`}${seen && html`<td class="y">${views > 0 && views.toLocaleString("en-GB")}</td>`}</tr>`)}
    <tr class="all"><td class="y">All of them</td><td class="l"></td><td></td><td>${sum(({ n }) => n?.runs)}</td><td>${share(sum(({ n }) => n?.good), sum(({ n }) => n?.over))}</td><td></td><td>${short(sum(({ n }) => n?.tokens))}</td>${kept && html`<td>${sum(({ ready }) => ready)}</td>`}${seen && html`<td class="y">${sum(({ views }) => views).toLocaleString("en-GB")}</td>`}</tr></tbody></table></section>
  <aside class="fuel"><i data-fur="tank" data-level="${home.tokensToday / most}"></i><p class="plate d">Today <span class="y">${short(home.tokensToday)}</span> tokens<br>most in a day ${short(most)}</p></aside>
  <section class="screen" data-fur="screen" data-lamp="foil"><h2>Goes out next</h2>${going.length === 0 && html`<p class="m">Nothing has its time yet.</p>`}
    ${going.map(({ workflow, id, title, due, note }) => html`<button type="button" class="line" data-key="${id}" data-do="film" data-workflow="${workflow}" data-item="${id}"><span class="w">${due ? soon(due) : "Soon"}</span> ${title || note}</button>`)}</section>
  <section class="screen" data-fur="screen"><h2>What went wrong lately</h2>${numbers.troubles.length === 0 && html`<p class="g">Nothing went wrong lately.</p>`}
    ${numbers.troubles.slice(0, 4).map(({ at, run, step, name, title, text, fixed }) => html`<a class="line" data-key="${run} ${step}" href="/r/${run}${step && `/${step}`}"><span class="m">${past(at)}</span> ${name}${title && `, ${title}`}${text && `: ${cut(text, 70)}`} <span class="${fixed ? "g" : "o"}">${fixed ? "fixed" : "open"}</span></a>`)}</section>
  ${crowd(people, true)}`;
}

/** The newest films that are out, then what has its time, what waits and what is held, and the rest at the end. */
function inOrder(items) {
  const by = (state) => items.filter((one) => one.state === state);
  const out = by("out").sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  return [...out.slice(0, 2).reverse(), ...by("next").sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9")), ...by("ready"), ...by("held"), ...out.slice(2), ...by("away")];
}

function caption({ title, state, due, points }) {
  const views = points.find(({ name }) => name === "views")?.value;
  const marks = points.filter(({ name }) => name !== "views").slice(0, 2).map(({ name, value }) => `${name} ${Math.round(value)}`).join(" · ");
  if (state === "out") return html`<span class="w">${cut(title, 26)}</span><span class="y">${views > 0 ? `${views.toLocaleString("en-GB")} views` : "is out"}</span>`;
  const first = { next: html`<span class="y">${due ? soon(due) : "Goes out next"}</span>`, ready: html`<span class="g">Ready</span>`, held: html`<span class="o">Held back</span>`, away: html`<span class="m">Put aside</span>` }[state];
  return html`${first}<span>${marks || cut(title, 26)}</span>`;
}

function rack(line, colour, from) {
  const items = keptOf(line.id);
  const sign = html`<h2 class="sign" data-c="${colour}">${line.name}</h2>`;
  if (!items) return html`<section class="rack" data-key="${line.id}">${sign}<p class="m">Looks at the shelf.</p></section>`;
  const sorted = inOrder(items);
  const at = Math.min(from, Math.max(0, sorted.length - 1));
  return html`<section class="rack" data-key="${line.id}">${sign}
    <div class="films" data-fur="rack">${sorted.slice(at).map((one) => html`<button type="button" class="film" data-key="${one.id}" data-do="film" data-workflow="${line.id}" data-item="${one.id}" title="${one.title}. ${one.note}">
      <i data-bit data-state="${one.state}" data-picture="${one.picture ? file(line.id, one.id, "picture") : ""}">${one.picture && html`<img src="${file(line.id, one.id, "picture")}" alt="" loading="lazy">`}</i>${caption(one)}</button>`)}
      ${[0, 1, 2].map((n) => html`<span class="film free" data-key="free ${n}"><i data-bit data-state="free"></i><span class="m">a free place</span></span>`)}</div>
    <p class="turn">${at > 0 && plate("rack", "‹ Before", { workflow: line.id, by: -3 })}${sorted.length - at > 4 && plate("rack", "More ›", { workflow: line.id, by: 3 })}<span class="m">${count(items.length, "thing")} on this shelf, ${count(items.filter(({ state }) => state === "ready" || state === "next").length, "waits", "wait")} to go out</span></p></section>`;
}

function gate(lines, colours) {
  const [next] = lines.flatMap(({ id }) => (keptOf(id) ?? []).filter(({ state }) => state === "next").map((one) => ({ ...one, workflow: id }))).sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
  return html`<aside class="gate"><i class="pane" data-fur="window"></i>
    <p class="plate y">${next?.due ? html`Goes out<br>${soon(next.due)}` : next ? "Goes out next" : "No time is set"}</p>
    <div class="door" data-fur="hatch" data-colour="${next ? colours.get(next.workflow) : ""}">${next ? html`<span class="w">${cut(next.title, 40)}</span>` : html`<span class="m">Nothing waits at the hatch.</span>`}</div></aside>`;
}

function shelves({ home, colours, look }) {
  const lines = home.workflows.filter(({ shelf }) => shelf);
  const makers = home.workflows.filter(({ fills, shelf }) => fills && !shelf).slice(0, 4).map(({ id }, i) => [colours.get(id), "walk", i % 2, 2]);
  if (lines.length === 0) return html`<section class="screen" data-fur="screen"><h2>Shelves</h2><p>No workflow keeps anything on a shelf yet.</p></section>`;
  return html`<div class="racks ${lines.length === 1 && "one"}">${lines.map((line) => rack(line, colours.get(line.id), look.rack?.[line.id] ?? 0))}</div>${gate(lines, colours)}${crowd(makers)}`;
}

function numbersRoom({ home, numbers, colours }) {
  const films = home.workflows.filter(({ shelf }) => shelf).flatMap(({ id, name }) => (keptOf(id) ?? []).filter(({ state }) => state === "out").map((one) => ({ ...one, workflow: id, name, views: viewsOf([one]) })))
    .filter(({ views }) => views > 0).sort((a, b) => b.views - a.views);
  const film = ({ workflow, id, title, views }) => html`<button type="button" class="line" data-key="${id}" data-do="film" data-workflow="${workflow}" data-item="${id}">${dot(colours.get(workflow))}<span class="y">${views.toLocaleString("en-GB")}</span> ${title}</button>`;
  const few = films.length < 5;
  return html`<section class="screen chart" data-fur="screen"><h2>Runs a day <span class="m">the last two weeks, today at the right</span></h2>${bars(numbers.days, RUNS)}
      <p><span class="g">${numbers.days.reduce((sum, { good }) => sum + good, 0)} ended well</span> · <span class="o">${numbers.days.reduce((sum, { runs, good }) => sum + runs - good, 0)} did not, or still go</span></p>
      <h2>Tokens a day</h2>${bars(numbers.days, TOKENS)}<p>${short(numbers.days.reduce((sum, { tokens }) => sum + tokens, 0))} in two weeks · <span class="y">${short(home.tokensToday)}</span> today</p></section>
    <section class="screen table" data-fur="screen" data-lamp="ice"><table><thead><tr><th>Workflow</th><th>Runs</th><th>Good</th><th>Time</th><th>Tokens</th><th class="l">Two weeks</th></tr></thead>
      <tbody>${numbers.workflows.map(({ id, name, runs, good, over, seconds, tokens, days }) => html`<tr data-key="${id}"><td><a href="/w/${id}/numbers">${dot(colours.get(id))}<span class="w">${name}</span></a></td><td>${runs}</td><td>${share(good, over)}</td><td>${took(seconds)}</td><td>${short(tokens)}</td><td class="l">${bars(days, RUNS, 24)}</td></tr>`)}</tbody></table></section>
    <section class="screen" data-fur="screen" data-lamp="foil"><h2>Seen most</h2>${films.length === 0 && html`<p class="m">Nothing that is out says how often it was seen.</p>`}${films.slice(0, 4).map(film)}</section>
    <section class="screen" data-fur="screen" data-lamp="red"><h2>Seen least</h2>${few && html`<p class="m">Too few are out to say.</p>`}${!few && films.slice(-Math.min(4, films.length - 4)).reverse().map(film)}</section>
    ${crowd([["#5aa9ff", "look", 0, 0], ["#ffd977", "work", 1, 0]])}`;
}

const STATE_TONES = { done: "g", failed: "o", stuck: "o", stopped: "m", asking: "y", working: "i", pausing: "y", paused: "y" };
const runRows = (runs, colours, named) => html`<table><thead><tr><th class="l">When</th>${named && html`<th class="l">Workflow</th>`}<th class="l">How it went</th><th>Took</th><th>Tokens</th></tr></thead>
  <tbody>${runs.map(({ id, workflow, name, state, startedAt, endedAt, tokens }) => html`<tr data-key="${id}"><td class="l"><a href="/r/${id}">${past(startedAt)}</a></td>${named && html`<td class="l"><a href="/r/${id}">${dot(colours.get(workflow) ?? "#6d6f7a")}<span class="w">${name}</span></a></td>`}
    <td class="l ${STATE_TONES[state]}">${runState(state)}</td><td>${endedAt ? took((new Date(endedAt) - new Date(startedAt)) / 1000) : running(startedAt, null)}</td><td>${tokens > 0 && short(tokens)}</td></tr>`)}</tbody></table>`;

const historyRoom = ({ numbers, colours }) => html`<section class="screen table long" data-fur="screen"><h2>Every run, the newest first <span class="m">press one to look at it</span></h2>
    ${numbers.runs.length === 0 ? html`<p class="m">Nothing has run yet.</p>` : runRows(numbers.runs, colours, true)}</section><i class="files" data-fur="drawers"></i>${crowd([["#a58cf0", "look", 0, 0]])}`;

function workshop({ home, rules }) {
  const active = rules.rules.filter(({ undoneAt }) => !undoneAt);
  return html`<section class="screen long" data-fur="screen"><h2>Rules <span class="m">agents follow them in every run, from the next step that starts</span></h2>
      ${active.length === 0 && html`<p class="m">There are no rules yet.</p>`}
      ${active.map((rule) => html`<p class="rule" data-key="${rule.id}"><span class="w">${rule.text}</span> <span class="m">${rule.workflow === null ? "all workflows" : `${rule.workflowName ?? rule.workflow}${rule.stepTitle ? `, ${rule.stepTitle}` : ""}`}</span>${plate("undo", "Take it back", { change: rule.id })}</p>`)}
      <form class="add" data-do="rule"><textarea name="value" rows="2" maxlength="500" required placeholder="A new rule, for example: keep every sentence under ten words"></textarea>
        <label>For <select name="workflow"><option value="">all workflows</option>${rules.workflows.map(({ id, name }) => html`<option value="${id}">${name}</option>`)}</select></label><button class="plate y">Add the rule</button></form></section>
    <section class="board" data-fur="board"><h1>Everything at once</h1><p>${home.hold ? "Everything waits until you let it go on." : "Stops every workflow where it is, until you let it go on."}</p>
      <button type="button" class="lever" data-do="hold" data-on="${home.hold ? "no" : "yes"}"><i data-fur="lever" data-on="${home.hold ? "no" : "yes"}"></i><span>${home.hold ? html`<span class="o">Everything waits</span>` : html`<span class="g">Everything runs</span>`}</span></button>
      <div class="plates">${plate("find", "Find or do anything")}${plate("keys", "Keys")}${plate("world", "Flat map")}</div></section>
    <section class="screen" data-fur="screen" data-lamp="foil"><h2>Put away</h2>${home.away.length === 0 && html`<p class="m">No workflow is hidden.</p>`}
      ${home.away.map(({ id, name, runs, gone }) => html`<p class="rule" data-key="${id}"><span class="w">${name}</span> <span class="m">${count(runs, "run")}${gone && ", its folder is gone"}</span>${!gone && plate("hide", "Bring it back", { workflow: id, on: "no" }, "y")}${plate("ask-delete", "Delete", { workflow: id })}</p>`)}</section>
    ${crowd([["#f0825a", "work", 0, 0], ["#5cc46a", "walk", 1, 1]])}`;
}

function crew({ home, colours }) {
  const sessions = home.claude?.sessions ?? [];
  const beds = home.workflows.slice(0, 4).map(({ id, run }) => html`<i class="bed" data-key="${id}" data-fur="bunks" data-asleep="${run && isOpen(run) ? "no" : "yes"}" data-colour="${colours.get(id)}"></i>`);
  return html`<section class="screen table" data-fur="screen"><table><thead><tr><th>Colony</th><th>Astronauts</th><th>Programs</th><th class="l">Now</th><th class="l">Then</th></tr></thead>
      <tbody>${home.workflows.map((line) => html`<tr data-key="${line.id}"><td><a href="/w/${line.id}/now">${dot(colours.get(line.id))}<span class="w">${line.name}</span></a></td><td>${line.nodes.filter(({ by }) => by !== "code").length}</td><td>${line.nodes.filter(({ by }) => by === "code").length}</td>
        <td class="l">${nowOf(line)}</td><td class="l m">${line.on && line.next ? `starts ${when(line.next)}` : ""}</td></tr>`)}</tbody></table></section>
    <section class="screen" data-fur="screen" data-lamp="ice"><h2>Claude Code <span class="m">what you do there is a colony too</span></h2>${sessions.length === 0 && html`<p class="m">No session is open.</p>`}
      ${sessions.slice(0, 8).map(({ id, name, project, path, state, lastAt }) => html`<a class="line" data-key="${id}" href="${path}"><span class="${STATE_TONES[state] ?? "m"}">${runState(state)}</span> <span class="w">${cut(name, 44)}</span> <span class="m">${project}, ${ago(lastAt)}</span></a>`)}</section>
    <div class="beds">${beds}</div>${crowd([["#2fc9b4", "dance", 0, 0], ["#d98ae8", "wave", 0, 0]])}`;
}

// ---- a colony

const SEATS = { live: "works", ask: "asks you", wrong: "stuck", todo: "waits" };
function seatTime(step) {
  if (step.look === "live" && step.startedAt) return running(step.startedAt, null);
  if (step.look === "done" && step.startedAt && step.endedAt) return took((new Date(step.endedAt) - new Date(step.startedAt)) / 1000);
  return SEATS[step.look] ?? "done";
}

function now({ line, colour, numbers }) {
  const { run, nodes } = line;
  const busy = Boolean(run && isOpen(run));
  const rests = busy && ["paused", "pausing"].includes(run.state);
  const steps = nodes.map((step) => ({ ...step, look: stateOf(step, run) }));
  const star = steps.find(({ look }) => look === "ask") ?? steps.find(({ look }) => look === "wrong") ?? steps.find(({ look }) => look === "live") ?? steps.findLast(({ look }) => look === "done") ?? steps[0];
  const made = run ? steps.filter(({ result }) => result).slice(-4) : [];
  const mine = numbers.workflows.find(({ id }) => id === line.id);
  return html`<div class="bench" data-fur="bench">${steps.map((step) => html`<a class="seat ${step.look}" data-key="${step.id}" href="${run ? `/r/${run.id}/${step.id}` : `/w/${line.id}`}" data-bit data-state="${step.look}" data-code="${step.by === "code" ? "yes" : "no"}" data-colour="${colour}">
      <b>${step.title}</b><span>${seatTime(step)}</span></a>`)}</div>
    <section class="screen says" data-fur="screen" data-lamp="ice">${star && html`<h1>${star.title}</h1><p class="m">${[star.role, run && runState(run.state).toLowerCase(), run?.tokens > 0 && `${short(run.tokens)} tokens`].filter(Boolean).join(" · ")}</p>
      ${star.now && html`<h2>${star.look === "ask" ? "Asks you" : star.look === "live" ? "Says now" : "Said last"}</h2><p class="w">${cut(star.now, 220)}</p>`}
      ${star.total > 0 && html`<h2>How far</h2><p>${star.done ?? 0} of ${star.total}</p>`}
      ${star.result && html`<h2>Passed on</h2><p>${star.result}</p>`}`}
      ${!run && html`<h2>It hasn't run yet</h2><p>${line.about}</p>`}
      ${run && html`<h2>This run</h2><p>Started ${when(run.startedAt)}${run.endedAt && `, took ${took((new Date(run.endedAt) - new Date(run.startedAt)) / 1000)}`}</p>`}
      ${mine && mine.runs > 0 && html`<p class="m">${count(mine.runs, "run")} so far, ${share(mine.good, mine.over) || "none"} ended well</p>`}
      <div class="plates">${star && run && html`<a class="plate y" href="/r/${run.id}/${star.id}">Open its page</a>`}
        ${!busy && plate(line.choices.length > 0 ? "choose" : "ask-start", "Start", { workflow: line.id, name: line.name }, run ? "d" : "y")}${rests && plate("resume", "Go on", { run: run.id }, "y")}
        ${busy && !rests && run.state !== "stuck" && plate("pause", "Pause", { run: run.id })}${busy && plate("ask-stop", "Stop", { run: run.id, name: line.name })}</div></section>
    <div class="made">${made.length > 0 && html`<b>Made<br>so far</b>`}${made.map((step, i) => html`<a class="box" data-key="${step.id}" href="/r/${run.id}/${step.id}"><i data-fur="crate" data-tone="${["paper", "blue", "green", "orange"][i % 4]}"></i><span class="plate d">${cut(step.result, 20)}</span></a>`)}</div>`;
}

const runsRoom = ({ line, numbers, colours }) => {
  const runs = numbers.runs.filter(({ workflow }) => workflow === line.id);
  return html`<section class="screen table long" data-fur="screen"><h2>Every run of ${line.name} <span class="m">press one to look at it</span></h2>${runs.length === 0 ? html`<p class="m">It hasn't run yet.</p>` : runRows(runs, colours, false)}</section>
    <i class="files" data-fur="drawers"></i>${crowd([[colours.get(line.id), "look", 0, 0]])}`;
};

function shelfRoom({ home, line, colours, look }) {
  const holder = home.workflows.find(({ id }) => id === line.fills);
  if (!holder) return html`<section class="screen" data-fur="screen"><h2>Shelf</h2><p>${line.name} keeps nothing on a shelf.</p></section>${crowd([[colours.get(line.id), "stand", 0, 0]])}`;
  return html`<div class="racks one">${rack(holder, colours.get(holder.id), look.rack?.[holder.id] ?? 0)}
    ${holder.id !== line.id && html`<p class="plate d">What ${line.name} makes stands on the shelf of ${holder.name}.</p>`}</div>${gate([holder], colours)}${crowd([[colours.get(line.id), "walk", 0, 2]])}`;
}

function figures({ line, numbers, colours }) {
  const mine = numbers.workflows.find(({ id }) => id === line.id);
  if (!mine) return html`<section class="screen" data-fur="screen"><h2>Numbers</h2><p class="m">Nothing is counted yet.</p></section>`;
  const big = (label, value, tone = "w") => html`<div class="big"><span class="${tone}">${value || "0"}</span><em>${label}</em></div>`;
  return html`<section class="screen figures" data-fur="screen">${big("runs", mine.runs)}${big("ended well", share(mine.good, mine.over), "g")}${big("a good run takes", took(mine.seconds))}${big("tokens", short(mine.tokens), "y")}</section>
    <section class="screen chart" data-fur="screen" data-lamp="ice"><h2>Runs a day <span class="m">the last two weeks, today at the right</span></h2>${bars(mine.days, RUNS)}<h2>Tokens a day</h2>${bars(mine.days, TOKENS)}</section>
    ${crowd([[colours.get(line.id), "look", 0, 0]])}`;
}

// ---- the dials of a colony

const two = (number) => String(number).padStart(2, "0");
const setTo = (workflow, field, value) => ({ workflow, field, value: JSON.stringify(value) });
/** Clocks with flaps for the times of a day. A new hour is typed into one, and saved when the field is left. */
function clocks(workflow, field, at) {
  const all = at ? at.split(", ") : [];
  const without = (i) => all.filter((_, n) => n !== i).join(", ") || null;
  const more = [...all, all.length > 0 ? `${two((Number(all.at(-1).slice(0, 2)) + 1) % 24)}:${all.at(-1).slice(3)}` : "09:00"].sort().join(", ");
  return html`<div class="clocks" data-times="${field}" data-was="${at ?? ""}">${all.map((time, i) => html`<div class="clock" data-key="${i} ${time}"><span class="flaps" data-fur="flaps">
      <input name="h" inputmode="numeric" maxlength="2" value="${time.slice(0, 2)}" aria-label="Hour"><input name="m" inputmode="numeric" maxlength="2" value="${time.slice(3, 5)}" aria-label="Minute"></span>
      ${(all.length > 1 || field === "at") && plate("set", "Take away", setTo(workflow, field, without(i)))}</div>`)}
    ${all.length < 6 && plate("set", all.length > 0 ? "+ one more" : "+ a time", setTo(workflow, field, more), "y")}</div>`;
}

function dial(workflow, { id, title, about, kind, value, min, max, unit, options }) {
  const field = `setting:${id}`;
  const head = html`<h1>${title}</h1><p>${about}</p>`;
  if (kind === "times") return html`<section class="board wide" data-key="${id}" data-fur="board">${head}${clocks(workflow, field, value)}</section>`;
  if (kind === "choice") return html`<section class="board" data-key="${id}" data-fur="board">${head}<div class="choice"><i class="radio" data-fur="radio"></i><div>${options.map((option) => plate("set", option.title, setTo(workflow, field, option.id), option.id === value ? "y" : "d"))}</div></div></section>`;
  const whole = Number.isInteger(min) && Number.isInteger(max) && max - min <= 12;
  const by = whole ? 1 : (max - min) / 20;
  const to = (next) => setTo(workflow, field, Math.round(Math.min(max, Math.max(min, next)) * 100) / 100);
  return html`<section class="board" data-key="${id}" data-fur="board">${head}
    <div class="amount">${whole ? html`<i class="stock" data-fur="stock" data-count="${value}" data-of="${max}"></i>` : html`<i class="gauge" data-fur="gauge" data-level="${(value - min) / (max - min)}"></i>`}
      <div class="value"><span class="y">${value}${unit && ` ${unit}`}</span><div>${plate("set", "Less", to(value - by))}${plate("set", "More", to(value + by))}</div></div></div></section>`;
}

/** How many boards the room has place for, and which of them are on the page that is asked for. A wide one takes two places. */
function pageOf(boards, at, flat) {
  // Without the Moon the page is as long as it needs to be.
  if (flat) return { boards: boards.map(([, board]) => board), page: 1, pages: 1 };
  const across = Math.max(1, Math.floor((window.innerWidth - 264) / 326));
  const places = across * Math.max(1, Math.floor((window.innerHeight - 394) / 254));
  const pages = [[]];
  let left = places;
  for (const [wide, board] of boards) {
    const takes = wide ? Math.min(2, across) : 1;
    if (takes > left && pages.at(-1).length > 0) {
      pages.push([]);
      left = places;
    }
    pages.at(-1).push(board);
    left -= takes;
  }
  return { boards: pages[at % pages.length], page: (at % pages.length) + 1, pages: pages.length };
}

function dials({ line, detail, colours, look, flat }) {
  const { workflow, changes, hidden } = detail;
  const switches = workflow.settings.filter(({ kind }) => kind === "switch");
  const lever = (label, on, field, about = "") => html`<button type="button" class="lever" data-do="set" data-workflow="${workflow.id}" data-field="${field}" data-value="${JSON.stringify(!on)}" title="${about}"><i data-fur="lever" data-on="${on ? "yes" : "no"}"></i><span>${label} <span class="${on ? "g" : "o"}">${on ? "on" : "off"}</span></span></button>`;
  const recent = changes.filter(({ workflow: own, field }) => own === workflow.id && field !== "rule").slice(0, 4);
  const named = (field) => workflow.settings.find((one) => `setting:${one.id}` === field)?.title ?? { on: "Starts by itself", at: "Starts at", instructions: "Orders", tries: "Tries", limitMinutes: "Time limit" }[field] ?? field;
  const levers = [lever("Starts by itself", workflow.on, "on"), ...switches.map(({ id, title, about, value }) => lever(title, value, `setting:${id}`, about))];
  const pairs = levers.flatMap((_, i) => (i % 2 ? [] : [levers.slice(i, i + 2)]));
  const { boards, page, pages } = pageOf([
    [true, html`<section class="board wide" data-key="at" data-fur="board"><h1>${workflow.at ? "It starts every day at" : workflow.after ? "It starts after another one" : "It only starts by hand"}</h1><p>${line.on && line.next ? `Next: ${when(line.next)}.` : "Give it a time, and it starts by itself."}</p>${clocks(workflow.id, "at", workflow.at)}</section>`],
    ...pairs.map((pair, i) => [false, html`<section class="board" data-key="switches ${i}" data-fur="board"><h1>Switches</h1><div class="levers">${pair}</div></section>`]),
    ...workflow.settings.filter(({ kind }) => kind !== "switch").map((one) => [one.kind === "times", dial(workflow.id, one)]),
  ], look.dial ?? 0, flat);
  return html`<form class="boards" data-do="dials" data-workflow="${workflow.id}" data-auto>${boards}</form>
    <section class="screen" data-fur="screen" data-lamp="foil"><h2>What you changed <span class="m">it counts from the next step that starts</span></h2>${recent.length === 0 && html`<p class="m">Nothing yet.</p>`}
      ${recent.map(({ id, field, value, at, undoneAt }) => html`<p class="rule" data-key="${id}"><span class="${undoneAt ? "m" : "w"}">${named(field)}: ${value === true ? "on" : value === false ? "off" : cut(String(value ?? "by hand"), 40)}</span> <span class="m">${ago(at)}</span>${undoneAt ? html`<span class="m">taken back</span>` : plate("undo", "Take it back", { change: id })}</p>`)}
      <div class="plates">${pages > 1 && plate("more-dials", `More dials › ${page} of ${pages}`, {}, "y")}<a class="plate d" href="/w/${workflow.id}/settings">Every member's orders</a>${hidden ? plate("hide", "Bring it back", { workflow: workflow.id, on: "no" }, "y") : plate("put-away", "Hide or delete", { workflow: workflow.id })}</div></section>
    ${crowd([[colours.get(line.id), "work", 0, 0], ["#5aa9ff", "look", 1, 0]])}`;
}

// ---- which room an address means

const ROOMS = { control, shelves, numbers: numbersRoom, history: historyRoom, workshop, crew };
const FLOORS = { now, history: runsRoom, shelf: shelfRoom, numbers: figures, dials };

/** A room of the base. `data` has the first page, the numbers, and for the workshop the rules. */
export function baseRoom(id, data) {
  const colours = coloursOf(data.home.workflows);
  return frame({ home: data.home, tone: id, crumbs: [["THE BASE", id === "control" ? null : "/base"], ...(id === "control" ? [] : [[TITLES[id].toUpperCase()]])], decks: BASE, here: id, root: "/base", back: "/" }, ROOMS[id]({ ...data, colours }));
}

/** A floor of a colony's dome. */
export function domeRoom(id, workflow, data) {
  const colours = coloursOf(data.home.workflows);
  const line = data.home.workflows.find((one) => one.id === workflow);
  return frame({ home: data.home, tone: "", crumbs: [["THE BASE", "/base"], [line.name.toUpperCase(), id === "now" ? null : `/w/${workflow}/now`], ...(id === "now" ? [] : [[TITLES[id].toUpperCase()]])], decks: DOME, here: id, root: `/w/${workflow}`, back: `/w/${workflow}`, lift: colours.get(workflow) },
    FLOORS[id]({ ...data, line, colours, colour: colours.get(workflow) }));
}

/** One thing from a shelf, big, with its film to play. */
export const filmDialog = (workflow, one) => html`<h2 id="dialog-title">${one.title}</h2><ul class="kept one">${item(workflow, one)}</ul><div class="row">${button("cancel", "Close", { hot: "Escape" })}</div>`;

/** How big the desks of a bench can be for all of them to fit, from 1 down to a half. */
function deskSize(wide, high, seats) {
  for (let k = 1; k > 0.5; k -= 0.02) {
    const across = Math.max(1, Math.floor((wide + 12) / (138 * k + 12)));
    const rows = Math.ceil(seats / across);
    if (rows * 262 * k + (rows - 1) * 24 <= high) return k;
  }
  return 0.5;
}

/** What a part of a room has from its data or from its size: a style in the page itself isn't allowed. */
export function dress(root) {
  for (const one of root.querySelectorAll("[data-c]")) one.style.setProperty("--c", one.dataset.c);
  for (const bench of root.querySelectorAll(".bench")) bench.style.setProperty("--k", deskSize(bench.clientWidth - 44, bench.clientHeight - 4, bench.children.length).toFixed(2));
}
