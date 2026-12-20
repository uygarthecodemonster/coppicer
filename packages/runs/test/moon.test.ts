import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { plan, seat } from "../ui/moon/camps.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { days } from "../ui/moon/days.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { hub } from "../ui/moon/hub.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { THREE } from "../ui/moon/kit.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { SLOTS, rack } from "../ui/moon/rack.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { FEET, GATE, TOP, UNDER, WIDTH, aboard, wayTo } from "../ui/moon/ship.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { deskOf, levelOf, neighbours, teamsOf, thingsOf } from "../ui/moon/teams.js";

const step = (id: string, more: object = {}) => ({ id, title: id, role: "", by: "agent", needs: [], state: "todo", asking: false, now: null, ...more });
const line = (id: string, more: object = {}) => ({ id, name: `Team ${id}`, on: true, after: null, next: null, choices: [], nodes: [step("a"), step("b", { by: "code" })], run: null, history: [], runs: 0, ...more });
const session = (id: string, state: string, nodes = [step("lead", { title: "Claude", state: "working" })]) => ({ id, name: `Session ${id}`, path: `/c/${id}`, project: "p", state, live: state === "rest" ? null : { nodes } });
const home = (more: object = {}) => ({ hold: false, needs: [], workflows: [line("news"), line("post", { after: "news" }), line("watch")], away: [], today: [], tokensToday: 0, claude: null, ...more });

interface Team { id: string; tone: string; sub: string; colour: string; home: string; steps: { id: string; state: string; code: boolean; says: string }[] }
const ids = (teams: Team[]) => teams.map(({ id }) => id);

