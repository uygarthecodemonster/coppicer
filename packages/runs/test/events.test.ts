import { describe, expect, it } from "vitest";
import { viewOf, type EventBody, type RunEvent } from "../src/events.js";

const started: EventBody = {
  type: "run.started",
  workflow: "daily",
  name: "Daily",
  trigger: "hand",
  choice: null,
  due: null,
  steps: [
    { id: "write", title: "Write", by: "agent", once: false },
    { id: "draw", title: "Draw", by: "code", once: false },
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
    expect(run).toMatchObject({ state: "working", current: "write" });
    expect(run.steps[0]).toMatchObject({ state: "working", now: "Line 2 of 4", done: 2, total: 4 });
    expect(run.steps[1]).toMatchObject({ state: "todo" });
  });

  it("asks, and goes on after the answer", () => {
    expect(view(["write", begin], ["write", ask])).toMatchObject({ state: "asking", ask: { key: "colour" } });
    const answered = view(["write", begin], ["write", ask], ["write", { type: "answer", key: "colour", choice: "Blue", note: null }]);
    expect(answered).toMatchObject({ state: "working", ask: null, answers: { colour: "Blue" } });
  });

  it("says pausing until the pause is real", () => {
    const pause: EventBody = { type: "control", action: "pause", note: null };
    expect(view(["write", begin], [null, pause]).state).toBe("pausing");
    expect(view(["write", begin], [null, pause], [null, { type: "run.paused" }]).state).toBe("paused");
    expect(view(["write", begin], [null, pause], [null, { type: "run.paused" }], [null, { type: "run.resumed" }]).state).toBe("working");
  });

  it("clears the work that was built on a step that is done again", () => {
    const file: EventBody = { type: "file", name: "a.svg", title: "Picture", kind: "picture" };
    const run = view(["write", begin], ["write", fine], ["draw", begin], ["draw", file], ["draw", fine], ["write", { type: "control", action: "redo", note: null }]);
    expect(run.steps.map((step) => [step.state, step.attempt, step.files.length])).toEqual([
      ["todo", 1, 0],
      ["todo", 1, 0],
    ]);
  });

  it("keeps the reason when it is stuck", () => {
    const run = view(["write", begin], ["write", { type: "step.ended", result: "failed", reason: "Too long" }], [null, { type: "run.stuck", reason: "Too long" }]);
    expect(run).toMatchObject({ state: "stuck", reason: "Too long", endedAt: null });
  });
});
