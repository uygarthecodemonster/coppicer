import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import * as camera from "../ui/camera.js";

const room = { x: 12, y: 200, width: 900, height: 420 };
const middle = { x: room.x + room.width / 2, y: room.y + room.height / 2 };
const boxes = [
  { x: 40, y: 40, z: 130, width: 222, height: 138 },
  { x: 700, y: 90, z: 4, width: 222, height: 207 },
  { x: 1400, y: 600, z: 70, width: 222, height: 138 },
];
const angles = [{ tilt: 0, turn: 0 }, { tilt: 34, turn: -12 }, { tilt: 60, turn: 40 }];
const corners = boxes.flatMap(({ x, y, z, width, height }) => [[x, y, z], [x + width, y, z], [x, y + height, z], [x + width, y + height, z]]);

describe("the camera over the map", () => {
  it("only moves and scales a flat map", () => {
    const view = camera.viewOf({ x: 30, y: 20, zoom: 0.5 }, middle);
    expect(camera.project(view, 100, 60)).toEqual({ x: expect.closeTo(80), y: expect.closeTo(50) });
  });

  it.each(angles)("finds the place under the pointer at $tilt, $turn", (angle) => {
    const view = camera.viewOf({ x: 100, y: 50, zoom: 0.7, ...angle }, middle);
    const { x, y } = camera.project(view, 640, 310);
    expect(camera.unproject(view, x, y)).toEqual({ x: expect.closeTo(640, 4), y: expect.closeTo(310, 4) });
  });

  it.each(angles)("shows every card inside the free room at $tilt, $turn", (angle) => {
    const view = camera.viewOf(camera.fitted(boxes, room, angle), middle);
    const seen = corners.map(([x, y, z]) => camera.project(view, x, y, z) as { x: number; y: number });
    for (const { x, y } of seen) {
      expect(x).toBeGreaterThan(room.x - 1);
      expect(x).toBeLessThan(room.x + room.width + 1);
      expect(y).toBeGreaterThan(room.y - 1);
      expect(y).toBeLessThan(room.y + room.height + 1);
    }
    const [wide, high] = [Math.max(...seen.map(({ x }) => x)) - Math.min(...seen.map(({ x }) => x)), Math.max(...seen.map(({ y }) => y)) - Math.min(...seen.map(({ y }) => y))];
    expect(Math.max(wide / room.width, high / room.height)).toBeGreaterThan(0.97);
  });

  it("doesn't blow up a single card, and survives an empty map", () => {
    expect(camera.fitted(boxes.slice(0, 1), room, {}, 0.92).zoom).toBeCloseTo(0.92);
    expect(camera.fitted([], room).zoom).toBeGreaterThan(0);
  });

  it.each(angles.slice(1))("knows where the eye is at $tilt, $turn", (angle) => {
    const view = camera.viewOf({ x: 100, y: 50, zoom: 0.7, ...angle }, middle) as number[];
    const eye = camera.eyeOf(view) as number[];
    for (const row of [0, 1, 3]) expect(eye.reduce((sum, value, column) => sum + value * (view[row + 4 * column] as number), 0)).toBeCloseTo(0, 4);
  });

  it("looks straight down on a map without depth", () => {
    const [x, y, z, w] = camera.eyeOf([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1, 0, 10, 20, 0, 1]) as number[];
    expect([x, y, Math.abs(z as number), w].map((value) => (value as number) + 0)).toEqual([0, 0, 1, 0]);
  });
});

describe("a wire between two heights", () => {
  it("begins and ends at its cards and stays low on its way", () => {
    expect(camera.riseAt(16, 130, 0)).toBe(16);
    expect(camera.riseAt(16, 130, 1)).toBe(130);
    expect(camera.riseAt(130, 16, 0.5)).toBe(16);
  });
});

describe("gliding", () => {
  it("goes equally far on slow and on fast screens", () => {
    let fast = 0;
    for (let frame = 0; frame < 12; frame += 1) fast = camera.near(fast, 100, 1 / 120, 8);
    expect(fast).toBeCloseTo(camera.near(0, 100, 0.1, 8), 6);
  });

  it("arrives, so the page can rest", () => {
    let at = 0;
    for (let frame = 0; frame < 400 && at !== 900; frame += 1) at = camera.near(at, 900, 1 / 60, 3.4);
    expect(at).toBe(900);
  });
});
