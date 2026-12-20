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

describe("the settings that a workflow offers", () => {
  const poster = parseWorkflow(
    {
      id: "poster",
      name: "Poster",
      steps: [{ id: "post", title: "Post", by: "code", program: ["node"] }],
      settings: [
        { id: "times", title: "Posts go out at", kind: "times", value: "21:00, 09:00" },
        { id: "video", title: "Post the video", kind: "switch", value: true },
        { id: "limit", title: "Stop at", kind: "number", min: 10, max: 95, unit: "%", value: 80 },
        { id: "voice", title: "Voice", kind: "choice", options: [{ id: "low", title: "A low one" }, { id: "high", title: "A high one" }], value: "low" },
      ],
    },
    "/p",
  );
  const set = (id: string, value: NewChange["value"]): NewChange => ({ workflow: "poster", step: null, field: `setting:${id}`, value });
  const valuesOf = (changes: Change[]) => Object.fromEntries(withChanges(poster, changes).settings.map(({ id, value }) => [id, value]));

  it("have the values of the file until the operator turns them, and again when that is taken back", () => {
    const file = { times: "09:00, 21:00", video: true, limit: 80, voice: "low" };
    expect(valuesOf([])).toEqual(file);
    expect(valuesOf([change(set("times", "12:00")), change(set("video", false)), change(set("limit", 60))])).toEqual({ ...file, times: "12:00", video: false, limit: 60 });
    expect(valuesOf([change(set("limit", 60), "2026-12-16T11:00:00Z")])).toEqual(file);
    expect(poster.settings[2]?.value).toBe(80);
  });

  it("ignore an old value that the file no longer allows", () => {
    expect(valuesOf([change(set("voice", "gone")), change(set("limit", 99)), change(set("nothing", 1))])).toEqual(valuesOf([]));
  });

  it("only take a value that fits", () => {
    expect(checkChange(set("times", "21:00, 09:30"), [poster]).value).toBe("09:30, 21:00");
    for (const [id, value, message] of [
      ["limit", 96, "from 10 to 95"],
      ["limit", "60", "from 10 to 95"],
      ["video", "yes", "either on or off"],
      ["voice", "loud", "A low one, A high one"],
      ["times", "noon", "must be a time"],
      ["times", "", "must be a time"],
      ["nothing", 1, "no such setting"],
    ] as const) expect(() => checkChange(set(id, value), [poster]), `${id} ${value}`).toThrow(message);
    expect(() => checkChange({ ...set("limit", 60), step: "post" }, [poster])).toThrow("belongs to a workflow");
  });

  it("must be right in the file", () => {
    const file = (settings: unknown) => () => parseWorkflow({ id: "a", name: "A", steps: [{ id: "s", title: "S", by: "code", program: ["node"] }], settings }, "/a");
    expect(file([{ id: "x", title: "X", kind: "knob", value: 1 }])).toThrow('"kind" in setting 1');
    expect(file([{ id: "x", title: "X", kind: "number", min: 5, value: 1 }])).toThrow("from 5 to 100");
    expect(file([{ id: "x", title: "X", kind: "switch", value: true }, { id: "x", title: "Y", kind: "switch", value: true }])).toThrow('Two settings have the id "x"');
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
