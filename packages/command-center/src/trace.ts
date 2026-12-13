import type { Report } from "./report.js";

/**
 * What an agent did, in order (docs/command-center/SAFETY.md limit 8). Everything Conductor later shows or decides
 * about an agent comes from these events, not from the agent's own account of itself.
 */
export type TraceEvent = { at: number; agent: string } & (
  | { kind: "session_started"; sessionId: string; resumed: boolean; credential: string }
  | { kind: "said"; text: string }
  | { kind: "tool"; name: string; input: Record<string, unknown>; outcome: "ran" | "denied" | "failed"; detail: string; /** The rule that decided on the call. */ rule?: string }
  | { kind: "usage"; turns: number; inputTokens: number; outputTokens: number; costUsd: number }
  | { kind: "report_refused"; problems: string[] }
  | { kind: "reported"; report: Report }
  | { kind: "reminded"; attempt: number }
  | { kind: "ended"; state: string; reason: string }
);

/** An event before it is stamped with the time and the agent. */
export type TraceEntry = TraceEvent extends infer Event ? (Event extends TraceEvent ? Omit<Event, "at" | "agent"> : never) : never;

export type TraceSink = (event: TraceEvent) => void;

/** A trace kept in memory, for tests and for a run nobody stores. */
export function memoryTrace(): { sink: TraceSink; events: TraceEvent[] } {
  const events: TraceEvent[] = [];
  return { sink: (event) => void events.push(event), events };
}
