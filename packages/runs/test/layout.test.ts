import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import * as layout from "../ui/layout.js";
// @ts-expect-error The page's own files are plain JavaScript.
import { scaleOf, ticks } from "../ui/timeline.js";

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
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
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const numbers = (path: string) => path.match(/-?[\d.]+/g)?.map(Number) ?? [];
const box = ({ nodes }: Layout, id: string) => nodes.find((node) => node.id === id) as Box;

describe("the flow of work", () => {
  it.each([1, 2, 3, 5, 9])("keeps every card free with %i columns", (columns) => {
    const flow = layout.flow(steps, columns, layout.UNIT, layout.unitHeight) as Layout;
    expect(flow.nodes).toHaveLength(steps.length);
    for (const [index, node] of flow.nodes.entries()) {
      expect(flow.nodes.slice(index + 1).filter((other) => overlaps(node, other)), node.id).toEqual([]);
      expect(node.x >= 0 && node.y >= 0 && node.x + node.width <= flow.width && node.y + node.height <= flow.height).toBe(true);
    }
  });

  it("puts everyone after those whose results they need", () => {
    const flow = layout.flow(steps, 9, layout.UNIT, layout.unitHeight) as Layout;
    for (const step of steps) for (const need of step.needs) expect(box(flow, need as string).layer).toBeLessThan(box(flow, step.id).layer);
    expect(box(flow, "art").layer).toBe(box(flow, "sound").layer);
  });

  it("connects each sender with each receiver", () => {
    const flow = layout.flow(steps, 5, layout.UNIT, layout.unitHeight) as Layout;
    expect(flow.wires).toHaveLength(steps.flatMap((step) => step.needs).length);
    for (const wire of flow.wires) {
      const [x, y, ...rest] = numbers(wire.path) as [number, number, ...number[]];
      const [from, to] = [box(flow, wire.from), box(flow, wire.to)];
      expect([x, y >= from.y && y <= from.y + from.height]).toEqual([from.x + from.width, true]);
      expect([rest.at(-2), (rest.at(-1) ?? 0) >= to.y && (rest.at(-1) ?? 0) <= to.y + to.height]).toEqual([to.x, true]);
    }
  });

  it.each([[1040, 457], [390, 500], [560, 112], [2200, 700]])("keeps every wire inside a room of %i by %i", (width, height) => {
    const flow = layout.bestFlow(steps, width, height) as Layout;
    for (const wire of flow.wires) {
      const points = numbers(wire.path);
      expect(points.every((value, index) => value >= 0 && value <= (index % 2 === 0 ? flow.width : flow.height)), `${wire.from} to ${wire.to}`).toBe(true);
    }
  });

  it("uses more rows in a narrow room, and survives a room without size", () => {
    const rows = (width: number, height: number) => new Set((layout.bestFlow(steps, width, height) as Layout).nodes.map((node) => node.row)).size;
    expect(rows(3000, 400)).toBe(1);
    expect(rows(350, 900)).toBeGreaterThan(3);
    expect((layout.bestFlow(steps, 0, 0) as Layout).wires.every((wire) => !wire.path.includes("NaN"))).toBe(true);
  });
});

it("puts each lead above its team, and the operator above all", () => {
  const tree = layout.tree(steps) as Layout;
  for (const step of steps) expect(box(tree, step.under ?? "you").y).toBeLessThan(box(tree, step.id).y);
  for (const [index, node] of tree.nodes.entries()) expect(tree.nodes.slice(index + 1).filter((other) => overlaps(node, other)), node.id).toEqual([]);
});

it("stands a big team in short columns, and only next to its own group", () => {
  const big = Array.from({ length: 24 }, (_, index) => ({ id: `s${index}`, needs: [], under: index === 0 ? null : index === 23 ? "s5" : "s0", group: index < 12 ? "a" : "b", helpers: [] }));
  const tree = layout.tree(big) as Layout;
  for (const [index, node] of tree.nodes.entries()) expect(tree.nodes.slice(index + 1).filter((other) => overlaps(node, other)), node.id).toEqual([]);
  expect(tree.nodes).toHaveLength(25);
  expect(tree.wires).toHaveLength(24);
  expect(tree.width / tree.height).toBeGreaterThan(1.5);
  expect(tree.width / tree.height).toBeLessThan(4);
  const team = tree.nodes.filter(({ id }) => id !== "you" && id !== "s0" && id !== "s23");
  const groupOf = (id: string) => big.find((step) => step.id === id)?.group;
  for (const node of team) for (const other of team) if (node.x === other.x) expect(groupOf(node.id)).toBe(groupOf(other.id));
  expect(tree.height).toBe(Math.max(...tree.nodes.map(({ y, height }) => y + height)) + 44);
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
