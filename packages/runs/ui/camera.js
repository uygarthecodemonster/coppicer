// The way from the map to the screen and back: pure arithmetic, so it can be
// tested without a browser. A view is a 4x4 matrix in columns, which is how
// both CSS and the graphics card want it.

/** How far the eye is from the map, in pixels. */
const EYE = 1500;

const times = (a, b) =>
  Array.from({ length: 16 }, (_, index) => {
    const [row, column] = [index % 4, index - (index % 4)];
    return a[row] * b[column] + a[row + 4] * b[column + 1] + a[row + 8] * b[column + 2] + a[row + 12] * b[column + 3];
  });
const move = (x, y) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, 0, 1];

/** Map to screen. `tilt` and `turn` are in degrees, around the middle of the room that is free. */
export function viewOf({ x, y, zoom, tilt = 0, turn = 0 }, middle) {
  const [a, b] = [(tilt * Math.PI) / 180, (turn * Math.PI) / 180];
  const eye = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / EYE, 0, 0, 0, 1];
  const tilted = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1];
  const turned = [Math.cos(b), Math.sin(b), 0, 0, -Math.sin(b), Math.cos(b), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const placed = [zoom, 0, 0, 0, 0, zoom, 0, 0, 0, 0, zoom, 0, x - middle.x, y - middle.y, 0, 1];
  return [move(middle.x, middle.y), eye, tilted, turned, placed].reduce(times);
}

export function project(view, x, y, z = 0) {
  const at = (row) => view[row] * x + view[row + 4] * y + view[row + 8] * z + view[row + 12];
  return { x: at(0) / at(3), y: at(1) / at(3) };
}

/** Screen back to the ground of the map, as a 3x3 matrix in columns. */
export function groundOf(view) {
  const [a, d, g, b, e, h, c, f, i] = [view[0], view[1], view[3], view[4], view[5], view[7], view[12], view[13], view[15]];
  const size = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d].map((value) => value / size);
}

export function unproject(view, x, y) {
  const ground = groundOf(view);
  const at = (row) => ground[row] * x + ground[row + 3] * y + ground[row + 6];
  return { x: at(0) / at(2), y: at(1) / at(2) };
}

/**
 * Where the eye is on the map, as [x, y, z, w]: the one point that a view can't
 * put anywhere on the screen. With w = 0 it's endlessly far away.
 */
export function eyeOf(view) {
  const rows = [0, 1, 3].map((row) => [view[row], view[row + 4], view[row + 8], view[row + 12]]);
  const eye = [0, 1, 2, 3].map((left) => {
    const [a, b, c] = rows.map((row) => row.filter((_, column) => column !== left));
    const size = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    return left % 2 === 0 ? size : -size;
  });
  const most = Math.max(...eye.map(Math.abs));
  return eye.map((value) => value / most);
}

/** What the graphics card wants: the middle is 0, the edges are 1, and up is up. */
export const toClip = (view, width, height) => times([2 / width, 0, 0, 0, 0, -2 / height, 0, 0, 0, 0, 0, 0, -1, 1, 0, 1], view);

/** The camera that shows all boxes as big as the free room allows, from any angle. */
export function fitted(boxes, room, { tilt = 0, turn = 0 } = {}, most = 1.15) {
  const middle = { x: room.x + room.width / 2, y: room.y + room.height / 2 };
  const camera = { x: middle.x, y: middle.y, zoom: 0.5, tilt, turn };
  const corners = boxes.flatMap(({ x, y, z = 0, width, height }) => [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([cornerX, cornerY]) => [cornerX, cornerY, z]));
  if (corners.length === 0) return camera;
  const seen = () => {
    const view = viewOf(camera, middle);
    const points = corners.map(([x, y, z]) => project(view, x, y, z));
    const [left, right] = [Math.min(...points.map(({ x }) => x)), Math.max(...points.map(({ x }) => x))];
    const [top, bottom] = [Math.min(...points.map(({ y }) => y)), Math.max(...points.map(({ y }) => y))];
    return { width: right - left, height: bottom - top, x: (left + right) / 2, y: (top + bottom) / 2 };
  };
  // Both steps change each other a little when the map leans, so they take turns.
  for (let turns = 0; turns < 24; turns += 1) {
    const now = seen();
    camera.x += middle.x - now.x;
    camera.y += middle.y - now.y;
    const { width, height } = seen();
    const zoom = Math.min(most, camera.zoom * Math.min(room.width / width, room.height / height));
    for (const side of ["x", "y"]) camera[side] = middle[side] - ((middle[side] - camera[side]) * zoom) / camera.zoom;
    camera.zoom = zoom;
  }
  return camera;
}

const smooth = (part) => Math.min(1, Math.max(0, part)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, part)));

/** How high a wire is between two cards that stand at different heights: low on its way, and up only near the higher one. */
export function riseAt(from, to, part) {
  const low = Math.min(from, to);
  return low + (from - low) * (1 - smooth(part / 0.3)) + (to - low) * smooth((part - 0.7) / 0.3);
}

/** Goes a part of the way to where something should be, the same on slow and fast screens. */
export const near = (value, goal, seconds, speed) => (Math.abs(goal - value) < 0.0005 ? goal : value + (goal - value) * (1 - Math.exp(-seconds * speed)));
