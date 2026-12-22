// The first page: every team, what needs the operator, and the day.
import { html } from "./html.js";
import { icon } from "./icons.js";
import { atWork, button, isOpen, meter, running, smallMap } from "./parts.js";
import { day } from "./timeline.js";
import { LOOKS, token } from "./token.js";
import { ago, clock, count, eventLine, headline, needPath, nextLine, runState, short, unitState } from "./words.js";

const startButton = (workflow) => button(workflow.choices.length > 0 ? "choose" : "start", "Start", { sign: "play", kind: "main", workflow: workflow.id });

function need(item, index) {
  const at = html`<span class="since">${item.since && running(item.since)}</span>`;
  const open = (kind = "") => html`<a class="button ${kind}" data-nav href="/r/${item.run}/${item.step ?? ""}">Open</a>`;
  switch (item.kind) {
    case "claude":
      return html`<li class="need asking" data-key="${item.path}"><header>${icon("hand")}<b>Asks you</b>${at}</header>
        <h3>${item.question}</h3><p>${item.name}, ${item.title}. Answer it in Claude Code.</p>
        <div class="row"><a class="button main" data-nav href="${item.path}">Look at it</a></div></li>`;
    case "question":
      return html`<li class="need asking" data-key="${item.run}-${item.step}"><header>${icon("hand")}<b>Asks you</b>${at}</header>
        <h3>${item.ask.question}</h3><p>${item.name}, ${item.title}</p>
        <div class="row">${item.ask.pick ? html`<a class="button main" data-nav href="${needPath(item)}">Open the list</a>` : item.ask.options.map((option, place) => button("answer", option, { kind: "main", hot: index === 0 ? String(place + 1) : undefined, run: item.run, step: item.step, ask: item.ask.key, choice: option }))}${open()}</div></li>`;
    case "stuck":
      return html`<li class="need stuck" data-key="${item.run}-${item.step}"><header>${icon("octagon-x")}<b>Stuck</b>${at}</header>
        <h3>${item.reason}</h3><p>${item.name}, ${item.title}</p>
        <div class="row">${open("main")}${button("change", "Change something", { run: item.run, step: item.step })}${button("redo", "Try again", { run: item.run, step: item.step })}</div></li>`;
    case "unsaved":
      return html`<li class="need stuck" data-key="${item.run}-unsaved"><header>${icon("wrench")}<b>Not on GitHub</b>${at}</header>
        <h3>${item.reason}</h3><p>${item.name}, the folder ${item.folder}. The next run tries again.</p>
        <div class="row">${open("main")}</div></li>`;
    case "late":
      return html`<li class="need stuck" data-key="${item.workflow}-late"><header>${icon("timer")}<b>Late</b>${at}</header>
        <h3>Today's result should have been here at ${item.doneBy}.</h3><p>${item.name}</p>
        <div class="row">${item.run ? open("main") : button("start", "Start it now", { kind: "main", workflow: item.workflow })}</div></li>`;
    default:
      return html`<li class="need stuck" data-key="${item.folder}-broken"><header>${icon("wrench")}<b>Can't be read</b></header><h3>${item.message}</h3><p>The workflow in "${item.folder}"</p></li>`;
  }
}

/** The last runs as bars: how long each one took and how it ended. */
function pastRuns(history) {
  const longest = Math.max(1, ...history.map(({ startedAt, endedAt }) => new Date(endedAt ?? Date.now()) - new Date(startedAt)));
  return html`<svg class="bars" viewBox="0 0 120 30" preserveAspectRatio="xMaxYMax meet" role="img" aria-label="The last runs">${history.slice(0, 20).map((run, index) => {
    const tall = Math.max(4, 28 * Math.sqrt((new Date(run.endedAt ?? Date.now()) - new Date(run.startedAt)) / longest));
    return html`<rect class="span ${run.state}" x="${114 - index * 6}" y="${30 - tall}" width="4" height="${tall}"></rect>`;
  })}</svg>`;
}

function strip(workflow, name) {
  const { run, nodes } = workflow;
  const state = run?.state ?? "idle";
  const models = nodes.filter((node) => node.model).length;
  const done = nodes.filter((node) => node.state === "ok" || node.state === "skipped").length;
  return html`<li class="strip glass ${state} ${workflow.after && "follows"} ${!workflow.on && "off"}" data-key="${workflow.id}">
    <div class="who"><p class="state">${run && isOpen(run) && html`<i class="pulse"></i>`}${runState(run?.state)}</p>
      <h2><a href="/w/${workflow.id}" data-nav>${workflow.name}</a></h2>
      <p>${workflow.about}</p></div>
    <div class="map">${smallMap(nodes, 420, 150, run?.id ?? workflow.id)}
      <p class="line">${run && isOpen(run) && run.now ? html`<b>${run.now.step}</b> ${run.now.text ?? "Getting ready"}` : nextLine(workflow, name)}</p></div>
    <div class="facts"><dl>${meter("Steps", done, { of: nodes.length })}${meter("Time", run ? running(run.startedAt, run.endedAt) : "-")}${meter("Hand-offs", run?.handoffs ?? 0)}${meter("Tokens", short(run?.tokens ?? 0))}</dl>
      <div class="runs"><span>${models > 0 ? `${models} with AI` : "No AI"}</span>${pastRuns(workflow.history)}</div>
      <div class="row">${run && isOpen(run) ? html`<a class="button main" href="/r/${run.id}">${icon("eye")}<span>Watch</span></a>${run.state !== "stuck" && button(run.state === "paused" || run.state === "pausing" ? "resume" : "pause", run.state === "paused" || run.state === "pausing" ? "Go on" : "Pause", { run: run.id })}` : startButton(workflow)}
        <a class="button bare" href="/w/${workflow.id}/settings" aria-label="Settings" title="Settings">${icon("sliders")}</a>
        ${button("put-away", "", { kind: "bare", sign: "trash", tip: `Hide or delete ${workflow.name}`, workflow: workflow.id })}</div></div></li>`;
}

