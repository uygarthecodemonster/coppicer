import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { baseRoom, domeRoom } from "../ui/base.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { everywhere } from "../ui/commands.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { listOf, pickedOf, pickRoom, sizeOf, toggled } from "../ui/pick.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { small } from "../ui/small.js";

const MB = 2 ** 20;
const thing = (id: string, more: object = {}) => ({ id, title: `Thing ${id}`, about: null, how: "deleted", bytes: 100 * MB, part: "Safe", picked: true, ...more });
const need = (more: object = {}) => ({
  kind: "question", run: "r1", workflow: "clean", name: "Cleaning", step: "ask", title: "Doorkeeper", since: "2026-12-22T12:00:00Z",
  ask: { key: "go", at: "2026-12-22T12:00:00Z", question: "3.6 GB can go. Pick what you don't need.", options: ["Delete what I picked", "Keep everything"], danger: true, pick: [thing("a"), thing("b", { title: "<b>" }), thing("c", { part: "You decide", picked: false, bytes: 2048 * MB })], ...more },
});
const node = { id: "ask", title: "Doorkeeper", role: "", by: "code", needs: [], state: "working", asking: true, now: null, result: null, startedAt: null, endedAt: null, done: null, total: null, helpers: 0, acts: "" };
const home = (needs: object[]) => ({
  hold: false, needs, away: [], today: [], tokensToday: 0, claude: null,
  workflows: [{ id: "clean", name: "Cleaning", about: "", on: true, at: null, after: null, next: null, project: null, figures: [], choices: [], shelf: false, fills: null, nodes: [node], run: { id: "r1", workflow: "clean", state: "asking", startedAt: "2026-12-22T12:00:00Z", endedAt: null, handoffs: 0, tokens: 0, now: null }, history: [], runs: 1 }],
});
const text = (content: unknown) => (content as { text: string }).text;
const main = (room: string) => /<button[^>]*data-do="answer-picked"[^>]*>/.exec(room)?.[0] ?? "";

beforeEach(() => void vi.stubGlobal("window", { innerWidth: 1872, innerHeight: 1062 }));
afterEach(() => void vi.unstubAllGlobals());

describe("a list to pick from", () => {
  it("starts with what the program ticked, and keeps what the operator changed", () => {
    const one = need();
    expect(pickedOf({}, one)).toEqual(["a", "b"]);
    const without = toggled({}, one, "a");
    expect(pickedOf(without, one)).toEqual(["b"]);
    expect(pickedOf(toggled(without, one, "c"), one)).toEqual(["b", "c"]);
    // The same step asks again another day: that is another list.
    expect(pickedOf(without, need({ at: "2026-12-23T12:00:00Z" }))).toEqual(["a", "b"]);
  });

  it("says what goes with the button, in numbers", () => {
    const room = text(pickRoom(need(), {}));
    expect(room).toContain("<h1 class=\"y\">3.6 GB can go.</h1><p>Pick what you don&#39;t need.</p>");
    expect(room).toMatch(/2 of 3 things picked, <span class="g">200 MB<\/span>/);
    expect(room.match(/aria-checked="true"/g)).toHaveLength(2);
    expect(room).toMatch(/<span>You decide<\/span><span class="m">2\.0 GB<\/span>/);
    expect(room).toContain("&lt;b&gt;");
    expect(main(room)).toContain('class="plate r"');
    expect(main(room)).not.toContain("disabled");
  });

  it("can't be sent while nothing is picked", () => {
    const none = { "r1/ask/2026-12-22T12:00:00Z": [] };
    const room = text(pickRoom(need(), none));
    expect(room).toContain("Nothing is picked");
    expect(main(room)).toContain("disabled");
    expect(room).toMatch(/data-do="answer"[^>]*data-choice="Keep everything"/);
  });

  it("is drawn in the room of its workflow, and only there", () => {
    const data = { home: home([need()]), numbers: { workflows: [], days: [], runs: [], troubles: [] }, look: { rack: {}, picks: {} }, rules: null, detail: null };
    expect(listOf(data.home, "r1")).toBeTruthy();
    expect(listOf(data.home, "r2")).toBeUndefined();
    expect(text(domeRoom("now", "clean", data))).toMatch(/<main class="hall pick dome">.*data-do="answer-picked"/s);
    const others = [text(baseRoom("control", { ...data, numbers: { ...data.numbers, days: [{ tokens: 0, runs: 0, good: 0 }] } })), text(small(data.home))];
    for (const page of others) {
      expect(page).toContain("Open the list");
      expect(page).toContain("/w/clean/now");
      expect(page).not.toMatch(/Delete what I picked|data-do="answer/);
    }
    const commands = everywhere(data.home) as { label: string; data: { path?: string } }[];
    expect(commands.some(({ label }) => label.startsWith("Answer"))).toBe(false);
    expect(commands[0]?.data.path).toBe("/w/clean/now");
  });

  it("is gone with its question", () => {
    const data = { home: home([]), numbers: { workflows: [], days: [], runs: [], troubles: [] }, look: { rack: {}, picks: {} }, rules: null, detail: null };
    expect(text(domeRoom("now", "clean", data))).toContain('<main class="hall now dome">');
  });

  it("counts as Windows does", () => {
    expect([900, 72 * MB, 999 * MB, 1000 * MB, 2051 * MB].map(sizeOf)).toEqual(["1 KB", "72 MB", "999 MB", "1.0 GB", "2.0 GB"]);
  });
});
