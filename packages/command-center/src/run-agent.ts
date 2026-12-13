import { GitError, git } from "./git.js";
import { CONDUCTOR_TOOL_PREFIX, type AgentDriver, type AgentRun, type DriverEvent, type GateDecision, type ToolAnswer, type ToolCall } from "./driver.js";
import { parseReport, type Report } from "./report.js";
import type { TraceEntry, TraceEvent, TraceSink } from "./trace.js";

/**
 * Runs one agent in its worktree until it reports, is stopped, or reaches a cap
 * (docs/command-center/ARCHITECTURE.md sections 5 and 6). The engine does the work; this decides nothing about the
 * work and everything about its bounds: it meters every response, ends the session at a cap, refuses a report that
 * is not in order, and records what happened.
 */

export type AgentLimits = {
  turns: number;
  /** Input and output tokens together. */
  tokens: number;
  /** Dollars at API prices: a measure of size, not a bill. */
  usd: number;
  /** Time the session may spend working. Waiting between runs does not count. */
  runningMs: number;
};

export type AgentUsage = { turns: number; inputTokens: number; outputTokens: number; costUsd: number; runningMs: number };

/**
 * How a run ended. `done`, `blocked` and `failed` are the agent's own report, or `failed` when it could not give one.
 * `stuck`: a cap ended it before it reported. `stopped`: it was interrupted from outside and can be resumed.
 */
export type AgentState = "done" | "blocked" | "failed" | "stuck" | "stopped";

export type AgentOutcome = {
  slug: string;
  state: AgentState;
  /** In Conductor's words: why the run ended as it did. */
  reason: string;
  report: Report | null;
  /** Totals over every run of this agent, to hand back in on a resume. */
  usage: AgentUsage;
  sessionId: string | null;
};

export type AgentTask = {
  slug: string;
  /** The agent's worktree. */
  cwd: string;
  /** The branch its work must be on when it reports done. */
  branch: string;
  goal: string;
  driver: AgentDriver;
  /** Decides every tool call that is not one of Conductor's own. There is no default: allowing is a decision. */
  gate: (call: ToolCall) => Promise<GateDecision>;
  limits: AgentLimits;
  trace: TraceSink;
  /** Aborting stops the agent at once; it ends as `stopped`. */
  signal?: AbortSignal;
  /** Continue an agent that was stopped: its session, what it has used so far, and what to tell it. */
  resume?: { sessionId: string; usage: AgentUsage; message: string };
  now?: () => number;
};

/** How often an agent that stops without reporting is told to report before it is given up on. */
const REMINDERS = 2;