/** The workflows that are hidden, and old runs whose workflow is gone. */
const putAway = (away) => html`<details class="away" data-key="away"><summary>${away.length} hidden</summary><ul class="changes plate">${away.map(({ id, name, runs, gone }) => html`<li data-key="${id}"><div><b>${gone ? name : html`<a href="/w/${id}">${name}</a>`}</b>
    <p>${gone ? `The workflow is gone. ${count(runs, "old run")} left.` : `${count(runs, "run")}. It doesn't start by itself.`}</p></div>
    <div class="row">${!gone && button("hide", "Bring back", { sign: "eye", workflow: id, on: "no" })}${button("ask-delete", "Delete", { sign: "trash", workflow: id })}</div></li>`)}</ul></details>`;

const sent = ({ agents, swarms }) => [agents > 0 && count(agents, "agent"), swarms > 0 && count(swarms, "swarm")].filter(Boolean).join(", ");

/** One agent on the card of its team: its token, and in words what it does. */
function member(node, path, kind = unitState(node).kind) {
  const line = kind === "ok" ? (node.result ?? "Done") : kind === "skipped" ? "Stopped" : kind === "todo" ? "Waits" : (node.now ?? "Getting ready");
  return html`<li class="member ${kind}" data-key="${node.id}"><a href="${node.map ?? `${path}/${node.id}`}">${token({ ...node, helpers: [] }, kind)}<span><b>${node.title}</b><span class="doing">${line}</span></span></a></li>`;
}

/** A session of Claude Code that is at work now: Claude, and everyone it sent out. */
function sessionStrip({ id, name, project, path, state, waitsFor, agents, swarms, live }) {
  const [lead, ...team] = live.nodes;
  const order = { asking: 0, working: 0, ok: 1, skipped: 2 };
  const shown = team.toSorted((a, b) => order[a.state] - order[b.state] || String(b.startedAt).localeCompare(String(a.startedAt)));
  return html`<li class="strip glass watched ${state}" data-key="${id}">
    <div class="who"><p class="state"><i class="pulse"></i>${runState(state)}</p><h2><a href="${path}" data-nav>${name}</a></h2><p>${project}</p></div>
    <div class="facts"><dl>${meter("At work", live.atWork)}${meter("This turn", running(live.startedAt))}${meter("Agents", agents)}${meter("Swarms", swarms)}</dl>
      <div class="row"><a class="button main" href="${path}">${icon("eye")}<span>Watch</span></a></div></div>
    <div class="crowd"><ul class="lead">${member({ ...lead, now: waitsFor ?? lead.now }, path, state)}</ul>
      ${shown.length > 0 && html`<ul class="members">${shown.map((node) => member(node, path))}</ul>`}${live.earlier > 0 && html`<p class="earlier">and ${live.earlier} earlier</p>`}</div></li>`;
}

const sessionRow = ({ id, name, project, path, state, lastAt, ...more }) =>
  html`<li class="${state}" data-key="${id}"><a href="${path}" data-nav><i></i><b>${name}</b></a><span class="project">${project}</span><span class="sent-out">${sent(more)}</span><em>${state === "closed" ? "" : runState(state)}</em><time>${ago(lastAt)}</time>${button("remove", "", { kind: "bare", sign: "x", tip: `Remove ${name} from Coppicer`, session: id })}</li>`;

/** How many sessions are listed before "more" has to be opened. */
const FIRST = 4;

/** Everything that Claude Code does on this computer, also what Coppicer didn't start. */
function claudeCode({ sessions, removed }) {
  const busy = sessions.filter(({ state }) => state === "working" || state === "asking");
  const others = sessions.filter((session) => !busy.includes(session));
  const rest = [...others.filter(({ state }) => state === "rest"), ...others.filter(({ state }) => state !== "rest")];
  const older = rest.slice(FIRST);
  return html`<header class="part"><h2>Claude Code</h2><p>${count(sessions.length, "session")} on this computer${removed > 0 && html`, ${removed} removed ${button("restore", "Bring back", { kind: "bare" })}`}</p></header>
    <ul>${busy.map(sessionStrip)}</ul>
    ${rest.length > 0 && html`<div class="sessions glass" data-key="sessions"><ul>${rest.slice(0, FIRST).map(sessionRow)}</ul>
      ${older.length > 0 && html`<details data-key="older"><summary>${older.length} older</summary><ul>${older.map(sessionRow)}</ul></details>`}</div>`}`;
}

