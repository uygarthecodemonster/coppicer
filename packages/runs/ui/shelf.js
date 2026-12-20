// Something a workflow keeps ready, as a card: its picture, where it stands, its points and where it is out. A film plays
// in its card.
import { html } from "./html.js";
import { when } from "./words.js";

const STATES = { next: "Goes out next", ready: "Waits", held: "Held back", out: "Is out", away: "Put aside" };
export const ORDER = Object.keys(STATES);
export const file = (workflow, id, kind) => `/api/workflows/${encodeURIComponent(workflow)}/shelf/${encodeURIComponent(id)}/${kind}`;

export function item(workflow, { id, title, state, note, at, points, picture, film, links }) {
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
