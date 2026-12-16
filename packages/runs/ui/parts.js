// Small pieces that every page uses.
import { html } from "./html.js";
import { icon } from "./icons.js";
import { CHIP, bestFlow } from "./layout.js";
import { between, clock, short } from "./words.js";

const attributes = (data) => Object.entries(data).filter(([, value]) => value !== undefined && value !== null).map(([name, value]) => html` data-${name}="${value}"`);

export const key = (hot) => html`<kbd>${{ " ": "Space", Escape: "Esc" }[hot] ?? hot.toUpperCase()}</kbd>`;

/** A button says in `data-do` what it does. `hot` is the key that presses it. */
export const button = (action, label, { kind = "", sign, hot, off = false, ...data } = {}) =>
  html`<button type="button" class="${kind}" data-do="${action}" ${hot && html`data-hot="${hot}" aria-keyshortcuts="${hot === " " ? "Space" : hot}"`} ${off && html`disabled`} ${attributes(data)}>${sign && icon(sign)}<span>${label}</span>${hot && key(hot)}</button>`;

/** A clock that goes on by itself. */
export const running = (from, to) => html`<time ${!to && html`data-since="${from}"`}>${between(from, to)}</time>`;

export const meter = (label, value, { of, part, kind = "" } = {}) =>
  html`<div class="meter ${kind}"><dt>${label}</dt><dd><b>${value}</b>${of !== undefined && html`<i>/ ${of}</i>`}</dd>${part !== undefined && html`<progress value="${part}" max="1"></progress>`}</div>`;

const SIGNS = { todo: "circle-dashed", working: "activity", ok: "check", failed: "rotate-ccw", consulting: "users", stuck: "octagon-x", skipped: "fast-forward", asking: "hand", paused: "pause" };

/** The sign of an agent: the shape says what it is, the picture what it does. */
export const sign = (kind, { lead, by }) => html`<i class="sign ${lead ? "lead" : by} ${kind}">${icon(SIGNS[kind], 15)}</i>`;

export const isOpen = (run) => ["working", "pausing", "paused", "asking", "stuck"].includes(run.state);

/** A whole workflow as a small map of its agents. */
export function smallMap(nodes, width, height) {
  const steps = nodes.map((node) => ({ ...node, helpers: [] }));
  const layout = bestFlow(steps, width, height, CHIP, () => CHIP.height);
  const state = new Map(nodes.map((node) => [node.id, node]));
  return html`<svg class="small-map" viewBox="0 0 ${layout.width} ${layout.height}" preserveAspectRatio="xMinYMid" role="img" aria-label="The agents and what they pass on">
    ${layout.wires.map((wire) => html`<path class="wire ${["ok", "skipped"].includes(state.get(wire.from).state) && "passed"} ${state.get(wire.to).state === "working" && "live"}" d="${wire.path}"></path>`)}
    ${layout.nodes.map(({ id, x, y, width: w, height: h }) => {
      const node = state.get(id);
      return html`<g class="chip ${node.asking ? "asking" : node.state}"><rect x="${x}" y="${y}" width="${w}" height="${h}"></rect><text x="${x + w / 2}" y="${y + h / 2 + 4.5}">${node.title.length > 12 ? `${node.title.slice(0, 11)}…` : node.title}</text>
        ${Array.from({ length: Math.min(node.helpers, 6) }, (_, index) => html`<rect class="dot" x="${x + 4 + index * 7}" y="${y + h - 5}" width="4" height="4"></rect>`)}</g>`;
    })}</svg>`;
}

/** The bar that is on every page. */
export function top({ home, crumbs, at }) {
  const agents = home.workflows.flatMap(({ run, nodes }) => (run && isOpen(run) ? nodes.filter((node) => node.state === "working").map((node) => 1 + node.helpers) : [])).reduce((sum, number) => sum + number, 0);
  const teams = home.workflows.filter(({ run }) => run && ["working", "pausing"].includes(run.state)).length;
  return html`<a class="brand" href="/" aria-label="Coppicer, all workflows"><img src="/icon.svg" alt="" width="24" height="24">Coppicer</a>
  <nav class="crumbs" aria-label="Where you are">${crumbs.map(({ href, label }) => (href ? html`<a href="${href}">${label}</a>` : html`<b>${label}</b>`))}</nav>
  <dl class="meters">${meter("Teams", teams)}${meter("Agents", agents)}${meter("Tokens today", short(home.tokensToday))}</dl>
  ${home.needs.length > 0 ? button("next-need", `${home.needs.length} need${home.needs.length === 1 ? "s" : ""} you`, { kind: "alarm", sign: "hand", hot: " " }) : html`<p class="calm">${icon("check")}Nothing needs you</p>`}
  <time class="now" data-clock>${clock(new Date(), true)}</time>
  <div class="row"><a class="button ${at === "rules" && "on"}" href="/rules" data-hot="u">${icon("book-open")}<span>Rules</span>${key("u")}</a>
    ${button("hold", home.hold ? "Continue all" : "Hold all", { kind: home.hold ? "main" : "", sign: home.hold ? "play" : "pause", hot: "h", on: home.hold ? "no" : "yes" })}
    ${button("keys", "Keys", { kind: "bare", sign: "keyboard", hot: "?" })}</div>`;
}