export async function runAgent(task: AgentTask): Promise<AgentOutcome> {
  const now = task.now ?? Date.now;
  let running: AgentRun | null = null;
  /** Set when the trace could not be written. Nothing may run unrecorded, so the agent is stopped. */
  let untraced: string | null = null;
  const lost = (): string | null => untraced;
  const record = (entry: TraceEntry) => {
    try {
      task.trace({ at: now(), agent: task.slug, ...entry } as TraceEvent);
    } catch (error) {
      untraced ??= error instanceof Error ? error.message : String(error);
      running?.interrupt();
    }
  };
  const usage: AgentUsage = task.resume ? { ...task.resume.usage } : { turns: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, runningMs: 0 };
  let sessionId: string | null = task.resume?.sessionId ?? null;
  let report: Report | null = null;
  /** Read through a function because the report is set inside a tool call, where the compiler cannot follow it. */
  const reported = (): Report | null => report;
  let message = task.resume?.message ?? briefFor(task);
  let reminders = 0;

  const finish = (state: AgentState, reason: string): AgentOutcome => {
    record({ kind: "ended", state, reason });
    return { slug: task.slug, state, reason, report, usage, sessionId };
  };

  const reportResult = async (input: unknown): Promise<ToolAnswer> => {
    if (report) return { ok: false, text: "Your report is already recorded. End your turn." };
    const parsed = parseReport(input);
    const problems = parsed.ok ? [] : parsed.problems;
    if (parsed.ok && parsed.report.status === "done") problems.push(...(await unfinishedWork(task)));
    if (!parsed.ok || problems.length > 0) {
      record({ kind: "report_refused", problems });
      return { ok: false, text: `Report not accepted. Fix ${problems.length === 1 ? "this" : "these"} and call report_result again:\n${problems.map((problem) => `- ${problem}`).join("\n")}` };
    }
    report = parsed.report;
    record({ kind: "reported", report });
    return { ok: true, text: "Report recorded. End your turn now." };
  };

  const gate = async (call: ToolCall): Promise<GateDecision> => {
    if (task.signal?.aborted) return { allow: false, reason: "This agent has been stopped." };
    if (untraced) return { allow: false, reason: "This agent is being stopped because its trace could not be written." };
    if (report) return { allow: false, reason: "You have reported, so this session is over. Do not call more tools." };
    if (call.name.startsWith(CONDUCTOR_TOOL_PREFIX)) return { allow: true };
    try {
      return await task.gate(call);
    } catch (error) {
      // The check that decides must not fail open.
      return { allow: false, reason: `The call was refused because the check that decides on it failed (${error instanceof Error ? error.message : String(error)}).` };
    }
  };

  while (true) {
    if (task.signal?.aborted) return finish("stopped", "Stopped before it could start.");
    const spent = capReached(usage, task.limits);
    if (spent) return finish("stuck", `${spent} It had not reported.`);

    let run: AgentRun;
    try {
      run = task.driver.start({
        cwd: task.cwd,
        prompt: message,
        resumeSessionId: sessionId ?? undefined,
        limits: { turns: task.limits.turns - usage.turns, usd: task.limits.usd - usage.costUsd },
        gate,
        tools: { report_result: reportResult },
      });
    } catch (error) {
      return finish("failed", `The engine could not be started: ${error instanceof Error ? error.message : String(error)}`);
    }
    running = run;
    const startedAt = now();
    let cap: string | null = null;
    let end: Extract<DriverEvent, { type: "end" }> | null = null;
    const deadline = setTimeout(() => {
      cap = `It reached its time cap (${describeMs(task.limits.runningMs)} of work).`;
      run.interrupt();
    }, Math.max(0, task.limits.runningMs - usage.runningMs));
    const onAbort = () => run.interrupt();
    task.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      for await (const event of run.events) {
        if (event.type === "session") {
          record({ kind: "session_started", sessionId: event.sessionId, resumed: sessionId !== null, credential: event.credential });
          sessionId = event.sessionId;
        } else if (event.type === "text") {
          record({ kind: "said", text: event.text });
        } else if (event.type === "tool") {
          record({ kind: "tool", name: event.call.name, input: event.call.input, outcome: event.outcome, detail: event.detail });
        } else if (event.type === "turn") {
          usage.turns += 1;
          usage.inputTokens += event.inputTokens;
          usage.outputTokens += event.outputTokens;
          usage.costUsd += event.costUsd;
          record({ kind: "usage", turns: usage.turns, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: usage.costUsd });
          // Conductor's own meter is the authority; the engine's limits are a second line behind it.
          if (!cap && !reported()) {
            cap = capReached(usage, task.limits);
            if (cap) run.interrupt();
          }
        } else {
          end = event;
        }
      }
    } catch (error) {
      end = { type: "end", reason: "error", error: error instanceof Error ? error.message : String(error) };
    } finally {
      clearTimeout(deadline);
      task.signal?.removeEventListener("abort", onAbort);
      usage.runningMs += Math.max(0, now() - startedAt);
    }

    running = null;
    const unrecorded = lost();
    if (unrecorded) return finish("failed", `Stopped because its trace could not be written (${unrecorded}). Nothing may run unrecorded.`);
    // What the agent managed to report stands, whatever ended the session afterwards.
    const given = reported();
    if (given) return finish(given.status, `It reported ${given.status}.`);
    if (task.signal?.aborted) return finish("stopped", "Stopped before it reported. Its session can be resumed.");
    if (cap) return finish("stuck", `${cap} It had not reported.`);
    if (!end) return finish("failed", "The engine stopped without saying why, before the agent reported.");
    if (end.reason === "error") return finish("failed", `The engine failed before the agent reported: ${end.error ?? "no message"}`);
    if (end.reason === "turn_limit") return finish("stuck", `It reached its turn cap (${usage.turns} of ${task.limits.turns} turns). It had not reported.`);
    if (end.reason === "spend_limit") return finish("stuck", `It reached its spend cap ($${usage.costUsd.toFixed(2)} of $${task.limits.usd.toFixed(2)} at API prices). It had not reported.`);
    if (end.reason === "interrupted") return finish("stopped", "The engine was interrupted before the agent reported. Its session can be resumed.");
    if (sessionId === null) return finish("failed", "The engine ended without starting a session.");
    if (reminders === REMINDERS) return finish("failed", `It stopped ${REMINDERS + 1} times without calling report_result, so there is no report.`);

    reminders += 1;
    record({ kind: "reminded", attempt: reminders });
    message = "You stopped without calling report_result, so your work is not recorded as finished. If you are done, commit your work and call report_result now. If you cannot finish, call it with status \"blocked\" or \"failed\" and say why.";
  }
}

