import { withChanges } from "./changes.js";
import type { Figure } from "./figures.js";
import { isOver, type AskView, type RunEvent, type RunState, type RunView, type StepState, type StepTitle } from "./events.js";
import { dayOf, dueToday, HOLD, isHidden, nextStart, onDay } from "./schedule.js";
import type { Store } from "./store.js";
import type { Workflow, WorkflowProblem } from "./workflow.js";

interface At {
  run: string;
  workflow: string;
  name: string;
  step: string;
  title: string;
  since: string;
}

/** Something that waits for the operator. Everything else can be ignored. */
export type Need =
  | ({ kind: "question"; ask: AskView } & At)
  | ({ kind: "stuck"; reason: string | null } & At)
  | { kind: "unsaved"; run: string; workflow: string; name: string; folder: string; reason: string; since: string }
  | { kind: "late"; run: string | null; workflow: string; name: string; doneBy: string; since: string }
  | { kind: "broken"; folder: string; message: string };

export interface RunLine {
  id: string;
  workflow: string;
  state: RunState;
  startedAt: string;
  endedAt: string | null;
}

/** A step as a dot on the small map of its workflow. */
export interface Node extends StepTitle {
  state: StepState;
  asking: boolean;
  helpers: number;
  /** The last things it did, one letter each. */
  acts: string;
  now: string | null;
  /** The title of what it passed on. */
  result: string | null;
  startedAt: string | null;
  endedAt: string | null;
  done: number | null;
  total: number | null;
  /** The map of its own agents. */
  map?: string | undefined;
  /** Its result was used a while ago. */
  settled?: boolean;
}

export interface WorkflowLine {
  id: string;
  name: string;
  about: string;
  project: string | null;
  /** What it counts for itself. */
  figures: Figure[];
  on: boolean;
  at: string | null;
  after: string | null;
  next: string | null;
  choices: Workflow["choices"];
  /** It keeps finished work ready, and can list it. */
  shelf: boolean;
  /** What its shelf holds, which decides how the shelf looks. */
  keeps: Workflow["keeps"];
  /** The workflow whose shelf holds what this one makes: itself, or one that saves into the same folder. */
  fills: string | null;
  /** Of the newest run, or of the file if it never ran. */
  nodes: Node[];
  run: (RunLine & { handoffs: number; tokens: number; now: { step: string; text: string | null } | null }) | null;
  /** Newest first. */
  history: RunLine[];
  /** How many runs it has. */
  runs: number;
}

/** A workflow that isn't on the first page. */
export interface AwayLine {
  id: string;
  name: string;
  runs: number;
  /** Nobody hid it, but its folder is gone. Only its old runs are left. */
  gone: boolean;
}

export interface Overview {
  hold: boolean;
  needs: Need[];
  workflows: WorkflowLine[];
  away: AwayLine[];
  /** What happened lately in all runs, newest first. */
  feed: (RunEvent & { name: string; stepTitle: string | null; workflow: string })[];
  /** Every run that was going on since midnight, oldest first. */
  today: RunLine[];
  tokensToday: number;
}

export const lineOf = ({ id, workflow, state, startedAt, endedAt }: RunView): RunLine => ({ id, workflow, state, startedAt, endedAt });
export const tokensOf = (run: RunView): number => run.steps.reduce((sum, step) => sum + step.tokens, 0);

function needsOf(run: RunView): Need[] {
  return run.steps.flatMap((step): Need[] => {
    const at = { run: run.id, workflow: run.workflow, name: run.name, step: step.id, title: step.title };
    if (step.ask) return [{ kind: "question", ...at, since: step.ask.at, ask: step.ask }];
    return step.state === "stuck" ? [{ kind: "stuck", ...at, since: step.endedAt ?? run.lastSignAt, reason: step.reason }] : [];
  });
}

/** Work that isn't in git or on GitHub, because the newest run couldn't put it there. */
function unsavedOf(store: Store, workflow: Workflow): Need[] {
  const [run] = store.runs(workflow.id);
  if (!run || !isOver(run)) return [];
  const last = new Map(run.saved.map((saved) => [saved.folder, saved]));
  return [...last.values()].flatMap(({ folder, problem, at }) => (problem === null ? [] : [{ kind: "unsaved" as const, run: run.id, workflow: workflow.id, name: workflow.name, folder, reason: problem, since: at }]));
}

function lateOf(store: Store, workflow: Workflow, now: Date): Need | null {
  const due = dueToday(store, workflow, now);
  if (!due || workflow.doneBy === null || store.note(HOLD)) return null;
  const doneBy = onDay(now, workflow.doneBy);
  if (doneBy <= due || now < doneBy) return null;
  // Any of today's starts will do: when the computer slept through the first one, only a later one was made up for.
  const today = store.runs(workflow.id).filter(({ due: start }) => start?.startsWith(dayOf(now)));
  if (today.some((run) => isOver(run) || needsOf(run).length > 0)) return null;
  return { kind: "late", run: today[0]?.id ?? null, workflow: workflow.id, name: workflow.name, doneBy: workflow.doneBy, since: doneBy.toISOString() };
}

const FEED = ["run.started", "run.ended", "output", "back", "helper.started", "helper.ended", "lead.asked", "lead.decided", "ask", "answer", "step.stuck", "message"];

