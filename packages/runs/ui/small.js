// The small window that stays on top of all other programs, for while the operator does something else.
import { html } from "./html.js";
import { icon } from "./icons.js";
import { button, isOpen, running } from "./parts.js";
import { headline, runState } from "./words.js";

function need(item) {
  if (item.kind !== "question") return html`<li class="need stuck" data-key="${item.run ?? item.folder}-${item.step}"><h3>${item.reason ?? item.message ?? `${item.name} is late`}</h3><p>${item.name}</p>${item.run && html`<div class="row">${button("show", "Open", { kind: "main", path: `/r/${item.run}/${item.step ?? ""}` })}</div>`}</li>`;
  return html`<li class="need asking" data-key="${item.run}-${item.step}"><h3>${item.ask.question}</h3><p>${item.name}, ${item.title}</p>
    <div class="row">${item.ask.options.map((option) => button("answer", option, { kind: "main", run: item.run, step: item.step, ask: item.ask.key, choice: option }))}</div></li>`;
}

export function small(home) {
  const open = home.workflows.filter(({ run }) => run && isOpen(run));
  return html`<header><img src="${new URL("/icon.svg", window.location.href)}" alt="" width="22" height="22"><h1>${headline(home)}</h1>
      ${button("hold", "", { kind: "bare", sign: home.hold ? "play" : "pause", on: home.hold ? "no" : "yes", tip: home.hold ? "Continue all" : "Hold all" })}</header>
    ${home.needs.length > 0 && html`<ul class="needs">${home.needs.slice(0, 3).map(need)}</ul>`}
    <ul class="teams">${open.map(({ id, name, run, nodes }) => html`<li class="${run.state}" data-key="${id}"><button type="button" data-do="show" data-path="/r/${run.id}"><b>${name}</b><span>${running(run.startedAt, run.endedAt)}</span></button>
      <ol class="beads">${nodes.map((node) => html`<li class="${node.asking ? "asking" : node.state}" title="${node.title}"></li>`)}</ol>
      <p>${run.now ? html`<b>${run.now.step}</b> ${run.now.text ?? "Getting ready"}` : runState(run.state)}</p></li>`)}</ul>
    ${open.length === 0 && html`<p class="empty">${icon("check", 15)}No workflow is running. This window wakes up by itself.</p>`}`;
}
