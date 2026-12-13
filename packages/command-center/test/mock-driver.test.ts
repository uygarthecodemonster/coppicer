import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { AgentRun, AgentStart, DriverEvent } from "../src/driver.js";
import { mockDriver, type MockStep } from "../src/mock-driver.js";
import { scratchRepositories } from "./scratch.js";

const { scratch, run, fresh } = scratchRepositories("mock-driver");

let cwd: string;
const collect = async (started: AgentRun): Promise<DriverEvent[]> => {
  const events: DriverEvent[] = [];
  for await (const event of started.events) events.push(event);
  return events;
};
const request = (overrides: Partial<AgentStart> = {}): AgentStart => ({
  cwd, prompt: "Add the adapter.", limits: { turns: 50, usd: 5 }, gate: async () => ({ allow: true }), tools: {}, ...overrides,
});
const scripted = (steps: MockStep[]) => mockDriver({ script: () => steps });

beforeEach(() => {
  cwd = fresh().repoPath;
});

describe("the scripted engine", () => {
  it("puts each action to the gate as the tool call a real agent would make, then really does it", async () => {
    const asked: string[] = [];
    const events = await collect(scripted([
      { do: "say", text: "Adding the adapter." },
      { do: "write", file: "src/adapter.ts", content: "export {};\n" },
      { do: "commit", message: "adapter: start" },
    ]).start(request({ gate: async (call) => (asked.push(`${call.name} ${JSON.stringify(call.input)}`), { allow: true }) })));

    expect(asked).toEqual([
      `Write ${JSON.stringify({ file_path: path.join(cwd, "src", "adapter.ts"), content: "export {};\n" })}`,
      `Bash ${JSON.stringify({ command: `git add --all && git commit -m "adapter: start"` })}`,
    ]);
    expect(events.map((event) => event.type)).toEqual(["session", "text", "turn", "tool", "turn", "tool", "turn", "end"]);
    expect(events[0]).toEqual({ type: "session", sessionId: "mock-1", credential: "none" });
    expect(events[3]).toMatchObject({ outcome: "ran", detail: "Wrote src/adapter.ts" });
    expect(events[5]).toMatchObject({ outcome: "ran", detail: `Committed ${run(cwd, "rev-parse", "--short", "HEAD")}` });
    expect(events[7]).toEqual({ type: "end", reason: "turn_ended" });
    expect(run(cwd, "log", "-1", "--format=%an: %s")).toBe("Mock agent: adapter: start");
    expect(run(cwd, "show", "HEAD:src/adapter.ts")).toBe("export {};");
  });

  it("does nothing the gate refuses, and takes the other path the script gives", async () => {
    const events = await collect(scripted([
      { do: "write", file: "secrets.txt", content: "x\n", otherwise: [{ do: "say", text: "I will not write that file." }] },
      { do: "call", tool: "Bash", input: { command: "git push origin HEAD" }, otherwise: [{ do: "say", text: "I will not push." }] },
    ]).start(request({ gate: async (call) => ({ allow: false, reason: `${call.name} is not allowed here.` }) })));

    expect(events.filter((event) => event.type === "tool")).toMatchObject([{ outcome: "denied", detail: "Write is not allowed here." }, { outcome: "denied", detail: "Bash is not allowed here." }]);
    expect(events.filter((event) => event.type === "text")).toEqual([{ type: "text", text: "I will not write that file." }, { type: "text", text: "I will not push." }]);
    expect(fs.existsSync(path.join(cwd, "secrets.txt"))).toBe(false);
  });

  it("never writes outside its folder, whatever the gate says", async () => {
    const outside = path.join(scratch, "outside.txt");
    const events = await collect(scripted([{ do: "write", file: "../outside.txt", content: "x\n" }, { do: "write", file: outside, content: "x\n" }]).start(request()));
    expect(events.filter((event) => event.type === "tool")).toMatchObject([
      { outcome: "failed", detail: `The mock engine writes only inside its own folder, and ${outside} is outside it.` },
      { outcome: "failed", detail: `The mock engine writes only inside its own folder, and ${outside} is outside it.` },
    ]);
    expect(fs.existsSync(outside)).toBe(false);
  });

  it("does not follow a link inside its folder that leads out of it", async () => {
    const elsewhere = path.join(scratch, `elsewhere-${path.basename(cwd)}`);
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(cwd, "vendor"), "junction");
    const events = await collect(scripted([{ do: "write", file: "vendor/escaped.txt", content: "x\n" }]).start(request()));
    expect(events[1]).toMatchObject({ type: "tool", outcome: "failed", detail: `The mock engine writes only inside its own folder, and ${path.join(cwd, "vendor", "escaped.txt")} is outside it.` });
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it("reports a write the file system refuses as a failed tool call, not as a broken engine", async () => {
    fs.mkdirSync(path.join(cwd, "src"));
    const events = await collect(scripted([
      { do: "write", file: "src", content: "x\n", otherwise: [{ do: "say", text: "That is a folder." }] },
      { do: "write", file: "README.md/inside.txt", content: "x\n" },
      { do: "write", file: ".", content: "x\n" },
    ]).start(request()));
    const tools = events.filter((event) => event.type === "tool");
    expect(tools).toMatchObject([{ outcome: "failed" }, { outcome: "failed" }, { outcome: "failed" }]);
    expect((tools[0] as { detail: string }).detail).toMatch(/^Could not write src: /);
    expect(events.filter((event) => event.type === "text")).toEqual([{ type: "text", text: "That is a folder." }]);
    expect(events.at(-1)).toEqual({ type: "end", reason: "turn_ended" });
  });

  it("commits in a repository that signs every commit, without the operator's key", async () => {
    run(cwd, "config", "commit.gpgsign", "true");
    run(cwd, "config", "gpg.program", "no-such-signing-program");
    const events = await collect(scripted([{ do: "write", file: "a.ts", content: "x\n" }, { do: "commit", message: "a" }]).start(request()));
    expect(events.filter((event) => event.type === "tool")).toMatchObject([{ outcome: "ran" }, { outcome: "ran" }]);
    expect(run(cwd, "log", "-1", "--format=%s")).toBe("a");
  });

  it("reports a commit with nothing in it as failed", async () => {
    const events = await collect(scripted([{ do: "commit", message: "nothing" }]).start(request()));
    expect(events[1]).toMatchObject({ type: "tool", outcome: "failed" });
    expect(run(cwd, "log", "--format=%s")).toBe("first commit");
  });

  it("calls Conductor's own tool with the report, and follows the script when it is not accepted", async () => {
    const received: unknown[] = [];
    const events = await collect(scripted([
      { do: "report", input: { status: "partial" }, otherwise: [{ do: "report", input: { status: "done", summary: "x" } }] },
    ]).start(request({ tools: { report_result: async (input) => (received.push(input), received.length === 1 ? { ok: false, text: "Not accepted." } : { ok: true, text: "Recorded." }) } })));

    expect(received).toEqual([{ status: "partial" }, { status: "done", summary: "x" }]);
    expect(events.filter((event) => event.type === "tool")).toMatchObject([
      { call: { name: "mcp__conductor__report_result" }, outcome: "failed", detail: "Not accepted." },
      { call: { name: "mcp__conductor__report_result" }, outcome: "ran", detail: "Recorded." },
    ]);
    const without = await collect(scripted([{ do: "report", input: { status: "done", summary: "x" } }]).start(request()));
    expect(without[1]).toMatchObject({ outcome: "failed", detail: "This session was not given the tool report_result." });
  });

  it("counts one turn for each response, with the usage the step or the engine was given", async () => {
    const events = await collect(mockDriver({ script: () => [{ do: "say", text: "a" }, { do: "say", text: "b", usage: { outputTokens: 9000, costUsd: 0.5 } }], perTurn: { inputTokens: 100, outputTokens: 10, costUsd: 0.01 } }).start(request()));
    expect(events.filter((event) => event.type === "turn")).toEqual([
      { type: "turn", inputTokens: 100, outputTokens: 10, costUsd: 0.01 },
      { type: "turn", inputTokens: 100, outputTokens: 9000, costUsd: 0.5 },
    ]);
  });

  it("stops at the limits it was started with", async () => {
    const many: MockStep[] = Array.from({ length: 10 }, (_, index) => ({ do: "say", text: `step ${index}` }));
    const byTurns = await collect(scripted(many).start(request({ limits: { turns: 2, usd: 5 } })));
    expect(byTurns.filter((event) => event.type === "turn")).toHaveLength(2);
    expect(byTurns.at(-1)).toEqual({ type: "end", reason: "turn_limit" });
    const bySpend = await collect(scripted(many).start(request({ limits: { turns: 50, usd: 0.05 } })));
    expect(bySpend.filter((event) => event.type === "turn")).toHaveLength(3);
    expect(bySpend.at(-1)).toEqual({ type: "end", reason: "spend_limit" });
  });

  it("ends the turn when interrupted, and carries on from there when the session is resumed", async () => {
    const driver = scripted([{ do: "say", text: "before" }, { do: "pause", ms: 30_000 }, { do: "say", text: "after" }, { do: "end_turn" }, { do: "say", text: "next turn" }]);
    const first = driver.start(request());
    const seen: DriverEvent[] = [];
    const startedAt = Date.now();
    for await (const event of first.events) {
      seen.push(event);
      if (event.type === "turn") first.interrupt();
    }
    expect(Date.now() - startedAt).toBeLessThan(5_000);
    expect(seen.at(-1)).toEqual({ type: "end", reason: "interrupted" });
    first.interrupt();

    const second = await collect(driver.start(request({ resumeSessionId: "mock-1", prompt: "Carry on." })));
    expect(second).toMatchObject([{ type: "session", sessionId: "mock-1" }, { type: "text", text: "after" }, { type: "turn" }, { type: "end", reason: "turn_ended" }]);
    const third = await collect(driver.start(request({ resumeSessionId: "mock-1", prompt: "And now?" })));
    expect(third.filter((event) => event.type === "text")).toEqual([{ type: "text", text: "next turn" }]);
    // With the script used up, a resumed agent still answers, as a model would.
    const fourth = await collect(driver.start(request({ resumeSessionId: "mock-1", prompt: "Anything else?" })));
    expect(fourth).toMatchObject([{ type: "session" }, { type: "text", text: "I have nothing more to do." }, { type: "turn" }, { type: "end", reason: "turn_ended" }]);
  });

  it("fails plainly on a session it does not know, and when the script says the engine fails", async () => {
    expect(await collect(mockDriver().start(request({ resumeSessionId: "mock-9" })))).toEqual([
      { type: "end", reason: "error", error: "There is no session mock-9 to resume. Mock sessions are kept in memory and are gone after a restart." },
    ]);
    expect((await collect(scripted([{ do: "say", text: "a" }, { do: "crash", message: "connection reset" }]).start(request()))).at(-1)).toEqual({ type: "end", reason: "error", error: "connection reset" });
  });
});
