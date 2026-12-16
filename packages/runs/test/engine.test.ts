import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bench } from "./scratch.js";

vi.setConfig({ testTimeout: 30_000 });

let bench: Bench;
beforeEach(() => {
  bench = new Bench();
});
afterEach(() => bench.clean());

const begin = (id = "daily") => bench.engine.start(id, { trigger: "hand" });
const says = (run: string, step: string) =>
  bench.store.stepEvents(run, step, 100).flatMap((event) => (event.type === "said" || event.type === "reply" ? [event.text] : []));

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("a run", () => {
  it("does the steps in order and hands the files on", async () => {
    bench.workflow("daily", [
      { id: "make", code: `writeFileSync(join(start.folder, "a.txt"), "hello"); say({ type: "file", name: "a.txt", title: "The text" });` },
      { id: "read", code: `console.log(JSON.stringify(start.earlier));` },
    ]);
    const run = begin();
    const view = await bench.state(run, "done");
    expect(view.steps[0]?.files).toEqual([{ name: "a.txt", title: "The text", kind: "text", attempt: 1 }]);
    const earlier = JSON.parse(says(run, "read")[0] ?? "{}") as Record<string, string[]>;
    expect(readFileSync(earlier.make?.[0] ?? "", "utf8")).toBe("hello");
  });

  it("gives a step its rules, as they are now", async () => {
    bench.workflow("daily", [{ id: "write", code: `console.log(start.rules.join("|"));` }]);
    bench.store.addChange({ workflow: null, step: null, field: "rule", value: "Be short." });
    const gone = bench.store.addChange({ workflow: "daily", step: "write", field: "rule", value: "Be long." });
    bench.store.undoChange(gone);
    const run = begin();
    await bench.state(run, "done");
    expect(says(run, "write")).toEqual(["Be short."]);
  });

  it("keeps the keys of the operator's shell away from a step", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    bench.workflow("daily", [{ id: "look", code: `console.log(String(process.env.ANTHROPIC_API_KEY), Boolean(process.env.PATH ?? process.env.Path));` }]);
    const run = begin();
    await bench.state(run, "done");
    vi.unstubAllEnvs();
    expect(says(run, "look")).toEqual(["undefined true"]);
  });

  it("refuses a file outside the step's folder", async () => {
    bench.workflow("daily", [{ id: "make", code: `say({ type: "file", name: "../../../runs.db", title: "Mine now" }); say({ type: "file", name: "missing.txt" });` }]);
    const run = begin();
    const view = await bench.state(run, "done");
    expect(view.steps[0]?.files).toEqual([]);
    expect(says(run, "make")).toHaveLength(2);
  });

  it("works once at a time for each workflow", async () => {
    bench.workflow("daily", [{ id: "wait", code: "await forever();" }]);
    begin();
    expect(() => begin()).toThrow("already working");
  });
});

describe("trouble", () => {
  it("tries again by itself, and says what went wrong before", async () => {
    bench.workflow("daily", [{ id: "write", code: `if (start.attempt === 1) { say({ type: "problem", text: "The pen broke." }); process.exit(1); } console.log(start.notes.join("|"));` }]);
    const run = begin();
    const view = await bench.state(run, "done");
    expect(view.steps[0]?.attempt).toBe(2);
    expect(says(run, "write")).toEqual(["The last try failed: The pen broke."]);
  });

  it("comes to the operator after the last try, and goes on after a word from them", async () => {
    bench.workflow("daily", [
      { id: "write", code: `say({ type: "check", name: "Short", result: start.notes.includes("Shorter!") ? "pass" : "fail", evidence: "Too long." });` },
      { id: "post", code: "" },
    ]);
    const run = begin();
    expect(await bench.state(run, "stuck")).toMatchObject({ reason: "Too long.", endedAt: null });
    bench.engine.redo(run, "write", "Shorter!");
    const view = await bench.state(run, "done");
    expect(view.steps.map((step) => [step.state, step.attempt])).toEqual([["ok", 3], ["ok", 1]]);
  });

  it("can skip the step it is stuck on", async () => {
    bench.workflow("daily", [{ id: "write", code: "process.exit(1);", tries: 1 }, { id: "post", code: "" }]);
    const run = begin();
    expect((await bench.state(run, "stuck")).reason).toBe("The program stopped unexpectedly.");
    bench.engine.skip(run);
    expect((await bench.state(run, "done")).steps.map((step) => step.state)).toEqual(["skipped", "ok"]);
  });

  it("ends a program that goes silent, with everything it started", async () => {
    const child = `const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); console.log(child.pid);`;
    bench.workflow("daily", [{ id: "write", code: `${child} await forever();`, tries: 1, quietSeconds: 1 }]);
    const run = begin();
    expect((await bench.state(run, "stuck")).reason).toBe("No sign of life for 1 second.");
    const pid = Number(says(run, "write")[0]);
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 5000 });
  });

  it("says so when a program doesn't exist", async () => {
    bench.workflow("daily", [{ id: "write", code: "", program: ["no-such-program-here"], tries: 1 }]);
    expect((await bench.state(begin(), "stuck")).reason).toBe('The program "no-such-program-here" could not start.');
  });

  it("lets a new run take the place of a stuck one", async () => {
    bench.workflow("daily", [{ id: "write", code: "process.exit(1);", tries: 1 }]);
    const first = begin();
    await bench.state(first, "stuck");
    const second = begin();
    expect(bench.store.run(first)).toMatchObject({ state: "failed", reason: "The program stopped unexpectedly." });
    await bench.state(second, "stuck");
  });
});

