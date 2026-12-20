import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Lookout } from "../src/lookout.js";
import { hide, HOLD } from "../src/schedule.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { eventLine } from "../ui/words.js";
import { Bench } from "./scratch.js";

let bench: Bench;
beforeEach(() => (bench = new Bench()));
afterEach(() => bench.clean());

/** A workflow whose lookout says `said`, and counts how often it was asked. */
function made(said: string, settings: Record<string, unknown> = {}) {
  bench.workflow("post", [{ id: "send", code: `say({ type: "output", title: "Sent", data: {} });` }], { lookout: ["node", "lookout.mjs"], ...settings });
  const folder = join(bench.dir, "workflows", "post");
  const says = (next: string) => writeFileSync(join(folder, "lookout.mjs"), `import { appendFileSync } from "node:fs";\nappendFileSync("asked.txt", "x");\n${next}`);
  writeFileSync(join(folder, "asked.txt"), "");
  says(said);
  return { says, asked: () => readFileSync(join(folder, "asked.txt"), "utf8").length };
}
const start = (why: string) => `console.log(JSON.stringify({ start: ${JSON.stringify(why)} }));`;
const runs = () => bench.store.runs("post");

describe("the lookout of a workflow", () => {
  it("starts a run when there is something to do, and the run says why", async () => {
    made(start("You moved a film"));
    const lookout = new Lookout(bench.store, bench.engine, 0);
    await lookout.look(bench.all);
    expect(runs()).toMatchObject([{ trigger: "lookout", why: "You moved a film", due: null }]);
    const [first] = bench.store.events(runs()[0]?.id ?? "");
    expect(eventLine(first)).toBe("Started by itself. You moved a film");
    await bench.state(runs()[0]?.id ?? "", "done");
  });

  it("starts nothing when there is nothing to do, or when the program is broken", async () => {
    const { says } = made("console.log('{}');");
    const lookout = new Lookout(bench.store, bench.engine, 0);
    await lookout.look(bench.all);
    says("throw new Error('no internet')");
    await lookout.look(bench.all);
    says("console.log('null');");
    await lookout.look(bench.all);
    expect(runs()).toEqual([]);
  });

  it("doesn't start again for what a run couldn't settle, but does when it comes back", async () => {
    const { says } = made(start("A film moved"));
    const lookout = new Lookout(bench.store, bench.engine, 0);
    for (let i = 0; i < 3; i += 1) {
      await lookout.look(bench.all);
      await bench.state(runs()[0]?.id ?? "", "done");
    }
    expect(runs()).toHaveLength(1);
    says("console.log('{}');");
    await lookout.look(bench.all);
    says(start("A film moved"));
    await lookout.look(bench.all);
    await bench.state(runs()[0]?.id ?? "", "done");
    expect(runs()).toHaveLength(2);
  });

  it("looks only now and then, and two looks at once are one", async () => {
    const { asked } = made("console.log('{}');");
    const lookout = new Lookout(bench.store, bench.engine);
    await Promise.all([lookout.look(bench.all), lookout.look(bench.all)]);
    await lookout.look(bench.all);
    expect(asked()).toBe(1);
  });

  it("is quiet while the workflow works, while everything waits, when it is hidden, and when it is switched off", async () => {
    const { asked } = made(start("Work"));
    const lookout = new Lookout(bench.store, bench.engine, 0);
    bench.store.setNote(HOLD, "yes");
    await lookout.look(bench.all);
    bench.store.setNote(HOLD, null);
    hide(bench.store, "post", true);
    await lookout.look(bench.all);
    hide(bench.store, "post", false);
    bench.store.addChange({ workflow: "post", step: null, field: "on", value: false, because: null });
    await lookout.look(bench.all);
    expect(asked()).toBe(0);
    const off = bench.store.changes().at(-1);
    bench.store.undoChange(off?.id ?? 0);
    bench.engine.start("post", { trigger: "hand" });
    await lookout.look(bench.all);
    expect(asked()).toBe(0);
    expect(runs()).toHaveLength(1);
    await bench.state(runs()[0]?.id ?? "", "done");
  });
});