function nodesOf(workflow: Workflow, run: RunView | undefined): Node[] {
  if (run) {
    return run.steps.map(({ id, title, role, by, model, needs, under, once, state, ask, helpers, acts, now, output, startedAt, endedAt, done, total }) => ({
      id, title, role, by, model, needs, under, once, state, asking: ask !== null, helpers: helpers.filter((helper) => helper.state === "working").length,
      acts: acts ?? "", now: ask?.question ?? now, result: output?.title ?? null, startedAt, endedAt, done, total,
    }));
  }
  return workflow.steps.map(({ id, title, role, by, model, needs, under, once }) => ({ id, title, role, by, model, needs, under, once, state: "todo", asking: false, helpers: 0, acts: "", now: null, result: null, startedAt: null, endedAt: null, done: null, total: null }));
}

/** The workflow whose shelf holds what this one makes. */
export function shelfFor(workflow: Workflow, all: Workflow[]): string | null {
  if (workflow.shelf.length > 0) return workflow.id;
  return all.find((other) => other.shelf.length > 0 && other.saves.some((folder) => workflow.saves.includes(folder)))?.id ?? null;
}

function workflowLine(store: Store, workflow: Workflow, now: Date, fills: string | null, figures: Figure[]): WorkflowLine {
  const runs = store.runs(workflow.id);
  const [run] = runs;
  const busy = run?.steps.find((step) => step.state === "working" || step.state === "consulting");
  const { id, name, about, project, on, at, after, choices } = workflow;
  return {
    id, name, about, project, figures, on, at, after, choices,
    shelf: workflow.shelf.length > 0,
    keeps: workflow.keeps,
    fills,
    next: nextStart(store, workflow, now)?.toISOString() ?? null,
    nodes: nodesOf(workflow, run),
    run: run ? { ...lineOf(run), handoffs: run.handoffs, tokens: tokensOf(run), now: busy ? { step: busy.title, text: busy.now } : null } : null,
    history: runs.slice(0, 24).map(lineOf),
    runs: runs.length,
  };
}

function awayOf(store: Store, { workflows, problems }: { workflows: Workflow[]; problems: WorkflowProblem[] }): AwayLine[] {
  const runs = new Map<string, RunView[]>();
  for (const run of store.runs()) runs.set(run.workflow, [...(runs.get(run.workflow) ?? []), run]);
  const hidden = workflows.filter(({ id }) => isHidden(store, id)).map(({ id, name }) => ({ id, name, runs: runs.get(id)?.length ?? 0, gone: false }));
  // A file that can't be read doesn't say whose runs these are.
  if (problems.length > 0) return hidden;
  const gone = [...runs].filter(([id]) => !workflows.some((workflow) => workflow.id === id)).map(([id, [newest, ...older]]) => ({ id, name: newest?.name ?? id, runs: older.length + 1, gone: true }));
  return [...hidden, ...gone];
}

export function overview(store: Store, files: { workflows: Workflow[]; problems: WorkflowProblem[] }, now: Date, figures: (workflow: Workflow) => Figure[] = () => []): Overview {
  const changes = store.changes();
  const away = awayOf(store, files);
  const shown = (workflow: string) => !away.some(({ id }) => id === workflow);
  const workflows = files.workflows.filter(({ id }) => shown(id)).map((workflow) => withChanges(workflow, changes));
  const midnight = onDay(now, "00:00").toISOString();
  const today = store.runs().filter((run) => (run.endedAt ?? now.toISOString()) >= midnight).reverse();
  return {
    hold: store.note(HOLD) !== null,
    needs: [
      ...store.openRuns().reverse().flatMap(needsOf),
      ...workflows.map((workflow) => lateOf(store, workflow, now)).filter((need) => need !== null),
      ...workflows.flatMap((workflow) => unsavedOf(store, workflow)),
      ...files.problems.map((problem): Need => ({ kind: "broken", ...problem })),
    ],
    workflows: workflows.map((workflow) => workflowLine(store, workflow, now, shelfFor(workflow, workflows), figures(workflow))),
    away,
    feed: store.recent(FEED, 40).map((event) => {
      const run = store.run(event.run);
      return { ...withoutData(event), name: run?.name ?? "", workflow: run?.workflow ?? "", stepTitle: run?.steps.find((step) => step.id === event.step)?.title ?? null };
    }).filter((event) => shown(event.workflow)),
    today: today.map(lineOf),
    tokensToday: today.filter((run) => run.startedAt >= midnight).reduce((sum, run) => sum + tokensOf(run), 0),
  };
}

/** What agents pass on can be long, so lists leave it out. */
export const withoutData = <Event extends RunEvent>(event: Event): Event => (event.type === "output" ? { ...event, data: null } : event);

export interface RuleLine {
  id: number;
  at: string;
  text: string;
  workflow: string | null;
  workflowName: string | null;
  step: string | null;
  stepTitle: string | null;
  undoneAt: string | null;
  /** Runs since the rule began, and how many of them still went wrong at this place. */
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
      const trouble = since.filter((run) => run.steps.some((step) => (change.step === null || step.id === change.step) && (step.state === "stuck" || step.state === "failed")));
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
