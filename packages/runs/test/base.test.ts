import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { baseRoom, domeRoom, filmDialog, isBaseRoom, isDomeRoom } from "../ui/base.js";

const step = (id: string, more: object = {}) => ({ id, title: `Step ${id}`, role: "", by: "agent", needs: [], state: "todo", asking: false, now: null, result: null, startedAt: null, endedAt: null, done: null, total: null, ...more });
const line = (id: string, more: object = {}) => ({ id, name: `Team ${id}`, about: `What ${id} is for`, on: true, at: null, after: null, next: null, choices: [], shelf: false, fills: null, nodes: [step("a"), step("b", { by: "code" })], run: null, history: [], runs: 0, ...more });
const home = (more: object = {}) => ({ hold: false, needs: [], workflows: [line("news"), line("post")], away: [], today: [], tokensToday: 1200, claude: null, ...more });
const day = (more: object = {}) => ({ day: "2026-01-05", runs: 0, good: 0, tokens: 0, ...more });
const counted = (id: string, more: object = {}) => ({ id, name: `Team ${id}`, runs: 0, over: 0, good: 0, seconds: null, tokens: 0, days: [day()], ...more });
const numbers = (more: object = {}) => ({ workflows: [counted("news", { runs: 4, over: 4, good: 3, seconds: 120, tokens: 5000 }), counted("post")], days: [day(), day({ runs: 4, good: 3, tokens: 5000 })], runs: [], troubles: [], ...more });
const text = (room: unknown) => (room as { text: string }).text;
const base = (id: string, more: object = {}) => text(baseRoom(id, { home: home(), numbers: numbers(), look: { rack: {} }, rules: null, detail: null, ...more }));
const dome = (id: string, workflow: string, more: object = {}) => text(domeRoom(id, workflow, { home: home(), numbers: numbers(), look: { rack: {} }, rules: null, detail: null, ...more }));
const run = (state: string, more: object = {}) => ({ id: "r1", workflow: "news", state, startedAt: "2026-01-05T08:00:00Z", endedAt: null, handoffs: 0, tokens: 1200, now: null, ...more });

/** The dials ask how big the window is, to know how many of them fit. */
const sized = (width: number, height: number) => vi.stubGlobal("window", { innerWidth: width, innerHeight: height });

afterEach(() => vi.unstubAllGlobals());

