import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { camp as build, plan, seat } from "../ui/moon/camps.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { days } from "../ui/moon/days.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { THREE } from "../ui/moon/kit.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { papers } from "../ui/moon/papers.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { SLOTS, rack } from "../ui/moon/rack.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { FEET, GATE, TOP, UNDER, WIDTH, aboard, wayTo } from "../ui/moon/ship.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { coloursOf, deskOf, neighbours, teamsOf, thingsOf, together, villagesOf } from "../ui/moon/teams.js";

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

  it("puts the camps of one project together, closer to each other than to anybody else, and nobody in anybody's way", () => {
    const sizes = [["a", "x", 10], ["b", "x", 8], ["c", "y", 5], ["d", "y", 4], ["e", "y", 10], ["f", null, 12], ["g", null, 3]] as const;
    const teams = sizes.map(([id, project, size]) => ({ id, project, steps: Array.from({ length: size }, (_, k) => ({ id: String(k) })) }));
    const camps = plan(teams) as { team: { id: string; project: string | null }; x: number; z: number; r: number; far: number; village: { key: string; alone: boolean } }[];
    expect(camps.map(({ team }) => team.id).sort()).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    const apart = (a: (typeof camps)[number], b: (typeof camps)[number]) => Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
    for (const [i, a] of camps.entries()) for (const b of camps.slice(i + 1)) expect(apart(a, b), `${a.team.id} and ${b.team.id}`).toBeGreaterThan(a.team.project && a.team.project === b.team.project ? 0 : 3);
    for (const { far, r } of camps) expect(far - r).toBeGreaterThan(24);
    expect(camps.filter(({ village }) => village.alone).map(({ team }) => team.id)).toEqual(["f", "g"]);
  });

  it("gives a project one name, one colour and one line about what happens there", () => {
    const workflows = [line("cut", { project: "Films", next: "2026-01-05T20:00:00Z" }), line("news"), line("post", { project: "Films", run: { id: "r1", state: "working" } })];
    expect(together(workflows).map(({ id }: { id: string }) => id)).toEqual(["cut", "post", "news"]);
    const colours = coloursOf(workflows) as Map<string, string>;
    expect(colours.get("cut")).toBe(colours.get("post"));
    expect(colours.get("cut")).not.toBe(colours.get("news"));
    const said = (more: object[]) => (villagesOf(home({ workflows: more })) as { name: string; project: string | null; tone: string; sub: string; awake: boolean }[]).map(({ name, project, tone, sub, awake }) => [name, project, tone, sub, awake]);
    expect(said(workflows)).toEqual([["Films", "Films", "live", "Team post is at work", true], ["Team news", null, "", "Starts by hand", false]]);
    expect(said([workflows[0]!, line("post", { project: "Films", run: { id: "r1", state: "asking" } })])[0]).toEqual(["Films", "Films", "ask", "Team post needs you", true]);
    expect(said([line("a", { project: "P" }), line("b", { project: "P" })])[0]).toEqual(["P", "P", "", "Rests", false]);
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

  it("has nobody stand in somebody else: not two who ask, not in a full colony, not on a busy day", () => {
    const live = (awake: boolean, states: string[]) => {
      const teams = [{ id: "a", room: 14, awake, colour: "#fff", tools: [], steps: states.map((state, i) => ({ id: `s${i}`, desk: "desk", state, needs: [] })) }];
      const [camp] = plan(teams) as Record<string, unknown>[] as any[];
      seat(camp);
      camp.door = [camp.x, camp.z];
      camp.rack = [camp.x + 4, camp.z + 4, 0];
      const people = camp.places.map((place: object, seed: number) => ({ step: (place as { step: object }).step, team: camp.team, seed, camp, place, who: { pose() {}, paint() {} } }));
      const solid = [[0, 0, WIDTH], ...FEET, ...UNDER, ...build(camp, new THREE.Scene()).solid];
      const living = days(new THREE.Scene(), people, { solid, sights: [[camp.x + 8, camp.z, 1]], land: () => 0, front: () => 0 });
      const together = new Map<string, number>(),
        seen = { longest: 0, again: 0 },
        down = new Map<unknown, unknown>();
      for (let t = 0; t < 1200; t += 0.1) {
        living.draw(t, 0.1, { put() {} }, () => false);
        const out = people.filter((one: { way?: unknown; leg: number }) => !(one.way && one.leg > 0));
        for (let i = 0; i < out.length; i += 1)
          for (let j = i + 1; j < out.length; j += 1) {
            const key = `${out[i].seed} ${out[j].seed}`,
              close = Math.hypot(out[i].x - out[j].x, out[i].z - out[j].z) < 1.1;
            together.set(key, close ? (together.get(key) ?? 0) + 0.1 : 0);
            seen.longest = Math.max(seen.longest, together.get(key)!);
          }
        // Whoever came down from the ship walks off, and doesn't go straight back up the way they came down.
        for (const one of people) {
          if (one.way && one.back) down.set(one, one.way);
          else if (one.way && down.get(one) === one.way) seen.again += 1;
        }
      }
      return seen;
    };
    const asking = live(true, ["done", "ask", "ask", "todo", "todo", "live", "done", "done"]),
      busy = live(true, ["done", "done", "live", "todo", "todo", "todo", "done", "done", "done", "todo", "todo", "done", "done", "done"]),
      full = live(false, Array(24).fill("done"));
    // Two may pass close by for a moment, but nobody stays in anybody.
    for (const seen of [asking, busy, full]) expect(seen).toMatchObject({ again: 0 });
    for (const seen of [asking, busy, full]) expect(seen.longest).toBeLessThan(4);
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

  it("has a desk where what waits lies in a pile, and a paper is carried to the board or the bin when its state moves it", () => {
    const store = papers("#4a9bff");
    store.fill([{ id: "a", state: "next" }, { id: "b", state: "out" }]);
    expect([store.waiting(), store.has("b"), store.ids()]).toEqual([1, true, ["a", "b"]]);
    // Somebody answered: it stays on the board, with its light.
    expect(store.put({ id: "b", state: "held" }, 5)).toBeNull();
    // Sent: it is taken from the pile to the board, and somebody has to go to both places.
    const sent = store.put({ id: "a", state: "out" }, 10);
    expect([sent.from, sent.to].map((place: number[]) => place.length)).toEqual([2, 2]);
    expect(sent.from).not.toEqual(sent.to);
    expect(store.waiting()).toBe(0);
    store.grab("a");
    store.land("a", 11);
    // A new one comes from where it was made, so it has nowhere to be taken from.
    const fresh = store.put({ id: "c", state: "ready" }, 12);
    expect([fresh.from, store.waiting()]).toEqual([null, 1]);
    store.lift("c");
    expect([store.has("c"), store.waiting()]).toEqual([false, 0]);
    // Nobody brought that one to the bin. After a while it is simply there.
    expect(store.put({ id: "d", state: "away" }, 20)?.to).toHaveLength(2);
    store.moves(400);
    expect(store.put({ id: "d", state: "away" }, 401)).toBeNull();
    // More than the board has room for are there without being carried.
    store.fill(Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, state: "out" })));
    expect(store.put({ id: "x", state: "done" }, 0)).toBeNull();
    expect(store.has("x")).toBe(true);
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

  it("names the rooms of the base that they lead to, and gives every colony a colour of its own", () => {
    expect(labels({})).toMatchObject({ rules: { label: "Workshop" }, level: { label: "Numbers" } });
    const colours = coloursOf(home().workflows) as Map<string, string>;
    expect(new Set(colours.values()).size).toBe(3);
    expect([...colours.keys()].sort()).toEqual(["news", "post", "watch"]);
  });
});
