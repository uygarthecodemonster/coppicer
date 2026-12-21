import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { baseRoom, domeRoom, filmDialog, isBaseRoom, isDomeRoom, isProject, projectRoom } from "../ui/base.js";

const step = (id: string, more: object = {}) => ({ id, title: `Step ${id}`, role: "", by: "agent", needs: [], state: "todo", asking: false, now: null, result: null, startedAt: null, endedAt: null, done: null, total: null, ...more });
const line = (id: string, more: object = {}) => ({ id, name: `Team ${id}`, about: `What ${id} is for`, on: true, at: null, after: null, next: null, project: null, figures: [], choices: [], shelf: false, fills: null, nodes: [step("a"), step("b", { by: "code" })], run: null, history: [], runs: 0, ...more });
const home = (more: object = {}) => ({ hold: false, needs: [], workflows: [line("news"), line("post")], away: [], today: [], tokensToday: 1200, claude: null, ...more });
const day = (more: object = {}) => ({ day: "2026-01-05", runs: 0, good: 0, tokens: 0, ...more });
const counted = (id: string, more: object = {}) => ({ id, name: `Team ${id}`, runs: 0, over: 0, good: 0, seconds: null, tokens: 0, days: [day()], ...more });
const numbers = (more: object = {}) => ({ workflows: [counted("news", { runs: 4, over: 4, good: 3, seconds: 120, tokens: 5000 }), counted("post")], days: [day(), day({ runs: 4, good: 3, tokens: 5000 })], runs: [], troubles: [], ...more });
const text = (room: unknown) => (room as { text: string }).text;
const base = (id: string, more: object = {}) => text(baseRoom(id, { home: home(), numbers: numbers(), look: { rack: {} }, rules: null, detail: null, ...more }));
const dome = (id: string, workflow: string, more: object = {}) => text(domeRoom(id, workflow, { home: home(), numbers: numbers(), look: { rack: {} }, rules: null, detail: null, ...more }));
const run = (state: string, more: object = {}) => ({ id: "r1", workflow: "news", state, startedAt: "2026-01-05T08:00:00Z", endedAt: null, handoffs: 0, tokens: 1200, now: null, ...more });

const project = (name: string, more: object = {}) => text(projectRoom(name, { home: home(), numbers: numbers(), look: { rack: {} }, rules: null, detail: null, ...more }));
const own = (name: string, value: string, more: object = {}) => ({ name, value, at: null, yours: false, ...more });

/** The rooms ask how big the window is, to know how much of them fits. */
const sized = (width: number, height: number) => vi.stubGlobal("window", { innerWidth: width, innerHeight: height });

beforeEach(() => sized(1872, 1062));
afterEach(() => vi.unstubAllGlobals());

