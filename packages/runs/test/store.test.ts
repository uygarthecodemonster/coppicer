import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "../src/store.js";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "coppicer-store-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const start = (store: Store, run: string) =>
  store.append(run, null, { type: "run.started", workflow: "daily", name: "Daily", trigger: "hand", choice: null, due: null, source: null, steps: [{ id: "write", title: "Write", role: null, by: "agent", model: null, needs: [], under: null, once: false }] });

describe("Store", () => {
  it("has the same runs after it is opened again", () => {
    const file = join(dir, "runs.db");
    const first = new Store(file);
    start(first, "r1");
    first.append("r1", "write", { type: "step.started", attempt: 1 });
    start(first, "r2");
    const before = first.runs();
    first.close();

    const second = new Store(file);
    expect(second.runs()).toEqual(before);
    expect(second.runs().map((run) => run.id)).toEqual(["r2", "r1"]);
    second.close();
  });

  it("never gives two events the same moment, also after it is opened again", () => {
    const file = join(dir, "runs.db");
    const noon = () => new Date("2026-12-16T12:00:00.000Z");
    const first = new Store(file, noon);
    start(first, "r1");
    first.append("r1", "write", { type: "step.started", attempt: 1 });
    first.append("r1", "write", { type: "said", text: "one" });
    first.close();
    const second = new Store(file, noon);
    const last = second.append("r1", "write", { type: "step.ended", result: "ok", reason: null });
    const times = second.events("r1").map((event) => event.at);
    expect(new Set(times).size).toBe(3);
    expect(times).toEqual([...times].sort());
    expect(second.events("r1", times[1]).map((event) => event.type)).toEqual(["run.started", "step.started"]);
    expect(last.at).toBe("2026-12-16T12:00:00.002Z");
    second.close();
  });

  it("gives the newest events of one step, oldest first", () => {
    const store = new Store(":memory:");
    start(store, "r1");
    for (const text of ["one", "two", "three"]) store.append("r1", "write", { type: "said", text });
    expect(store.stepEvents("r1", "write", 2)).toMatchObject([{ text: "two" }, { text: "three" }]);
    expect(store.events("r1").map((event) => event.type)).toEqual(["run.started"]);
    expect(store.recent(["said"], 1)).toMatchObject([{ text: "three" }]);
    store.close();
  });

  it("forgets one workflow and keeps the others, also after it is opened again", () => {
    const file = join(dir, "runs.db");
    const first = new Store(file);
    start(first, "r1");
    first.append("r2", null, { type: "run.started", workflow: "weekly", name: "Weekly", trigger: "hand", choice: null, due: null, source: null, steps: [] });
    for (const workflow of ["daily", "weekly", null]) first.addChange({ workflow, step: null, field: "rule", value: "Be short." });
    first.forget("daily");
    const left = (store: Store) => [store.runs().map(({ id }) => id), store.events("r1"), store.changes().map(({ workflow }) => workflow)];
    expect(left(first)).toEqual([["r2"], [], ["weekly", null]]);
    first.close();
    const second = new Store(file);
    expect(left(second)).toEqual([["r2"], [], ["weekly", null]]);
    second.close();
  });

  it("undoes a change once", () => {
    const store = new Store(":memory:");
    const id = store.addChange({ workflow: null, step: null, field: "rule", value: "Be short." });
    expect(store.changes()).toMatchObject([{ id, value: "Be short.", undoneAt: null }]);
    expect([store.undoChange(id), store.undoChange(id)]).toEqual([true, false]);
    expect(store.changes()[0]?.undoneAt).not.toBeNull();
    store.close();
  });

  it("tells listeners until they leave", () => {
    const store = new Store(":memory:");
    const heard: string[] = [];
    const leave = store.listen((event) => heard.push(event?.type ?? "other"));
    start(store, "r1");
    store.setNote("hold", "yes");
    leave();
    store.setNote("hold", null);
    expect(heard).toEqual(["run.started", "other"]);
    expect(store.note("hold")).toBeNull();
    store.close();
  });
});
