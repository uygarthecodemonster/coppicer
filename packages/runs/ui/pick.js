// A question with a list: what may be picked, what is picked now, and the buttons that decide. It is drawn in one place only,
// the room of its workflow. Everywhere else there is a way to it, so nobody can answer without having seen the list.
import { html } from "./html.js";
import { button } from "./parts.js";
import { count } from "./words.js";

const keyOf = ({ run, step, ask }) => `${run}/${step}/${ask.at}`;
/** The question with a list that a run waits with, as one of the needs of the first page. */
export const listOf = (home, run) => home.needs.find((need) => need.kind === "question" && need.run === run && need.ask.pick);
/** The ids that are ticked. Until the operator touches one, that is what the program proposed. */
export const pickedOf = (picks, need) => picks?.[keyOf(need)] ?? need.ask.pick.filter(({ picked }) => picked).map(({ id }) => id);
/** The picks after a press on one thing. Those of older questions are forgotten. */
export function toggled(picks, need, thing) {
  const now = pickedOf(picks, need);
  return { [keyOf(need)]: now.includes(thing) ? now.filter((id) => id !== thing) : [...now, thing] };
}

/** Counted as Windows shows it. */
export function sizeOf(bytes) {
  if (bytes < 2 ** 20) return `${Math.ceil(bytes / 1024)} KB`;
  return bytes < 1000 * 2 ** 20 ? `${Math.round(bytes / 2 ** 20)} MB` : `${(bytes / 2 ** 30).toFixed(1)} GB`;
}
const sum = (things) => things.reduce((all, { bytes }) => all + (bytes ?? 0), 0);

/** The things of a list under their headings, in the order in which they came. */
function parts(things) {
  const all = new Map();
  for (const thing of things) all.set(thing.part, [...(all.get(thing.part) ?? []), thing]);
  return [...all];
}

export function pickRoom(need, picks) {
  const { run, step, ask } = need;
  const now = new Set(pickedOf(picks, need));
  const chosen = ask.pick.filter(({ id }) => now.has(id));
  const [, head, more] = /^(.+?[.?!])(?:\s+(.+))?$/s.exec(ask.question) ?? [null, ask.question];
  const [take, ...others] = ask.options;
  const answer = { run, step, ask: ask.key };
  const weighed = sum(ask.pick) > 0;
  return html`<header class="saying"><h1 class="y">${head}</h1>${more && html`<p>${more}</p>`}</header>
  <section class="screen long" data-fur="screen">${parts(ask.pick).map(([part, things]) => html`${part && html`<h2 data-key="part ${part}"><span>${part}</span>${sum(things) > 0 && html`<span class="m">${sizeOf(sum(things))}</span>`}</h2>`}
    ${things.map(({ id, title, about, how, bytes }) => html`<button type="button" class="thing" role="checkbox" aria-checked="${now.has(id) ? "true" : "false"}" data-key="${id}" data-do="pick" data-run="${run}" data-step="${step}" data-thing="${id}">
      <i class="tick"></i><b>${title}</b><span class="why" title="${about}">${about}</span><span class="way">${how}</span><span class="size">${bytes !== null && sizeOf(bytes)}</span></button>`)}`)}</section>
  <div class="deal"><p>${chosen.length === 0 ? "Nothing is picked" : html`${chosen.length} of ${count(ask.pick.length, "thing")} picked${weighed && html`, <span class="g">${sizeOf(sum(chosen))}</span>`}`}</p>
    ${others.map((option) => button("answer", option, { kind: "plate d", ...answer, choice: option }))}
    ${button("answer-picked", take, { kind: `plate ${ask.danger ? "r" : "y"}`, off: chosen.length === 0, ...answer, choice: take })}</div>`;
}
