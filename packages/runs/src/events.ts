import type { Saved } from "./saves.js";
import type { StepSpec } from "./workflow.js";

/** "lookout": its own program saw that there was something to do. */
export type Trigger = "hand" | "schedule" | "workflow" | "lookout";
export type Outcome = "done" | "failed" | "stopped";
export type FileKind = "picture" | "video" | "sound" | "text";
export type ControlAction = "pause" | "resume" | "stop" | "redo" | "skip";

/** What kind of thing somebody does: reads, searches, looks on the web, writes, runs something, talks to agents, or thinks. */
export const ACTS = ["r", "s", "b", "w", "x", "a", "t"] as const;
export type Act = (typeof ACTS)[number];
/** More than this can't be seen on the ring around an agent. */
const MOST_ACTS = 48;
export const withAct = (acts: string | undefined, act: Act): string => `${acts ?? ""}${act}`.slice(-MOST_ACTS);

/** What a run remembers of a step, so that an old run can be read after its workflow changed. */
export type StepTitle = Pick<StepSpec, "id" | "title" | "role" | "by" | "model" | "needs" | "under" | "once">;

/** Where the data of a run came from when another workflow started it. */
export interface Source {
  workflow: string;
  run: string;
}

/**
 * What happened in a run. The list of events is the only record; every screen
 * is computed from it. `who` names a helper that a step started, so that its
 * work can be shown apart from the work of the step itself.
 */
export type EventBody =
  | { type: "run.started"; workflow: string; name: string; trigger: Trigger; choice: string | null; due: string | null; source: Source | null; why?: string | null; steps: StepTitle[] }
  | { type: "run.paused" }
  | { type: "run.ended"; outcome: Outcome; reason: string | null }
  | ({ type: "run.saved" } & Saved)
  | { type: "step.started"; attempt: number }
  | { type: "step.ended"; result: "ok" | "failed" | "skipped"; reason: string | null; interrupted?: boolean }
  | { type: "step.stuck"; reason: string }
  | { type: "lead.asked"; lead: string; reason: string }
  | { type: "lead.decided"; lead: string; redo: boolean; note: string | null }
  | { type: "back"; to: string; note: string }
  | { type: "output"; title: string; data: unknown }
  | { type: "helper.started"; who: string; title: string; task: string }
  | { type: "helper.ended"; who: string; ok: boolean; report: string | null }
  | { type: "usage"; tokens: number; model: string | null }
  | { type: "activity"; text: string; done: number | null; total: number | null; who?: string; act?: Act }
  | { type: "said"; text: string; who?: string }
  | { type: "reply"; text: string }
  | { type: "file"; name: string; title: string; kind: FileKind }
  | { type: "check"; name: string; result: "pass" | "warn" | "fail"; evidence: string | null }
  | ({ type: "ask"; key: string; question: string; options: string[] } & List)
  | { type: "answer"; key: string; choice: string; picked?: string[] }
  | { type: "message"; text: string }
  | { type: "control"; action: ControlAction; note: string | null };

export type RunEvent = EventBody & { seq: number; run: string; step: string | null; at: string };

export interface FileView {
  name: string;
  title: string;
  kind: FileKind;
  attempt: number;
}

