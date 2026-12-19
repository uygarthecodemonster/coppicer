import { utimesSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppList } from "../src/claude/app.js";
import { Facts, projectOf } from "../src/claude/facts.js";
import { actOf, readLog, titleOf, toolLine } from "../src/claude/log.js";
import { ClaudeWatch } from "../src/claude/watch.js";
import { Store } from "../src/store.js";
import { FakeFolder, minute, says, user, uses } from "./fake-folder.js";

const ONE = "11111111-1111-4111-8111-111111111111";
const TWO = "22222222-2222-4222-8222-222222222222";
const SWARM = "wf_abc123";
const SCRIPT = `export const meta = { name: 'check-roses', description: 'Checks every bed', phases: [{ title: 'Look' }, { title: 'Prove' }, { title: 'Report' }] }`;

let fake: FakeFolder;
let store: Store;
let watch: ClaudeWatch;
let now = new Date();

beforeEach(() => {
  now = new Date();
  fake = new FakeFolder();
  store = new Store(join(fake.home, "runs.db"));
  watch = new ClaudeWatch(new Facts(fake.root, new AppList([fake.app]), () => now), store);
});
afterEach(() => {
  watch.close();
  store.close();
  fake.clean();
});

const home = () => watch.home(now);
const names = () => home().sessions.map(({ name }) => name);
const run = (swarm: string | null = null, options = {}) => {
  const page = watch.page(ONE, swarm, options);
  if (!page) throw new Error("There is no page");
  return page.run;
};

describe("the list of sessions", () => {
  it("has every session with its name, project and state", () => {
    fake.log(ONE, [user(minute(0), "Plant the roses"), says(minute(1), "Done")]);
    fake.log(TWO, [user(minute(5), "Water them"), uses(minute(6), "Bash", { command: "water", description: "Waters the roses" })]);
    fake.inApp(ONE, "Roses");
    fake.inApp(TWO, "Water");
    fake.open(TWO, "busy");
    expect(home().sessions).toMatchObject([
      { name: "Water", project: "garden", state: "working", lastAt: minute(6), live: { now: "Waters the roses", atWork: 1 } },
      { name: "Roses", project: "garden", state: "closed", lastAt: minute(1), live: null },
    ]);
  });

  it("forgets what was deleted, in the app or on disk", () => {
    for (const session of [ONE, TWO]) {
      fake.log(session, [user(minute(0), "Plant the roses"), says(minute(1), "Done")]);
      fake.inApp(session, session === ONE ? "Roses" : "Tulips");
    }
    expect(names()).toHaveLength(2);
    fake.deleteInApp(ONE);
    expect(names()).toEqual(["Tulips"]);
    fake.delete(TWO);
    expect(names()).toEqual([]);
  });

  it("keeps a session of the terminal, which the app never knew", () => {
    fake.log(ONE, [user(minute(0), "Plant the roses", { entrypoint: "cli" }), { type: "last-prompt", lastPrompt: "Plant the roses", entrypoint: "cli" }]);
    fake.log(TWO, [user(minute(0), "Water them")]);
    fake.inApp(TWO, "Water");
    expect(names().sort()).toEqual(["Plant the roses", "Water"]);
  });

  it("says whose turn it is, and what it asks", () => {
    fake.log(ONE, [user(minute(0), "Plant the roses"), says(minute(1), "Done")]);
    fake.open(ONE, "idle");
    expect(home().sessions[0]).toMatchObject({ state: "rest" });
    fake.add(ONE, user(minute(2), "More"), uses(minute(3), "AskUserQuestion", { questions: [{ question: "Red or white?", options: [{ label: "Red" }, { label: "White" }] }] }, "q1"));
    fake.open(ONE, "busy");
    expect(home().sessions[0]).toMatchObject({ state: "asking", waitsFor: "Red or white?" });
    fake.add(ONE, user(minute(4), [{ type: "tool_result", tool_use_id: "q1", content: "Red" }]));
    expect(home().sessions[0]).toMatchObject({ state: "working", waitsFor: null });
  });

  it("doesn't believe a file whose program is gone", () => {
    fake.log(ONE, [user(minute(0), "Plant the roses")]);
    fake.open(ONE, "busy", {}, 2 ** 22 + 1);
    expect(home().sessions[0]?.state).toBe("closed");
  });

  it("hides what was removed until somebody works in it again, and never touches the files", () => {
    fake.log(ONE, [user(minute(0), "Plant the roses"), says(minute(1), "Done")]);
    watch.remove(ONE, null);
    expect(home()).toMatchObject({ sessions: [], removed: 1 });
    watch.restore();
    expect(names()).toHaveLength(1);
    watch.remove(ONE, null);
    fake.add(ONE, user(minute(9), "Now the tulips"));
    expect(home()).toMatchObject({ removed: 0, sessions: [{ id: ONE }] });
  });

  it("notices two changes at the same moment of the disk's clock", () => {
    const together = () => utimesSync(join(fake.project, `${ONE}.jsonl`), now, now);
    fake.log(ONE, [user(minute(0), "Plant the roses")]);
    fake.open(ONE, "busy");
    together();
    const before = home().sessions[0]?.lastAt;
    fake.add(ONE, says(minute(1), "Done"));
    together();
    expect(Date.parse(home().sessions[0]?.lastAt ?? "") - Date.parse(before ?? "")).toBe(60_000);
  });

  it("tells its listeners when something happens", async () => {
    fake.log(ONE, [user(minute(0), "Plant the roses")]);
    fake.open(ONE, "busy");
    const told = new Promise<void>((resolve) => watch.listen(resolve));
    fake.add(ONE, says(minute(1), "Done"));
    await told;
  });
});