describe("the operator", () => {
  it("answers a question", async () => {
    bench.workflow("daily", [{ id: "write", code: `say({ type: "ask", key: "colour", question: "Which?", options: ["Red", "Blue"] }); console.log((await hear()).choice);` }]);
    const run = begin();
    await bench.state(run, "asking");
    expect(() => bench.engine.answer(run, "colour", "Green", null)).toThrow("isn't one of the answers");
    bench.engine.answer(run, "colour", "Blue", null);
    await bench.state(run, "done");
    expect(says(run, "write")).toEqual(["Blue"]);
    expect(() => bench.engine.answer(run, "colour", "Blue", null)).toThrow("no longer open");
  });

  it("sends a message that the agent can reply to", async () => {
    bench.workflow("daily", [{ id: "write", code: `say({ type: "activity", text: "Ready" }); const { text } = await hear(); say({ type: "reply", text: "You said " + text });` }]);
    const run = begin();
    await bench.until(run, (view) => view.steps[0]?.now === "Ready", "the first activity");
    bench.engine.message(run, " more blue ");
    await bench.state(run, "done");
    expect(says(run, "write")).toEqual(["You said more blue"]);
  });

  it("pauses in the middle of a step when the program can, without it counting as silent", async () => {
    bench.workflow("daily", [{ id: "write", code: `say({ type: "activity", text: "Ready" }); await hear(); say({ type: "paused" }); await hear();`, quietSeconds: 1 }]);
    const run = begin();
    await bench.until(run, (view) => view.steps[0]?.now === "Ready", "the first activity");
    bench.engine.pause(run);
    await bench.state(run, "paused");
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(bench.store.run(run)?.state).toBe("paused");
    bench.engine.resume(run);
    expect((await bench.state(run, "done")).steps[0]?.attempt).toBe(1);
  });

  it("pauses before the next step when the program can't", async () => {
    bench.workflow("daily", [
      { id: "write", code: `say({ type: "activity", text: "Ready" }); await new Promise((resolve) => setTimeout(resolve, 500));` },
      { id: "post", code: "" },
    ]);
    const run = begin();
    await bench.until(run, (view) => view.steps[0]?.now === "Ready", "the first activity");
    bench.engine.pause(run);
    expect(bench.store.run(run)?.state).toBe("pausing");
    expect((await bench.state(run, "paused")).steps.map((step) => step.state)).toEqual(["ok", "todo"]);
    bench.engine.resume(run);
    await bench.state(run, "done");
  });

  it("stops a run, also while it is paused", async () => {
    bench.workflow("daily", [{ id: "write", code: "await forever();" }]);
    const run = begin();
    await bench.until(run, (view) => view.current === "write", "the first step");
    bench.engine.stop(run);
    expect((await bench.state(run, "stopped")).steps[0]).toMatchObject({ state: "failed", reason: "You stopped it." });

    bench.workflow("other", [{ id: "write", code: `await new Promise((resolve) => setTimeout(resolve, 300));` }, { id: "post", code: "" }]);
    const paused = begin("other");
    bench.engine.pause(paused);
    await bench.state(paused, "paused");
    bench.engine.stop(paused);
    expect((await bench.state(paused, "stopped")).steps[1]?.state).toBe("todo");
  });

  it("sends a working run back to an earlier step", async () => {
    bench.workflow("daily", [
      { id: "write", code: `console.log(start.notes.join("|"));` },
      { id: "draw", code: `if (start.attempt === 1) await forever();` },
    ]);
    const run = begin();
    await bench.until(run, (view) => view.current === "draw", "the second step");
    bench.engine.redo(run, "write", "Use a king");
    const view = await bench.state(run, "done");
    expect(view.steps.map((step) => step.attempt)).toEqual([2, 2]);
    expect(says(run, "write")).toEqual(["Use a king"]);
  });

  it("never posts twice because an earlier step was done again", async () => {
    bench.workflow("daily", [{ id: "draw", code: "" }, { id: "post", code: "", once: true }]);
    const run = begin();
    await bench.state(run, "done");
    bench.engine.redo(run, "draw", "More blue");
    expect((await bench.state(run, "done")).steps.map((step) => [step.state, step.attempt])).toEqual([["ok", 2], ["skipped", 1]]);
    bench.engine.redo(run, "post", null);
    expect((await bench.state(run, "done")).steps.map((step) => [step.state, step.attempt])).toEqual([["ok", 2], ["ok", 2]]);
  });

  it("does a step of a finished run again", async () => {
    bench.workflow("daily", [{ id: "write", code: "" }, { id: "draw", code: "" }]);
    const run = begin();
    await bench.state(run, "done");
    bench.engine.redo(run, "draw", null);
    expect(bench.store.run(run)?.endedAt).toBeNull();
    expect((await bench.state(run, "done")).steps.map((step) => step.attempt)).toEqual([1, 2]);
  });
});