/** What happened in the own runs and in Claude Code, newest first. */
function traffic(home, titles) {
  const verb = { start: "begins", result: "hands back", stopped: "" };
  const own = home.feed.map((event) => ({ at: event.at, key: event.seq, kind: event.type.replace(".", "-"), path: `/r/${event.run}/${event.step ?? ""}`, who: event.stepTitle ?? event.name, text: eventLine(event, titles(event)) }));
  const watched = (home.claude?.feed ?? []).map(({ at, kind, path, who, text }) => ({ at, key: `${path}-${kind}`, kind: { result: "output", stopped: "step-ended" }[kind] ?? kind, path, who, text: `${verb[kind]} ${kind === "result" ? `"${text}"` : kind === "start" ? `(${text})` : text}` }));
  return [...own, ...watched].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
}

/** A workflow that goes on with the result of another one stands under it. */
function inOrder(workflows) {
  const under = (id) => workflows.filter((workflow) => workflow.after === id).flatMap((workflow) => [workflow, ...under(workflow.id)]);
  const tops = workflows.filter(({ after }) => !after || !workflows.some(({ id }) => id === after));
  const chains = tops.map((workflow) => [workflow, ...under(workflow.id)]);
  // Whoever is at work stands on top.
  const rests = (chain) => (chain.some(({ run }) => run && isOpen(run)) ? 0 : 1);
  return chains.toSorted((a, b) => rests(a) - rests(b)).flat();
}

const SHOWS = [["all", "All"], ["own", "My workflows"], ["claude", "Claude Code"]];

/** The first page. `show` leaves out the own workflows or Claude Code, for whoever only wants to see the other. */
export function operations(everything, show = "all") {
  const home = !everything.claude || show === "all" ? everything : show === "own" ? { ...everything, claude: null } : { ...everything, workflows: [], away: [], feed: [] };
  const name = (id) => home.workflows.find((workflow) => workflow.id === id)?.name ?? id;
  const titles = (event) => (id) => home.workflows.find((workflow) => workflow.id === event.workflow)?.nodes.find((node) => node.id === id)?.title ?? name(id);
  const { teams, agents } = atWork(home);
  const feed = traffic(home, titles);
  const own = show !== "claude" && html`${home.claude && html`<header class="part"><h2>My workflows</h2><p>They start by themselves, and Coppicer runs them</p></header>`}
      ${home.workflows.length > 0 ? html`<ul>${inOrder(home.workflows).map((workflow) => strip(workflow, name))}</ul>` : html`<p class="empty none-yet">There is no workflow here yet. Each one is a folder in <code>.coppicer/workflows</code>, and Claude Code can write it for you.</p>`}
      ${home.away.length > 0 && putAway(home.away)}`;
  const watched = home.claude && claudeCode(home.claude);
  // The own workflows stand first, unless they all rest while Claude Code is at work.
  const resting = !home.workflows.some(({ run }) => run && isOpen(run));
  const busy = (home.claude?.sessions ?? []).some(({ state }) => state === "working" || state === "asking");
  return html`<div class="operations">
    <section class="teams"><header class="title"><h1>${headline(home)}</h1>
        <dl class="meters">${meter("Teams at work", teams)}${meter("Agents at work", agents)}${home.tokensToday > 0 && meter("Tokens today", short(home.tokensToday))}</dl></header>
      <div class="bar">${everything.claude && html`<div class="switch shows" role="group" aria-label="What to show">${SHOWS.map(([id, label]) => button("show-only", label, { kind: show === id ? "on" : "", show: id }))}</div>`}
      <ul class="legend">${LOOKS.map(([look, says]) => html`<li class="${look}">${says}</li>`)}</ul></div>
      ${resting && busy ? [watched, own] : [own, watched]}</section>
    <aside class="rail glass">
      <section><h2>Needs you <b class="${home.needs.length > 0 && "some"}">${home.needs.length}</b></h2>
        ${home.needs.length > 0 ? html`<ul class="needs">${home.needs.map(need)}</ul>` : html`<p class="empty">When an agent has a question or can't go on, it shows up here.</p>`}</section>
      <section class="feed"><h2>Traffic</h2>
        ${feed.length > 0 ? html`<ol>${feed.map(({ at, key, kind, path, who, text }) => html`<li class="${kind}" data-key="${key}"><time>${clock(at, true)}</time><a href="${path}"><b>${who}</b> ${text}</a></li>`)}</ol>` : html`<p class="empty">Every result that one agent passes to another appears here. Start a workflow to see it.</p>`}</section>
    </aside>
    <section class="day time glass"><h2>Today</h2><div class="lanes-box">${day({ ...home, workflows: inOrder(home.workflows) })}</div></section>
  </div>`;
}
