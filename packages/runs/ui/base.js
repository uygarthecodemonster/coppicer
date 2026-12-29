// The rooms: the base in the ship, where everything about all workflows is, and the dome of every colony, where its own
// things are. Each room is a page like any other. On the Moon the furniture is drawn behind it: a part says with `data-fur`
// what stands there, and with `data-bit` which of its pieces have a place of their own.
import { html } from "./html.js";
import { keptOf } from "./kept.js";
import { coloursOf, nextOf, stateOf, villagesOf } from "./moon/teams.js";
import { button, isOpen, running } from "./parts.js";
import { listOf, pickRoom } from "./pick.js";
import { file, item, paper } from "./shelf.js";
import { ago, clock, count, needPath, runState, short, when } from "./words.js";

/** The decks of the ship and the floors of a dome: the part of the address, the name, and what the deck looks like. */
const BASE = [["control", "Overview"], ["numbers", "Numbers"], ["history", "History"], ["workshop", "Workshop"]];
const DOME = [["now", "Now"], ["history", "History"], ["shelf", "Shelf", "shelves"], ["numbers", "Numbers"], ["dials", "Dials", "workshop"]];
export const TITLES = { control: "Overview", numbers: "Numbers", history: "History", workshop: "Workshop", now: "Now", shelf: "Shelf", dials: "Dials" };
export const isBaseRoom = (id) => BASE.some(([room]) => room === id);
export const isDomeRoom = (id) => DOME.some(([room]) => room === id);

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const dateOf = (date) => `${date.getDate()} ${date.toLocaleString("en-GB", { month: "short" })}`;
/** A moment in words, whether it was or comes: "today 21:00", "yesterday 23:10", "Mon 09:00", "3 Jan 09:00". */
function dayAnd(value, now = new Date()) {
  const date = new Date(value);
  const away = [["yesterday", -1], ["today", 0], ["tomorrow", 1]].find(([, days]) => sameDay(date, new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)));
  return `${away ? away[0] : Math.abs(date - now) < 6 * 86_400_000 ? DAYS[date.getDay()] : dateOf(date)} ${clock(date)}`;
}
const first = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** A moment that was: the time if it was today, the day if it was this week, and the date before that. */
function past(value, now = new Date()) {
  const date = new Date(value);
  if (sameDay(date, now)) return clock(date);
  return now - date < 6 * 86_400_000 ? `${DAYS[date.getDay()]} ${clock(date)}` : dateOf(date);
}
const took = (seconds) => (seconds === null || seconds === undefined ? "" : seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`);
const share = (good, over) => (over > 0 ? `${Math.round((good / over) * 100)}%` : "");
const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);
const dot = (colour) => html`<svg class="q" width="14" height="14" aria-hidden="true"><rect width="14" height="14" fill="${colour}"></rect></svg>`;
const plate = (action, label, data = {}, kind = "d") => button(action, label, { kind: `plate ${kind}`, ...data });
/** The people of the floor: each one is a colour, what they do, whether it is a program, and what they carry. */
/** Who stands on the floor of a room. `aside` puts them at its right, beside what they look at instead of in front of it. */
const crowd = (people, desks = false, aside = false) =>
  html`<i class="crowd${aside ? " aside" : ""}" data-fur="crowd" data-desks="${desks ? "yes" : "no"}" data-people="${JSON.stringify(people)}"></i>`;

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

/** The room with its bar, its menu and what is in it. */
function frame({ home, tone, crumbs, decks, here, root, back, lift = "", look = here }, content) {
  const next = nextOf(home);
  const needs = home.needs.length;
  return html`<div class="inside" data-tone="${tone}">
  <header class="strip" data-fur="strip"><a class="plate d" href="${back}" title="Esc">‹ Moon</a>
    <b>${crumbs.map(([label, href], i) => html`${i > 0 && html`<i>›</i>`}${href ? html`<a href="${href}">${label}</a>` : label}`)}</b>
    ${home.hold ? html`<a class="chip" href="/base/workshop">Everything <u>waits</u></a>` : next && html`<a class="chip" href="/w/${next.id}/now">Next start <u>${clock(next.next)}</u> ${next.name}</a>`}
    ${needs > 0 ? html`<button type="button" class="chip alarm" data-do="next-need">Needs you <u>${needs}</u></button>` : html`<span class="chip ok">Needs you <u>nothing</u></span>`}</header>
  <nav class="decks" data-fur="decks" aria-label="Rooms">${decks.map(([id, label, look, href]) => html`<a href="${href ?? `${root}/${id}`}" data-bit data-deck="${look ?? id}" data-on="${id === here ? "yes" : "no"}" data-lift="${lift}" ${id === here && html`aria-current="page"`}>${label}</a>`)}</nav>
  <main class="hall ${look} ${root.startsWith("/w/") ? "dome" : "ship"}">${content}</main></div>`;
}

// ---- the base

/** How the last runs ended, the newest at the right: a small square for each. */
const RAN = { done: "g", failed: "o", stuck: "o", stopped: "m", asking: "y", working: "i", pausing: "i", paused: "y" };
const squares = (runs) => html`<span class="ran" title="How its last runs ended, the newest at the right">${runs.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)).slice(-10).map(({ id, state }) => html`<i class="${RAN[state] ?? "m"}" data-key="${id}"></i>`)}</span>`;
/** What a workflow counts for itself, in words: "3 films ready", "the site is up", "next one today 21:00". */
const valueOf = ({ value, at }) => (at ? dayAnd(at) : value);
const figure = (one) => html`<span class="own ${one.yours && "y"}">${one.at || !/^\d/.test(one.value) ? html`${one.name} <u>${valueOf(one)}</u>` : html`<u>${one.value}</u> ${one.name}`}</span>`;
const TONES = { ask: "y", wrong: "o", live: "g" };

/** One thing that waits for the operator: what it is in plain words, and the one thing to do about it. */
function needCard(need) {
  const key = [need.kind, need.run, need.step, need.folder, need.path, need.workflow].filter(Boolean).join(" ");
  const card = (title, text, action) => html`<div class="call" data-key="${key}" data-fur="board"><h1>${title}</h1><p>${text}</p>${action}</div>`;
  const open = (label) => needPath(need) && html`<a class="plate y" href="${needPath(need)}">${label}</a>`;
  switch (need.kind) {
    case "question": return card(`${need.name} asks you`, need.ask?.question ?? `${need.title} has a question.`, open(need.ask?.pick ? "Open the list" : "Answer"));
    case "claude": return card(`${need.name} asks you`, need.question ?? "Claude Code waits for your answer.", open("Answer"));
    case "stuck": return card(`${need.name} is stuck`, need.reason ?? `${need.title} can't go on by itself.`, open("Look at it"));
    case "unsaved": return card(`${need.name} couldn't save its work`, `The files are on this computer, but they didn't get into git: ${need.reason}`, open("Look at it"));
    case "late": return card(`${need.name} is late`, `Today's result should have been here at ${need.doneBy}.`, need.run ? open("Look at it") : plate("start", "Start it now", { workflow: need.workflow }, "y"));
    default: return card(`"${need.folder}" can't start`, `Its file has a mistake: ${need.message}`, html`<p class="rest">Everything else works. It comes back by itself when the file is right.</p>${plate("copy-text", "Copy this for Claude", { text: `Coppicer can't read workflows/${need.folder}/workflow.json: ${need.message} Please fix that file.` }, "y")}`);
  }
}

