import { withChanges } from "./changes.js";
import { EngineError, type Engine } from "./engine.js";
import type { Source } from "./events.js";
import type { Store } from "./store.js";
import { timesOf, WEEKDAYS, type Workflow } from "./workflow.js";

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
  // The day of the week is only named when there is one, so that a workflow without one counts on from where it was.
  const setting = `${workflow.on} ${workflow.at} ${workflow.after}${workflow.weekday ? ` ${workflow.weekday}` : ""}`;
  const known = store.note(sinceKey(workflow.id));
  if (known) {
    const { setting: before, since } = JSON.parse(known) as { setting: string; since: string };
    if (before === setting) return new Date(since);
  }
  store.setNote(sinceKey(workflow.id), JSON.stringify({ setting, since: now.toISOString() }));
  return now;
}

interface Due {
  time: Date;
  /** What its run is known by: the day, and for a later start on the same day also the time. */
  key: string;
}

/** How many days it is until a day on which it starts: 0 on such a day. */
const daysUntil = ({ weekday }: Workflow, now: Date): number => (weekday === null ? 0 : (WEEKDAYS.indexOf(weekday) - now.getDay() + 7) % 7);

/** Today's starts that count, whether they are still to come or already past, the earliest first. */
function duesOn(store: Store, workflow: Workflow, now: Date): Due[] {
  if (!startsItself(store, workflow) || workflow.at === null) return [];
  const since = scheduledSince(store, workflow, now);
  if (daysUntil(workflow, now) > 0) return [];
  return timesOf(workflow.at)
    .map((time, i) => ({ time: onDay(now, time), key: i ? `${dayOf(now)} ${time}` : dayOf(now) }))
    .filter(({ time }) => time >= since);
}

/** The first start of today. */
export const dueToday = (store: Store, workflow: Workflow, now: Date): Date | null => duesOn(store, workflow, now).find(({ key }) => key === dayOf(now))?.time ?? null;

/** The start whose time has come and that nobody made yet. Of several that were missed only the newest is made up for. */
function waiting(store: Store, workflow: Workflow, now: Date): Due | null {
  const last = duesOn(store, workflow, now).filter(({ time }) => time <= now).at(-1);
  return last && !store.runs(workflow.id).some((run) => run.due === last.key) ? last : null;
}

export function nextStart(store: Store, workflow: Workflow, now: Date): Date | null {
  if (!startsItself(store, workflow) || workflow.at === null) return null;
  const next = waiting(store, workflow, now) ?? duesOn(store, workflow, now).find(({ time }) => time > now);
  return next?.time ?? onDay(now, timesOf(workflow.at)[0] ?? "", daysUntil(workflow, now) || (workflow.weekday ? 7 : 1));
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
    const late = waiting(store, workflow, now);
    const source = resultToFollow(store, workflow, now);
    if (store.note(HOLD)) return;
    if (!late && !source) continue;
    try {
      engine.start(workflow.id, { trigger: source ? "workflow" : "schedule", due: late?.key ?? null, source });
    } catch (error) {
      // Still busy with a run that was started by hand. The next tick tries again.
      if (!(error instanceof EngineError)) throw error;
    }
  }
}