describe("the camps on the Moon", () => {
  it("puts whoever goes on with a result next to whoever made it, and keeps that order when somebody starts", () => {
    const list = [line("post", { after: "news" }), line("watch"), line("news")];
    expect(neighbours(list).map(({ id }: { id: string }) => id)).toEqual(["watch", "news", "post"]);
    const busy = list.map((one) => (one.id === "news" ? { ...one, run: { id: "r1", state: "working" } } : one));
    expect(neighbours(busy).map(({ id }: { id: string }) => id)).toEqual(["watch", "news", "post"]);
  });

  it("says who works, who needs the operator, and what comes next", () => {
    const nodes = [step("a", { state: "ok" }), step("b", { state: "working", now: "Counting trees" })];
    const of = (more: object) => (teamsOf(home({ workflows: [line("news", { run: { id: "r1", state: "working" }, nodes, ...more })] })) as Team[])[0]!;
    expect(of({})).toMatchObject({ tone: "live", sub: "b: Counting trees", home: "/r/r1" });
    expect(of({}).steps.map(({ state }) => state)).toEqual(["done", "live"]);
    expect(of({ run: { id: "r1", state: "asking" }, nodes: [step("a", { state: "working", asking: true })] })).toMatchObject({ tone: "ask", sub: "a needs you" });
    expect(of({ run: { id: "r1", state: "stuck" }, nodes: [step("a", { state: "stuck" })] })).toMatchObject({ tone: "wrong", sub: "a is stuck" });
    expect(of({ run: { id: "r1", state: "paused" } })).toMatchObject({ tone: "", sub: "Paused" });
    expect(of({ run: { id: "r1", state: "stopped" }, nodes: [step("a", { state: "stuck" })] })).toMatchObject({ tone: "", sub: "Stopped" });
    expect(of({ run: null, nodes: [step("a")] })).toMatchObject({ sub: "Starts by hand", home: "/w/news" });
  });

  it("knows which teams are at work and which ones rest", () => {
    const rest = (state: string | null) => (teamsOf(home({ workflows: [line("news", { run: state && { id: "r1", state } })] })) as { awake: boolean }[])[0]!.awake;
    expect(["working", "asking", "stuck"].map(rest)).toEqual([true, true, true]);
    expect([null, "paused", "pausing", "done", "failed", "stopped"].map(rest)).toEqual([false, false, false, false, false, false]);
    const claude = { sessions: [session("1", "working"), session("2", "rest")] };
    expect((teamsOf(home({ workflows: [], claude }), null, { kept: ["2"] }) as { awake: boolean }[]).map(({ awake }) => awake)).toEqual([false, true]);
  });

  it("shows the run on the screen as it was, also an older one", () => {
    const view = { run: { id: "old", workflow: "news", state: "working", steps: [step("a", { state: "working" })] } };
    expect((teamsOf(home(), view) as Team[])[0]).toMatchObject({ path: "/r/old", tone: "live" });
  });

  it("gives busy sessions a camp, and lets them keep it when they rest", () => {
    const claude = { sessions: [session("1", "working"), session("2", "rest"), session("3", "asking"), session("4", "working"), session("5", "working")] };
    expect(ids(teamsOf(home({ workflows: [], claude })))).toEqual(["c/1", "c/3", "c/4"]);
    expect(ids(teamsOf(home({ workflows: [], claude: { sessions: [session("1", "rest"), session("2", "working")] } }), null, { kept: ["1"] }))).toEqual(["c/1", "c/2"]);
    expect(ids(teamsOf(home({ claude }), null, { show: "own" }))).toEqual(["news", "post", "watch"]);
  });

  it("never draws more of a big swarm than a camp has room for, and those at work first", () => {
    const nodes = [step("lead"), ...Array.from({ length: 40 }, (_, i) => step(`s${i}`, { state: i === 39 ? "working" : "ok" }))];
    const [team] = teamsOf(home({ workflows: [], claude: { sessions: [session("1", "working", nodes)] } })) as Team[];
    expect(team!.steps).toHaveLength(12);
    expect(team!.steps.slice(0, 2).map(({ id }) => id)).toEqual(["lead", "s39"]);
  });

  it("chooses a tool that fits the work, and always the same one", () => {
    expect([["Script writer", "desk"], ["Fact checker", "judge"], ["Trend scout", "telescope"], ["Uploader", "server"]].map(([title]) => deskOf({ id: "x", title, role: "" }))).toEqual(["desk", "judge", "telescope", "server"]);
    expect(deskOf({ id: "q7", title: "Bob", role: "" })).toBe(deskOf({ id: "q7", title: "Bob", role: "" }));
  });

  it("has room for many camps that don't touch each other", () => {
    const teams = Array.from({ length: 10 }, (_, i) => ({ id: String(i), steps: Array.from({ length: 6 + (i % 4) * 3 }, (_, k) => ({ id: String(k) })) }));
    const camps = plan(teams) as { x: number; z: number; r: number }[];
    for (const [i, a] of camps.entries()) for (const b of camps.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.r + b.r);
  });

  it("leaves everybody where they are when somebody joins or goes", () => {
    const team = (list: string[]) => ({ id: "t", room: 8, steps: list.map((id) => ({ id })) });
    const [camp] = plan([team(["a", "b", "c"])]);
    const where = () => Object.fromEntries((seat(camp) as { step: { id: string }; x: number }[]).map(({ step: { id }, x }) => [id, x]));
    const before = where();
    camp.team = team(["a", "c", "d"]);
    const after = where();
    expect([after.a, after.c]).toEqual([before.a, before.c]);
    expect(after.d).toBe(before.b);
  });
});

