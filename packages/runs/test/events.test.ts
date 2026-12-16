import { describe, expect, it } from "vitest";
import { viewOf, type EventBody, type RunEvent } from "../src/events.js";

const started: EventBody = {
  type: "run.started",
  workflow: "daily",
  name: "Daily",
  trigger: "hand",
  choice: null,
  due: null,
  source: null,
  steps: [
    { id: "write", title: "Write", role: null, by: "agent", model: null, needs: [], under: null, once: false },
    { id: "draw", title: "Draw", role: null, by: "code", model: null, needs: ["write"], under: null, once: false },
  ],
};

function view(...events: [string | null, EventBody][]) {
  const all: RunEvent[] = ([[null, started], ...events] as [string | null, EventBody][]).map(
    ([step, body], index) => ({ ...body, seq: index + 1, run: "r1", step, at: `2026-12-16T10:00:0${index}Z` }) as RunEvent,
  );
  const result = viewOf(all);
  if (!result) throw new Error("no view");
  return result;
}

const begin: EventBody = { type: "step.started", attempt: 1 };
const fine: EventBody = { type: "step.ended", result: "ok", reason: null };
const ask: EventBody = { type: "ask", key: "colour", question: "Red or blue?", options: ["Red", "Blue"] };

describe("a run's view", () => {
  it("follows the steps", () => {
    const run = view(["write", begin], ["write", { type: "activity", text: "Line 2 of 4", done: 2, total: 4 }]);
    expect(run.state).toBe("working");
    expect(run.steps[0]).toMatchObject({ state: "working", now: "Line 2 of 4", done: 2, total: 4 });
    expect(run.steps[1]).toMatchObject({ state: "todo" });
  });

  it("remembers what kind of thing a step did, and not more than fits on a ring", () => {
    const read: EventBody = { type: "activity", text: "Reads", done: null, total: null, act: "r" };
    const plain: EventBody = { type: "activity", text: "Works", done: null, total: null };
    expect(view(["write", begin], ["write", read], ["write", plain]).steps[0]?.acts).toBe("rt");
    expect(view(["write", begin], ["write", { type: "helper.started", who: "h1", title: "Reader", task: "Read" }], ["write", { ...read, who: "h1" }]).steps[0]).toMatchObject({ acts: "a", helpers: [{ act: "r" }] });
    expect(view(["write", begin], ...Array.from({ length: 60 }, (): [string, EventBody] => ["write", read])).steps[0]?.acts).toHaveLength(48);
  });

  it("asks, and goes on after the answer", () => {
    expect(view(["write", begin], ["write", ask])).toMatchObject({ state: "asking", steps: [{ ask: { key: "colour" } }, { ask: null }] });
    const answered = view(["write", begin], ["write", ask], ["write", { type: "answer", key: "colour", choice: "Blue" }]);
    expect(answered).toMatchObject({ state: "working", steps: [{ ask: null }, {}], answers: { colour: "Blue" } });
  });

  it("says pausing until the pause is real", () => {
    const pause: EventBody = { type: "control", action: "pause", note: null };
    expect(view(["write", begin], [null, pause]).state).toBe("pausing");
    expect(view(["write", begin], [null, pause], [null, { type: "run.paused" }]).state).toBe("paused");
    expect(view(["write", begin], [null, pause], [null, { type: "run.paused" }], [null, { type: "control", action: "resume", note: null }]).state).toBe("working");
  });

  it("clears the work that was built on a step that is done again", () => {
    const file: EventBody = { type: "file", name: "a.svg", title: "Picture", kind: "picture" };
    const run = view(["write", begin], ["write", fine], ["draw", begin], ["draw", file], ["draw", fine], ["write", { type: "control", action: "redo", note: null }]);
    expect(run.steps.map((step) => [step.state, step.attempt, step.files.length])).toEqual([
      ["todo", 1, 0],
      ["todo", 1, 0],
    ]);
  });

  it("goes back to an earlier step with the words of the one who sent it back", () => {
    const output: EventBody = { type: "output", title: "Text", data: ["a"] };
    const run = view(["write", begin], ["write", output], ["write", fine], ["draw", begin], ["draw", { type: "back", to: "write", note: "Shorter" }]);
    expect(run.steps.map((step) => step.state)).toEqual(["todo", "todo"]);
    expect(run.steps[0]).toMatchObject({ notes: ["Shorter"], output: null, worked: true });
    expect(run).toMatchObject({ handoffs: 2, rounds: { "draw>write": 1 }, backs: [{ from: "draw", to: "write", note: "Shorter" }] });
  });

  it("keeps what it was told until it ends well", () => {
    const told: EventBody = { type: "message", text: "Make it blue" };
    const failed: EventBody = { type: "step.ended", result: "failed", reason: "No" };
    expect(view(["write", begin], ["write", told], ["write", failed]).steps[0]?.notes).toEqual(["Make it blue"]);
    expect(view(["write", begin], ["write", told], ["write", { type: "control", action: "redo", note: "And big" }]).steps[0]?.notes).toEqual(["Make it blue", "And big"]);
    expect(view(["write", begin], ["write", told], ["write", fine]).steps[0]?.notes).toEqual([]);
  });

  it("is only stuck when nothing else can go on", () => {
    const stuck: EventBody = { type: "step.stuck", reason: "No pen" };
    expect(view(["write", begin], ["draw", begin], ["write", stuck]).state).toBe("working");
    expect(view(["write", begin], ["draw", begin], ["write", stuck], ["draw", ask]).state).toBe("asking");
    expect(view(["write", begin], ["draw", begin], ["write", stuck], ["draw", fine]).state).toBe("stuck");
  });

  it("keeps the reason when it is stuck", () => {
    const run = view(["write", begin], ["write", { type: "step.ended", result: "failed", reason: "Too long" }], ["write", { type: "step.stuck", reason: "Too long" }]);
    expect(run).toMatchObject({ state: "stuck", endedAt: null, steps: [{ state: "stuck", reason: "Too long" }, { state: "todo" }] });
  });
});
