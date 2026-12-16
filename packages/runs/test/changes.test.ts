import { describe, expect, it } from "vitest";
import { checkChange, rulesFor, withChanges, type Change, type NewChange } from "../src/changes.js";
import { parseWorkflow } from "../src/workflow.js";

const workflow = parseWorkflow(
  {
    id: "daily",
    name: "Daily",
    steps: [
      { id: "write", title: "Write", by: "agent", program: ["node"], instructions: "Write it." },
      { id: "post", title: "Post", by: "code", program: ["node"] },
    ],
  },
  "/w",
);

let next = 1;
const change = (part: NewChange, undoneAt: string | null = null): Change => ({ because: null, id: next++, at: "2026-12-16T10:00:00Z", undoneAt, ...part });

describe("withChanges", () => {
  it("lets the newest change win and leaves the file's version alone", () => {
    const changes = [
      change({ workflow: "daily", step: "write", field: "instructions", value: "First." }),
      change({ workflow: "daily", step: "write", field: "instructions", value: "Second." }),
      change({ workflow: "daily", step: null, field: "at", value: "07:30" }),
      change({ workflow: "other", step: null, field: "on", value: false }),
    ];
    const result = withChanges(workflow, changes);
    expect(result.steps[0]?.instructions).toBe("Second.");
    expect(result).toMatchObject({ at: "07:30", on: true });
    expect(workflow.steps[0]?.instructions).toBe("Write it.");
  });

  it("goes back to the earlier value when a change is undone", () => {
    const changes = [
      change({ workflow: "daily", step: "write", field: "tries", value: 3 }),
      change({ workflow: "daily", step: "write", field: "tries", value: 5 }, "2026-12-16T11:00:00Z"),
    ];
    expect(withChanges(workflow, changes).steps[0]?.tries).toBe(3);
  });
});

describe("rulesFor", () => {
  const changes = [
    change({ workflow: null, step: null, field: "rule", value: "Use plain words." }),
    change({ workflow: "daily", step: null, field: "rule", value: "Never longer than a minute." }),
    change({ workflow: "daily", step: "write", field: "rule", value: "Start with the odd fact." }),
    change({ workflow: "daily", step: null, field: "rule", value: "Old rule." }, "2026-12-16T11:00:00Z"),
  ];

  it("gives a step the rules of every wider scope, without undone ones", () => {
    expect(rulesFor("daily", "write", changes).map((rule) => rule.scope)).toEqual(["all", "workflow", "step"]);
    expect(rulesFor("daily", "post", changes).map((rule) => rule.scope)).toEqual(["all", "workflow"]);
    expect(rulesFor("other", "write", changes).map((rule) => rule.text)).toEqual(["Use plain words."]);
  });
});

describe("checkChange", () => {
  it.each<[string, NewChange, string]>([
    ["an unknown workflow", { workflow: "nope", step: null, field: "rule", value: "x" }, "workflow doesn't exist"],
    ["an unknown step", { workflow: "daily", step: "nope", field: "rule", value: "x" }, "step doesn't exist"],
    ["an empty rule", { workflow: null, step: null, field: "rule", value: "  " }, "Write what should change"],
    ["a step setting without a step", { workflow: "daily", step: null, field: "tries", value: 2 }, "belongs to a step"],
    ["switching off everything at once", { workflow: null, step: null, field: "on", value: false }, "belongs to a workflow"],
    ["a wrong time", { workflow: "daily", step: null, field: "at", value: "7:30" }, "must be a time"],
    ["too many tries", { workflow: "daily", step: "write", field: "tries", value: 9 }, "from 1 to 5"],
  ])("refuses %s", (_name, value, message) => {
    expect(() => checkChange(value, [workflow])).toThrow(message);
  });

  it("trims a text", () => {
    expect(checkChange({ workflow: null, step: null, field: "rule", value: " Be short. " }, [workflow]).value).toBe("Be short.");
  });
});