/** What a day usually takes: the one in the middle of those before today on which something was used. */
function usualOf(days) {
  const used = days.slice(0, -1).map(({ tokens }) => tokens).filter((tokens) => tokens > 0).sort((a, b) => a - b);
  return used[used.length >> 1] ?? 0;
}

/** The one sentence that says how everything is, and what comes next. */
function headline(home, villages, usual, more) {
  const needs = home.needs.length;
  const live = villages.filter(({ awake }) => awake).length;
  const next = nextOf(home);
  return html`<header class="saying">${needs > 0 ? html`<h1 class="y">${needs === 1 ? "One thing needs you." : `${needs} things need you.`}</h1>` : home.hold ? html`<h1 class="o">Everything waits.</h1>` : html`<h1 class="g">All is well.</h1>`}
    <p>${more > 0 && html`<span class="y">${count(more, "more waits", "more wait")} behind these, press "Needs you" for all</span> · `}${live > 0 ? html`<span class="g">${live} of ${villages.length} projects ${live === 1 ? "is" : "are"} at work</span>` : "Nothing is at work"}${next && !home.hold && html` · next start <span class="w">${clock(next.next)}</span> ${next.name}`} · <span class="w">${short(home.tokensToday)}</span> tokens today${usual > 0 && html`, a usual day has ${short(usual)}`}</p></header>`;
}

