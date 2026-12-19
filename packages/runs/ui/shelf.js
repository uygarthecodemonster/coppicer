// What a workflow keeps ready, as its shelf shows it: one card for each film or thing, with its picture, where it stands
// and its points. A film plays in its card.
import { html } from "./html.js";
import { count, when } from "./words.js";

const STATES = { next: "Goes out next", ready: "Waits", held: "Held back", out: "Is out", away: "Put aside" };
const ORDER = Object.keys(STATES);
const file = (workflow, id, kind) => `/api/workflows/${encodeURIComponent(workflow)}/shelf/${encodeURIComponent(id)}/${kind}`;

function item(workflow, { id, title, state, note, at, points, picture, film, links }) {
  const poster = picture ? file(workflow, id, "picture") : null;
  const look = film
    ? html`<video src="${file(workflow, id, "film")}" poster="${poster}" preload="none" controls playsinline></video>`
    : poster
      ? html`<img src="${poster}" alt="" loading="lazy">`
      : html`<i class="blank"></i>`;
  return html`<li class="${state}" data-key="${id}">${look}
    <div><span class="state">${STATES[state]}</span><b>${title}</b>${note && html`<p>${note}</p>`}
      ${points.length > 0 && html`<dl>${points.map(({ name, value }) => html`<div><dt>${name}</dt><dd>${Math.round(value)}</dd></div>`)}</dl>`}
      <p class="foot">${at && html`<span>Made ${when(at)}</span>`}${links.map(({ name, url }) => html`<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`)}</p></div></li>`;
}

export function shelf(name, workflow, items) {
  const sorted = [...items].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (b.at ?? "").localeCompare(a.at ?? ""));
  const waiting = items.filter(({ state }) => state === "next" || state === "ready").length;
  return html`<h2>${name}: the shelf</h2>
    <p>${items.length === 0 ? "Nothing is on the shelf yet." : `${count(waiting, "thing")} ${waiting === 1 ? "waits" : "wait"} to go out, ${items.length} in all.`}</p>
    <ul class="kept">${sorted.map((one) => item(workflow, one))}</ul>`;
}

export const shelfWaits = (name) => html`<h2>${name}: the shelf</h2><p>Looks at the shelf.</p>`;
export const shelfBroken = (name) => html`<h2>${name}: the shelf</h2><p>The shelf couldn't be read. Its program didn't answer.</p>`;
