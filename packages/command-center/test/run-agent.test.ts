import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { AgentDriver, GateDecision, ToolCall } from "../src/driver.js";
import { mockDriver, type MockStep } from "../src/mock-driver.js";
import { runAgent, type AgentLimits, type AgentTask } from "../src/run-agent.js";
import { memoryTrace, type TraceEvent } from "../src/trace.js";
import { createLeadWorktree, type AgentWorktree } from "../src/worktrees.js";
import { scratchRepositories } from "./scratch.js";

const { run, fresh } = scratchRepositories("run-agent");

const BRANCH = "conductor/m-7f3a/team";
const ROOMY: AgentLimits = { turns: 40, tokens: 1_000_000, usd: 5, runningMs: 60_000 };
const allow = async (): Promise<GateDecision> => ({ allow: true });
const goodReport = { status: "done", summary: "Added the refunds adapter.", checks: ["pnpm test: passed"] };
const said = (text: string): MockStep => ({ do: "say", text });

let repoPath: string;
let lead: AgentWorktree;

/** Runs a scripted agent in the lead's worktree and returns how it ended with everything that was traced. */
async function go(steps: MockStep[], overrides: Partial<AgentTask> = {}) {
  const trace = memoryTrace();
  const outcome = await runAgent({
    slug: "lead", cwd: lead.path, branch: BRANCH, goal: "Move refunds to the new adapter.",
    driver: mockDriver({ script: () => steps }), gate: allow, limits: ROOMY, trace: trace.sink, ...overrides,
  });
  return { outcome, events: trace.events };
}
const kinds = (events: TraceEvent[]) => events.map((event) => (event.kind === "tool" ? `tool:${event.name}:${event.outcome}` : event.kind));
const of = <K extends TraceEvent["kind"]>(events: TraceEvent[], kind: K) => events.filter((event): event is Extract<TraceEvent, { kind: K }> => event.kind === kind);

beforeEach(async () => {
  const made = fresh();
  repoPath = made.repoPath;
  lead = await createLeadWorktree({ repoPath, home: made.home, projectSlug: "ledger-api", missionRef: "m-7f3a" }, "main");
});

