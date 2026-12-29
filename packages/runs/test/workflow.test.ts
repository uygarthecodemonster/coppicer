import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadWorkflows, parseWorkflow } from "../src/workflow.js";

const step = { id: "write", title: "Write", by: "agent", program: ["node", "write.mjs"] };
const minimal = { id: "daily", name: "Daily", steps: [step] };

describe("parseWorkflow", () => {
  it("fills in safe defaults", () => {
    const workflow = parseWorkflow(minimal, "/w");
    expect(workflow).toMatchObject({ on: true, at: null, doneBy: null, choices: [], about: "" });
    expect(parseWorkflow({ ...minimal, steps: [step, { ...step, id: "b" }, { ...step, id: "c", needs: [] }] }, "/w").steps.map((item) => item.needs)).toEqual([[], ["write"], []]);
    expect(workflow.steps[0]).toMatchObject({ tries: 2, quietSeconds: 300, limitMinutes: 60, once: false, instructions: "" });
  });

  it.each([
    ["a list", [], "must be an object"],
    ["no steps", { ...minimal, steps: [] }, "at least one step"],
    ["an id that could be a path", { ...minimal, id: "../up" }, 'needs an "id"'],
    ["a time that doesn't exist", { ...minimal, at: "25:00" }, "must be a time"],
    ["a misspelled setting", { ...minimal, stpes: [] }, 'unknown setting "stpes"'],
    ["a day that isn't one", { ...minimal, weekday: "someday" }, '"weekday" must be a day'],
    ["a step without a worker", { ...minimal, steps: [{ ...step, by: "magic" }] }, '"code" or "agent"'],
    ["an empty program", { ...minimal, steps: [{ ...step, program: [] }] }, 'needs a "program"'],
    ["too many tries", { ...minimal, steps: [{ ...step, tries: 50 }] }, "from 1 to 5"],
    ["a need that doesn't exist", { ...minimal, steps: [{ ...step, needs: ["plan"] }] }, 'names a step "plan"'],
    ["steps that wait for each other", { ...minimal, steps: [{ ...step, needs: ["b"] }, { ...step, id: "b" }] }, "waits for itself"],
    ["a step that leads its own lead", { ...minimal, steps: [{ ...step, under: "b" }, { ...step, id: "b", under: "write" }] }, "its own lead"],
    ["a session without a model", { ...minimal, steps: [{ ...step, program: undefined }] }, 'or a "model"'],
    ["a folder that could be anywhere", { ...minimal, steps: [{ ...step, folders: ["notes"] }] }, "needs whole paths"],
    ["two steps with one id", { ...minimal, steps: [step, step] }, 'the id "write"'],
  ])("refuses %s", (_name, value, message) => {
    expect(() => parseWorkflow(value, "/w")).toThrow(message);
  });
});

describe("loadWorkflows", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const put = (name: string, content: string) => {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, "workflow.json"), content);
  };

  it("keeps the good ones and reports the broken ones", () => {
    dir = mkdtempSync(join(tmpdir(), "coppicer-workflows-"));
    put("a", JSON.stringify(minimal));
    put("b", "{ not json");
    put("c", JSON.stringify(minimal));
    const { workflows, problems } = loadWorkflows(dir);
    expect(workflows.map((workflow) => workflow.id)).toEqual(["daily"]);
    expect(problems).toEqual([
      { folder: "b", message: expect.stringContaining("JSON") },
      { folder: "c", message: expect.stringContaining('already has the id "daily"') },
    ]);
    expect(loadWorkflows(join(dir, "missing"))).toEqual({ workflows: [], problems: [] });
  });
});