describe("the hub of a colony", () => {
  const of = (more: object = {}): string => {
    const lines = [line("news", more), line("post")];
    const [team] = teamsOf(home({ workflows: lines }));
    return (hub(team, lines[0], (id: string) => `Team ${id}`) as { text: string }).text;
  };
  const tools = (text: string) => [...text.matchAll(/data-tool="(\w+)"/g)].map(([, what]) => what);
  const run = (state: string, more: object = {}) => ({ id: "r1", workflow: "news", state, startedAt: "2026-01-05T08:00:00Z", endedAt: null, tokens: 1200, ...more });

  it("has the buttons that fit what the team does now", () => {
    expect(tools(of())).toEqual(["start", "workshop"]);
    expect(tools(of({ run: run("working") }))).toEqual(["pause", "stop", "telescope", "workshop"]);
    expect(tools(of({ run: run("paused") }))).toEqual(["start", "stop", "telescope", "workshop"]);
    expect(tools(of({ run: run("stuck") }))).toEqual(["stop", "telescope", "workshop"]);
    expect(tools(of({ run: run("done", { endedAt: "2026-01-05T08:10:00Z" }) }))).toEqual(["start", "telescope", "workshop"]);
  });

  it("says when it starts, and lets the operator change that", () => {
    expect(of({ after: "post" })).toContain("When Team post is done");
    expect(of({ at: "07:15" })).toContain('value="07:15"');
    expect(of({ at: "07:15" })).toContain("No fixed time");
    expect(of()).not.toContain("No fixed time");
    expect(of({ on: false })).toContain("Switch it on");
  });

  it("leads to everybody in it and to its earlier runs", () => {
    const text = of({ run: run("asking"), nodes: [step("a", { state: "working", asking: true }), step("b")], history: [run("asking"), run("done", { id: "r0" })] });
    for (const path of ["/r/r1/a", "/r/r1/b", "/r/r0"]) expect(text).toContain(`href="${path}"`);
    expect(text).toContain("a needs you");
    expect(of({ name: "<b>x" })).toContain("&lt;b&gt;x");
  });
});