describe("the rooms of the base", () => {
  it("knows its rooms and those of a dome by the address", () => {
    expect(["control", "shelves", "numbers", "history", "workshop", "crew"].every(isBaseRoom)).toBe(true);
    expect(["now", "history", "shelf", "numbers", "dials"].every(isDomeRoom)).toBe(true);
    expect([isBaseRoom("dials"), isDomeRoom("control"), isDomeRoom(undefined)]).toEqual([false, false, false]);
  });

  it("has the ship's decks as its menu, and says which room this is", () => {
    const room = base("numbers");
    for (const path of ["/base/control", "/base/shelves", "/base/numbers", "/base/history", "/base/workshop", "/base/crew"]) expect(room).toContain(`href="${path}"`);
    expect(room).toMatch(/href="\/base\/numbers" data-bit data-deck="numbers" data-on="yes"[^>]*aria-current="page"/);
    expect(room.match(/aria-current/g)).toHaveLength(1);
    expect(room).toContain('data-tone="numbers"');
    expect(room).toContain("THE BASE");
  });

  it("counts every workflow in mission control, and all of them together", () => {
    const room = base("control", { home: home({ workflows: [line("news", { next: "2026-01-05T20:00:00Z", run: run("working"), nodes: [step("a", { state: "working" })] }), line("post", { on: false })] }) });
    expect(room).toContain("works: Step a");
    expect(room).toContain("switched off");
    expect(room).toContain("75%");
    expect(room).toContain("2 min");
    expect(room).toContain("Nothing went wrong lately.");
    expect(room).toContain('href="/w/news/now"');
    expect(base("control", { home: home({ workflows: [line("<b>x")] }), numbers: numbers({ workflows: [] }) })).toContain("Team &lt;b&gt;x");
  });

  it("says what went wrong lately, and leads to where it was", () => {
    const room = base("control", { numbers: numbers({ troubles: [{ at: "2026-01-05T08:00:00Z", run: "r7", step: "sound", name: "Team news", title: "Sound", text: "No voice", fixed: false }] }) });
    expect(room).toContain('href="/r/r7/sound"');
    expect(room).toContain("Team news, Sound: No voice");
    expect(room).toContain(">open<");
  });

  it("warns in its bar when somebody needs the operator, and says when everything waits", () => {
    expect(base("control")).toContain("Needs you <u>nothing</u>");
    expect(base("control", { home: home({ needs: [{ run: "r1" }], hold: true }) })).toMatch(/data-do="next-need">Needs you <u>1<\/u>/);
    expect(base("control", { home: home({ hold: true }) })).toContain("Everything <u>waits</u>");
  });

  it("lists every run in the history, and each one leads to its page", () => {
    const runs = [{ id: "r2", workflow: "news", name: "Team news", state: "failed", startedAt: "2026-01-05T08:00:00Z", endedAt: "2026-01-05T08:03:00Z", tokens: 900 }, { id: "r1", workflow: "post", name: "Team post", state: "done", startedAt: "2026-01-04T08:00:00Z", endedAt: "2026-01-04T08:00:40Z", tokens: 0 }];
    const room = base("history", { numbers: numbers({ runs }) });
    expect(room).toContain('href="/r/r2"');
    expect(room).toContain("Went wrong");
    expect(room).toContain("3 min");
    expect(room).toContain("40 s");
    expect(dome("history", "post", { numbers: numbers({ runs }) })).not.toContain('href="/r/r2"');
    expect(base("history")).toContain("Nothing has run yet.");
  });

  it("holds the rules, the lever for everything and what was put away in the workshop", () => {
    const rules = { rules: [{ id: 4, text: "Say king", workflow: "news", workflowName: "Team news", stepTitle: null, undoneAt: null }, { id: 3, text: "Old one", workflow: null, workflowName: null, stepTitle: null, undoneAt: "2026-01-04T08:00:00Z" }], workflows: [{ id: "news", name: "Team news" }] };
    const room = base("workshop", { rules, home: home({ away: [{ id: "old", name: "Old team", runs: 2, gone: false }] }) });
    expect(room).toContain("Say king");
    expect(room).not.toContain("Old one");
    expect(room).toMatch(/data-do="undo"\s+data-change="4"/);
    expect(room).toContain('<form class="add" data-do="rule">');
    expect(room).toMatch(/data-do="hold" data-on="yes"/);
    expect(base("workshop", { rules, home: home({ hold: true }) })).toMatch(/data-do="hold" data-on="no"/);
    expect(room).toMatch(/data-do="hide"[^>]*data-workflow="old" data-on="no"/);
  });
});

describe("the rooms of a colony", () => {
  it("gives everybody a desk, and says who works, who asks and who is done", () => {
    const nodes = [step("a", { state: "ok", result: "A list", startedAt: "2026-01-05T08:00:00Z", endedAt: "2026-01-05T08:00:07Z" }), step("b", { state: "working", by: "code", now: "Counts the words", startedAt: "2026-01-05T08:00:07Z" }), step("c")];
    const room = dome("now", "news", { home: home({ workflows: [line("news", { run: run("working"), nodes }), line("post")] }) });
    expect(room.match(/data-bit data-state="(\w+)" data-code="(\w+)"/g)).toEqual(['data-bit data-state="done" data-code="no"', 'data-bit data-state="live" data-code="yes"', 'data-bit data-state="todo" data-code="no"']);
    expect(room).toContain("Counts the words");
    expect(room).toContain('href="/r/r1/b"');
    expect(room).toContain("7 s");
    expect(room).toContain("A list");
    expect(room).toMatch(/data-do="pause"[^>]*data-run="r1"/);
    expect(room).toMatch(/data-do="ask-stop"/);
    expect(room).not.toMatch(/data-do="ask-start"/);
  });

  it("offers to start a colony that rests, and asks which way when it has choices", () => {
    expect(dome("now", "news")).toMatch(/data-do="ask-start"[^>]*data-workflow="news"/);
    expect(dome("now", "news")).toContain("What news is for");
    expect(dome("now", "news", { home: home({ workflows: [line("news", { choices: [{ id: "x", title: "X" }] })] }) })).toMatch(/data-do="choose"/);
    expect(dome("now", "news", { home: home({ workflows: [line("news", { run: run("paused") })] }) })).toMatch(/data-do="resume"/);
  });

  it("has its five floors as its menu, with its own colour for the lift", () => {
    sized(1480, 915);
    const room = dome("dials", "post", { detail: { workflow: { id: "post", name: "Team post", on: true, at: null, after: null, settings: [] }, changes: [], hidden: false } });
    for (const floor of ["now", "history", "shelf", "numbers", "dials"]) expect(room).toContain(`href="/w/post/${floor}"`);
    expect(room).toMatch(/data-lift="#[0-9a-f]{6}"/);
    expect(room).toContain("TEAM POST");
  });

  it("shows its own numbers", () => {
    const room = dome("numbers", "news");
    expect(room).toContain("75%");
    expect(room).toContain("5.0k");
    expect(dome("numbers", "post")).toContain(">0<");
  });
});

