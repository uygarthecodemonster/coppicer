// What stands on the shelves of the workflows, as it was read last. A shelf is listed by a program of its workflow, which
// takes a moment, so it is only read when something may have changed there and now and then. Everybody else uses what is
// known: the cans on the Moon, the racks in the ship and the numbers of mission control.
import { isOpen } from "./parts.js";

const known = new Map();
const stamps = new Map();
const heard = new Set();
let now = null;

/** The items of a shelf, or null as long as nobody has read it. */
export const keptOf = (workflow) => known.get(workflow)?.items ?? null;
/** How many wait there to go out, if that is known. */
export const waitingOf = (workflow) => keptOf(workflow)?.filter(({ state }) => state === "ready" || state === "next").length;
/** How many need the operator: what waits for them, and what is held up until they answer. */
export const callsOf = (workflow) => keptOf(workflow)?.filter(({ state }) => state === "ready" || state === "next" || state === "held").length;
/** Calls `listener(workflow)` after a shelf was read. Gives back how to stop that. */
export function listen(listener) {
  heard.add(listener);
  return () => heard.delete(listener);
}

export async function readKept(workflow) {
  const one = known.get(workflow) ?? { items: null, busy: false, again: false };
  known.set(workflow, one);
  // Whoever asks while its program runs gets the next answer.
  one.again = one.busy;
  if (one.busy) return;
  one.busy = true;
  const answer = await fetch(`/api/workflows/${encodeURIComponent(workflow)}/shelf`).catch(() => null);
  const list = answer?.ok ? await answer.json().catch(() => null) : null;
  one.busy = false;
  if (list) {
    one.items = list.items;
    for (const listener of heard) listener(workflow);
  }
  if (one.again) readKept(workflow);
}

/** Looks which shelves may have something new: after a run that fills one, and after every piece of work of its own workflow. */
export function watchKept(home) {
  for (const { id, shelf, fills, run } of home.workflows) {
    const stamp = run ? [run.id, isOpen(run), shelf ? run.handoffs : 0].join(" ") : "";
    const changed = stamps.has(id) && stamps.get(id) !== stamp;
    stamps.set(id, stamp);
    if (shelf && !known.has(id)) readKept(id);
    else if (changed && fills && (shelf || !isOpen(run))) readKept(fills);
  }
  now ??= window.setInterval(() => {
    if (!document.hidden) for (const workflow of known.keys()) readKept(workflow);
  }, 300_000);
}
