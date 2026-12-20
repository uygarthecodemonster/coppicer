import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Figures, readFigures } from "../src/figures.js";
import { parseWorkflow, type Workflow } from "../src/workflow.js";

const folders: string[] = [];
afterEach(() => {
  folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  vi.useRealTimers();
});

/** A workflow whose program says `said`, and a way to let it say something else. */
function made(said: string, id = "films"): { workflow: Workflow; says: (next: string) => void } {
  const home = mkdtempSync(join(tmpdir(), "coppicer-figures-"));
  folders.push(home);
  mkdirSync(join(home, id));
  const says = (next: string) => writeFileSync(join(home, id, "figures.mjs"), next);
  says(said);
  return { says, workflow: parseWorkflow({ id, name: "Films", project: " Channel one ", figures: ["node", "figures.mjs"], steps: [{ id: "a", title: "A", by: "code", program: ["node", "a.mjs"] }] }, join(home, id)) };
}
const films = (count: number) => `console.log(JSON.stringify({ figures: [{ name: "films ready", value: ${count} }] }));`;

describe("the numbers of a workflow's own", () => {
  it("takes what the program says, cut to what the page shows", () => {
    expect(readFigures({
      figures: [
        { name: "views this week", value: 12840 }, { name: "goes out next", at: "2026-12-20T20:00:00Z" }, { name: "fixes", value: "2", yours: true, more: "nobody reads this" },
        { name: "", value: 1 }, { name: "nothing", value: "" }, null, { name: "x".repeat(99), value: "y".repeat(99) }, { name: "one too many", value: 5 },
      ],
    })).toEqual([
      { name: "views this week", value: "12,840", at: null, yours: false },
      { name: "goes out next", value: "", at: "2026-12-20T20:00:00.000Z", yours: false },
      { name: "fixes", value: "2", at: null, yours: true },
      { name: "x".repeat(30), value: "y".repeat(24), at: null, yours: false },
    ]);
  });

  it("belongs to a project, or to nobody", () => {
    expect(made(films(1)).workflow.project).toBe("Channel one");
    const alone = parseWorkflow({ id: "a", name: "A", steps: [{ id: "a", title: "A", by: "code", program: ["node", "a.mjs"] }] }, "/w");
    expect([alone.project, alone.figures]).toEqual([null, []]);
  });

  it("is read behind the page, which hears of it once and only when it changed", async () => {
    const { workflow, says } = made(films(3));
    const figures = new Figures();
    let heard = 0;
    figures.listen(() => (heard += 1));
    expect(figures.of(workflow)).toEqual([]);
    await Promise.all([figures.look([workflow]), figures.look([workflow])]);
    expect(figures.of(workflow)).toMatchObject([{ name: "films ready", value: "3" }]);
    says(films(4));
    await figures.look([workflow]);
    expect(figures.of(workflow)).toMatchObject([{ value: "3" }]);
    figures.forget();
    await figures.look([workflow]);
    expect(figures.of(workflow)).toMatchObject([{ value: "4" }]);
    figures.forget();
    await figures.look([workflow]);
    expect(heard).toBe(2);
  });

  it("is read again when it got old, and when work ended while it was read", async () => {
    const { workflow, says } = made(films(1));
    const figures = new Figures();
    const first = figures.look([workflow]);
    figures.forget();
    await first;
    says(films(2));
    await figures.look([workflow]);
    expect(figures.of(workflow)).toMatchObject([{ value: "1" }]);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 6 * 60_000 });
    await figures.look([workflow]);
    expect(figures.of(workflow)).toMatchObject([{ value: "2" }]);
  });

  it("says so when the program is broken, and reads the others all the same", async () => {
    const [bad, good] = [made("throw new Error('no')", "bad"), made(films(7), "good")];
    const figures = new Figures();
    await figures.look([bad.workflow, good.workflow]);
    expect(figures.of(bad.workflow)).toMatchObject([{ name: "its own numbers", value: "can't be read" }]);
    expect(figures.of(good.workflow)).toMatchObject([{ value: "7" }]);
  });
});