describe("the rooms of the base", () => {
  it("knows its rooms and those of a dome by the address", () => {
    expect(["control", "numbers", "history", "workshop"].every(isBaseRoom)).toBe(true);
    expect(["now", "history", "shelf", "numbers", "dials"].every(isDomeRoom)).toBe(true);
    expect([isBaseRoom("dials"), isDomeRoom("control"), isDomeRoom(undefined)]).toEqual([false, false, false]);
  });

  it("has the ship's decks as its menu, and says which room this is", () => {
    const room = base("numbers");
    for (const path of ["/base/control", "/base/numbers", "/base/history", "/base/workshop"]) expect(room).toContain(`href="${path}"`);
    expect(room).toMatch(/href="\/base\/numbers" data-bit data-deck="numbers" data-on="yes"[^>]*aria-current="page"/);
    expect(room.match(/aria-current/g)).toHaveLength(1);
    expect(room).toContain('data-tone="numbers"');
    expect(room).toContain("THE BASE");
  });

  it("says one thing first: whether something needs the operator", () => {
    expect(base("control")).toContain("All is well.");
    expect(base("control", { home: home({ hold: true }) })).toContain("Everything waits.");
    const late = { kind: "late", run: null, workflow: "news", name: "Team news", doneBy: "08:00" };
    expect(base("control", { home: home({ hold: true, needs: [late] }) })).toContain("One thing needs you.");
    expect(base("control", { home: home({ needs: [late, { ...late, workflow: "post" }] }) })).toContain("2 things need you.");
    const days = [day({ tokens: 4000 }), day({ tokens: 3_000_000 }), day(), day({ tokens: 2_000_000 }), day({ tokens: 99 })];
    expect(base("control", { numbers: numbers({ days }) })).toContain("a usual day has 2.0M");
    expect(base("control", { numbers: numbers({ days: [day({ tokens: 5 })] }) })).not.toContain("a usual day");
  });

  it("has one line for every project: what it does, how its last runs went, and its own number", () => {
    const runs = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, workflow: "news", state: i === 0 ? "failed" : "done", startedAt: `2026-01-05T08:${String(10 + i)}:00Z`, endedAt: null }));
    const room = base("control", { home: home({ workflows: [
      line("cut", { project: "Films & more", figures: [own("films ready", "3"), own("views this week", "9,832")], history: runs.slice(0, 2) }),
      line("news", { run: run("working"), nodes: [step("a", { state: "working" })], history: runs, figures: [own("the site", "is up")] }),
      line("post", { project: "Films & more", figures: [own("titles wait for you", "2", { yours: true })] }),
      line("<b>x"),
    ] }) });
    expect(room.match(/class="row" data-key/g)).toHaveLength(3);
    expect(room).toContain('href="/p/Films%20%26%20more"');
    expect(room).toContain('href="/w/news/now"');
    // Whoever works is above whoever rests.
    expect(room.indexOf("Team news is at work")).toBeLessThan(room.indexOf("Films &amp; more"));
    expect(room).toContain("1 of 3 projects is at work");
    expect(room).toContain("<u>2</u> titles wait for you");
    expect(room).not.toContain("films ready");
    expect(room).toContain("the site <u>is up</u>");
    expect(room).toContain("Team &lt;b&gt;x");
    // Only the last ten runs, the oldest first.
    expect(room).not.toContain('data-key="r0"></i><i class="g" data-key="r1"></i><i class="g" data-key="r2"');
    expect(room.indexOf('data-key="r2"')).toBeLessThan(room.indexOf('data-key="r11"'));
    expect(room).toMatch(/Its own number/);
  });

  it("says in plain words what waits for the operator, each with the one thing to do", () => {
    const at = { run: "r1", workflow: "news", name: "Team news", step: "a", title: "Editor", since: "2026-01-05T08:00:00Z" };
    const card = (need: object) => base("control", { home: home({ needs: [need] }) });
    expect(card({ kind: "question", ...at, ask: { key: "k", question: "Red or <white>?", options: ["Red"] } })).toMatch(/Team news asks you<\/h1><p>Red or &lt;white&gt;\?<\/p><a class="plate y" href="\/r\/r1\/a">Answer/);
    expect(card({ kind: "stuck", ...at, reason: "No paper" })).toMatch(/is stuck<\/h1><p>No paper<\/p><a class="plate y" href="\/r\/r1\/a">Look at it/);
    expect(card({ kind: "unsaved", run: "r1", workflow: "news", name: "Team news", folder: "/x", reason: "The disk is full." })).toMatch(/save its work<\/h1><p>[^<]*The disk is full\./);
    expect(card({ kind: "late", run: null, workflow: "news", name: "Team news", doneBy: "08:00" })).toMatch(/data-do="start"[^>]*data-workflow="news"/);
    expect(card({ kind: "claude", path: "/c/1", name: "Roses", question: "Which one?" })).toMatch(/Roses asks you<\/h1><p>Which one\?<\/p><a class="plate y" href="\/c\/1">/);
    const broken = card({ kind: "broken", folder: "draft", message: '"role" in step 1 is too long.' });
    expect(broken).toContain("t start</h1><p>Its file has a mistake: &quot;role&quot; in step 1 is too long.</p>");
    expect(broken).toMatch(/data-do="copy-text"[^>]*data-text="[^"]*workflows\/draft\/workflow\.json/);
  });

  it("shows as many cards as fit, and says how many more wait", () => {
    const needs = ["a", "b", "c", "d"].map((folder) => ({ kind: "broken", folder, message: "Wrong." }));
    expect(base("control", { home: home({ needs }) }).match(/class="call"/g)).toHaveLength(3);
    expect(base("control", { home: home({ needs }) })).toContain("1 more waits behind these");
    sized(1280, 720);
    expect(base("control", { home: home({ needs }) })).toContain("2 more wait behind these");
  });

  it("says what went wrong lately, and leads to where it was", () => {
    const room = base("numbers", { numbers: numbers({ troubles: [{ at: "2026-01-05T08:00:00Z", run: "r7", step: "sound", name: "Team news", title: "Sound", text: "No voice", fixed: false }] }) });
    expect(room).toContain('href="/r/r7/sound"');
    expect(room).toContain("Team news, Sound</span>: No voice");
    expect(room).toContain(">open<");
    expect(base("numbers")).toContain("Nothing went wrong lately.");
    expect(base("numbers")).toContain("75%");
    expect(base("numbers")).toContain("2 min");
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

describe("the page of a project", () => {
  const films = { workflows: [
    line("cut", { project: "Films", figures: [own("films ready", "3"), own("goes out next", "", { at: "2020-03-05T20:00:00Z" })], run: run("working"), nodes: [step("a", { state: "working" })] }),
    line("news"),
    line("post", { project: "Films", on: false, figures: [own("views", "1"), own("likes", "2"), own("titles wait for you", "4", { yours: true })] }),
  ] };

  it("is there for a project that has a workflow, and for no other name", () => {
    expect([isProject(home(films), "Films"), isProject(home(films), "Team news"), isProject(home(films), "")]).toEqual([true, false, false]);
  });

  it("shows its own numbers, first what waits for the operator, and its own workflows", () => {
    const room = project("Films", { home: home(films) });
    expect(room).toContain("2 workflows");
    expect([...room.matchAll(/<\/u><em>([^<]+)</g)].map(([, name]) => name)).toEqual(["titles wait for you", "films ready", "goes out next", "views"]);
    expect(room).toMatch(/5 Mar \d\d:00<\/u><em>goes out next/);
    expect(room).toContain("at work: Step a");
    expect(room).toContain("switched off");
    expect(room).not.toContain("Team news");
  });

  it("has its workflows as its menu, and is on the way back from each of them", () => {
    const room = project("Films", { home: home(films) });
    expect(room).toMatch(/href="\/p\/Films" data-bit data-deck="control" data-on="yes"/);
    expect(room).toMatch(/href="\/w\/cut\/now" data-bit data-deck="now" data-on="no"/);
    expect(dome("now", "cut", { home: home(films) })).toContain('<a href="/p/Films">FILMS</a>');
    expect(dome("now", "news", { home: home(films) })).not.toContain("/p/");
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
    expect(dome("numbers", "news", { home: home({ workflows: [line("news", { figures: [own("films ready", "3")] })] }) })).toMatch(/>3<\/span><em>films ready/);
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
    expect(card).not.toContain("Change the time");
  });

  it("offers another time, in the time of this computer, when it has one that can be changed", () => {
    const due = new Date(2026, 11, 20, 21, 5).toISOString();
    const one = { id: "f1", title: "A film", state: "next", note: "", at: null, due, moves: true, points: [], picture: false, film: false, links: [] };
    const card = text(filmDialog("post", one));
    expect(card).toContain('data-do="move" data-workflow="post" data-item="f1"');
    expect(card).toContain('value="2026-12-20T21:05"');
    expect(text(filmDialog("post", { ...one, moves: false }))).not.toContain("Change the time");
  });
});

describe("a desk of papers", () => {
  const paper = (id: string, state: string, more: object = {}) => ({ id, title: `Fix ${id}`, state, note: `About ${id}`, at: "2026-12-21T00:25:00Z", due: null, moves: false, points: [{ name: "tests still pass", value: 16077 }], picture: false, film: false, page: false, aside: false, links: [], ...more });
  const items = [paper("f1", "next", { page: true, aside: true, links: [{ name: "Issue", url: "https://example.org/1" }] }), paper("f2", "held", { page: true }), paper("f3", "out"), paper("f4", "done"), paper("f5", "away")];

  it("shows first what waits for the operator, with its report and a way to put it aside, then what was sent, accepted and let go", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ items }) }));
    const { readKept } = await import("../ui/kept.js");
    await readKept("solver");
    const solver = line("solver", { shelf: true, keeps: "papers", fills: "solver" });
    const room = dome("shelf", "solver", { home: home({ workflows: [solver] }) });
    expect(room).toContain("Your desk");
    expect(room).toContain('href="/w/solver/shelf"');
    expect(room).toMatch(/>Desk</);
    const order = ["On your desk", "Fix f2", "Fix f1", "Sent", "Fix f3", "Accepted", "Fix f4", "Let go", "Fix f5"].map((one) => room.indexOf(one));
    expect(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1]!))).toBe(true);
    expect(room).toMatch(/data-do="open-page"\s+data-workflow="solver"\s+data-item="f1"/);
    expect(room).toMatch(/data-do="ask-aside"\s+data-workflow="solver"\s+data-item="f1"/);
    expect(room.match(/data-do="ask-aside"/g)).toHaveLength(1);
    expect(room).toContain("16,077");
    expect(room).toContain("Your turn: somebody answered");
    // Two wait for the operator: one on the desk and one that somebody answered.
    expect(room).toMatch(/<u class="y">2<\/u><em>wait for you<\/em>/);
    vi.unstubAllGlobals();
  });
});
