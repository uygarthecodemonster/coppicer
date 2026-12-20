import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { shelfFor } from "../src/overview.js";
import { fileOf, moveItem, readShelf } from "../src/shelf.js";
import { parseWorkflow } from "../src/workflow.js";

const step = { id: "write", title: "Write", by: "agent", program: ["node", "write.mjs"] };
const folders: string[] = [];
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** A workflow whose shelf program says `items`, with one saved film and one file that is nobody's business. */
function made(items: unknown) {
  const home = mkdtempSync(join(tmpdir(), "coppicer-shelf-"));
  folders.push(home);
  for (const name of ["flow", "saved/one", "secret"]) mkdirSync(join(home, name), { recursive: true });
  for (const name of ["saved/one/film.mp4", "saved/one/cover.jpg", "saved/one/notes.txt", "secret/key.jpg"]) writeFileSync(join(home, name), "x");
  writeFileSync(join(home, "flow", "shelf.mjs"), `console.log(JSON.stringify(${JSON.stringify(items)}));`);
  return { home, workflow: parseWorkflow({ id: "films", name: "Films", steps: [step], saves: ["../saved"], shelf: ["node", "shelf.mjs"] }, join(home, "flow")) };
}

describe("a workflow's shelf", () => {
  it("is filled by a workflow that saves its work in the same folder", () => {
    const { home, workflow } = made({ items: [] });
    const studio = parseWorkflow({ id: "studio", name: "Studio", steps: [step], saves: ["../saved"] }, join(home, "studio"));
    const other = parseWorkflow({ id: "other", name: "Other", steps: [step], saves: ["../elsewhere"] }, join(home, "other"));
    const all = [studio, workflow, other];
    expect(all.map((one) => shelfFor(one, all))).toEqual(["films", "films", null]);
  });

  it("is empty for a workflow without one", async () => {
    expect(parseWorkflow({ id: "daily", name: "Daily", steps: [step] }, "/w").shelf).toEqual([]);
    expect(await readShelf(parseWorkflow({ id: "daily", name: "Daily", steps: [step] }, "/w"))).toEqual({ items: [] });
  });

  it("lists what its program says, cut to what the page shows", async () => {
    const { home, workflow } = made({
      items: [
        { id: "one", title: "The first film", state: "next", note: "Goes out tonight", at: "2026-12-19T08:00:00Z", due: "2026-12-20T20:00:00Z", points: { hook: 74, picture: "high" }, picture: join("..", "saved", "one", "cover.jpg"), film: "../saved/one/film.mp4", links: [{ name: "YouTube", url: "https://example.org/a" }, { name: "Bad", url: "javascript:alert(1)" }] },
        { id: "one", title: "The same again" },
        { id: "../two", title: "A name that is a path" },
        { id: "three", state: "burning" },
      ],
    });
    const { items } = await readShelf(workflow);
    expect(items).toEqual([
      { id: "one", title: "The first film", state: "next", note: "Goes out tonight", at: "2026-12-19T08:00:00.000Z", due: "2026-12-20T20:00:00.000Z", moves: false, points: [{ name: "hook", value: 74 }], picture: true, film: true, links: [{ name: "YouTube", url: "https://example.org/a" }] },
      { id: "three", title: "three", state: "ready", note: "", at: null, due: null, moves: false, points: [], picture: false, film: false, links: [] },
    ]);
    expect(await fileOf(workflow, "one", "film")).toMatch(/film\.mp4$/);
    expect(home.length).toBeGreaterThan(0);
  });

  it("shows no file from outside the folders where the workflow saves its work, and nothing but pictures and films", async () => {
    const { home, workflow } = made({ items: [{ id: "a", picture: join("..", "secret", "key.jpg"), film: "../saved/one/notes.txt" }, { id: "b", picture: "../saved/gone.jpg", film: "../saved" }] });
    expect((await readShelf(workflow)).items.map(({ picture, film }) => [picture, film])).toEqual([[false, false], [false, false]]);
    expect(await fileOf(workflow, "a", "picture")).toBeNull();
    expect(await fileOf(workflow, "nobody", "film")).toBeNull();
    expect(home.length).toBeGreaterThan(0);
  });

  it("gives a thing another time through the workflow's own program, which says what happened", async () => {
    const { home, workflow: still } = made({ items: [{ id: "one", moves: true }, { id: "two" }] });
    expect((await readShelf(still)).items.map(({ moves }) => moves)).toEqual([false, false]);
    await expect(moveItem(still, "one", "2026-12-20T20:00:00.000Z")).rejects.toThrow("can't be changed");
    const workflow = { ...still, move: ["node", "move.mjs", "--mine"] };
    expect((await readShelf(workflow)).items.map(({ moves }) => moves)).toEqual([true, false]);
    const says = (code: string) => writeFileSync(join(home, "flow", "move.mjs"), code);
    says("console.log(JSON.stringify({ said: process.argv.slice(2).join(' ') }));");
    expect(await moveItem(workflow, "one", "2026-12-20T20:00:00.000Z")).toBe("--mine one 2026-12-20T20:00:00.000Z");
    for (const bad of ["../one", "--all", "a b", ""]) await expect(moveItem(workflow, bad, "2026-12-20T20:00:00.000Z")).rejects.toThrow("can't be changed");
    says("console.log(JSON.stringify({ problem: 'It is out already.' }));");
    await expect(moveItem(workflow, "one", "2026-12-20T20:00:00.000Z")).rejects.toThrow("It is out already.");
    says("process.exit(1);");
    await expect(moveItem(workflow, "one", "2026-12-20T20:00:00.000Z")).rejects.toThrow("didn't answer");
  });

  it("says so when the program answers with something else", async () => {
    const { home, workflow } = made({});
    writeFileSync(join(home, "flow", "shelf.mjs"), "console.log('hello');");
    await expect(readShelf(workflow)).rejects.toThrow("didn't answer with a list");
  });
});