/** A line for a project or a workflow: what it is, what it does now, how its last runs went, and its own number. */
const row = ({ key, href, colour, name, tone, sub, runs, own }) => html`<a class="row" data-key="${key}" href="${href}">${dot(colour)}<b>${name}</b><span class="${TONES[tone] ?? "m"}">${sub}</span>${squares(runs)}${own}</a>`;
const figuresOf = (workflows) => workflows.flatMap(({ figures }) => figures ?? []);
/** Of all numbers of a project, the one for its line: what waits for the operator, or else the first. */
const firstFigure = (workflows) => figuresOf(workflows).find(({ yours }) => yours) ?? figuresOf(workflows)[0];

function control({ home, numbers }) {
  // Whoever needs the operator is on top, then whoever works, then the rest by their next start.
  const rank = ({ tone }) => ({ ask: 0, wrong: 0, live: 1 })[tone] ?? 2;
  const soonest = ({ workflows }) => workflows.filter(({ next, on }) => next && on).map(({ next }) => next).sort()[0] ?? "9";
  const villages = villagesOf(home).toSorted((a, b) => rank(a) - rank(b) || soonest(a).localeCompare(soonest(b)));
  const people = villages.slice(0, 6).map(({ colour, awake }) => [colour, awake ? "work" : "stand", 0, 0]);
  const most = window.innerWidth < 1400 ? 2 : 3;
  const more = home.needs.length - most;
  return html`${headline(home, villages, usualOf(numbers.days), more)}
  ${home.needs.length > 0 && html`<div class="calls">${home.needs.slice(0, most).map(needCard)}</div>`}
  <section class="screen rows long" data-fur="screen"><h2>Your projects <span class="m">press one to go there</span></h2>
    <p class="row caps"><i></i><span>Project</span><span>Now</span><span class="ran">Its last runs</span><span class="own">Its own number</span></p>
    ${villages.map(({ id, name, project, colour, workflows, tone, sub }) => row({ key: id, href: project ? `/p/${encodeURIComponent(project)}` : `/w/${workflows[0].id}/now`, colour, name, tone, sub, runs: workflows.flatMap(({ history }) => history),
      own: firstFigure(workflows) ? figure(firstFigure(workflows)) : html`<span class="own m">${count(workflows.length, "workflow")}</span>` }))}</section>
  ${crowd(people, true)}`;
}

/** What one workflow does now, in a few words. */
function inWords(line) {
  const { run, nodes, on, next, at, after } = line;
  if (run && isOpen(run)) {
    if (run.state === "asking") return ["ask", "asks you"];
    if (run.state === "stuck") return ["wrong", "is stuck"];
    if (["paused", "pausing"].includes(run.state)) return ["ask", "is paused"];
    const busy = nodes.filter(({ state }) => state === "working");
    return ["live", busy.length === 1 ? `at work: ${busy[0].title}` : "at work"];
  }
  if (!on) return ["", "switched off"];
  return ["", next ? `rests until ${dayAnd(next)}` : at || after ? "rests" : "starts by hand"];
}

