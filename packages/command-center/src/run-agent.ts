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
  /** What preparing the worktree gave the agent and left out, for its brief. */
  prepared?: { port: number | null; notes: string[] };
  now?: () => number;
};

/** How often an agent that stops without reporting is told to report before it is given up on. */
const REMINDERS = 2;
/** The longest delay a timer takes; a longer one would fire at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export async function runAgent(task: AgentTask): Promise<AgentOutcome> {
  const now = task.now ?? Date.now;
  const usage: AgentUsage = task.resume ? { ...task.resume.usage } : { turns: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, runningMs: 0 };
  let sessionId: string | null = task.resume?.sessionId ?? null;
  let message = task.resume?.message ?? briefFor(task);
  let reminders = 0;

  let report: Report | null = null;
  /** Set when the trace could not be written. Nothing may run unrecorded, so the agent is stopped. */
  let untraced: string | null = null;
  /** The cap that ended the run in progress, in words. */
  let cap: string | null = null;
  /** What was wrong with the last report, while no later one has been accepted. */
  let refusal: string[] | null = null;
  /** Checks an earlier report called failed while claiming "done". A later "done" has to answer for each. */
  const calledFailed = new Map<string, string>();
  // Read through functions: these are set inside callbacks, where the compiler cannot follow them.
  const reported = (): Report | null => report;
  const lost = (): string | null => untraced;
  const capped = (): string | null => cap;
  const refused = (): string[] | null => refusal;

  /** Ends the run in progress: interrupts the engine and releases a gate that is still deciding. */
  let halt: () => void = () => undefined;
  let released: Promise<void> = Promise.resolve();

  const record = (entry: TraceEntry) => {
    try {
      task.trace({ at: now(), agent: task.slug, ...entry } as TraceEvent);
    } catch (error) {
      untraced ??= error instanceof Error ? error.message : String(error);
      halt();
    }
  };
  const finish = (state: AgentState, reason: string): AgentOutcome => {
    record({ kind: "ended", state, reason });
    return { slug: task.slug, state, reason, report, usage, sessionId };
  };
  /** Why nothing more may happen in this run, or null. */
  const halted = (): string | null =>
    task.signal?.aborted ? "This agent has been stopped."
      : untraced ? "This agent is being stopped because its trace could not be written."
        : cap ? "This agent has reached a cap and is being stopped."
          : null;

  const invalid = invalidLimits(task.limits);
  if (invalid) return finish("failed", invalid);

  const reportResult = async (input: unknown): Promise<ToolAnswer> => {
    if (report) return { ok: false, text: "Your report is already recorded. End your turn." };
    const before = halted();
    if (before) return { ok: false, text: before };
    const parsed = parseReport(input);
    const problems = parsed.ok ? [] : [...parsed.problems];
    if (!parsed.ok) for (const command of parsed.failedChecks) calledFailed.set(command.toLowerCase(), command);
    if (parsed.ok && parsed.report.status === "done") {
      problems.push(...unanswered(parsed.report, calledFailed));
      problems.push(...(await unfinishedWork(task)));
    }
    // A report that arrives after the stop does not count, even if the worktree check was already under way.
    const since = halted();
    if (since) return { ok: false, text: since };
    if (!parsed.ok || problems.length > 0) {
      refusal = problems;
      record({ kind: "report_refused", problems });
      return { ok: false, text: `Report not accepted. Fix ${problems.length === 1 ? "this" : "these"} and call report_result again:\n${problems.map((problem) => `- ${problem}`).join("\n")}` };
    }
    report = parsed.report;
    refusal = null;
    record({ kind: "reported", report });
    return { ok: true, text: "Report recorded. End your turn now." };
  };

  /** The rule that decided each call, kept until the engine says how the call went, so the trace can name it. */
  const rules = new Map<string, string>();
  const gate = async (call: ToolCall): Promise<GateDecision> => {
    const decision = await decideCall(call);
    if (typeof decision.rule === "string" && decision.rule !== "") rules.set(call.id, decision.rule);
    return decision;
  };
  const decideCall = async (call: ToolCall): Promise<GateDecision> => {
    const before = halted();
    if (before) return { allow: false, reason: before, rule: "run.halted" };
    if (report) return { allow: false, reason: "You have reported, so this session is over. Do not call more tools.", rule: "run.reported" };
    if (call.name.startsWith(CONDUCTOR_TOOL_PREFIX)) return { allow: true, rule: "conductor.tool" };
    let decision: GateDecision | null;
    try {
      // The check may take long (an approval, later). A stop or a cap does not wait for it.
      const deciding = Promise.resolve().then(() => task.gate(call));
      deciding.catch(() => undefined);
      decision = await Promise.race([deciding, released.then(() => null)]);
    } catch (error) {
      // The check that decides must not fail open.
      return { allow: false, rule: "gate.failed", reason: `The call was refused because the check that decides on it failed (${error instanceof Error ? error.message : String(error)}).` };
    }
    const since = halted();
    if (since) return { allow: false, reason: since, rule: "run.halted" };
    if (decision?.allow === true) return decision;
    if (decision && typeof decision.reason === "string" && decision.reason !== "") return { allow: false, reason: decision.reason, rule: typeof decision.rule === "string" ? decision.rule : undefined };
    return { allow: false, rule: "gate.failed", reason: "The call was refused: the check that decides on it gave no answer." };
  };

  while (true) {
    if (task.signal?.aborted) return finish("stopped", sessionId === null ? "Stopped before it could start." : "Stopped before it reported. Its session can be resumed.");
    cap = capReached(usage, task.limits);
    if (cap) return finish("stuck", `${cap} It had not reported.`);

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
    let release: () => void = () => undefined;
    released = new Promise<void>((resolve) => {
      release = resolve;
    });
    halt = () => {
      interruptQuietly(run);
      release();
    };

    const startedAt = now();
    let end: Extract<DriverEvent, { type: "end" }> | null = null;
    const deadline = setTimeout(() => {
      cap ??= `It reached its time cap (${describeMs(task.limits.runningMs)} of work).`;
      halt();
    }, Math.min(MAX_TIMER_MS, Math.max(0, task.limits.runningMs - usage.runningMs)));
    const onAbort = () => halt();
    task.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      for await (const event of run.events) {
        if (event.type === "session") {
          record({ kind: "session_started", sessionId: event.sessionId, resumed: sessionId !== null, credential: event.credential });
          sessionId = event.sessionId;
        } else if (event.type === "text") {
          record({ kind: "said", text: event.text });
        } else if (event.type === "tool") {
          const rule = rules.get(event.call.id);
          rules.delete(event.call.id);
          record({ kind: "tool", name: event.call.name, input: event.call.input, outcome: event.outcome, detail: event.detail, ...(rule ? { rule } : {}) });
        } else if (event.type === "turn") {
          usage.turns += 1;
          usage.inputTokens += event.inputTokens;
          usage.outputTokens += event.outputTokens;
          usage.costUsd += event.costUsd;
          record({ kind: "usage", turns: usage.turns, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: usage.costUsd });
          // Conductor's own meter is the authority; the engine's limits are a second line behind it.
          if (!capped() && !reported()) {
            cap = capReached(usage, task.limits);
            if (cap) halt();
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
      halt = () => undefined;
    }

    const unrecorded = lost();
    if (unrecorded) return finish("failed", `Stopped because its trace could not be written (${unrecorded}). Nothing may run unrecorded.`);
    // What the agent managed to report stands, whatever ended the session afterwards.
    const given = reported();
    if (given) return finish(given.status, `It reported ${given.status}.`);
    if (task.signal?.aborted) return finish("stopped", "Stopped before it reported. Its session can be resumed.");
    const reached = capped();
    if (reached) return finish("stuck", `${reached} It had not reported.`);
    if (!end) return finish("failed", "The engine stopped without saying why, before the agent reported.");
    if (end.reason === "error") return finish("failed", `The engine failed before the agent reported: ${end.error ?? "no message"}`);
    if (end.reason === "turn_limit") return finish("stuck", `It reached its turn cap (${usage.turns} of ${task.limits.turns} turns). It had not reported.`);
    if (end.reason === "spend_limit") return finish("stuck", `It reached its spend cap ($${usage.costUsd.toFixed(2)} of $${task.limits.usd.toFixed(2)} at API prices). It had not reported.`);
    if (end.reason === "interrupted") return finish("stopped", "The engine was interrupted before the agent reported. Its session can be resumed.");
    if (sessionId === null) return finish("failed", "The engine ended without starting a session.");

    const wrong = refused();
    if (reminders === REMINDERS) {
      return finish("failed", wrong
        ? `It stopped ${REMINDERS + 1} times without a report that could be accepted. Its last one was refused: ${wrong.join(" ")}`
        : `It stopped ${REMINDERS + 1} times without calling report_result, so there is no report.`);
    }
    reminders += 1;
    record({ kind: "reminded", attempt: reminders });
    message = wrong
      ? `Your report was not accepted, so your work is not recorded as finished. Fix ${wrong.length === 1 ? "this" : "these"} and call report_result again:\n${wrong.map((problem) => `- ${problem}`).join("\n")}\nIf you cannot, call it with status "blocked" or "failed" and say why.`
      : "You stopped without calling report_result, so your work is not recorded as finished. If you are done, commit your work and call report_result now. If you cannot finish, call it with status \"blocked\" or \"failed\" and say why.";
  }
}

/** An engine may answer an interrupt later, or fail to. Neither may take the caller down. */
function interruptQuietly(run: AgentRun): void {
  try {
    const answer = run.interrupt();
    if (answer && typeof answer.then === "function") answer.then(undefined, () => undefined);
  } catch {
    // The run ends by its own events or by a cap; there is nothing more to do with an engine that cannot be interrupted.
  }
}

function invalidLimits(limits: AgentLimits): string | null {
  const wrong = (["turns", "tokens", "usd", "runningMs"] as const).filter((name) => !(Number.isFinite(limits[name]) && limits[name] > 0));
  if (wrong.length === 0) return null;
  return `The limits given to this agent are not valid (${wrong.map((name) => `${name}: ${String(limits[name])}`).join(", ")}). Each of turns, tokens, usd and runningMs must be a positive number.`;
}

/**
 * A check that an earlier report called failed cannot simply disappear from the next one: it has to be shown as
 * passed, or the report has to name what does not work.
 */
function unanswered(report: Report, calledFailed: Map<string, string>): string[] {
  if (report.gaps.length > 0) return [];
  return [...calledFailed].filter(([key]) => !report.checks.some((check) => check.command.toLowerCase() === key && check.outcome === "passed"))
    .map(([, command]) => `An earlier report of yours said the check ${JSON.stringify(command)} failed. Show it as passed under checks, or describe what does not work under gaps.`);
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
    const changed = (await git(task.cwd, ["status", "--porcelain", "--untracked-files=all"])).split(/\r?\n/).filter(Boolean).map((line) => line.slice(3));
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
function briefFor(task: Pick<AgentTask, "goal" | "cwd" | "branch" | "prepared">): string {
  const port = task.prepared?.port;
  const notes = task.prepared?.notes ?? [];
  return [
    task.goal.trim(),
    "",
    "How to work here:",
    `- This folder (${task.cwd}) is a git worktree of your own, on the branch ${task.branch}. Change files only inside it.`,
    `- Commit your work on ${task.branch}. Do not switch to another branch, and do not push.`,
    "- When you are finished, or cannot go on, call the tool report_result. It is the only way to finish.",
    "  Fields: status (\"done\", \"blocked\" or \"failed\"), summary, checks (each { command, outcome: \"passed\" | \"failed\" | \"not_run\" }), gaps (each { piece, why, tried }), follow_ups, questions.",
    "- \"done\" is accepted only when everything is committed. List anything you left undone under gaps instead of leaving it out.",
    ...(port ? [`- Port ${port} is yours for a dev server (CONDUCTOR_AGENT_PORT). Other agents have other ports.`] : []),
    ...(notes.length > 0 ? ["- Preparing this worktree left something out; work around it or list it under gaps:", ...notes.map((note) => `  - ${note}`)] : []),
  ].join("\n");
}