export interface HelperView {
  who: string;
  title: string;
  task: string;
  state: "working" | "ok" | "failed";
  now: string | null;
  /** What kind of thing it does now. */
  act?: Act;
  report: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface OutputView {
  title: string;
  data: unknown;
  /** Characters of the data as JSON. */
  size: number;
  at: string;
}

/** One thing of a list that the operator picks from. */
export interface Thing {
  id: string;
  title: string;
  /** Why it is on the list, in one line. */
  about: string | null;
  /** What happens with it, in a word or two. */
  how: string | null;
  bytes: number | null;
  /** The heading that it stands under. */
  part: string | null;
  /** Whether it is ticked before the operator touched anything. */
  picked: boolean;
}

/** A question with a list. The first answer is about the things that are picked, and every other one leaves them all alone. */
export interface List {
  pick?: Thing[];
  /** The first answer can't be taken back, so its button says so with its colour. */
  danger?: boolean;
}

export interface AskView extends List {
  key: string;
  question: string;
  options: string[];
  at: string;
}

/**
 * `failed` will be tried again. `consulting` means that the step's lead is
 * deciding what to do about a failure. `stuck` waits for the operator.
 */
export type StepState = "todo" | "working" | "ok" | "failed" | "consulting" | "stuck" | "skipped";

export interface StepView extends StepTitle {
  state: StepState;
  attempt: number;
  /** Failed attempts in a row since the step was last sent to work. */
  failures: number;
  /** Whether its lead has already repaired it once. */
  repaired: boolean;
  /** It ended well at some time in this run, even if it was sent back since. */
  worked: boolean;
  /** The operator asked for this very step again. */
  again: boolean;
  startedAt: string | null;
  endedAt: string | null;
  now: string | null;
  /** The last things it did, one letter each, the newest at the end. */
  acts?: string;
  done: number | null;
  total: number | null;
  reason: string | null;
  ask: AskView | null;
  /** Words it has to hear. It keeps them until it ends well. */
  notes: string[];
  helpers: HelperView[];
  output: OutputView | null;
  files: FileView[];
  checks: { name: string; result: "pass" | "warn" | "fail"; evidence: string | null }[];
  /** Over all attempts in this run. */
  tokens: number;
}

export interface BackView {
  from: string;
  to: string;
  note: string;
  at: string;
}

export type RunState = "working" | "pausing" | "paused" | "asking" | "stuck" | Outcome;

export interface RunView {
  id: string;
  workflow: string;
  name: string;
  trigger: Trigger;
  choice: string | null;
  due: string | null;
  source: Source | null;
  /** What its lookout saw, in one sentence. */
  why: string | null;
  state: RunState;
  reason: string | null;
  startedAt: string;
  endedAt: string | null;
  lastSignAt: string;
  hold: "pausing" | "paused" | null;
  steps: StepView[];
  answers: Record<string, string>;
  /** What was picked with an answer, by the ids of the things. */
  picked: Record<string, string[]>;
  /** Every time work was sent back, also when it was repaired since. */
  backs: BackView[];
  /** How often each pair sent work back since the operator last stepped in, as "from>to". */
  rounds: Record<string, number>;
  /** How often one agent passed something to another. */
  handoffs: number;
  /** The work that went into git, the newest last. */
  saved: (Saved & { at: string })[];
}

export const blank = (title: StepTitle): StepView => ({
  ...title,
  state: "todo",
  attempt: 0,
  failures: 0,
  repaired: false,
  worked: false,
  again: false,
  startedAt: null,
  endedAt: null,
  now: null,
  acts: "",
  done: null,
  total: null,
  reason: null,
  ask: null,
  notes: [],
  helpers: [],
  output: null,
  files: [],
  checks: [],
  tokens: 0,
});

/** A step without its work, but with what happened to it before. */
const emptied = (step: StepView): StepView => ({ ...blank(step), attempt: step.attempt, worked: step.worked, tokens: step.tokens, repaired: step.repaired, notes: step.notes });

export const isOver = (run: RunView): boolean => run.endedAt !== null;
export const isReady = (step: StepView): boolean => step.state === "ok" || step.state === "skipped";

/** The step and every step that builds on it. */
export function downstream<Step extends Pick<StepTitle, "id" | "needs">>(steps: Step[], id: string): Set<string> {
  const found = new Set([id]);
  for (let size = 0; size !== found.size; ) {
    size = found.size;
    for (const step of steps) if (step.needs.some((need) => found.has(need))) found.add(step.id);
  }
  return found;
}

function stateOf(run: RunView): RunState {
  if (isOver(run)) return run.state;
  if (run.hold) return run.hold;
  const busy = run.steps.filter((step) => step.state === "working" || step.state === "consulting");
  if (busy.some((step) => !step.ask)) return "working";
  if (busy.length > 0) return "asking";
  return run.steps.some((step) => step.state === "stuck") ? "stuck" : "working";
}

/** Adds one event to a view. Returns the new view, or null for events before the start. */
export function apply(run: RunView | null, event: RunEvent): RunView | null {
  if (event.type === "run.started") {
    const { workflow, name, trigger, choice, due, source, why = null, steps, run: id, at } = event;
    return {
      id, workflow, name, trigger, choice, due, source, why,
      state: "working", reason: null, startedAt: at, endedAt: null, lastSignAt: at, hold: null,
      steps: steps.map(blank), answers: {}, picked: {}, backs: [], rounds: {}, handoffs: 0, saved: [],
    };
  }
  if (!run) return null;
  run.lastSignAt = event.at;
  const step = run.steps.find((candidate) => candidate.id === event.step);
  if (event.type === "run.paused") run.hold = "paused";
  else if (event.type === "run.ended") {
    run.state = event.outcome;
    run.reason = event.reason;
    run.endedAt = event.at;
    run.hold = null;
    for (const candidate of run.steps) candidate.ask = null;
  } else if (event.type === "run.saved") {
    const { folder, files, commit, pushed, problem, at } = event;
    run.saved = [...run.saved, { folder, files, commit, pushed, problem, at }];
  } else if (event.type === "control") applyControl(run, step, event.action, event.note);
  else if (step) applyToStep(run, step, event);
  run.state = stateOf(run);
  return run;
}

/** Work that came after this step was built on its old result, so it goes too. */
function clear(run: RunView, from: StepView): void {
  const affected = downstream(run.steps, from.id);
  for (const step of run.steps) if (affected.has(step.id)) Object.assign(step, emptied(step));
}

function applyControl(run: RunView, step: StepView | undefined, action: ControlAction, note: string | null): void {
  if (action === "pause" && !isOver(run)) run.hold ??= "pausing";
  if (action === "resume" || action === "redo") run.hold = null;
  if (action !== "redo" || !step) return;
  clear(run, step);
  for (const other of run.steps) other.repaired = false;
  step.again = true;
  if (note) step.notes = [...step.notes, note];
  run.rounds = {};
  run.reason = null;
  run.endedAt = null;
}

function applyToStep(run: RunView, step: StepView, event: RunEvent): void {
  const helper = "who" in event ? step.helpers.find((candidate) => candidate.who === event.who) : undefined;
  switch (event.type) {
    case "step.started":
      run.handoffs += run.steps.filter((other) => step.needs.includes(other.id) && other.output).length;
      Object.assign(step, emptied(step), { state: "working", attempt: event.attempt, failures: step.failures, startedAt: event.at });
      break;
    case "step.ended":
      for (const open of step.helpers) if (open.state === "working") Object.assign(open, { state: event.result === "ok" ? "ok" : "failed", endedAt: event.at });
      Object.assign(step, { state: event.result, reason: event.reason, endedAt: event.at, now: null, ask: null });
      if (event.result === "ok") Object.assign(step, { worked: true, failures: 0, notes: [] });
      else if (event.interrupted) step.state = "todo";
      else if (event.result === "failed") step.failures += 1;
      break;
    case "step.stuck":
      Object.assign(step, { state: "stuck", reason: event.reason, ask: null, now: null });
      break;
    case "lead.asked":
      Object.assign(step, { state: "consulting", reason: event.reason });
      run.handoffs += 1;
      break;
    case "lead.decided":
      run.handoffs += 1;
      for (const lead of run.steps) if (lead.id === event.lead) lead.now = null;
      if (event.redo) Object.assign(step, { state: "todo", failures: 0, repaired: true, notes: event.note ? [...step.notes, event.note] : step.notes });
      break;
    case "back": {
      const target = run.steps.find((candidate) => candidate.id === event.to);
      if (!target) break;
      const pair = `${step.id}>${target.id}`;
      run.backs.push({ from: step.id, to: target.id, note: event.note, at: event.at });
      run.rounds[pair] = (run.rounds[pair] ?? 0) + 1;
      run.handoffs += 1;
      clear(run, target);
      target.notes = [...target.notes, event.note];
      break;
    }
    case "output":
      step.output = { title: event.title, data: event.data, size: JSON.stringify(event.data ?? null).length, at: event.at };
      break;
    case "helper.started":
      step.helpers = [
        ...step.helpers.filter((candidate) => candidate.who !== event.who),
        { who: event.who, title: event.title, task: event.task, state: "working", now: null, report: null, startedAt: event.at, endedAt: null },
      ];
      step.acts = withAct(step.acts, "a");
      run.handoffs += 1;
      break;
    case "helper.ended":
      if (!helper) break;
      Object.assign(helper, { state: event.ok ? "ok" : "failed", report: event.report, now: null, endedAt: event.at });
      run.handoffs += 1;
      break;
    case "usage":
      step.tokens += event.tokens;
      break;
    case "activity":
      // A program that doesn't say what kind of thing it does just runs.
      if (helper) Object.assign(helper, { now: event.text, act: event.act ?? (step.by === "code" ? "x" : "t") });
      else Object.assign(step, { now: event.text, done: event.done, total: event.total, acts: withAct(step.acts, event.act ?? (step.by === "code" ? "x" : "t")) });
      break;
    case "file":
      step.files = [...step.files.filter((file) => file.name !== event.name), { name: event.name, title: event.title, kind: event.kind, attempt: step.attempt }];
      break;
    case "check":
      step.checks = [...step.checks.filter((check) => check.name !== event.name), { name: event.name, result: event.result, evidence: event.evidence }];
      break;
    case "ask":
      step.ask = { key: event.key, question: event.question, options: event.options, at: event.at, ...(event.pick ? { pick: event.pick, danger: event.danger ?? false } : {}) };
      break;
    case "answer":
      run.answers[event.key] = event.choice;
      if (event.picked) run.picked[event.key] = event.picked;
      step.ask = null;
      break;
    case "message":
      step.notes = [...step.notes, event.text];
  }
}

export const viewOf = (events: RunEvent[]): RunView | null => events.reduce<RunView | null>(apply, null);