/** The page of a project: its own numbers, its workflows, and what it keeps ready. */
function village({ home, colours, look, project }) {
  const one = villagesOf(home).find((each) => each.project === project);
  const all = figuresOf(one.workflows);
  const tiles = [...all.filter(({ yours }) => yours), ...all.filter(({ yours }) => !yours)].slice(0, 4);
  const holder = one.workflows.find(({ shelf }) => shelf);
  return html`<header class="saying"><h1 data-c="${one.colour}">${one.name}</h1><p>${count(one.workflows.length, "workflow")} · <span class="${TONES[one.tone] ?? ""}">${one.sub}</span></p></header>
  ${tiles.length > 0 && html`<div class="tiles">${tiles.map((each, i) => html`<div class="tile" data-key="${i} ${each.name}" data-fur="board"><u class="${each.yours ? "y" : "w"}">${valueOf(each)}</u><em>${each.name}</em></div>`)}</div>`}
  <section class="screen rows long" data-fur="screen"><h2>Its workflows <span class="m">press one to go inside</span></h2>
    <p class="row caps"><i></i><span>Workflow</span><span>Now</span><span class="ran">Its last runs</span><span class="own">What it is for</span></p>
    ${one.workflows.map((line) => row({ key: line.id, href: `/w/${line.id}/now`, colour: colours.get(line.id), name: line.name, tone: inWords(line)[0], sub: inWords(line)[1], runs: line.history, own: html`<span class="own m">${cut(line.about, 64)}</span>` }))}</section>
  ${holder && html`<div class="racks one">${holder.keeps === "papers" ? desk(holder, colours.get(holder.id)) : rack(holder, colours.get(holder.id), look.rack?.[holder.id] ?? 0)}</div>`}
  ${crowd(one.workflows.slice(0, 5).map(({ id, run }) => [colours.get(id), run && isOpen(run) ? "work" : "stand", 0, 0]), true)}`;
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
  const says = { next: html`<span class="y">${due ? first(dayAnd(due)) : "Goes out next"}</span>`, ready: html`<span class="g">Ready</span>`, held: html`<span class="o">Held back</span>`, away: html`<span class="m">Put aside</span>` }[state];
  return html`${says}<span>${marks || cut(title, 26)}</span>`;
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

/** The desk of a workflow whose work ends as papers: first what waits for the operator, then what was sent, accepted and let go. */
function desk(line, colour) {
  const items = keptOf(line.id);
  const sign = html`<h2 class="sign" data-c="${colour}">Your desk</h2>`;
  if (!items) return html`<section class="desk" data-key="${line.id}">${sign}<p class="m">Looks at the desk.</p></section>`;
  const by = (...states) => items.filter(({ state }) => states.includes(state));
  const [waits, sent, done, away] = [by("next", "ready"), by("held", "out"), by("done"), by("away")];
  const tiles = [[waits.length + by("held").length, "wait for you", "y"], [sent.length, "sent", "w"], [done.length, "accepted", "g"], [away.length, "let go", "m"]];
  const part = (key, title, list, empty) => html`<div class="part" data-key="${key}"><h2>${title}</h2>
    ${list.length ? html`<ul class="kept">${list.map((one) => paper(line.id, one))}</ul>` : html`<p class="m">${empty}</p>`}</div>`;
  // One screen that stays where it is, and what lies on the desk scrolls in it: the room's furniture doesn't move with a scroll.
  return html`<section class="desk" data-key="${line.id}">${sign}
    <div class="tiles">${tiles.map(([value, name, tone]) => html`<div class="tile" data-key="${name}" data-fur="board"><u class="${value ? tone : "m"}">${value}</u><em>${name}</em></div>`)}</div>
    <section class="screen long papers" data-key="papers" data-fur="screen">
      ${part("waits", "On your desk", [...by("held"), ...waits], "Nothing waits for you. New ones come at night.")}
      ${part("sent", "Sent", by("out"), "Nothing is out yet. What you send hangs here until it is accepted.")}
      ${done.length > 0 && part("done", "Accepted", done, "")}
      ${away.length > 0 && part("away", "Let go", away, "")}</section></section>`;
}

function gate(lines, colours) {
  const [next] = lines.flatMap(({ id }) => (keptOf(id) ?? []).filter(({ state }) => state === "next").map((one) => ({ ...one, workflow: id }))).sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
  return html`<aside class="gate"><i class="pane" data-fur="window"></i>
    <p class="plate y">${next?.due ? html`Goes out<br>${dayAnd(next.due)}` : next ? "Goes out next" : "No time is set"}</p>
    <div class="door" data-fur="hatch" data-colour="${next ? colours.get(next.workflow) : ""}">${next ? html`<span class="w">${cut(next.title, 40)}</span>` : html`<span class="m">Nothing waits at the hatch.</span>`}</div></aside>`;
}

function numbersRoom({ home, numbers, colours }) {
  const all = (pick) => numbers.days.reduce((sum, day) => sum + pick(day), 0);
  return html`<section class="screen chart" data-fur="screen"><h2>Runs a day <span class="m">the last two weeks, today at the right</span></h2>${bars(numbers.days, RUNS)}
      <p><span class="g">${all(({ good }) => good)} ended well</span> · <span class="o">${all(({ runs, good }) => runs - good)} did not, or still go</span></p>
      <h2>Tokens a day</h2>${bars(numbers.days, TOKENS)}<p>${short(all(({ tokens }) => tokens))} in two weeks · <span class="y">${short(home.tokensToday)}</span> today</p></section>
    <section class="screen table long" data-fur="screen" data-lamp="ice"><table><thead><tr><th>Workflow</th><th>Runs</th><th>Good</th><th>Time</th><th>Tokens</th><th class="l">Two weeks</th></tr></thead>
      <tbody>${numbers.workflows.map(({ id, name, runs, good, over, seconds, tokens, days }) => html`<tr data-key="${id}"><td><a href="/w/${id}/numbers">${dot(colours.get(id))}<span class="w">${name}</span></a></td><td>${runs}</td><td>${share(good, over)}</td><td>${took(seconds)}</td><td>${short(tokens)}</td><td class="l">${bars(days, RUNS, 24)}</td></tr>`)}</tbody></table></section>
    <section class="screen wide" data-fur="screen" data-lamp="red"><h2>What went wrong lately</h2>${numbers.troubles.length === 0 && html`<p class="g">Nothing went wrong lately.</p>`}
      ${numbers.troubles.map(({ at, run, step, name, title, text, fixed }) => html`<a class="line" data-key="${at} ${run} ${step}" href="/r/${run}${step && `/${step}`}"><span class="m">${past(at)}</span> <span class="${fixed ? "g" : "o"}">${fixed ? "fixed" : "open"}</span> <span class="w">${name}${title && `, ${title}`}</span>${text && `: ${text}`}</a>`)}</section>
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
  if (holder.keeps === "papers") return html`<div class="racks one">${desk(holder, colours.get(holder.id))}</div>${crowd([[colours.get(line.id), "look", 0, 0]], false, true)}`;
  return html`<div class="racks one">${rack(holder, colours.get(holder.id), look.rack?.[holder.id] ?? 0)}
    ${holder.id !== line.id && html`<p class="plate d">What ${line.name} makes stands on the shelf of ${holder.name}.</p>`}</div>${gate([holder], colours)}${crowd([[colours.get(line.id), "walk", 0, 2]])}`;
}

function figures({ line, numbers, colours }) {
  const mine = numbers.workflows.find(({ id }) => id === line.id);
  if (!mine) return html`<section class="screen" data-fur="screen"><h2>Numbers</h2><p class="m">Nothing is counted yet.</p></section>`;
  const big = (label, value, tone = "w") => html`<div class="big"><span class="${tone}">${value || "0"}</span><em>${label}</em></div>`;
  // A shelf may say how often its things were seen.
  const seen = (line.shelf ? (keptOf(line.id) ?? []) : []).filter(({ state }) => state === "out").map((one) => ({ ...one, views: one.points.find(({ name }) => name === "views")?.value ?? 0 })).filter(({ views }) => views > 0).sort((a, b) => b.views - a.views);
  const film = ({ id, title, views }) => html`<button type="button" class="line" data-key="${id}" data-do="film" data-workflow="${line.id}" data-item="${id}"><span class="y">${views.toLocaleString("en-GB")}</span> ${title}</button>`;
  return html`<section class="screen figures" data-fur="screen">${(line.figures ?? []).map((one) => big(one.name, valueOf(one), one.yours ? "y" : "w"))}${big("runs", mine.runs)}${mine.over > 0 && big("ended well", share(mine.good, mine.over), "g")}${mine.seconds !== null && big("a good run takes", took(mine.seconds))}${big("tokens", short(mine.tokens), "y")}</section>
    <section class="screen chart" data-fur="screen" data-lamp="ice"><h2>Runs a day <span class="m">the last two weeks, today at the right</span></h2>${bars(mine.days, RUNS)}<h2>Tokens a day</h2>${bars(mine.days, TOKENS)}</section>
    ${seen.length > 0 && html`<section class="screen" data-fur="screen" data-lamp="foil"><h2>Seen most</h2>${seen.slice(0, 4).map(film)}${seen.length > 4 && html`<h2>Seen least</h2>${seen.slice(4).slice(-4).reverse().map(film)}`}</section>`}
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
    [true, html`<section class="board wide" data-key="at" data-fur="board"><h1>${workflow.at ? `It starts every ${workflow.weekday ? workflow.weekday[0].toUpperCase() + workflow.weekday.slice(1) : "day"} at` : workflow.after ? "It starts after another one" : "It only starts by hand"}</h1><p>${line.on && line.next ? `Next: ${when(line.next)}.` : "Give it a time, and it starts by itself."}</p>${clocks(workflow.id, "at", workflow.at)}</section>`],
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

const ROOMS = { control, numbers: numbersRoom, history: historyRoom, workshop };
const FLOORS = { now, history: runsRoom, shelf: shelfRoom, numbers: figures, dials };

/** A room of the base. `data` has the first page, the numbers, and for the workshop the rules. */
export function baseRoom(id, data) {
  const colours = coloursOf(data.home.workflows);
  return frame({ home: data.home, tone: id, crumbs: [["THE BASE", id === "control" ? null : "/base"], ...(id === "control" ? [] : [[TITLES[id].toUpperCase()]])], decks: BASE, here: id, root: "/base", back: "/" }, ROOMS[id]({ ...data, colours }));
}

/** Whether this is the name of a project. */
export const isProject = (home, name) => home.workflows.some(({ project }) => project && project === name);

/** The page of a project. Its menu has its workflows. */
export function projectRoom(project, data) {
  const colours = coloursOf(data.home.workflows);
  const lines = data.home.workflows.filter((one) => one.project === project);
  const decks = [["village", "Overview", "control", `/p/${encodeURIComponent(project)}`], ...lines.slice(0, 5).map(({ id, name }) => [id, name, "now", `/w/${id}/now`])];
  return frame({ home: data.home, tone: "control", crumbs: [["THE BASE", "/base"], [project.toUpperCase()]], decks, here: "village", root: "/p", back: "/", lift: colours.get(lines[0].id) }, village({ ...data, colours, project }));
}

/** A floor of a colony's dome. */
export function domeRoom(id, workflow, data) {
  const colours = coloursOf(data.home.workflows);
  const line = data.home.workflows.find((one) => one.id === workflow);
  // A shelf of papers is a desk.
  const papers = line.keeps === "papers";
  const decks = papers ? DOME.map((deck) => (deck[0] === "shelf" ? ["shelf", "Desk", "shelves"] : deck)) : DOME;
  const title = papers && id === "shelf" ? "Desk" : TITLES[id];
  // While its run waits with a list, the list is what goes on now.
  const list = id === "now" && line.run && listOf(data.home, line.run.id);
  return frame({ home: data.home, tone: "", crumbs: [["THE BASE", "/base"], ...(line.project ? [[line.project.toUpperCase(), `/p/${encodeURIComponent(line.project)}`]] : []), [line.name.toUpperCase(), id === "now" ? null : `/w/${workflow}/now`], ...(id === "now" ? [] : [[title.toUpperCase()]])], decks, here: id, root: `/w/${workflow}`, back: `/w/${workflow}`, lift: colours.get(workflow), look: list ? "pick" : id },
    list ? pickRoom(list, data.look.picks) : FLOORS[id]({ ...data, line, colours, colour: colours.get(workflow) }));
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
