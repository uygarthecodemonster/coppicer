import { describe, expect, it } from "vitest";
import type { EventBody, RunEvent } from "../src/events.js";
import { historyOf } from "../src/history.js";

const step = (id: string, needs: string[]) => ({ id, title: id, role: null, by: "agent" as const, model: null, needs, under: null, once: false });
const events = (...list: [string | null, EventBody][]): RunEvent[] => list.map(([id, body], index) => ({ ...body, seq: index, run: "r1", step: id, at: String(index) }));
const start: [null, EventBody] = [null, { type: "run.started", workflow: "daily", name: "Daily", trigger: "hand", choice: null, due: null, source: null, steps: [step("write", []), step("draw", ["write"]), step("judge", ["draw"])] }];
const begin: EventBody = { type: "step.started", attempt: 1 };
const fine: EventBody = { type: "step.ended", result: "ok", reason: null };

describe("historyOf", () => {
  it("gives each attempt its time and its end", () => {
    const { spans } = historyOf(events(start, ["write", begin], ["write", { type: "step.ended", result: "failed", reason: "No" }], ["write", begin]));
    expect(spans).toMatchObject([
      { step: "write", from: "1", to: "2", result: "failed" },
      { step: "write", from: "3", to: null, result: "working" },
    ]);
  });

  it("shows who sent work back and what was dropped for it", () => {
    const back: EventBody = { type: "back", to: "write", note: "Shorter" };
    const { spans, marks } = historyOf(events(start, ["write", begin], ["write", fine], ["draw", begin], ["judge", begin], ["judge", back]));
    expect(spans.map((span) => span.result)).toEqual(["ok", "dropped", "back"]);
    expect(marks).toEqual([{ step: "judge", at: "5", kind: "back", text: "Shorter" }]);
  });

  it("shows a repair in the lane of the lead", () => {
    const { spans } = historyOf(
      events(start, ["draw", begin], ["draw", { type: "step.ended", result: "failed", reason: "No" }], ["draw", { type: "lead.asked", lead: "write", reason: "No" }], ["draw", { type: "lead.decided", lead: "write", redo: true, note: null }]),
    );
    expect(spans[1]).toMatchObject({ step: "write", from: "3", to: "4", result: "repair" });
  });
});
