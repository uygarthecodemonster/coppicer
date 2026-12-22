// The small window that stays on top of all other programs, for while the operator does something else.
import { html } from "./html.js";
import { icon } from "./icons.js";
import { atWork, button, isOpen, logo, running } from "./parts.js";
import { token } from "./token.js";
import { headline, needPath, runState, unitState } from "./words.js";

const beads = (nodes) => html`<ol class="beads">${nodes.map((node) => html`<li data-key="${node.id}" title="${node.title}">${token({ ...node, helpers: [] }, unitState(node).kind)}</li>`)}</ol>`;

function need(item) {
  if (item.kind === "claude") return html`<li class="need asking" data-key="${item.path}"><h3>${item.question}</h3><p>${item.name}. Answer it in Claude Code.</p><div class="row">${button("show", "Look at it", { kind: "main", path: needPath(item) })}</div></li>`;
  if (item.kind !== "question") return html`<li class="need stuck" data-key="${item.run ?? item.folder}-${item.step}"><h3>${item.reason ?? item.message ?? `${item.name} is late`}</h3><p>${item.name}</p>${item.run && html`<div class="row">${button("show", "Open", { kind: "main", path: `/r/${item.run}/${item.step ?? ""}` })}</div>`}</li>`;
  return html`<li class="need asking" data-key="${item.run}-${item.step}"><h3>${item.ask.question}</h3><p>${item.name}, ${item.title}</p>
    <div class="row">${item.ask.pick ? button("show", "Open the list", { kind: "main", path: needPath(item) }) : item.ask.options.map((option) => button("answer", option, { kind: "main", run: item.run, step: item.step, ask: item.ask.key, choice: option }))}</div></li>`;
}

export function small(home) {
  const open = home.workflows.filter(({ run }) => run && isOpen(run));
  const sessions = (home.claude?.sessions ?? []).filter(({ state }) => state === "working" || state === "asking");
  return html`<header>${logo(22, atWork(home).agents > 0)}<h1>${headline(home)}</h1>
      ${button("hold", "", { kind: "bare", sign: home.hold ? "play" : "pause", on: home.hold ? "no" : "yes", tip: home.hold ? "Continue all" : "Hold all" })}</header>
    ${home.needs.length > 0 && html`<ul class="needs">${home.needs.slice(0, 3).map(need)}</ul>`}
    <ul class="teams">${sessions.map(({ id, name, path, state, live }) => html`<li class="${state}" data-key="${id}"><button type="button" data-do="show" data-path="${path}"><b>${name}</b><span>${running(live.startedAt)}</span></button>
      ${beads(live.nodes)}
      <p><b>Claude</b> ${live.now ?? "Thinks"}</p></li>`)}${open.map(({ id, name, run, nodes }) => html`<li class="${run.state}" data-key="${id}"><button type="button" data-do="show" data-path="/r/${run.id}"><b>${name}</b><span>${running(run.startedAt, run.endedAt)}</span></button>
      ${beads(nodes)}
      <p>${run.now ? html`<b>${run.now.step}</b> ${run.now.text ?? "Getting ready"}` : runState(run.state)}</p></li>`)}</ul>
    ${open.length + sessions.length === 0 && html`<p class="empty">${icon("check", 15)}Nobody is at work. This window wakes up by itself.</p>`}`;
}
