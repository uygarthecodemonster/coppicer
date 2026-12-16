// The first page: every team, what needs the operator, and the day.
import { html } from "./html.js";
import { icon } from "./icons.js";
import { atWork, button, isOpen, meter, running, smallMap } from "./parts.js";
import { day } from "./timeline.js";
import { clock, eventLine, headline, nextLine, runState, short } from "./words.js";

const startButton = (workflow) => button(workflow.choices.length > 0 ? "choose" : "start", "Start", { sign: "play", kind: "main", workflow: workflow.id });

function need(item, index) {
  const at = html`<span class="since">${item.since && running(item.since)}</span>`;
  const open = (kind = "") => html`<a class="button ${kind}" data-nav href="/r/${item.run}/${item.step ?? ""}">Open</a>`;
  switch (item.kind) {
    case "question":
      return html`<li class="need asking" data-key="${item.run}-${item.step}"><header>${icon("hand")}<b>Asks you</b>${at}</header>
        <h3>${item.ask.question}</h3><p>${item.name}, ${item.title}</p>
        <div class="row">${item.ask.options.map((option, place) => button("answer", option, { kind: "main", hot: index === 0 ? String(place + 1) : undefined, run: item.run, step: item.step, ask: item.ask.key, choice: option }))}${open()}</div></li>`;
    case "stuck":
      return html`<li class="need stuck" data-key="${item.run}-${item.step}"><header>${icon("octagon-x")}<b>Stuck</b>${at}</header>
        <h3>${item.reason}</h3><p>${item.name}, ${item.title}</p>
        <div class="row">${open("main")}${button("change", "Change something", { run: item.run, step: item.step })}${button("redo", "Try again", { run: item.run, step: item.step })}</div></li>`;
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
    <div class="map">${smallMap(nodes, 600, 118, run?.id ?? workflow.id)}
      <p class="line">${run && isOpen(run) && run.now ? html`<b>${run.now.step}</b> ${run.now.text ?? "Getting ready"}` : nextLine(workflow, name)}</p></div>
    <div class="facts"><dl>${meter("Steps", done, { of: nodes.length })}${meter("Time", run ? running(run.startedAt, run.endedAt) : "-")}${meter("Hand-offs", run?.handoffs ?? 0)}${meter("Tokens", short(run?.tokens ?? 0))}</dl>
      <div class="runs"><span>${models > 0 ? `${models} with AI` : "No AI"}</span>${pastRuns(workflow.history)}</div>
      <div class="row">${run && isOpen(run) ? html`<a class="button main" href="/r/${run.id}">${icon("eye")}<span>Watch</span></a>${run.state !== "stuck" && button(run.state === "paused" || run.state === "pausing" ? "resume" : "pause", run.state === "paused" || run.state === "pausing" ? "Go on" : "Pause", { run: run.id })}` : startButton(workflow)}
        <a class="button bare" href="/w/${workflow.id}/settings" aria-label="Settings" title="Settings">${icon("sliders")}</a></div></div></li>`;
}

/** A workflow that goes on with the result of another one stands under it. */
function inOrder(workflows) {
  const under = (id) => workflows.filter((workflow) => workflow.after === id).flatMap((workflow) => [workflow, ...under(workflow.id)]);
  const tops = workflows.filter(({ after }) => !after || !workflows.some(({ id }) => id === after));
  return tops.flatMap((workflow) => [workflow, ...under(workflow.id)]);
}

export function operations(home) {
  const name = (id) => home.workflows.find((workflow) => workflow.id === id)?.name ?? id;
  const titles = (event) => (id) => home.workflows.find((workflow) => workflow.id === event.workflow)?.nodes.find((node) => node.id === id)?.title ?? name(id);
  const { teams, agents } = atWork(home);
  return html`<div class="operations">
    <div class="sky" data-own></div>
    <section class="teams"><header class="title"><h1>${headline(home)}</h1>
        <dl class="meters">${meter("Teams at work", teams, { of: home.workflows.length })}${meter("Agents at work", agents)}${meter("Tokens today", short(home.tokensToday))}</dl></header>
      <ul>${inOrder(home.workflows).map((workflow) => strip(workflow, name))}</ul></section>
    <aside class="rail glass">
      <section><h2>Needs you <b class="${home.needs.length > 0 && "some"}">${home.needs.length}</b></h2>
        ${home.needs.length > 0 ? html`<ul class="needs">${home.needs.map(need)}</ul>` : html`<p class="empty">When an agent has a question or can't go on, it shows up here.</p>`}</section>
      <section class="feed"><h2>Traffic</h2>
        ${home.feed.length > 0 ? html`<ol>${home.feed.map((event) => html`<li class="${event.type.replace(".", "-")}" data-key="${event.seq}"><time>${clock(event.at, true)}</time><a href="/r/${event.run}/${event.step ?? ""}"><b>${event.stepTitle ?? event.name}</b> ${eventLine(event, titles(event))}</a></li>`)}</ol>` : html`<p class="empty">Every result that one agent passes to another appears here. Start a workflow to see it.</p>`}</section>
    </aside>
    <section class="day time glass"><h2>Today</h2><div class="lanes-box">${day({ ...home, workflows: inOrder(home.workflows) })}</div></section>
  </div>`;
}