/** The first cap the totals have reached, in words, or null. */
function capReached(usage: AgentUsage, limits: AgentLimits): string | null {
  if (usage.turns >= limits.turns) return `It reached its turn cap (${usage.turns} of ${limits.turns} turns).`;
  const tokens = usage.inputTokens + usage.outputTokens;
  if (tokens >= limits.tokens) return `It reached its token cap (${tokens.toLocaleString("en-US")} of ${limits.tokens.toLocaleString("en-US")} tokens).`;
  if (usage.costUsd >= limits.usd) return `It reached its spend cap ($${usage.costUsd.toFixed(2)} of $${limits.usd.toFixed(2)} at API prices).`;
  if (usage.runningMs >= limits.runningMs) return `It reached its time cap (${describeMs(limits.runningMs)} of work).`;
  return null;
}

function describeMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

/**
 * "Done" is not taken on the agent's word: its work has to be committed, on its own branch. Returns what is not in
 * order, each with what to do about it.
 */
async function unfinishedWork(task: Pick<AgentTask, "cwd" | "branch">): Promise<string[]> {
  const problems: string[] = [];
  try {
    const branch = await git(task.cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch((error: unknown) => (error instanceof GitError && error.exitCode !== null ? "" : Promise.reject(error)));
    if (branch !== task.branch) {
      problems.push(`Your worktree is ${branch ? `on the branch ${branch}` : "not on any branch"}, and your work has to be on ${task.branch}. Switch back (git switch ${task.branch}) and bring your commits onto it, then report again.`);
    }
    const changed = (await git(task.cwd, ["status", "--porcelain"])).split(/\r?\n/).filter(Boolean).map((line) => line.slice(3));
    if (changed.length > 0) {
      const shown = changed.slice(0, 10).join(", ");
      problems.push(`${changed.length === 1 ? "1 file is" : `${changed.length} files are`} not committed: ${shown}${changed.length > 10 ? `, and ${changed.length - 10} more` : ""}. Commit what belongs to your work and remove the rest, then report again.`);
    }
  } catch (error) {
    problems.push(`Conductor could not check your worktree (${error instanceof Error ? error.message : String(error)}). Make sure ${task.cwd} is still a git worktree, then report again.`);
  }
  return problems;
}

/** The first message to a new agent: its goal and the few rules it has to know to finish. */
function briefFor(task: Pick<AgentTask, "goal" | "cwd" | "branch">): string {
  return [
    task.goal.trim(),
    "",
    "How to work here:",
    `- This folder (${task.cwd}) is a git worktree of your own, on the branch ${task.branch}. Change files only inside it.`,
    `- Commit your work on ${task.branch}. Do not switch to another branch, and do not push.`,
    "- When you are finished, or cannot go on, call the tool report_result. It is the only way to finish.",
    "  Fields: status (\"done\", \"blocked\" or \"failed\"), summary, checks (each { command, outcome: \"passed\" | \"failed\" | \"not_run\" }), gaps (each { piece, why, tried }), follow_ups, questions.",
    "- \"done\" is accepted only when everything is committed. List anything you left undone under gaps instead of leaving it out.",
  ].join("\n");
}