describe("a session", () => {
  beforeEach(() => {
    fake.log(ONE, [user(minute(0), "Plant the roses"), says(minute(1), "I send two"), user(minute(20), "Go on"), uses(minute(21), "Read", { file_path: "C:\\work\\beds.txt" })]);
    fake.open(ONE, "busy");
    // A note in front of the first message can be older than the agent.
    fake.agent(ONE, "a1", { agentType: "Explore", description: "find the beds", finished: true }, [{ type: "attachment", timestamp: minute(-600) }, user(minute(2), "Find all beds"), uses(minute(3), "Grep", { pattern: "bed" }), uses(minute(5), "SubagentHandback", { message: "Three beds\nin the south" })]);
    fake.agent(ONE, "a2", { agentType: "general-purpose", description: "dig", finished: true, parentAgentId: "a1" }, [user(minute(3), "Dig"), says(minute(4), "## Dug **deep**")]);
    fake.agent(ONE, "a3", { agentType: "general-purpose", description: "plant" }, [user(minute(22), "Plant"), uses(minute(23), "Edit", { file_path: "/work/roses.txt" })]);
  });

  it("is a team that Claude leads", () => {
    const { steps, agents, state } = run();
    expect({ agents, state }).toEqual({ agents: 3, state: "working" });
    expect(steps).toMatchObject([
      { id: "lead", title: "Claude", under: null, state: "working", now: "Reads beds.txt", startedAt: minute(20) },
      { id: "a1", title: "Find the beds", role: "Explore", under: "lead", state: "ok", startedAt: minute(2), endedAt: minute(5), output: { title: "Three beds" } },
      { id: "a2", title: "Dig", under: "a1", state: "ok", output: { title: "Dug deep" } },
      { id: "a3", title: "Plant", state: "working", now: "Changes roses.txt", endedAt: null },
    ]);
  });

  it("shows how the results went back to Claude before the next ones began", () => {
    const flow = run().flow.map(({ id, needs, line }) => ({ id, needs, line }));
    expect(flow).toEqual([
      { id: "lead@0", needs: [], line: "Sends out 2" },
      { id: "a1", needs: ["lead@0"], line: undefined },
      { id: "a2", needs: ["lead@0"], line: undefined },
      { id: "lead@1", needs: ["a1", "a2"], line: "Takes 2 results, sends out 1" },
      { id: "a3", needs: ["lead@1"], line: undefined },
      { id: "lead", needs: ["a3"], line: undefined },
    ]);
  });

  it("only counts the older ones when there are too many for a map", () => {
    for (let index = 0; index < 30; index += 1) fake.agent(ONE, `b${index}`, { description: `bed ${index}`, finished: true }, [user(minute(30 + index), "Dig"), says(minute(30 + index), "Done")]);
    expect(run()).toMatchObject({ agents: 33, earlier: 9 });
    expect(run().steps.some(({ id }) => id === "a3")).toBe(true);
    expect(run(null, { all: true })).toMatchObject({ earlier: 0 });
  });

  it("calls an agent stopped that went silent without an end", () => {
    now = new Date(Date.now() + 3_600_000);
    expect(run().steps.find(({ id }) => id === "a3")).toMatchObject({ state: "skipped", output: null });
  });

  it("can be seen as it was", () => {
    expect(run(null, { at: minute(4) }).steps.map(({ id, state }) => [id, state])).toEqual([["lead", "todo"], ["a1", "working"], ["a2", "ok"], ["a3", "todo"]]);
  });

  it("has the orders, the log and the result of each agent", () => {
    expect(watch.step(ONE, null, "a1")).toMatchObject({
      instructions: "Find all beds", output: { title: "Three beds", data: "Three beds\nin the south" },
      events: [{ type: "activity", text: "Searches for bed" }, { type: "output", title: "Three beds" }],
    });
    expect(watch.step(ONE, null, "lead")?.events.map((event) => ("text" in event ? event.text : ""))).toEqual(["Plant the roses", "I send two", "Go on", "Reads beds.txt"]);
    expect(watch.step(ONE, null, "nobody")).toBeNull();
    expect(watch.page(TWO, null, {})).toBeNull();
  });

  it("knows what kind of thing everybody did, and tells the newest first", () => {
    expect(run().steps.map(({ acts }) => acts)).toEqual(["r", "s", "", "w"]);
    const feed = () => watch.page(ONE, null, {})?.feed ?? [];
    expect(feed().slice(0, 3).map((event) => [event.step, "text" in event ? event.text : ""])).toEqual([["a3", "Changes roses.txt"], ["lead", "Reads beds.txt"], ["lead", "Go on"]]);
    expect((watch.page(ONE, null, { at: minute(4) })?.feed ?? []).every(({ at }) => at <= minute(4))).toBe(true);
    expect(home().sessions[0]?.live?.nodes.map(({ id, acts, now }) => [id, acts, now])).toEqual([["lead", "r", "Reads beds.txt"], ["a1", "s", null], ["a2", "", null], ["a3", "w", "Changes roses.txt"]]);
  });

  it("has a lane for each turn of Claude", () => {
    const spans = watch.page(ONE, null, {})?.history.spans.filter(({ step }) => step === "lead");
    expect(spans?.map(({ from, to, result }) => [from, to, result]).sort()).toEqual([[minute(0), minute(1), "ok"], [minute(20), null, "working"]]);
  });
});