describe("after Coppicer was closed", () => {
  const waiting = `if (start.attempt === 1) { say({ type: "activity", text: "Busy" }); await forever(); }`;
  const busy = (run: string, step: number) => bench.until(run, (view) => view.steps[step]?.now === "Busy", "the busy step");

  it("goes on with the step it was doing", async () => {
    bench.workflow("daily", [{ id: "write", code: "" }, { id: "draw", code: waiting }]);
    const run = begin();
    await busy(run, 1);
    bench.restart();
    bench.engine.resumeUnfinished();
    expect((await bench.state(run, "done")).steps.map((step) => step.attempt)).toEqual([1, 2]);
  });

  it("never repeats a step that may only happen once", async () => {
    bench.workflow("daily", [{ id: "post", code: waiting, once: true }]);
    const run = begin();
    await busy(run, 0);
    bench.restart();
    bench.engine.resumeUnfinished();
    const view = await bench.state(run, "stuck");
    expect(view.reason).toContain("nobody knows if it finished");
    expect(view.steps[0]?.attempt).toBe(1);
  });

  it("keeps an answer and stays paused", async () => {
    bench.workflow("daily", [
      { id: "ask", code: `say({ type: "ask", key: "colour", question: "Which?", options: ["Red"] }); console.log((await hear()).choice); if (start.attempt === 1) { say({ type: "activity", text: "Busy" }); await forever(); }` },
    ]);
    const run = begin();
    await bench.state(run, "asking");
    bench.engine.answer(run, "colour", "Red", null);
    await busy(run, 0);
    bench.engine.pause(run);
    bench.restart();
    bench.engine.resumeUnfinished();
    await bench.state(run, "paused");
    bench.engine.resume(run);
    await bench.state(run, "done");
    expect(says(run, "ask")).toEqual(["Red", "Red"]);
  });

  it("leaves no program behind", async () => {
    bench.workflow("daily", [{ id: "write", code: `console.log(process.pid); await forever();` }]);
    const run = begin();
    await vi.waitFor(() => expect(says(run, "write")).toHaveLength(1), { timeout: 5000 });
    const pid = Number(says(run, "write")[0]);
    bench.engine.close();
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 5000 });
    expect(existsSync(join(bench.dir, "runs", run))).toBe(true);
  });
});