describe("the dials of a colony", () => {
  const settings = [
    { id: "films", title: "Films a night", about: "How many", kind: "number", min: 0, max: 4, unit: "", value: 3, options: [] },
    { id: "stop", title: "Stop at", about: "Of the week", kind: "number", min: 50, max: 100, unit: "%", value: 80, options: [] },
    { id: "posts", title: "Posts at", about: "", kind: "times", min: null, max: null, unit: "", value: "09:00, 21:00", options: [] },
    { id: "covers", title: "Covers", about: "", kind: "switch", min: null, max: null, unit: "", value: true, options: [] },
    { id: "mood", title: "Mood", about: "", kind: "choice", min: null, max: null, unit: "", value: "calm", options: [{ id: "calm", title: "Calm" }, { id: "quick", title: "Quick" }] },
  ];
  const detail = (more: object = {}) => ({ workflow: { id: "news", name: "Team news", on: true, at: "08:15, 21:15", after: null, settings, ...more }, changes: [], hidden: false });
  const room = (more: object = {}, look: object = { rack: {} }) => dome("dials", "news", { detail: detail(more), look });

  it("has a clock for every start, and buttons that save a change at once", () => {
    sized(1920, 1300);
    const all = room();
    expect(all).toMatch(/data-times="at" data-was="08:15, 21:15"/);
    expect(all).toMatch(/name="h"[^>]*value="08"[^>]*><input name="m"[^>]*value="15"/);
    expect(all).toContain(`data-field="at" data-value="${JSON.stringify("21:15").replaceAll('"', "&quot;")}"`);
    expect(all).toContain('data-field="on" data-value="false"');
    expect(all).toContain('data-field="setting:covers" data-value="false"');
    expect(all).toContain('data-field="setting:films" data-value="4"');
    expect(all).toContain('data-field="setting:films" data-value="2"');
    expect(all).toContain('data-field="setting:stop" data-value="82.5"');
    expect(all).toContain('data-fur="stock" data-count="3" data-of="4"');
    expect(all).toContain('data-fur="gauge" data-level="0.6"');
    expect(all).toContain(`data-field="setting:mood" data-value="${JSON.stringify("quick").replaceAll('"', "&quot;")}"`);
    expect(all).not.toContain("More dials");
    expect(all).toContain('href="/w/news/settings"');
  });

  it("never takes the last time of a setting away, but a workflow may start by hand", () => {
    sized(1920, 1300);
    const one = room({ at: "08:15", settings: [{ ...settings[2], value: "09:00" }] });
    expect(one).toContain('data-field="at" data-value="null"');
    expect(one).not.toContain('data-field="setting:posts" data-value="null"');
    expect(room({ at: null })).toContain("It only starts by hand");
  });

  it("turns the page when the room is too small for every dial", () => {
    sized(1280, 720);
    const first = room();
    expect(first).toContain("More dials › 1 of 3");
    expect(first).not.toContain("Films a night");
    const second = room({}, { rack: {}, dial: 1 });
    expect(second).toContain("More dials › 2 of 3");
    expect(second).toContain("Films a night");
    expect(room({}, { rack: {}, dial: 3 })).toContain("More dials › 1 of 3");
  });
});

describe("a thing from a shelf", () => {
  it("opens big, with its film to play", () => {
    const one = { id: "f1", title: "A <film>", state: "next", note: "It has its time", at: null, due: null, points: [{ name: "hook", value: 8 }], picture: true, film: true, links: [] };
    const card = text(filmDialog("post", one));
    expect(card).toContain("A &lt;film&gt;");
    expect(card).toContain('<video src="/api/workflows/post/shelf/f1/film"');
    expect(card).toContain('poster="/api/workflows/post/shelf/f1/picture"');
  });
});