describe("a swarm", () => {
  const agent = (id: string, label: string, phase: string, from: number, to: number | null, result: unknown = null) => {
    fake.agent(ONE, id, { description: label, workflowPhase: phase, model: "claude-sonnet-5-5" }, [user(minute(from), `Do ${label}`), uses(minute(to ?? from + 1), "Read", { file_path: "bed.txt" })], SWARM);
    fake.journal(ONE, SWARM, { type: "started", key: id, agentId: id, label, phase }, ...(to === null ? [] : [{ type: "result", key: id, agentId: id, result }]));
  };

  beforeEach(() => {
    fake.log(ONE, [user(minute(0), "Check all beds")]);
    fake.open(ONE, "busy");
    fake.script(ONE, SWARM, "check-roses", SCRIPT);
    agent("a1", "look:south bed", "Look", 1, 3, { issues: [{ name: "Dry" }, { name: "Dark" }] });
    agent("a2", "look:north bed", "Look", 1, 4, { summary: "All good" });
  });

  it("is seen while it works, with the phases that are still to come", () => {
    agent("a3", "prove:south bed", "Prove", 5, null);
    const swarm = run(SWARM);
    expect(swarm).toMatchObject({ name: "Check roses", about: "Checks every bed", state: "working", agents: 3, handoffs: 2 });
    expect(swarm.steps).toMatchObject([
      { id: "lead", title: "Script", state: "working" },
      { id: "a1", title: "South bed", role: "Look", state: "ok", output: { title: "2 issues" } },
      { id: "a2", title: "North bed", role: "Look", state: "ok", output: { title: "All good" } },
      { id: "a3", title: "South bed", role: "Prove", state: "working", now: "Reads bed.txt" },
      { title: "Report", state: "todo", line: "Not begun yet" },
    ]);
    expect(home().sessions[0]).toMatchObject({ swarms: 1, live: { atWork: 2 } });
    expect(swarm.steps.map(({ acts }) => acts)).toEqual(["aaa", "r", "r", "r", ""]);
    expect(run().steps[1]?.helpers.map(({ who, act }) => [who, act])).toEqual([["a1", "r"], ["a2", "r"], ["a3", "r"]]);
    expect(watch.page(ONE, null, {})?.feed[0]).toMatchObject({ step: SWARM, text: "Reads bed.txt" });
    expect(run().steps[1]).toMatchObject({ id: SWARM, role: "Swarm, 3 agents", map: `/c/${ONE}/${SWARM}`, done: 2, total: 3, now: "Prove: South bed" });
  });

  it("draws a direct wire where one agent went on with the work of another", () => {
    agent("a3", "prove:south bed", "Prove", 5, 6, "It's true");
    agent("a4", "write it up", "Report", 7, 8, "Two beds");
    const needs = Object.fromEntries(run(SWARM).flow.map((step) => [step.id, step.needs]));
    expect(needs).toMatchObject({ a1: ["lead@0"], a2: ["lead@0"], a3: ["a1"] });
    expect(needs.a4).toEqual(["lead@2"]);
    expect(needs["lead@2"]?.sort()).toEqual(["a2", "a3"]);
    expect(needs.lead).toEqual(["a4"]);
  });

  it("is read from its own record once it has ended", () => {
    fake.ended(ONE, SWARM, {
      workflowName: "check-roses", summary: "Checks every bed", status: "completed", startTime: Date.parse(minute(1)), durationMs: 180_000, totalTokens: 5000, phases: [{ title: "Look" }], script: SCRIPT, result: { verdict: "Water the south bed" },
      workflowProgress: [{ type: "workflow_phase", index: 1, title: "Look" }, { type: "workflow_agent", agentId: "a1", label: "look:south bed", phaseTitle: "Look", model: "claude-opus-5-5", state: "done", startedAt: Date.parse(minute(1)), durationMs: 120_000, tokens: 4000, resultPreview: '{"issues":[{"name":"Dry"}]}' }],
    });
    expect(run(SWARM)).toMatchObject({ state: "done", startedAt: minute(1), endedAt: minute(4), agents: 1 });
    expect(watch.step(ONE, SWARM, "lead")).toMatchObject({ instructions: SCRIPT, output: { title: "Water the south bed", data: { verdict: "Water the south bed" } } });
    expect(watch.step(ONE, SWARM, "a1")).toMatchObject({ instructions: "Do look:south bed", output: { data: { issues: [{ name: "Dry" }, { name: "Dark" }] } } });
  });

  it("can be removed by itself", () => {
    watch.remove(ONE, SWARM);
    expect(run()).toMatchObject({ swarms: 0 });
    expect(home()).toMatchObject({ removed: 1, sessions: [{ id: ONE }] });
  });
});

