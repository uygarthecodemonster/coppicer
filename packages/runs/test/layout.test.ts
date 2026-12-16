import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import * as layout from "../ui/layout.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { scaleOf, ticks } from "../ui/timeline.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { ringOf } from "../ui/token.js";

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  disc: number;
  layer: number;
  row: number;
}
interface Wire {
  from: string;
  to: string;
  path: string;
}
interface Layout {
  width: number;
  height: number;
  nodes: Box[];
  wires: Wire[];
}

const practice = JSON.parse(readFileSync(new URL("../workflows/practice/workflow.json", import.meta.url), "utf8")) as { steps: { id: string; needs?: string[]; under?: string }[] };
const steps = practice.steps.map((step, index, all) => ({ id: step.id, needs: step.needs ?? (index > 0 ? [all[index - 1]?.id] : []), under: step.under ?? null, helpers: step.id === "research" ? [1, 2, 3] : [] }));
const sizeOf = (step: { helpers: unknown[] }) => (step.helpers.length > 0 ? layout.SIZES.team : layout.SIZES.busy) as { width: number; height: number; disc: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const numbers = (path: string) => path.match(/-?[\d.]+/g)?.map(Number) ?? [];
const box = ({ nodes }: Layout, id: string) => nodes.find((node) => node.id === id) as Box;

describe("the flow of work", () => {
  it.each([1, 2, 3, 5, 9])("keeps every card free with %i columns", (columns) => {
    const flow = layout.flow(steps, columns, layout.UNIT, sizeOf) as Layout;
    expect(flow.nodes).toHaveLength(steps.length);
    for (const [index, node] of flow.nodes.entries()) {
      expect(flow.nodes.slice(index + 1).filter((other) => overlaps(node, other)), node.id).toEqual([]);
      expect(node.x >= 0 && node.y >= 0 && node.x + node.width <= flow.width && node.y + node.height <= flow.height).toBe(true);
    }
  });

  it("puts everyone after those whose results they need", () => {
    const flow = layout.flow(steps, 9, layout.UNIT, sizeOf) as Layout;
    for (const step of steps) for (const need of step.needs) expect(box(flow, need as string).layer).toBeLessThan(box(flow, step.id).layer);
    expect(box(flow, "art").layer).toBe(box(flow, "sound").layer);
  });

  it("connects each sender with each receiver", () => {
    const flow = layout.flow(steps, 5, layout.UNIT, sizeOf) as Layout;
    expect(flow.wires).toHaveLength(steps.flatMap((step) => step.needs).length);
    for (const wire of flow.wires) {
      const points = numbers(wire.path);
      // Both ends are just outside the round token.
      const away = (node: Box, [x, y]: number[]) => Math.hypot((x as number) - (node.x + node.width / 2), (y as number) - (node.y + node.disc / 2)) - node.disc / 2;
      expect(away(box(flow, wire.from), points.slice(0, 2))).toBeCloseTo(3, 0);
      expect(away(box(flow, wire.to), points.slice(-2))).toBeCloseTo(3, 0);
    }
  });

  it.each([[1040, 457], [390, 500], [560, 112], [2200, 700]])("keeps every wire inside a room of %i by %i", (width, height) => {
    const flow = layout.bestFlow(steps, width, height) as Layout;
    for (const wire of flow.wires) {
      const points = numbers(wire.path);
      expect(points.every((value, index) => value >= 0 && value <= (index % 2 === 0 ? flow.width : flow.height)), `${wire.from} to ${wire.to}`).toBe(true);
    }
  });

  it("splits a column that would be too high", () => {
    const many = [{ id: "first", needs: [] as string[] }, ...Array.from({ length: 16 }, (_, index) => ({ id: `m${index}`, needs: ["first"] })), { id: "last", needs: Array.from({ length: 16 }, (_, index) => `m${index}`) }];
    const flow = layout.bestFlow(many, 1040, 420) as Layout;
    const columns = new Set(flow.nodes.filter(({ id }) => id.startsWith("m")).map(({ layer }) => layer));
    expect(columns.size).toBeGreaterThan(1);
    expect(box(flow, "last").layer).toBeGreaterThan(Math.max(...columns));
    expect(layout.zoomFor(flow, 1040, 420)).toBeGreaterThan(0.35);
  });

  it("uses more rows in a narrow room, and survives a room without size", () => {
    const rows = (width: number, height: number) => new Set((layout.bestFlow(steps, width, height) as Layout).nodes.map((node) => node.row)).size;
    expect(rows(3000, 400)).toBe(1);
    expect(rows(350, 900)).toBeGreaterThan(3);
    expect((layout.bestFlow(steps, 0, 0) as Layout).wires.every((wire) => !wire.path.includes("NaN"))).toBe(true);
  });
});

describe("a team from above", () => {
  const hub = { id: "lead", ...layout.SIZES.hub };
  const team = (busy: number, calm: number) => Array.from({ length: busy + calm }, (_, index) => ({ id: `m${index}`, under: "lead", order: index, ...(index < busy ? layout.SIZES.busy : calm > 14 ? layout.SIZES.small : layout.SIZES.calm) }));
  const free = (yard: Layout) => {
    for (const [index, node] of yard.nodes.entries()) {
      expect(yard.nodes.slice(index + 1).filter((other) => overlaps(node, other)), node.id).toEqual([]);
      expect(node.x >= 0 && node.y >= 0 && node.x + node.width <= yard.width && node.y + node.height <= yard.height, node.id).toBe(true);
    }
  };

  it.each([[0, 0], [1, 0], [2, 3], [8, 0], [5, 9], [12, 28], [60, 0]])("keeps all of them apart, %i at work and %i done", (busy, calm) => {
    for (const [width, height] of [[1040, 420], [370, 400], [0, 0]]) {
      const yard = layout.yard(hub, team(busy, calm), width, height) as Layout;
      expect(yard.nodes).toHaveLength(busy + calm + 1);
      free(yard);
    }
  });

  it("stands a small team around its lead, with a straight wire to everybody", () => {
    const yard = layout.yard(hub, team(2, 3), 1040, 420) as Layout;
    expect(yard.wires.map(({ from, to }) => `${from} ${to}`)).toEqual(["lead m0", "lead m1", "lead m2", "lead m3", "lead m4"]);
    const lead = box(yard, "lead");
    expect(yard.nodes.some((node) => node.x + node.width < lead.x)).toBe(true);
    expect(yard.nodes.some((node) => node.x > lead.x + lead.width)).toBe(true);
    expect(layout.zoomFor(yard, 1040, 420)).toBeGreaterThan(0.9);
  });

  it("gives the first ones the places around the lead when there are too many", () => {
    const yard = layout.yard(hub, team(6, 40), 1040, 420) as Layout;
    const around = yard.wires.map(({ to }) => to);
    expect(around).toEqual(expect.arrayContaining(["m0", "m1", "m2", "m3", "m4"]));
    expect(around.length).toBeLessThan(20);
    expect(layout.zoomFor(yard, 1040, 420)).toBeGreaterThan(0.4);
  });

  it("draws the wire of a helper's helper from the one who sent it", () => {
    const [one, two, three] = team(3, 0);
    const yard = layout.yard(hub, [one, { ...two, under: "m0" }, { ...three, under: "nobody" }], 1040, 420) as Layout;
    expect(yard.wires.map(({ from }) => from)).toEqual(["lead", "m0", "lead"]);
  });
});

it("gives the ring one piece for each thing that was done, in its colour", () => {
  const pieces = (path = "") => path.split("M").length - 1;
  const ring = ringOf("rsbwxxat") as Record<string, string>;
  expect(Object.fromEntries(Object.entries(ring).map(([look, path]) => [look, pieces(path)]))).toEqual({ look: 3, make: 1, run: 2, think: 2 });
  // The first piece begins at the top.
  const [x, y] = numbers(ring.look ?? "") as [number, number];
  expect([Math.round(x), Math.round(y)]).toEqual([52, 5]);
  expect(ringOf("")).toEqual({});
});

describe("the line of time", () => {
  const at = (second: number) => new Date(Date.UTC(2026, 0, 1) + second * 1000).toISOString();

  it("is even when somebody always works", () => {
    const scale = scaleOf([{ from: at(0), to: at(50) }, { from: at(40), to: null }], at(0), at(100));
    expect(scale.breaks).toEqual([]);
    expect(scale.ratio(at(25))).toBeCloseTo(0.25);
    expect(scale.time(0.5)).toBe(at(50));
  });

  it("shortens a long wait, and finds its way back", () => {
    const scale = scaleOf([{ from: at(0), to: at(60) }, { from: at(36_000), to: at(36_040) }], at(0), at(36_040));
    expect(scale.breaks).toHaveLength(1);
    expect(scale.ratio(at(60))).toBeGreaterThan(0.5);
    for (const narrow of [false, true]) {
      const places = (ticks(scale, at(0), at(36_040), narrow) as { at: number }[]).map((tick) => tick.at);
      expect(places.slice(1).every((place, index) => place - (places[index] as number) > (narrow ? 0.17 : 0.06))).toBe(true);
    }
    for (const second of [10, 60, 36_010]) expect(Math.abs(Date.parse(scale.time(scale.ratio(at(second)))) - Date.parse(at(second)))).toBeLessThan(5);
  });
});
