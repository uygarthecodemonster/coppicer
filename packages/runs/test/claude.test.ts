import { readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error The agents are plain JavaScript without types.
import { describe as told } from "../agents/claude.mjs";
import { Bench } from "./scratch.js";

vi.setConfig({ testTimeout: 30_000 });

const FAKE = ["node", fileURLToPath(new URL("fake-claude.mjs", import.meta.url))];
const session = { program: undefined, model: "haiku", tools: ["Read", "Grep"], shape: { title: "Facts", type: "object" }, code: "" };

let bench: Bench;
beforeEach(() => {
  bench = new Bench(FAKE);
});
afterEach(() => bench.clean());

const begin = () => bench.engine.start("daily", { trigger: "hand" });

describe("a step that is a Claude Code session", () => {
  it("gives its result, its helpers and what it used", async () => {
    bench.workflow("daily", [{ ...session, id: "read", instructions: "Read the pages." }]);
    const run = begin();
    const [step] = (await bench.state(run, "done")).steps;
    expect(step).toMatchObject({ tokens: 35, output: { title: "Facts", data: { facts: ["a"] } } });
    expect(step?.helpers).toMatchObject([{ who: "t1", title: "reader", task: "Read page 1", state: "ok", report: "Nothing new" }]);
    expect(bench.store.stepEvents(run, "read", 50)).toContainEqual(expect.objectContaining({ type: "activity", who: "t1", text: "Reading page1.txt" }));
  });

  it("gets only the tools and folders it needs, and nothing of the operator's own setup", async () => {
    bench.workflow("daily", [
      { id: "make", code: `writeFileSync(join(start.folder, "a.txt"), "hello"); say({ type: "file", name: "a.txt" });` },
      { ...session, id: "read" },
    ]);
    const run = begin();
    await bench.state(run, "done");
    const folder = join(bench.dir, "runs", run);
    const args = JSON.parse(readFileSync(join(folder, "read-1", "arguments.json"), "utf8")) as string[];
    expect(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 6)).toEqual(["--tools", "Read,Grep", "--allowedTools", "Read,Grep", "--model", "haiku"]);
    expect(args).toEqual(expect.arrayContaining(["--restricted", "--strict-mcp-config", "--add-dir", join(folder, "make-1")]));
    expect(args).not.toContain("--dangerously-skip-permissions");
  });

  it("can go into the folders that its workflow opens, but never to keys and passwords", async () => {
    bench.workflow("daily", [{ ...session, id: "read", folders: ["~", tmpdir()] }]);
    const run = begin();
    await bench.state(run, "done");
    const args = JSON.parse(readFileSync(join(bench.dir, "runs", run, "read-1", "arguments.json"), "utf8")) as string[];
    expect(args.filter((_, index) => args[index - 1] === "--add-dir")).toEqual([homedir(), resolve(tmpdir())]);
    const { permissions } = JSON.parse(args[args.indexOf("--settings") + 1] ?? "") as { permissions: { deny: string[] } };
    expect(permissions.deny).toEqual(expect.arrayContaining(["Read(//**/.env)", "Edit(//**/.env)", "Read(~/.ssh/**)"]));
  });

  it("says what it does in words, also with a tool that the workflow brought", () => {
    expect(told("WebSearch", { query: "old bridges" })).toBe("Searching the web: old bridges");
    expect(told("mcp__studio__look_at_the_film", { from: 1 })).toBe("Look at the film");
    expect(told("Bash", { description: "Count the files" })).toBe("Bash: Count the files");
  });

  it("says why it stopped", async () => {
    bench.workflow("daily", [{ ...session, id: "read", tries: 1, instructions: "limit" }]);
    expect((await bench.state(begin(), "stuck")).steps[0]?.reason).toBe("Claude stopped: You've hit your limit");
  });

  it("says that a payment is missing, although Claude also names an API key", async () => {
    bench.workflow("daily", [{ ...session, id: "read", tries: 1, instructions: "unpaid" }]);
    expect((await bench.state(begin(), "stuck")).steps[0]?.reason).toMatch(/a payment is past due. Look at claude.ai/);
  });

  it("can send work back", async () => {
    bench.workflow("daily", [{ id: "write", code: "" }, { ...session, id: "judge", rounds: 1, instructions: "send it back" }]);
    const view = await bench.state(begin(), "stuck");
    expect(view.backs).toMatchObject([{ from: "judge", to: "write", note: "Shorter" }]);
  });

  it("can lead a team", async () => {
    bench.workflow("daily", [
      { ...session, id: "lead" },
      { id: "write", under: "lead", tries: 1, code: `if (!start.notes.includes("Use the other pen")) process.exit(1);` },
    ]);
    const view = await bench.state(begin(), "done");
    expect(view.steps[1]).toMatchObject({ attempt: 2, repaired: true });
  });

  it("fails clearly without the claude command", async () => {
    await bench.clean();
    bench = new Bench(["no-such-claude"]);
    bench.workflow("daily", [{ ...session, id: "read", tries: 1 }]);
    expect((await bench.state(begin(), "stuck")).steps[0]?.reason).toContain("Is Claude Code installed?");
  });
});
