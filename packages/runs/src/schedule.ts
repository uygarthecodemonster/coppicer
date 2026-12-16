import { withChanges } from "./changes.js";
import { EngineError, type Engine } from "./engine.js";
import type { Source } from "./events.js";
import type { Store } from "./store.js";
import type { Workflow } from "./workflow.js";

export const HOLD = "hold";

export const dayOf = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** A local time of day, "07:30", on the day of `date`. */
export function onDay(date: Date, time: string, daysLater = 0): Date {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + daysLater, hours, minutes);
}

const sinceKey = (workflow: string) => `since:${workflow}`;
const hiddenKey = (workflow: string) => `hidden:${workflow}`;

/** The operator put it away: it isn't on the first page and doesn't start by itself. */
export const isHidden = (store: Store, workflow: string): boolean => store.note(hiddenKey(workflow)) !== null;

export function hide(store: Store, workflow: string, on: boolean): void {
  store.setNote(hiddenKey(workflow), on ? "yes" : null);
  // Its schedule counts anew, so a start that it missed while it was hidden isn't made up for.
  store.setNote(sinceKey(workflow), null);
}

const startsItself = (store: Store, workflow: Workflow) => workflow.on && !isHidden(store, workflow.id);

/**
 * From when the schedule counts. Without it, a workflow that is set to 07:00
 * in the afternoon would start at once to make up for the morning.
 */
export function scheduledSince(store: Store, workflow: Workflow, now: Date): Date {
  const setting = `${workflow.on} ${workflow.at} ${workflow.after}`;
  const known = store.note(sinceKey(workflow.id));
  if (known) {
    const { setting: before, since } = JSON.parse(known) as { setting: string; since: string };
    if (before === setting) return new Date(since);
  }
  store.setNote(sinceKey(workflow.id), JSON.stringify({ setting, since: now.toISOString() }));
  return now;
}

/** Today's start time if it counts, whether it is still to come or already past. */
export function dueToday(store: Store, workflow: Workflow, now: Date): Date | null {
  if (!startsItself(store, workflow) || workflow.at === null) return null;
  const due = onDay(now, workflow.at);
  return due >= scheduledSince(store, workflow, now) ? due : null;
}

export function nextStart(store: Store, workflow: Workflow, now: Date): Date | null {
  if (!startsItself(store, workflow) || workflow.at === null) return null;
  const due = dueToday(store, workflow, now);
  const started = store.runs(workflow.id).some((run) => run.due === dayOf(now));
  return due && !started ? due : onDay(now, workflow.at, 1);
}

/** The newest result of another workflow that this one should go on with, and hasn't yet. */
function resultToFollow(store: Store, workflow: Workflow, now: Date): Source | null {
  if (!startsItself(store, workflow) || workflow.after === null) return null;
  const since = scheduledSince(store, workflow, now).toISOString();
  const source = store.runs(workflow.after).find((run) => run.state === "done");
  if (!source?.endedAt || source.endedAt < since || store.runs(workflow.id).some((run) => run.source?.run === source.id)) return null;
  return { workflow: workflow.after, run: source.id };
}

/** Starts what is due. A start that was missed, because Coppicer was closed, is made up for on the same day. */
export function startDue(store: Store, engine: Engine, workflows: Workflow[], now: Date): void {
  const changes = store.changes();
  for (const file of workflows) {
    const workflow = withChanges(file, changes);
    const due = dueToday(store, workflow, now);
    const source = resultToFollow(store, workflow, now);
    if (store.note(HOLD)) return;
    const late = due !== null && due <= now && !store.runs(workflow.id).some((run) => run.due === dayOf(now));
    if (!late && !source) continue;
    try {
      engine.start(workflow.id, { trigger: source ? "workflow" : "schedule", due: late ? dayOf(now) : null, source });
    } catch (error) {
      // Still busy with a run that was started by hand. The next tick tries again.
      if (!(error instanceof EngineError)) throw error;
    }
  }
}
