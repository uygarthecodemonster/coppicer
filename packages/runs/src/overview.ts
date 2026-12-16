import { withChanges } from "./changes.js";
import { isOver, type AskView, type RunState, type RunView, type StepView } from "./events.js";
import { dayOf, dueToday, HOLD, nextStart, onDay } from "./schedule.js";
import type { Store } from "./store.js";
import type { Workflow, WorkflowProblem } from "./workflow.js";

/** Something that waits for the operator. Everything else on the page can be ignored. */
export type Need =
  | { kind: "stuck"; run: string; workflow: string; name: string; step: string | null; title: string | null; reason: string | null; since: string }
  | { kind: "question"; run: string; workflow: string; name: string; ask: AskView; since: string }
  | { kind: "late"; run: string | null; workflow: string; name: string; doneBy: string }
  | { kind: "broken"; folder: string; message: string };

export interface RunLine {
  id: string;
  state: RunState;
  startedAt: string;
  endedAt: string | null;
  reason: string | null;
  now: string | null;
  steps: StepView["state"][];
}

export interface WorkflowLine {
  id: string;
  name: string;
  about: string;
  on: boolean;
  next: string | null;
  choices: Workflow["choices"];
  /** The run that is open, or else the last one. */
  run: RunLine | null;
}

export interface Overview {
  hold: boolean;
  needs: Need[];
  workflows: WorkflowLine[];
}

export function lineOf(run: RunView): RunLine {
  const current = run.steps.find((step) => step.id === run.current);
  return {
    id: run.id,
    state: run.state,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    reason: run.reason,
    now: current?.state === "working" ? (current.now ?? current.title) : null,
    steps: run.steps.map((step) => step.state),
  };
}

function needOf(run: RunView): Need | null {
  const who = { run: run.id, workflow: run.workflow, name: run.name, since: run.lastSignAt };
  if (run.ask) return { kind: "question", ...who, ask: run.ask };
  if (run.state !== "stuck") return null;
  return { kind: "stuck", ...who, step: run.current, title: run.steps.find((step) => step.id === run.current)?.title ?? null, reason: run.reason };
}

function lateOf(store: Store, workflow: Workflow, now: Date): Need | null {
  const due = dueToday(store, workflow, now);
  if (!due || workflow.doneBy === null || store.note(HOLD)) return null;
  const doneBy = onDay(now, workflow.doneBy);
  if (doneBy <= due || now < doneBy) return null;
  const run = store.runs(workflow.id).find((candidate) => candidate.due === dayOf(now));
  if (run && (isOver(run) || needOf(run))) return null;
  return { kind: "late", run: run?.id ?? null, workflow: workflow.id, name: workflow.name, doneBy: workflow.doneBy };
}

export function overview(store: Store, files: { workflows: Workflow[]; problems: WorkflowProblem[] }, now: Date): Overview {
  const changes = store.changes();
  const workflows = files.workflows.map((workflow) => withChanges(workflow, changes));
  const needs: Need[] = [
    ...store.openRuns().reverse().map(needOf),
    ...workflows.map((workflow) => lateOf(store, workflow, now)),
    ...files.problems.map((problem): Need => ({ kind: "broken", ...problem })),
  ].filter((need) => need !== null);
  return {
    hold: store.note(HOLD) !== null,
    needs,
    workflows: workflows.map((workflow) => {
      const run = store.runs(workflow.id)[0];
      return {
        id: workflow.id,
        name: workflow.name,
        about: workflow.about,
        on: workflow.on,
        next: nextStart(store, workflow, now)?.toISOString() ?? null,
        choices: workflow.choices,
        run: run ? lineOf(run) : null,
      };
    }),
  };
}

export interface RuleLine {
  id: number;
  at: string;
  text: string;
  workflow: string | null;
  workflowName: string | null;
  step: string | null;
  stepTitle: string | null;
  undoneAt: string | null;
  /** Finished runs since the rule began, and how many of them still went wrong at this place. */
  runsSince: number;
  troubleSince: number;
}

export function rules(store: Store, workflows: Workflow[]): RuleLine[] {
  return store
    .changes()
    .filter((change) => change.field === "rule")
    .reverse()
    .map((change) => {
      const workflow = workflows.find((candidate) => candidate.id === change.workflow);
      const since = store.runs(change.workflow ?? undefined).filter((run) => run.startedAt > change.at && (isOver(run) || run.state === "stuck"));
      const trouble = since.filter((run) => (change.step === null ? run.state === "stuck" || run.state === "failed" : run.steps.some((step) => step.id === change.step && step.state === "failed")));
      return {
        id: change.id,
        at: change.at,
        text: String(change.value),
        workflow: change.workflow,
        workflowName: workflow?.name ?? null,
        step: change.step,
        stepTitle: workflow?.steps.find((step) => step.id === change.step)?.title ?? null,
        undoneAt: change.undoneAt,
        runsSince: since.length,
        troubleSince: trouble.length,
      };
    });
}