describe("the words for what Claude Code does", () => {
  it("are plain", () => {
    expect(toolLine("Bash", { command: "npm test", description: "Runs the tests" })).toBe("Runs the tests");
    expect(toolLine("Bash", { command: 'cd "C:/work/garden" && npm test\nmore' })).toBe("Runs npm test");
    expect(toolLine("mcp__Some_Browser__navigate", {})).toBe("Uses the browser");
    expect(toolLine("WebFetch", { url: "https://example.com/a?b=c" })).toBe("Reads example.com");
    expect(toolLine("Brand_new", null)).toBe("Uses Brand_new");
  });

  it("say what kind of thing each tool does", () => {
    const tools = ["Read", "Grep", "WebFetch", "Edit", "Bash", "Agent", "mcp__Some_Browser__navigate"];
    expect(tools.map(actOf).join("")).toBe("rsbwxab");
  });

  it("never show something that looks like a key", () => {
    expect(toolLine("Bash", { command: "curl -H token:abcd1234efgh5678ijkl9012mnop example.com" })).toBe("Runs curl -H token:… example.com");
  });

  it("find a title in any result", () => {
    expect(titleOf("\n## The **beds**\nare dry")).toBe("The beds");
    expect(titleOf({ open_questions: [1, 2] })).toBe("2 open questions");
    expect(titleOf('{"real":true,"reason":"It is dry')).toBe("It is dry");
    expect(titleOf(null)).toBeNull();
  });

  it("leave out what a program wrote in the name of the operator", () => {
    const log = readLog([user(minute(0), "<system-reminder>Be brief</system-reminder>Plant the roses"), user(minute(1), "<task-notification>x</task-notification>"), user(minute(2), "Hidden", { isMeta: true })], "r", "s", { lead: true });
    expect(log.events).toMatchObject([{ type: "message", text: "Plant the roses" }]);
  });

  it("count a worktree as the project that it was made from", () => {
    expect(projectOf("C:\\work\\garden\\.claude\\worktrees\\brave-bed-123")).toBe("garden");
    expect(projectOf("/work/garden")).toBe("garden");
  });
});
