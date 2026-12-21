// Something a workflow keeps ready, as a card: its picture, where it stands, its points and where it is out. A film plays
// in its card.
import { html } from "./html.js";
import { button } from "./parts.js";
import { when } from "./words.js";

const two = (number) => String(number).padStart(2, "0");
/** A moment the way a field for a day and a time wants it: in local time, "2026-12-20T21:00". */
const inField = (moment) => {
  const at = new Date(moment);
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
};

const STATES = { next: "Goes out next", ready: "Waits", held: "Held back", out: "Is out", done: "Done", away: "Put aside" };
/** The same states for papers that wait on a desk. */
const PAPERS = { next: "Do this first", ready: "Waits for you", held: "Your turn: somebody answered", out: "Sent", done: "Accepted", away: "Let go" };
const number = (value) => Math.round(value).toLocaleString("en-GB");
export const ORDER = Object.keys(STATES);
export const file = (workflow, id, kind) => `/api/workflows/${encodeURIComponent(workflow)}/shelf/${encodeURIComponent(id)}/${kind}`;

/** Something that waits on a desk, as a card: where it stands, its numbers, its own page, and what can be done with it. */
export function paper(workflow, { id, title, state, note, at, points, page, aside, links }) {
  return html`<li class="${state} paper" data-key="${id}"><i class="folder" data-state="${state}"></i>
    <div><span class="state">${PAPERS[state]}</span><b>${title}</b>${note && html`<p>${note}</p>`}
      ${points.length > 0 && html`<dl>${points.map(({ name, value }) => html`<div><dt>${name}</dt><dd>${number(value)}</dd></div>`)}</dl>`}
      ${(page || aside) && html`<p class="acts">${page && button("open-page", "Open the report", { kind: "main", workflow, item: id })}${aside && button("ask-aside", "Take it off the desk", { workflow, item: id, title })}</p>`}
      <p class="foot">${at && html`<span>${when(at)}</span>`}${links.map(({ name, url }) => html`<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`)}</p></div></li>`;
}

export function item(workflow, { id, title, state, note, at, due, moves, points, picture, film, links }) {
  const poster = picture ? file(workflow, id, "picture") : null;
  const look = film
    ? html`<video src="${file(workflow, id, "film")}" poster="${poster}" preload="none" controls playsinline></video>`
    : poster
      ? html`<img src="${poster}" alt="" loading="lazy">`
      : html`<i class="blank"></i>`;
  return html`<li class="${state}" data-key="${id}">${look}
    <div><span class="state">${STATES[state]}</span><b>${title}</b>${note && html`<p>${note}</p>`}
      ${moves && due && html`<form class="move" data-do="move" data-workflow="${workflow}" data-item="${id}"><label>Goes out at<input type="datetime-local" name="at" value="${inField(due)}" required></label><button class="main">Change the time</button><output></output></form>`}
      ${points.length > 0 && html`<dl>${points.map(({ name, value }) => html`<div><dt>${name}</dt><dd>${Math.round(value)}</dd></div>`)}</dl>`}
      <p class="foot">${at && html`<span>Made ${when(at)}</span>`}${links.map(({ name, url }) => html`<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`)}</p></div></li>`;
}