describe("an agent that does its work and reports", () => {
  it("ends as done, with its work on its branch and every step traced", async () => {
    const { outcome, events } = await go([
      said("I will add the adapter."),
      { do: "write", file: "src/refunds.ts", content: "export const refund = () => 1;\n" },
      { do: "commit", message: "refunds: add the adapter" },
      { do: "report", input: goodReport },
    ]);

    expect(outcome).toMatchObject({ slug: "lead", state: "done", reason: "It reported done.", sessionId: "mock-1" });
    expect(outcome.report).toEqual({ status: "done", summary: "Added the refunds adapter.", checks: [{ command: "pnpm test", outcome: "passed", note: null }], gaps: [], followUps: [], questions: [] });
    expect(outcome.usage).toMatchObject({ turns: 4, inputTokens: 6000, outputTokens: 1600 });
    expect(outcome.usage.costUsd).toBeCloseTo(0.08, 10);
    expect(kinds(events)).toEqual([
      "session_started", "said", "usage", "tool:Write:ran", "usage", "tool:Bash:ran", "usage",
      "reported", "tool:mcp__conductor__report_result:ran", "usage", "ended",
    ]);
    expect(events.every((event) => event.agent === "lead" && typeof event.at === "number")).toBe(true);
    expect(events.at(-1)).toMatchObject({ kind: "ended", state: "done", reason: "It reported done." });
    expect(run(repoPath, "show", `${BRANCH}:src/refunds.ts`)).toBe("export const refund = () => 1;");
    // The operator's checkout is untouched.
    expect(run(repoPath, "status", "--porcelain")).toBe("");
    expect(run(repoPath, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
  });

  it("is told its goal and how to finish in its first message", async () => {
    let prompt = "";
    await go([{ do: "report", input: goodReport }], { driver: mockDriver({ script: (request) => ((prompt = request.prompt), [{ do: "report", input: goodReport }]) }) });
    expect(prompt.split("\n")[0]).toBe("Move refunds to the new adapter.");
    expect(prompt).toContain(`on the branch ${BRANCH}`);
    expect(prompt).toContain("call the tool report_result. It is the only way to finish");
  });

  it("can report blocked or failed with work left uncommitted", async () => {
    const blocked = await go([{ do: "write", file: "half.ts", content: "x\n" }, { do: "report", input: { status: "blocked", summary: "The schema I need is not merged yet." } }]);
    expect(blocked.outcome).toMatchObject({ state: "blocked", reason: "It reported blocked." });
    const failed = await go([{ do: "write", file: "other.ts", content: "x\n" }, { do: "report", input: { status: "failed", summary: "Two tests still fail.", checks: ["pnpm test: failed"] } }]);
    expect(failed.outcome).toMatchObject({ state: "failed", reason: "It reported failed.", report: { checks: [{ outcome: "failed" }] } });
  });

  it("gets no further tool call after its report", async () => {
    const { outcome, events } = await go([{ do: "report", input: goodReport }, { do: "write", file: "late.ts", content: "x\n" }, { do: "report", input: { status: "failed", summary: "Changed my mind." } }]);
    expect(outcome.state).toBe("done");
    expect(of(events, "tool").slice(1)).toMatchObject([
      { name: "Write", outcome: "denied", detail: "You have reported, so this session is over. Do not call more tools." },
      { name: "mcp__conductor__report_result", outcome: "denied" },
    ]);
    expect(fs.existsSync(path.join(lead.path, "late.ts"))).toBe(false);
    expect(of(events, "reported")).toHaveLength(1);
  });
});

describe("an action that is not allowed", () => {
  it("is refused with the reason, traced, and the agent carries on", async () => {
    const gate = async (call: ToolCall): Promise<GateDecision> =>
      call.name === "Bash" && String(call.input.command).includes("git push") ? { allow: false, reason: "Agents never push. Leave the branch for the operator." } : { allow: true };
    const { outcome, events } = await go([
      { do: "write", file: "src/refunds.ts", content: "x\n" },
      { do: "commit", message: "refunds" },
      { do: "call", tool: "Bash", input: { command: "git push origin HEAD" }, otherwise: [said("I cannot push, so I will leave the branch here.")] },
      { do: "report", input: goodReport },
    ], { gate });

    expect(outcome.state).toBe("done");
    expect(of(events, "tool")[2]).toMatchObject({ name: "Bash", input: { command: "git push origin HEAD" }, outcome: "denied", detail: "Agents never push. Leave the branch for the operator." });
    expect(of(events, "said")).toMatchObject([{ text: "I cannot push, so I will leave the branch here." }]);
  });

  it("is refused when the check that decides fails, instead of going through", async () => {
    const { outcome, events } = await go([
      { do: "write", file: "src/refunds.ts", content: "x\n", otherwise: [{ do: "report", input: { status: "blocked", summary: "Every write is refused." } }] },
    ], { gate: async () => { throw new Error("policy file unreadable"); } });

    expect(of(events, "tool")[0]).toMatchObject({ name: "Write", outcome: "denied", detail: "The call was refused because the check that decides on it failed (policy file unreadable)." });
    expect(fs.existsSync(path.join(lead.path, "src", "refunds.ts"))).toBe(false);
    // Conductor's own tool does not go through the project's gate, so the agent can still say what happened.
    expect(outcome.state).toBe("blocked");
  });
});

describe("a report that is not in order", () => {
  it("is refused while work is uncommitted, with the files, and accepted once they are committed", async () => {
    const { outcome, events } = await go([
      { do: "write", file: "refunds.ts", content: "x\n" },
      { do: "write", file: "notes.md", content: "y\n" },
      { do: "report", input: goodReport, otherwise: [{ do: "commit", message: "refunds" }, { do: "report", input: goodReport }] },
    ]);

    expect(of(events, "report_refused")).toMatchObject([{ problems: ["2 files are not committed: notes.md, refunds.ts. Commit what belongs to your work and remove the rest, then report again."] }]);
    expect(of(events, "tool")[2]).toMatchObject({
      name: "mcp__conductor__report_result", outcome: "failed",
      detail: "Report not accepted. Fix this and call report_result again:\n- 2 files are not committed: notes.md, refunds.ts. Commit what belongs to your work and remove the rest, then report again.",
    });
    expect(outcome.state).toBe("done");
    expect(run(repoPath, "ls-tree", "--name-only", BRANCH).split(/\r?\n/)).toEqual(["README.md", "notes.md", "refunds.ts"]);
  });

  it("lists every uncommitted file, also those in a folder git has never seen", async () => {
    const { events } = await go([
      { do: "write", file: "newpkg/a.ts", content: "x\n" }, { do: "write", file: "newpkg/deep/b.ts", content: "y\n" },
      { do: "report", input: goodReport, otherwise: [{ do: "report", input: { status: "blocked", summary: "Not sure these belong." } }] },
    ]);
    expect(of(events, "report_refused")[0].problems).toEqual(["2 files are not committed: newpkg/a.ts, newpkg/deep/b.ts. Commit what belongs to your work and remove the rest, then report again."]);
  });

  it("cannot make a failed check disappear by leaving it out of the next report", async () => {
    const failing = { status: "done", summary: "Added it.", checks: ["pnpm test: passed", { command: "pnpm lint", outcome: "failed" }] };
    const silent = { status: "done", summary: "Added it.", checks: ["pnpm test: passed"] };
    const honest = { status: "done", summary: "Added it, lint aside.", checks: ["pnpm test: passed"], gaps: [{ piece: "Lint errors in refunds.ts", why: "The rule conflicts with the generated client." }] };
    const { outcome, events } = await go([{ do: "report", input: failing, otherwise: [{ do: "report", input: silent, otherwise: [{ do: "report", input: honest }] }] }]);

    expect(of(events, "report_refused").map((event) => event.problems)).toEqual([
      [`You reported "done", but the check "pnpm lint" failed. Fix it and report it as passed, or report "failed", or describe what does not work under gaps and leave this check out.`],
      [`An earlier report of yours said the check "pnpm lint" failed. Show it as passed under checks, or describe what does not work under gaps.`],
    ]);
    expect(outcome).toMatchObject({ state: "done", report: { gaps: [{ piece: "Lint errors in refunds.ts" }] } });

    const fixed = await go([{ do: "report", input: failing, otherwise: [{ do: "report", input: { status: "done", summary: "Fixed lint.", checks: ["PNPM LINT: passed"] } }] }]);
    expect(fixed.outcome.state).toBe("done");
  });

  it("is refused when the agent has left its branch, and says how to get back", async () => {
    // The mock does not carry Bash out, so the gate plays git for these two calls.
    const gate = async (call: ToolCall): Promise<GateDecision> => {
      const command = String(call.input.command ?? "");
      if (command === "git switch -c side-quest") run(lead.path, "switch", "--quiet", "-c", "side-quest");
      if (command === `git switch ${BRANCH}`) run(lead.path, "switch", "--quiet", BRANCH);
      return { allow: true };
    };
    const { outcome, events } = await go([
      { do: "call", tool: "Bash", input: { command: "git switch -c side-quest" } },
      { do: "report", input: goodReport, otherwise: [{ do: "call", tool: "Bash", input: { command: `git switch ${BRANCH}` } }, { do: "report", input: goodReport }] },
    ], { gate });

    expect(of(events, "report_refused")).toMatchObject([{ problems: [`Your worktree is on the branch side-quest, and your work has to be on ${BRANCH}. Switch back (git switch ${BRANCH}) and bring your commits onto it, then report again.`] }]);
    expect(outcome.state).toBe("done");
  });

  it("is refused when it is malformed, listing what to fix, and the corrected one is accepted", async () => {
    const { outcome, events } = await go([
      { do: "report", input: { status: "finished", checks: ["ran the tests"] }, otherwise: [{ do: "report", input: { status: "Done", summary: "Added it.", checks: ["pnpm test: passed"] } }] },
    ]);
    expect(of(events, "report_refused")[0].problems).toHaveLength(3);
    expect(of(events, "tool")[0].detail).toMatch(/^Report not accepted\. Fix these and call report_result again:\n- status must be/);
    expect(outcome).toMatchObject({ state: "done", report: { status: "done", summary: "Added it." } });
  });
});

describe("an agent that stops without reporting", () => {
  it("is reminded, and its report then counts", async () => {
    const { outcome, events } = await go([said("All done, I think."), { do: "end_turn" }, { do: "report", input: goodReport }]);
    expect(outcome.state).toBe("done");
    expect(kinds(events)).toEqual(["session_started", "said", "usage", "reminded", "session_started", "reported", "tool:mcp__conductor__report_result:ran", "usage", "ended"]);
    expect(of(events, "session_started").map((event) => event.resumed)).toEqual([false, true]);
  });

  it("is told again what was wrong with its report, and the reason says so when it never fixes it", async () => {
    const prompts: string[] = [];
    const inner = mockDriver({ script: () => [{ do: "write", file: "a.ts", content: "x\n" }, { do: "report", input: goodReport }] });
    const listening: AgentDriver = { name: "listening", start: (request) => (prompts.push(request.prompt), inner.start(request)) };
    const { outcome } = await go([], { driver: listening });

    const problem = "1 file is not committed: a.ts. Commit what belongs to your work and remove the rest, then report again.";
    expect(prompts.slice(1)).toEqual(Array.from({ length: 2 }, () => `Your report was not accepted, so your work is not recorded as finished. Fix this and call report_result again:\n- ${problem}\nIf you cannot, call it with status "blocked" or "failed" and say why.`));
    expect(outcome).toMatchObject({ state: "failed", report: null, reason: `It stopped 3 times without a report that could be accepted. Its last one was refused: ${problem}` });
  });

  it("is given up on after two reminders, as failed and without a report", async () => {
    const { outcome, events } = await go([said("All done, I think.")]);
    expect(outcome).toMatchObject({ state: "failed", report: null, reason: "It stopped 3 times without calling report_result, so there is no report." });
    expect(of(events, "reminded").map((event) => event.attempt)).toEqual([1, 2]);
    expect(outcome.usage.turns).toBe(3);
  });
});

describe("an agent that reaches a cap", () => {
  const busy: MockStep[] = Array.from({ length: 12 }, (_, index) => said(`Still working (${index}).`));

  it("is ended at its turn cap, as stuck", async () => {
    const { outcome } = await go(busy, { limits: { ...ROOMY, turns: 3 } });
    expect(outcome).toMatchObject({ state: "stuck", report: null, reason: "It reached its turn cap (3 of 3 turns). It had not reported." });
    expect(outcome.usage.turns).toBe(3);
  });

  it("is ended at its token cap", async () => {
    const { outcome } = await go(busy, { limits: { ...ROOMY, tokens: 5000 } });
    expect(outcome).toMatchObject({ state: "stuck", reason: "It reached its token cap (5,700 of 5,000 tokens). It had not reported." });
  });

  it("is ended at its spend cap", async () => {
    const { outcome } = await go(busy, { limits: { ...ROOMY, usd: 0.05 } });
    expect(outcome).toMatchObject({ state: "stuck", reason: "It reached its spend cap ($0.06 of $0.05 at API prices). It had not reported." });
    expect(outcome.usage.turns).toBe(3);
  });

  it("is ended at its time cap, even while the engine is silent", async () => {
    const startedAt = Date.now();
    const { outcome } = await go([said("Starting a long build."), { do: "pause", ms: 30_000 }, said("Built.")], { limits: { ...ROOMY, runningMs: 300 } });
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(outcome).toMatchObject({ state: "stuck", reason: "It reached its time cap (300 ms of work). It had not reported." });
    expect(outcome.usage.runningMs).toBeGreaterThanOrEqual(250);
  });

  it("is ended at its time cap while the check that decides on a call is still deciding", async () => {
    const startedAt = Date.now();
    const slowGate = () => new Promise<GateDecision>((resolve) => setTimeout(() => resolve({ allow: true }), 30_000).unref());
    const { outcome, events } = await go([{ do: "write", file: "late.ts", content: "x\n" }, { do: "report", input: goodReport }], { gate: slowGate, limits: { ...ROOMY, runningMs: 300 } });
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(outcome).toMatchObject({ state: "stuck", reason: "It reached its time cap (300 ms of work). It had not reported." });
    expect(of(events, "tool")).toMatchObject([{ name: "Write", outcome: "denied", detail: "This agent has reached a cap and is being stopped." }]);
    expect(fs.existsSync(path.join(lead.path, "late.ts"))).toBe(false);
  });

  it("refuses limits that are not positive numbers, instead of running without a bound", async () => {
    for (const [name, value] of [["runningMs", Infinity], ["turns", 0], ["tokens", Number.NaN], ["usd", -1]] as const) {
      const { outcome, events } = await go([said("x")], { limits: { ...ROOMY, [name]: value } });
      expect(outcome, name).toMatchObject({ state: "failed", sessionId: null, reason: `The limits given to this agent are not valid (${name}: ${String(value)}). Each of turns, tokens, usd and runningMs must be a positive number.` });
      expect(kinds(events)).toEqual(["ended"]);
    }
    // A cap longer than a timer can hold is a long cap, not an instant one.
    expect((await go([{ do: "report", input: goodReport }], { limits: { ...ROOMY, runningMs: 2 ** 40 } })).outcome.state).toBe("done");
  });

  it("keeps what it committed before the cap", async () => {
    const { outcome } = await go([{ do: "write", file: "a.ts", content: "x\n" }, { do: "commit", message: "a" }, ...busy], { limits: { ...ROOMY, turns: 4 } });
    expect(outcome.state).toBe("stuck");
    expect(run(repoPath, "show", `${BRANCH}:a.ts`)).toBe("x");
  });

  it("is done, not stuck, when its report lands on the very response that reaches the cap", async () => {
    const { outcome } = await go([{ do: "write", file: "a.ts", content: "x\n" }, { do: "commit", message: "a" }, { do: "report", input: goodReport }], { limits: { ...ROOMY, turns: 3 } });
    expect(outcome).toMatchObject({ state: "done", usage: { turns: 3 } });
  });
});

describe("stopping an agent and resuming it", () => {
  const script: MockStep[] = [
    { do: "write", file: "a.ts", content: "x\n" }, { do: "commit", message: "a" }, { do: "pause", ms: 30_000 },
    { do: "write", file: "b.ts", content: "y\n" }, { do: "commit", message: "b" }, { do: "report", input: goodReport },
  ];

  /** Starts the script and stops the agent as soon as its first commit is traced. */
  async function stoppedAfterFirstCommit() {
    const driver = mockDriver({ script: () => script });
    const stop = new AbortController();
    const trace = memoryTrace();
    const sink = (event: TraceEvent) => {
      trace.sink(event);
      if (event.kind === "tool" && event.name === "Bash") setTimeout(() => stop.abort(), 50);
    };
    const first = await go(script, { driver, signal: stop.signal, trace: sink });
    return { driver, first: first.outcome, events: trace.events };
  }

  it("ends as stopped at once, with its session kept", async () => {
    const startedAt = Date.now();
    const { first, events } = await stoppedAfterFirstCommit();
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(first).toMatchObject({ state: "stopped", report: null, sessionId: "mock-1", reason: "Stopped before it reported. Its session can be resumed.", usage: { turns: 2 } });
    expect(events.at(-1)).toMatchObject({ kind: "ended", state: "stopped" });
    expect(fs.existsSync(path.join(lead.path, "b.ts"))).toBe(false);
  });

  it("stops while the check that decides on a call is still deciding, and the call does not happen", async () => {
    const stop = new AbortController();
    const startedAt = Date.now();
    const slowGate = () => {
      setTimeout(() => stop.abort(), 50);
      return new Promise<GateDecision>((resolve) => setTimeout(() => resolve({ allow: true }), 30_000).unref());
    };
    const { outcome, events } = await go([{ do: "write", file: "late.ts", content: "x\n" }, { do: "report", input: goodReport }], { gate: slowGate, signal: stop.signal });
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(outcome.state).toBe("stopped");
    expect(of(events, "tool")).toMatchObject([{ name: "Write", outcome: "denied", detail: "This agent has been stopped." }]);
    expect(fs.existsSync(path.join(lead.path, "late.ts"))).toBe(false);
  });

  it("does not count a report that arrives after the stop", async () => {
    const stop = new AbortController();
    const answers: string[] = [];
    // An engine that is slow to notice the interrupt and still delivers the agent's report.
    const deaf: AgentDriver = {
      name: "deaf",
      start: (request) => ({
        interrupt: () => undefined,
        events: (async function* () {
          yield { type: "session", sessionId: "s-1", credential: "none" } as const;
          stop.abort();
          answers.push((await request.tools.report_result(goodReport)).text);
          yield { type: "end", reason: "interrupted" } as const;
        })(),
      }),
    };
    const { outcome, events } = await go([], { driver: deaf, signal: stop.signal });
    expect(answers).toEqual(["This agent has been stopped."]);
    expect(outcome).toMatchObject({ state: "stopped", report: null });
    expect(of(events, "reported")).toEqual([]);
  });

  it("carries on in the same session, and counts what it had already used", async () => {
    const { driver, first } = await stoppedAfterFirstCommit();
    const { outcome, events } = await go(script, { driver, resume: { sessionId: first.sessionId!, usage: first.usage, message: "Carry on." } });
    expect(outcome).toMatchObject({ state: "done", sessionId: "mock-1", usage: { turns: 5 } });
    expect(of(events, "session_started")).toMatchObject([{ sessionId: "mock-1", resumed: true }]);
    expect(first.usage.runningMs).toBeGreaterThan(0);
    expect(outcome.usage.runningMs).toBeGreaterThan(first.usage.runningMs);
    expect(run(repoPath, "log", "--format=%s", BRANCH).split(/\r?\n/)).toEqual(["b", "a", "first commit"]);
  });

  it("does not get a fresh allowance on resume", async () => {
    const { driver, first } = await stoppedAfterFirstCommit();
    const { outcome } = await go(script, { driver, limits: { ...ROOMY, turns: 4 }, resume: { sessionId: first.sessionId!, usage: first.usage, message: "Carry on." } });
    expect(outcome).toMatchObject({ state: "stuck", reason: "It reached its turn cap (4 of 4 turns). It had not reported.", usage: { turns: 4 } });

    // With nothing left at all, the engine is not even started.
    const starts: string[] = [];
    const counting: AgentDriver = { name: "counting", start: (request) => (starts.push(request.prompt), driver.start(request)) };
    const spent = await go(script, { driver: counting, limits: { ...ROOMY, turns: 4 }, resume: { sessionId: first.sessionId!, usage: outcome.usage, message: "Carry on." } });
    expect(spent.outcome.state).toBe("stuck");
    expect(starts).toEqual([]);
  });

  it("does not start an agent that is already stopped", async () => {
    const stop = new AbortController();
    stop.abort();
    const { outcome, events } = await go(script, { signal: stop.signal });
    expect(outcome).toMatchObject({ state: "stopped", sessionId: null, reason: "Stopped before it could start." });
    expect(kinds(events)).toEqual(["ended"]);
  });
});

describe("a trace that cannot be written", () => {
  it("stops the agent, because nothing may run unrecorded", async () => {
    const trace = memoryTrace();
    const sink = (event: TraceEvent) => {
      if (event.kind === "tool" && trace.events.some((earlier) => earlier.kind === "tool")) throw new Error("disk full");
      trace.sink(event);
    };
    const { outcome } = await go([
      { do: "write", file: "a.ts", content: "x\n" }, { do: "write", file: "b.ts", content: "y\n" },
      { do: "write", file: "c.ts", content: "z\n" }, { do: "commit", message: "all" }, { do: "report", input: goodReport },
    ], { trace: sink });

    expect(outcome).toMatchObject({ state: "failed", report: null, reason: "Stopped because its trace could not be written (disk full). Nothing may run unrecorded." });
    // The call whose record was lost had already run; nothing after it did.
    expect(fs.existsSync(path.join(lead.path, "b.ts"))).toBe(true);
    expect(fs.existsSync(path.join(lead.path, "c.ts"))).toBe(false);
    expect(run(repoPath, "log", "--format=%s", BRANCH)).toBe("first commit");
  });
});

describe("an engine that fails", () => {
  it("ends the agent as failed with the engine's message, keeping its commits", async () => {
    const { outcome } = await go([{ do: "write", file: "a.ts", content: "x\n" }, { do: "commit", message: "a" }, { do: "crash", message: "connection reset by peer" }]);
    expect(outcome).toMatchObject({ state: "failed", report: null, reason: "The engine failed before the agent reported: connection reset by peer" });
    expect(run(repoPath, "show", `${BRANCH}:a.ts`)).toBe("x");
  });

  it("ends the agent as failed when the engine throws or stops without a word", async () => {
    const throwing: AgentDriver = { name: "throwing", start: () => ({ interrupt: () => undefined, events: (async function* () { yield { type: "session", sessionId: "s-1", credential: "none" } as const; throw new Error("stream closed"); })() }) };
    expect((await go([], { driver: throwing })).outcome).toMatchObject({ state: "failed", sessionId: "s-1", reason: "The engine failed before the agent reported: stream closed" });
    const silent: AgentDriver = { name: "silent", start: () => ({ interrupt: () => undefined, events: (async function* () { yield { type: "session", sessionId: "s-2", credential: "none" } as const; })() }) };
    expect((await go([], { driver: silent })).outcome).toMatchObject({ state: "failed", reason: "The engine stopped without saying why, before the agent reported." });
  });

  it("ends the agent as failed when the engine cannot be started at all", async () => {
    const absent: AgentDriver = { name: "absent", start: () => { throw new Error("the engine's program was not found"); } };
    const { outcome, events } = await go([], { driver: absent });
    expect(outcome).toMatchObject({ state: "failed", sessionId: null, reason: "The engine could not be started: the engine's program was not found" });
    expect(kinds(events)).toEqual(["ended"]);
  });

  it("is not taken down by an engine whose interrupt fails", async () => {
    const stubborn: AgentDriver = {
      name: "stubborn",
      start: () => {
        let wake: () => void = () => undefined;
        const interrupted = new Promise<void>((resolve) => { wake = resolve; });
        return {
          interrupt: () => { wake(); return Promise.reject(new Error("interrupt is not supported")); },
          events: (async function* () {
            yield { type: "session", sessionId: "s-1", credential: "none" } as const;
            await interrupted;
            yield { type: "end", reason: "interrupted" } as const;
          })(),
        };
      },
    };
    const { outcome } = await go([], { driver: stubborn, limits: { ...ROOMY, runningMs: 200 } });
    expect(outcome).toMatchObject({ state: "stuck", reason: "It reached its time cap (200 ms of work). It had not reported." });
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  it("refuses the call when the check that decides gives no usable answer", async () => {
    const { events } = await go([{ do: "write", file: "a.ts", content: "x\n" }, { do: "report", input: { status: "blocked", summary: "Writes are refused." } }], { gate: (async () => undefined) as unknown as AgentTask["gate"] });
    expect(of(events, "tool")[0]).toMatchObject({ outcome: "denied", detail: "The call was refused: the check that decides on it gave no answer." });
    expect(fs.existsSync(path.join(lead.path, "a.ts"))).toBe(false);
  });

  it("keeps the report of an agent whose engine fails after it reported", async () => {
    const { outcome } = await go([{ do: "report", input: goodReport }, { do: "crash", message: "connection reset by peer" }]);
    expect(outcome).toMatchObject({ state: "done", report: { status: "done" } });
  });

  it("fails plainly when asked to resume a session the engine does not have", async () => {
    const { outcome } = await go([], { resume: { sessionId: "mock-9", usage: { turns: 1, inputTokens: 10, outputTokens: 10, costUsd: 0.01, runningMs: 5 }, message: "Carry on." } });
    expect(outcome.state).toBe("failed");
    expect(outcome.reason).toContain("There is no session mock-9 to resume");
  });
});

describe("the trace of tool calls", () => {
  it("names the rule that decided each call", async () => {
    const gate = async (call: ToolCall): Promise<GateDecision> => {
      if (call.name === "Read") return { allow: true, rule: "file.read" };
      if (call.name === "Bash") return { allow: false, reason: "Agents never push.", rule: "git.remote" };
      return { allow: true };
    };
    const { outcome, events } = await go([
      { do: "call", tool: "Read", input: { file_path: "README.md" } },
      { do: "call", tool: "Bash", input: { command: "git push" } },
      { do: "call", tool: "Glob", input: { pattern: "*.md" } },
      { do: "report", input: goodReport },
      { do: "call", tool: "Read", input: { file_path: "README.md" } },
    ], { gate });

    expect(outcome.state).toBe("done");
    expect(events.flatMap((entry) => (entry.kind === "tool" ? [[entry.name, entry.outcome, entry.rule]] : []))).toEqual([
      ["Read", "ran", "file.read"],
      ["Bash", "denied", "git.remote"],
      // A gate that names no rule leaves none in the trace.
      ["Glob", "ran", undefined],
      ["mcp__conductor__report_result", "ran", "conductor.tool"],
      ["Read", "denied", "run.reported"],
    ]);
  });
});
