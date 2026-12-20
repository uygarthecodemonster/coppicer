// The numbers of the base: how every workflow did, day by day, with every run and what went wrong lately. All of it is
// counted from the runs that the store knows, so it costs nothing to ask.
import { isOver, type RunState, type RunView } from "./events.js";
import { tokensOf } from "./overview.js";
import { dayOf } from "./schedule.js";
import type { Store } from "./store.js";
import type { Workflow } from "./workflow.js";

/** How many days the page looks back, today included. */
const DAYS = 14;
const MOST_RUNS = 300;
const MOST_TROUBLES = 8;

export interface DayNumbers {
  day: string;
  runs: number;
  good: number;
  tokens: number;
}

export interface WorkflowNumbers {
  id: string;
  name: string;
  runs: number;
  /** Of the runs that are over: how many ended well. */
  over: number;
  good: number;
  /** How long a good run takes: the one in the middle, in seconds. */
  seconds: number | null;
  tokens: number;
  days: DayNumbers[];
}

export interface RunNumbers {
  id: string;
  workflow: string;
  name: string;
  state: RunState;
  startedAt: string;
  endedAt: string | null;
  tokens: number;
}

/** A step that failed, got stuck or had to be repaired. `fixed` says that its run ended well all the same. */
export interface Trouble {
  at: string;
  run: string;
  step: string | null;
  name: string;
  title: string | null;
  text: string | null;
  fixed: boolean;
}

export interface Numbers {
  workflows: WorkflowNumbers[];
  days: DayNumbers[];
  /** Newest first. */
  runs: RunNumbers[];
  troubles: Trouble[];
}

const middle = (list: number[]): number | null => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length === 0 ? null : (sorted[Math.floor(sorted.length / 2)] ?? null);
};

function daysOf(runs: RunView[], now: Date): DayNumbers[] {
  const days = Array.from({ length: DAYS }, (_, i) => ({ day: dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1 - i))), runs: 0, good: 0, tokens: 0 }));
  const byDay = new Map(days.map((day) => [day.day, day]));
  for (const run of runs) {
    const day = byDay.get(dayOf(new Date(run.startedAt)));
    if (!day) continue;
    day.runs += 1;
    day.good += run.state === "done" ? 1 : 0;
    day.tokens += tokensOf(run);
  }
  return days;
}

function troublesOf(run: RunView): Trouble[] {
  // What the operator stopped is over, and nothing waits to be repaired.
  if (run.state === "stopped") return [];
  const fixed = run.state === "done";
  const steps = run.steps.filter((step) => step.state === "failed" || step.state === "stuck" || step.repaired);
  const of = (step: RunView["steps"][number] | null): Trouble => ({
    at: step?.endedAt ?? run.endedAt ?? run.lastSignAt, run: run.id, step: step?.id ?? null, name: run.name, title: step?.title ?? null, text: step?.reason ?? run.reason, fixed: fixed || step?.state === "ok",
  });
  if (steps.length > 0) return steps.map(of);
  return run.state === "failed" ? [of(null)] : [];
}

export function numbers(store: Store, workflows: Workflow[], now: Date): Numbers {
  const all = store.runs();
  return {
    workflows: workflows.map(({ id, name }) => {
      const runs = all.filter((run) => run.workflow === id);
      const over = runs.filter(isOver);
      const good = over.filter((run) => run.state === "done");
      return {
        id, name, runs: runs.length, over: over.length, good: good.length,
        seconds: middle(good.map((run) => (Date.parse(run.endedAt ?? run.startedAt) - Date.parse(run.startedAt)) / 1000)),
        tokens: runs.reduce((sum, run) => sum + tokensOf(run), 0),
        days: daysOf(runs, now),
      };
    }),
    days: daysOf(all, now),
    runs: all.slice(0, MOST_RUNS).map((run) => ({ id: run.id, workflow: run.workflow, name: run.name, state: run.state, startedAt: run.startedAt, endedAt: run.endedAt, tokens: tokensOf(run) })),
    troubles: all.slice(0, 60).flatMap(troublesOf).sort((a, b) => b.at.localeCompare(a.at)).slice(0, MOST_TROUBLES),
  };
}
