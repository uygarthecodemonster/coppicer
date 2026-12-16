import type { StepSpec } from "./workflow.js";

export type Trigger = "hand" | "schedule";
export type Outcome = "done" | "failed" | "stopped";
export type FileKind = "picture" | "video" | "sound" | "text";
export type ControlAction = "pause" | "resume" | "stop" | "redo" | "skip";

export interface StepTitle {
  id: string;
  title: string;
  by: StepSpec["by"];
  once: boolean;
}

/** What happened in a run. The list of events is the only record; every screen is computed from it. */
export type EventBody =
  | { type: "run.started"; workflow: string; name: string; trigger: Trigger; choice: string | null; due: string | null; steps: StepTitle[] }
  | { type: "run.paused" }
  | { type: "run.resumed" }
  | { type: "run.stuck"; reason: string }
  | { type: "run.ended"; outcome: Outcome; reason: string | null }
  | { type: "step.started"; attempt: number }
  | { type: "step.ended"; result: "ok" | "failed" | "skipped"; reason: string | null; interrupted?: boolean }
  | { type: "activity"; text: string; done: number | null; total: number | null }
  | { type: "said"; text: string }
  | { type: "reply"; text: string }
  | { type: "file"; name: string; title: string; kind: FileKind }
  | { type: "check"; name: string; result: "pass" | "warn" | "fail"; evidence: string | null }
  | { type: "ask"; key: string; question: string; options: string[] }
  | { type: "answer"; key: string; choice: string; note: string | null }
  | { type: "message"; text: string }
  | { type: "control"; action: ControlAction; note: string | null };

export type RunEvent = EventBody & { seq: number; run: string; step: string | null; at: string };

export interface FileView {
  name: string;
  title: string;
  kind: FileKind;
  attempt: number;
}

export interface StepView extends StepTitle {
  state: "todo" | "working" | "ok" | "failed" | "skipped";
  attempt: number;
  /** It ended well at some time in this run, even if it was sent back since. */
  worked: boolean;
  startedAt: string | null;
  endedAt: string | null;
  now: string | null;
  done: number | null;
  total: number | null;
  reason: string | null;
  files: FileView[];
  checks: { name: string; result: "pass" | "warn" | "fail"; evidence: string | null }[];
}

export interface AskView {
  step: string;
  key: string;
  question: string;
  options: string[];
}

export type RunState = "working" | "pausing" | "paused" | "asking" | "stuck" | Outcome;

export interface RunView {
  id: string;
  workflow: string;
  name: string;
  trigger: Trigger;
  choice: string | null;
  due: string | null;
  state: RunState;
  reason: string | null;
  startedAt: string;
  endedAt: string | null;
  lastSignAt: string;
  current: string | null;
  ask: AskView | null;
  steps: StepView[];
  answers: Record<string, string>;
}

const blank = (title: StepTitle): StepView => ({
  ...title,
  state: "todo",
  attempt: 0,
  worked: false,
  startedAt: null,
  endedAt: null,
  now: null,
  done: null,
  total: null,
  reason: null,
  files: [],
  checks: [],
});

export const isOver = (run: RunView): boolean => run.endedAt !== null;

/** Adds one event to a view. Returns the new view, or null for events before the start. */
export function apply(run: RunView | null, event: RunEvent): RunView | null {
  if (event.type === "run.started") {
    return {
      id: event.run,
      workflow: event.workflow,
      name: event.name,
      trigger: event.trigger,
      choice: event.choice,
      due: event.due,
      state: "working",
      reason: null,
      startedAt: event.at,
      endedAt: null,
      lastSignAt: event.at,
      current: null,
      ask: null,
      steps: event.steps.map(blank),
      answers: {},
    };
  }
  if (!run) return null;
  run.lastSignAt = event.at;
  const step = run.steps.find((candidate) => candidate.id === event.step);
  switch (event.type) {
    case "run.paused":
      run.state = "paused";
      break;
    case "run.resumed":
      run.state = run.ask ? "asking" : "working";
      break;
    case "run.stuck":
      run.state = "stuck";
      run.reason = event.reason;
      run.ask = null;
      break;
    case "run.ended":
      run.state = event.outcome;
      run.reason = event.reason;
      run.endedAt = event.at;
      run.ask = null;
      break;
    case "control":
      if (event.action === "pause" && (run.state === "working" || run.state === "asking")) run.state = "pausing";
      if (event.action === "redo" && step) {
        // Work that came after this step was built on the old result.
        for (const later of run.steps.slice(run.steps.indexOf(step))) Object.assign(later, blank(later), { attempt: later.attempt, worked: later.worked });
        run.state = "working";
        run.reason = null;
        run.endedAt = null;
        run.ask = null;
      }
      if (event.action === "skip" && run.state === "stuck") run.state = "working";
      break;
    case "answer":
      run.answers[event.key] = event.choice;
      if (run.ask?.key === event.key) {
        run.ask = null;
        if (run.state === "asking") run.state = "working";
      }
      break;
    default:
      if (step) applyToStep(run, step, event);
  }
  return run;
}

function applyToStep(run: RunView, step: StepView, event: RunEvent): void {
  switch (event.type) {
    case "step.started":
      Object.assign(step, blank(step), { state: "working", attempt: event.attempt, worked: step.worked, startedAt: event.at });
      run.current = step.id;
      run.reason = null;
      break;
    case "step.ended":
      step.state = event.result;
      step.worked ||= event.result === "ok";
      step.reason = event.reason;
      step.endedAt = event.at;
      step.now = null;
      run.ask = null;
      if (run.state === "asking") run.state = "working";
      break;
    case "activity":
      step.now = event.text;
      step.done = event.done;
      step.total = event.total;
      break;
    case "file":
      step.files = [...step.files.filter((file) => file.name !== event.name), { name: event.name, title: event.title, kind: event.kind, attempt: step.attempt }];
      break;
    case "check":
      step.checks = [...step.checks.filter((check) => check.name !== event.name), { name: event.name, result: event.result, evidence: event.evidence }];
      break;
    case "ask":
      run.ask = { step: step.id, key: event.key, question: event.question, options: event.options };
      if (run.state === "working") run.state = "asking";
      break;
  }
}

export const viewOf = (events: RunEvent[]): RunView | null => events.reduce<RunView | null>(apply, null);
