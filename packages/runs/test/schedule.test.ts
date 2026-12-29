import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { overview } from "../src/overview.js";
import { HOLD, hide, nextStart, startDue } from "../src/schedule.js";
import { withChanges } from "../src/changes.js";
import { loadWorkflows, parseTimes, type Workflow } from "../src/workflow.js";
import { join } from "node:path";
import { Bench } from "./scratch.js";

let bench: Bench;
let workflows: Workflow[];
const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}:00`);

beforeEach(() => {
  bench = new Bench();
  bench.workflow("daily", [{ id: "write", code: `say({ type: "output", title: "News", data: "12 news" });` }], { at: "07:30", doneBy: "09:00" });
  workflows = loadWorkflows(join(bench.dir, "workflows")).workflows;
});
afterEach(() => bench.clean());

const tick = (now: Date) => {
  startDue(bench.store, bench.engine, workflows, now);
  return bench.store.runs("daily").length;
};
const only = () => workflows[0] as Workflow;

describe("the schedule", () => {
  it("starts once a day, at the time or later", async () => {
    expect(tick(at(16, "07:00"))).toBe(0);
    expect(tick(at(16, "07:30"))).toBe(1);
    const run = bench.store.runs("daily")[0];
    await bench.state(run?.id ?? "", "done");
    expect(run).toMatchObject({ trigger: "schedule", due: "2026-12-16" });
    expect(tick(at(16, "07:31"))).toBe(1);
    expect(tick(at(17, "06:00"))).toBe(1);
    // Coppicer was closed at half past seven, so it starts late.
    expect(tick(at(17, "11:00"))).toBe(2);
  });

  it("doesn't make up for a morning before the workflow existed or before its time was set", () => {
    expect(tick(at(16, "15:00"))).toBe(0);
    bench.store.addChange({ workflow: "daily", step: null, field: "at", value: "06:00" });
    expect(tick(at(16, "16:00"))).toBe(0);
    expect(tick(at(17, "06:00"))).toBe(1);
  });

  it("starts nothing while everything is on hold or the workflow is off", () => {
    tick(at(16, "07:00"));
    bench.store.setNote(HOLD, "yes");
    expect(tick(at(16, "07:30"))).toBe(0);
    bench.store.setNote(HOLD, null);
    bench.store.addChange({ workflow: "daily", step: null, field: "on", value: false });
    expect(tick(at(16, "07:31"))).toBe(0);
  });

  it("starts nothing that is hidden, and doesn't make up for it later", () => {
    tick(at(16, "07:00"));
    hide(bench.store, "daily", true);
    expect(tick(at(16, "07:30"))).toBe(0);
    expect(nextStart(bench.store, only(), at(16, "07:31"))).toBeNull();
    hide(bench.store, "daily", false);
    expect(tick(at(16, "15:00"))).toBe(0);
    expect(tick(at(17, "07:30"))).toBe(1);
  });

  it("starts a workflow with the result of the one before it, once", async () => {
    bench.workflow("brief", [{ id: "read", code: `console.log(start.inputs.daily.data);` }], { after: "daily" });
    const step = (now: Date) => startDue(bench.store, bench.engine, bench.all, now);
    step(at(16, "07:00"));
    const run = bench.engine.start("daily", { trigger: "hand" });
    await bench.state(run, "done");
    // The run's own clock is the real one, so the workflow must have been known before it.
    bench.store.setNote("since:brief", JSON.stringify({ setting: "true null daily", since: "2000-01-01T00:00:00.000Z" }));
    for (let round = 0; round < 2; round += 1) {
      step(at(16, "07:10"));
      await bench.until(bench.store.runs("brief")[0]?.id ?? "", (view) => view.state === "done", "the brief");
    }
    expect(bench.store.runs("brief")).toMatchObject([{ trigger: "workflow", source: { workflow: "daily", run } }]);
    expect(bench.store.stepEvents(bench.store.runs("brief")[0]?.id ?? "", "read", 10)).toContainEqual(expect.objectContaining({ type: "said", text: "12 news" }));
  });

  it("starts several times a day, and makes up only for the newest start that was missed", async () => {
    bench.store.addChange({ workflow: "daily", step: null, field: "at", value: "09:00, 21:00" });
    const done = async () => void (await bench.state(bench.store.runs("daily")[0]?.id ?? "", "done"));
    expect(tick(at(16, "08:00"))).toBe(0);
    expect(nextStart(bench.store, withChanges(only(), bench.store.changes()), at(16, "08:00"))).toEqual(at(16, "09:00"));
    expect(tick(at(16, "09:00"))).toBe(1);
    await done();
    expect(tick(at(16, "20:59"))).toBe(1);
    expect(nextStart(bench.store, withChanges(only(), bench.store.changes()), at(16, "20:59"))).toEqual(at(16, "21:00"));
    expect(tick(at(16, "21:00"))).toBe(2);
    expect(bench.store.runs("daily").map((run) => run.due)).toEqual(["2026-12-16 21:00", "2026-12-16"]);
    await done();
    expect(tick(at(16, "23:00"))).toBe(2);
    expect(nextStart(bench.store, withChanges(only(), bench.store.changes()), at(16, "23:00"))).toEqual(at(17, "09:00"));
    // The computer was off the whole day, and one film too late is enough.
    expect(tick(at(17, "22:00"))).toBe(3);
    await done();
    expect(tick(at(17, "22:01"))).toBe(3);
  });

  it("reads one time, several, or a list, and nothing else", () => {
    expect([parseTimes("07:30", "x"), parseTimes("21:00, 09:00", "x"), parseTimes(["09:00", "21:00"], "x"), parseTimes(null, "x")]).toEqual(["07:30", "09:00, 21:00", "09:00, 21:00", null]);
    for (const wrong of ["", "9:00", "09:00 21:00", "09:00,,21:00", [], [null], 9, {}]) expect(() => parseTimes(wrong, "x"), JSON.stringify(wrong)).toThrow();
  });

  it("starts on one day of the week only, and makes up for it on that day only", async () => {
    bench.workflow("weekly", [{ id: "look", code: `say({ type: "output", title: "Seen", data: "" });` }], { at: "10:30", weekday: "sunday" });
    const weekly = () => bench.all.find(({ id }) => id === "weekly") as Workflow;
    const step = (now: Date) => {
      startDue(bench.store, bench.engine, [weekly()], now);
      return bench.store.runs("weekly").length;
    };
    // The 16th is a Wednesday, and the 20th the Sunday after it.
    expect(step(at(16, "09:00"))).toBe(0);
    expect(step(at(16, "10:30"))).toBe(0);
    expect(nextStart(bench.store, weekly(), at(16, "10:30"))).toEqual(at(20, "10:30"));
    expect(step(at(20, "10:29"))).toBe(0);
    expect(nextStart(bench.store, weekly(), at(20, "10:29"))).toEqual(at(20, "10:30"));
    expect(step(at(20, "13:00"))).toBe(1);
    await bench.state(bench.store.runs("weekly")[0]?.id ?? "", "done");
    expect(nextStart(bench.store, weekly(), at(20, "13:01"))).toEqual(at(27, "10:30"));
    expect(step(at(21, "10:30"))).toBe(1);
    expect(step(at(28, "10:30"))).toBe(1);
  });

  it("knows the next start", () => {
    expect(nextStart(bench.store, only(), at(16, "07:00"))).toEqual(at(16, "07:30"));
    expect(tick(at(16, "07:30"))).toBe(1);
    expect(nextStart(bench.store, only(), at(16, "07:31"))).toEqual(at(17, "07:30"));
  });
});

describe("workflows that aren't on the first page", () => {
  const look = (files = { workflows, problems: [] as { folder: string; message: string }[] }) => overview(bench.store, files, at(16, "05:00"));

  it("are named as hidden", async () => {
    await bench.state(bench.engine.start("daily", { trigger: "hand" }), "done");
    hide(bench.store, "daily", true);
    expect(look()).toMatchObject({ workflows: [], feed: [], away: [{ id: "daily", name: "daily", runs: 1, gone: false }] });
    hide(bench.store, "daily", false);
    expect(look()).toMatchObject({ workflows: [{ id: "daily", runs: 1 }], away: [] });
  });

  it("are also those whose folder is gone, but only when every file can be read", async () => {
    await bench.state(bench.engine.start("daily", { trigger: "hand" }), "done");
    expect(look({ workflows: [], problems: [] }).away).toEqual([{ id: "daily", name: "daily", runs: 1, gone: true }]);
    expect(look({ workflows: [], problems: [{ folder: "daily", message: "No steps." }] }).away).toEqual([]);
  });
});

describe("what needs the operator", () => {
  const needs = (now: Date) => overview(bench.store, { workflows, problems: [] }, now).needs.map((need) => need.kind);

  it("says when today's result is missing, whatever the reason", () => {
    tick(at(16, "07:00"));
    expect(needs(at(16, "08:59"))).toEqual([]);
    expect(needs(at(16, "09:00"))).toEqual(["late"]);
    bench.store.setNote(HOLD, "yes");
    expect(needs(at(16, "09:00"))).toEqual([]);
  });

  it("is quiet when the work is done", async () => {
    tick(at(16, "07:00"));
    tick(at(16, "07:30"));
    await bench.state(bench.store.runs("daily")[0]?.id ?? "", "done");
    expect(needs(at(16, "09:00"))).toEqual([]);
  });

  it("is quiet when the computer slept through the first start of the day and a later one did the work", async () => {
    bench.store.addChange({ workflow: "daily", step: null, field: "at", value: "01:00, 02:20" });
    tick(at(16, "00:30"));
    expect(needs(at(16, "09:00"))).toEqual(["late"]);
    tick(at(16, "03:09"));
    expect(bench.store.runs("daily").map((run) => run.due)).toEqual(["2026-12-16 02:20"]);
    await bench.state(bench.store.runs("daily")[0]?.id ?? "", "done");
    expect(needs(at(16, "09:00"))).toEqual([]);
    // What was done on one day says nothing about the next.
    expect(needs(at(17, "09:00"))).toEqual(["late"]);
  });

  it("shows a workflow file that can't be read", () => {
    const result = overview(bench.store, { workflows, problems: [{ folder: "film", message: "No steps." }] }, at(16, "05:00"));
    expect(result.needs).toEqual([{ kind: "broken", folder: "film", message: "No steps." }]);
    expect(result.workflows).toHaveLength(1);
  });
});