describe("the ship", () => {
  it("has its ramp where somebody on the ground can get to it, away from its feet", () => {
    const [x, y, z] = GATE as [number, number, number];
    expect(y).toBe(0);
    expect(Math.hypot(x, z)).toBeGreaterThan(WIDTH + 1);
    for (const [fx, fz, r] of FEET as [number, number, number][]) expect(Math.hypot(x - fx, z - fz)).toBeGreaterThan(r + 2);
  });

  it("has a lane and a lift for each way, so that nobody walks through anybody", () => {
    const [up, down] = [wayTo(2, [1.75, 0.7], false), wayTo(2, [1.75, 0.7], true)] as number[][][];
    expect(up).toHaveLength(down!.length);
    up!.slice(0, -1).forEach(([x, , z], i) => expect(Math.hypot(x! - down![i]![0]!, z! - down![i]![2]!), `place ${i}`).toBeGreaterThan(1.2));
    expect(up!.at(-1)).toEqual(down!.at(-1));
    // It goes down all the way, and whoever walks under its end is kept out.
    const heights = up!.slice(0, 6).map(([, y]) => y!);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    for (const [x, z, r] of UNDER as [number, number, number][]) expect(Math.hypot(GATE[0]! - x, GATE[2]! - z)).toBeGreaterThan(r + 0.5);
  });

  it("is left again by everybody who goes in, however many they are, and a film that is carried gets to the shelf", () => {
    const teams = [{ id: "a", room: 12, awake: false, colour: "#fff", tools: [], steps: Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, desk: "desk", state: "done", needs: [] })) }];
    const [camp] = plan(teams) as { camp: object; places: { step: object }[]; x: number; z: number; door: number[]; rack: number[]; team: object }[];
    seat(camp);
    camp!.door = [camp!.x, camp!.z];
    camp!.rack = [camp!.x + 4, camp!.z + 4, 0];
    const people = camp!.places.map((place, seed) => ({ step: place.step, team: camp!.team, seed, camp, place, who: { pose() {}, paint() {} } })) as unknown as Record<string, number & number[][]>[];
    const living = days(new THREE.Scene(), people, { solid: [[0, 0, WIDTH], ...FEET, ...UNDER], sights: [], land: () => 0, front: () => 0 });
    const seen = { inside: new Set<unknown>(), longest: 0, films: 0, close: 0, put: 0 };
    const since = new Map<unknown, number>();
    for (let t = 0; t < 1800; t += 0.1) {
      if (Math.abs(t - 300) < 0.05) living.haul(people.find(living.able), { from: "desk", to: [camp!.x + 4, camp!.z + 4, 0], drop: () => (seen.put += 1) });
      living.draw(t, 0.1, { put() {} }, () => false);
      for (const one of people) {
        if (one.holds === ("film" as unknown)) seen.films += 1;
        if (!(one.way && one.leg! > 0)) {
          since.delete(one);
          continue;
        }
        seen.inside.add(one);
        if (!since.has(one)) since.set(one, t);
        seen.longest = Math.max(seen.longest, t - since.get(one)!);
        // On the ramp, nobody stands in somebody else who goes the same way.
        for (const other of people)
          if (other !== one && other.way && other.back === one.back && one.leg! > 1 && other.leg! > 1 && one.leg! < 5 && other.leg! < 5 && Math.hypot(one.x! - other.x!, one.y! - other.y!, one.z! - other.z!) < 1) seen.close += 1;
      }
    }
    expect(seen.inside.size).toBeGreaterThan(5);
    expect(seen.longest).toBeLessThan(150);
    // It was in somebody's hands on the way, it was put down once, and whoever did it is free again.
    expect(seen.films).toBeGreaterThan(20);
    expect(seen.put).toBe(1);
    expect(people.some((one) => one.job)).toBe(false);
    expect(seen.close).toBe(0);
  });

  it("has a shelf where every film keeps its place, a new one is only there once it is put in, and one can leave", () => {
    const store = rack("#4a9bff");
    store.fill([{ id: "a", state: "next" }, { id: "b", state: "ready" }]);
    expect([store.waiting(), store.where("b")]).toEqual([2, 1]);
    expect([store.expect({ id: "c", state: "ready" }, 10), store.has("c"), store.waiting()]).toEqual([2, true, 2]);
    store.land("c", 12);
    expect(store.waiting()).toBe(3);
    store.lift("a");
    expect([store.has("a"), store.where("b"), store.expect({ id: "d", state: "ready" }, 20)]).toEqual([false, 1, 0]);
    // Nobody brought that one. After a while it is simply there.
    store.moves(400);
    expect(store.waiting()).toBe(3);
    store.fill(Array.from({ length: SLOTS + 4 }, (_, i) => ({ id: `f${i}`, state: "ready" })));
    expect([store.waiting(), store.expect({ id: "x", state: "ready" }, 0)]).toEqual([SLOTS, null]);
  });

  it("turns and grows with everything in it", () => {
    const [, top] = aboard([0, 41.4, 0]) as number[];
    expect(top).toBeCloseTo(TOP);
    const [a, b] = [aboard([0, 5, 2]), aboard([3, 5, 2])] as number[][];
    expect(Math.hypot(a![0]! - b![0]!, a![2]! - b![2]!) / 3).toBeCloseTo(TOP / 41.4);
  });
});

describe("the things around the ship", () => {
  const labels = (more: object) => Object.fromEntries((thingsOf(home(more)) as { id: string; label?: string; path?: string }[]).map((thing) => [thing.id, thing]));

  it("leads straight to the only one who needs the operator", () => {
    expect(labels({}).needs).toMatchObject({ label: "News", path: null });
    expect(labels({ needs: [{ kind: "question", run: "r1", step: "a" }] }).needs).toMatchObject({ label: "1 needs you", path: "/r/r1/a" });
    expect(labels({ needs: [{ run: "r1" }, { run: "r2" }] }).needs).toMatchObject({ label: "2 need you", path: null });
  });

  it("gets to the next level with every few runs", () => {
    const at = (runs: number) => levelOf(home({ workflows: [line("news", { runs })] }));
    expect([0, 5, 6, 17, 18].map((runs) => at(runs).level)).toEqual([1, 1, 2, 2, 3]);
    expect(at(8)).toMatchObject({ left: 10, part: 2 / 12 });
  });
});
