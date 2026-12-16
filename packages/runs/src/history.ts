import { downstream, type RunEvent, type StepTitle } from "./events.js";

/** A stretch of time in which a step worked, for the timeline. */
export interface Span {
  step: string;
  from: string;
  to: string | null;
  attempt: number;
  /** "back" sent the work back, "dropped" was no longer needed, "repair" is a lead at work for its team. */
  result: "working" | "ok" | "failed" | "back" | "dropped" | "repair";
}

export interface Mark {
  step: string;
  at: string;
  kind: "output" | "back" | "ask" | "stuck" | "you";
  text: string;
}

export interface History {
  spans: Span[];
  marks: Mark[];
}

export function historyOf(events: RunEvent[]): History {
  const spans: Span[] = [];
  const marks: Mark[] = [];
  let steps: StepTitle[] = [];
  const close = (at: string, ids: Iterable<string>, result: Span["result"]) => {
    const wanted = new Set(ids);
    for (const span of spans) if (span.to === null && wanted.has(span.step)) Object.assign(span, { to: at, result: span.result === "repair" ? "repair" : result });
  };
  for (const event of events) {
    const { at } = event;
    if (event.type === "run.started") steps = event.steps;
    if (event.type === "run.ended") close(at, steps.map((step) => step.id), "dropped");
    const { step } = event;
    if (step === null) continue;
    switch (event.type) {
      case "step.started":
        spans.push({ step, from: at, to: null, attempt: event.attempt, result: "working" });
        break;
      case "step.ended":
        close(at, [step], event.result === "ok" ? "ok" : "failed");
        break;
      case "lead.asked":
        spans.push({ step: event.lead, from: at, to: null, attempt: 0, result: "repair" });
        break;
      case "lead.decided":
        close(at, [event.lead], "repair");
        break;
      case "back":
        close(at, [step], "back");
        close(at, downstream(steps, event.to), "dropped");
        marks.push({ step, at, kind: "back", text: event.note });
        break;
      case "output":
        marks.push({ step, at, kind: "output", text: event.title });
        break;
      case "ask":
        marks.push({ step, at, kind: "ask", text: event.question });
        break;
      case "step.stuck":
        marks.push({ step, at, kind: "stuck", text: event.reason });
        break;
      case "message":
        marks.push({ step, at, kind: "you", text: event.text });
        break;
      case "control":
        if (event.action === "redo") close(at, downstream(steps, step), "dropped");
        marks.push({ step, at, kind: "you", text: event.note ?? event.action });
    }
  }
  return { spans, marks };
}
