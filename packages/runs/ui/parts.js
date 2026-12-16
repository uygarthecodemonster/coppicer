// Small pieces that every page uses.
import { html } from "./html.js";
import { icon } from "./icons.js";
import { CHIP, bestFlow } from "./layout.js";
import { between, clock } from "./words.js";

const attributes = (data) => Object.entries(data).filter(([, value]) => value !== undefined && value !== null).map(([name, value]) => html` data-${name}="${value}"`);

export const key = (hot) => html`<kbd>${{ " ": "Space", Escape: "Esc" }[hot] ?? hot.toUpperCase()}</kbd>`;

/** A button says in `data-do` what it does. `hot` is the key that presses it. */
export const button = (action, label, { kind = "", sign, hot, tip, off = false, ...data } = {}) =>
  html`<button type="button" class="${kind}" data-do="${action}" ${sign && html`data-sign="${sign}"`} ${hot && html`data-hot="${hot}" aria-keyshortcuts="${hot === " " ? "Space" : hot}"`} ${tip && html`aria-label="${tip}" title="${tip}"`} ${off && html`disabled`} ${attributes(data)}>${sign && icon(sign)}<span>${label}</span>${hot && key(hot)}</button>`;

/** A number that changes comes in as a new one, so the page can show that it moved. */
const fresh = (value) => (typeof value === "object" ? html`<b>${value}</b>` : html`<b data-key="${value}">${value}</b>`);

/** A clock that goes on by itself. */
export const running = (from, to) => html`<time ${!to && html`data-since="${from}"`}>${between(from, to)}</time>`;

export const meter = (label, value, { of, part, kind = "" } = {}) =>
  html`<div class="meter ${kind}"><dt>${label}</dt><dd>${fresh(value)}${of !== undefined && html`<i>/ ${of}</i>`}</dd>${part !== undefined && html`<progress value="${part}" max="1"></progress>`}</div>`;

const SIGNS = { todo: "circle-dashed", working: "activity", ok: "check", failed: "rotate-ccw", consulting: "users", stuck: "octagon-x", skipped: "fast-forward", asking: "hand", paused: "pause" };

/** The sign of an agent: the shape says what it is, the picture what it does. */
export const sign = (kind, { lead, by }) => html`<i class="sign ${lead ? "lead" : by} ${kind}">${icon(SIGNS[kind], 15)}</i>`;

export const isOpen = (run) => ["working", "pausing", "paused", "asking", "stuck"].includes(run.state);

/** What is going on with a wire. */
export const wireKind = (from, to, settled = false) => (!["ok", "skipped"].includes(from) ? "todo" : to === "working" && !settled ? "live" : "passed");

/** A whole workflow as a small map of its agents. */
export function smallMap(nodes, width, height, run) {
  const steps = nodes.map((node) => ({ ...node, helpers: [] }));
  const layout = bestFlow(steps, width, height, CHIP, () => CHIP.height);
  const state = new Map(nodes.map((node) => [node.id, node]));
  return html`<svg class="small-map" data-run="${run}" viewBox="0 0 ${layout.width} ${layout.height}" preserveAspectRatio="xMinYMid" role="img" aria-label="The agents and what they pass on">
    ${layout.wires.map((wire) => {
      const kind = wireKind(state.get(wire.from).state, state.get(wire.to).state, state.get(wire.from).settled);
      return html`<path class="wire ${kind}" data-wire="${wire.from}>${wire.to}" data-kind="${kind}" d="${wire.path}"></path>`;
    })}
    ${layout.nodes.map(({ id, x, y, width: w, height: h }) => {
      const node = state.get(id);
      const kind = node.asking ? "asking" : node.state;
      return html`<g class="chip ${kind}" data-kind="${kind}"><rect x="${x}" y="${y}" width="${w}" height="${h}"></rect><text x="${x + w / 2}" y="${y + h / 2 + 4.5}">${node.title.length > 12 ? `${node.title.slice(0, 11)}…` : node.title}</text>
        ${Array.from({ length: Math.min(node.helpers, 6) }, (_, index) => html`<rect class="dot" x="${x + 4 + index * 7}" y="${y + h - 5}" width="4" height="4"></rect>`)}</g>`;
    })}</svg>`;
}

/** How many teams and agents are busy right now. */
export function atWork(home) {
  const open = home.workflows.filter(({ run }) => run && ["working", "pausing"].includes(run.state));
  const watched = (home.claude?.sessions ?? []).filter(({ state }) => state === "working");
  return { teams: open.length + watched.length, agents: watched.reduce((sum, { live }) => sum + live.atWork, 0) + open.flatMap(({ nodes }) => nodes.filter(({ state }) => state === "working").map(({ helpers }) => 1 + helpers)).reduce((sum, number) => sum + number, 0) };
}

/** The rings of a cut tree, which grows back as many. The light goes round while somebody is at work. */
export const logo = (size, live) => html`<svg class="logo ${live && "live"}" width="${size}" height="${size}" viewBox="8 8 48 48" aria-hidden="true"><defs><linearGradient id="logo-rings" x1="0" y1="1" x2="1" y2="0"><stop offset="0"></stop><stop offset="0.55"></stop><stop offset="1"></stop></linearGradient></defs>
    <path d="M49.66 41.39A20 20 0 1 1 48.18 20.24"></path><path d="M38.53 40.35A10.6 10.6 0 1 1 37.3 22.82"></path><circle cx="32" cy="32" r="3.6"></circle><circle class="light" cx="48.18" cy="20.24" r="4.8"></circle></svg>`;

/** The bar that is on every page. */
export function top({ home, crumbs, at, small }) {
  return html`<a class="brand" href="/" aria-label="Coppicer, all workflows">${logo(28, atWork(home).agents > 0)}<span>Coppicer</span></a>
  <nav class="crumbs" aria-label="Where you are">${crumbs.map(({ href, label }) => (href ? html`<a href="${href}">${label}</a>` : html`<b>${label}</b>`))}</nav>
  <button type="button" class="find" data-do="find" aria-keyshortcuts="Control+K">${icon("search", 15)}<span>Find or do anything</span><kbd>Ctrl K</kbd></button>
  ${home.needs.length > 0 ? button("next-need", `${home.needs.length} need${home.needs.length === 1 ? "s" : ""} you`, { kind: "alarm", sign: "hand", hot: " " }) : html`<p class="calm">${icon("check", 15)}Nothing needs you</p>`}
  <time class="now" data-clock>${clock(new Date(), true)}</time>
  <div class="row"><a class="button bare ${at === "rules" && "on"}" href="/rules" data-hot="u">${icon("book-open")}<span>Rules</span></a>
    ${small.can && button("small", "Small window", { kind: small.open ? "bare on" : "bare", sign: "small-window", hot: "w" })}
    ${button("hold", home.hold ? "Continue all" : "Hold all", { kind: home.hold ? "main" : "", sign: home.hold ? "play" : "pause", hot: "h", on: home.hold ? "no" : "yes" })}</div>`;
}
