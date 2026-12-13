/**
 * The one interface every agent engine sits behind (docs/command-center/ARCHITECTURE.md section 2). Conductor's own
 * code talks to an engine only through this, so the engine stays replaceable: the scripted mock here, the Claude
 * Agent SDK and the Codex CLI later.
 *
 * An engine runs one agent session in one folder. It does not decide anything: before every tool call it asks the
 * gate it was given, and it reports what happened as a stream of events. Caps, the trace and the report are the
 * caller's.
 */

/** The prefix of the tools Conductor itself gives an agent, as the engine names them. */
export const CONDUCTOR_TOOL_PREFIX = "mcp__conductor__";

export type ToolCall = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  /** Where the session's shell is, when the engine knows. A `cd` in one command carries over to the next. */
  cwd?: string;
};

/**
 * A refusal carries the reason the agent is shown, so it can do something else. `rule` names the rule that
 * decided, for the trace.
 */
export type GateDecision = { allow: true; rule?: string } | { allow: false; reason: string; rule?: string };

/** What one of Conductor's own tools answers the agent. */
export type ToolAnswer = { ok: boolean; text: string };
export type ConductorTool = (input: unknown) => Promise<ToolAnswer>;

export type DriverEvent =
  /** First event of a run whose session exists. `credential` is what the engine says it is signed in with; "none" means a plan sign-in. */
  | { type: "session"; sessionId: string; credential: string }
  | { type: "text"; text: string }
  /** A tool call after the gate's decision: it ran, was refused by the gate, or was allowed and then failed. */
  | { type: "tool"; call: ToolCall; outcome: "ran" | "denied" | "failed"; detail: string }
  /**
   * One model response, with what it used. Dollars are an estimate at API prices; an engine that is told the cost
   * only when a run ends prices each response itself, because the caller's spend cap is checked after every one.
   */
  | { type: "turn"; inputTokens: number; outputTokens: number; costUsd: number }
  /**
   * Last event of a run. `turn_ended`: the agent stopped by itself and waits for a message. `turn_limit` and
   * `spend_limit`: the engine's own second line behind the caller's meter.
   */
  | { type: "end"; reason: "turn_ended" | "interrupted" | "turn_limit" | "spend_limit" | "error"; error?: string };

export type AgentStart = {
  /** The agent's worktree. */
  cwd: string;
  /** The goal, or the next message to a session that is resumed. */
  prompt: string;
  /** Continue this session instead of starting a new one. */
  resumeSessionId?: string;
  /** What is left for this run. The caller keeps the totals across runs. */
  limits: { turns: number; usd: number };
  gate: (call: ToolCall) => Promise<GateDecision>;
  /** Conductor's own tools, by their short name (for example report_result). */
  tools: Record<string, ConductorTool>;
};

export type AgentRun = {
  events: AsyncIterable<DriverEvent>;
  /**
   * Ends the turn so the session can be resumed. Safe to call more than once, and after the run has ended. An engine
   * may answer later; the caller does not wait for it, and a failure to interrupt must not take the caller down.
   */
  interrupt: () => void | Promise<void>;
};

export interface AgentDriver {
  readonly name: string;
  start(request: AgentStart): AgentRun;
}
