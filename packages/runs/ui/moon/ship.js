// The ship that brought everybody here: a space shuttle, landed upright on four legs, without its tanks. Nobody works in it:
// it's home. The doors of its hold are open, so you see who sleeps, eats and plays there. A ramp leads down to
// the ground, where the colonies are.
import { Kit, ROUND, THREE, UPRIGHT, hoop, tube, turned } from "./kit.js";
import { BLUE, DARK, FOIL, GOLD, GREEN, GREY, HOMES, ICE, INK, LIGHT, MID, ORANGE, PAPER, RED, WARM, WHITE, flat, tools } from "./desks.js";

const { abs, cos, hypot, max, min, sign, sin, PI } = Math;

/** How far the ship is turned, so that you see its fin and its side as well, and how big it is. Below, everything has size 1. */
const TURN = -0.34,
  SIZE = 1.08;
/** A place in the ship, as a place on the map. */
export const aboard = ([x, y, z]) => [(x * cos(TURN) + z * sin(TURN)) * SIZE, y * SIZE, (z * cos(TURN) - x * sin(TURN)) * SIZE];

/** The rooms are in the hold, one above the other. `SIDE` is how far aside of the middle they are. */
export const FLOORS = 5,
  SIDE = 1.75,
  TOP = 41.4 * SIZE,
  WIDTH = 9.4 * SIZE;
const HIGH = 3.7,
  BASE = 11,
  ROOF = BASE + FLOORS * HIGH,
  TAIL = 4.2;
/** The ramp to the ground, as [x, z]. And the two lifts in front of the rooms: how far aside they are, and how far in front. */
const RAMP = { top: [3.75, 5.2], foot: [17.6, 8.6], wide: 3.2 },
  LIFT = [1.12, 2.75];
/** Where its feet stand, as [x, z]. */
const LEGS = [
  [8.4, 8],
  [-8.4, 8],
  [-8, -8.4],
  [8, -8.4],
];
export const FEET = LEGS.map(([x, z]) => aboard([x, 0, z])).map(([x, , z]) => [x, z, 1.7]);
/** How far the ground has gone down there, because the Moon is round. */
const sink = (x, z) => (-(x * x + z * z) * SIZE) / 300;
/** A place on the ramp: how far down it is (0 to 1), and how far aside of its middle. */
const onRamp = (far, aside = 0) => {
  const [dx, dz] = [RAMP.foot[0] - RAMP.top[0], RAMP.foot[1] - RAMP.top[1]],
    long = hypot(dx, dz);
  return [RAMP.top[0] + dx * far - (dz / long) * aside, BASE + (sink(...RAMP.foot) - BASE) * far, RAMP.top[1] + dz * far + (dx / long) * aside];
};
/** The same as `aboard`, for somebody: people are placed on the flat map and bent around the Moon, and the ship isn't. */
const upon = (at) => {
  const [x, y, z] = aboard(at),
    off = hypot(x, z),
    far = ROUND * Math.atan2(off, ROUND + y);
  return [(x * far) / (off || 1), hypot(off, ROUND + y) - ROUND, (z * far) / (off || 1)];
};
/**
 * The way into the ship, as places [x, y, z]: up the ramp, over the platform, up a lift and to a `bed`. The first place is on the
 * ground. The way `out` has a lane and a lift of its own, and is gone from its end to its beginning.
 */
export function wayTo(floor, bed, out) {
  const s = out ? 1 : -1,
    lane = (s * RAMP.wide) / 4,
    y = BASE + floor * HIGH,
    [side, front] = LIFT,
    [x, , z] = aboard(onRamp(1.12, lane)),
    ramped = [0.98, 0.75, 0.5, 0.25, 0].map((far) => onRamp(far, lane)),
    lifted = [[2.4, BASE, out ? 5.9 : 4.2], [-s * side, BASE, out ? 5.2 : front], [-s * side, BASE, front], [-s * side, y, front]];
  return [[x, 0, z], ...[...ramped, ...lifted, [bed[0], y, bed[1]]].map(upon)];
}
const [GX, , GZ] = aboard(onRamp(1.12));
/** Where you step off the ground. */
export const GATE = [GX, 0, GZ];
/** Where the ramp is too low to walk under it, as [x, z, radius]. */
export const UNDER = [0.7, 0.84, 0.95].map((far) => aboard(onRamp(far))).map(([x, , z]) => [x, z, 1.6]);

// ---- surfaces

const tone = (at, list) => {
  const n = sin(at[0] * 127.1 + at[1] * 311.7) * 43758.5453;
  return list[Math.floor((n - Math.floor(n)) * list.length)];
};
const TILES = ["#f3f0ea", "#eeebe5", "#f6f3ee", "#dcd9d4", "#f3f0ea"],
  BLACK = ["#23262f", "#2b2e39", "#1d2029", "#262934"];

/**
 * A curved surface made of tiles. `at(u, v)` is where it is, `paint(u, v, i, k)` gives the colour of a tile (or nothing for a
 * hole, or [colour, how much it shines]), and `out(x, y, z)` is a direction that points away from it.
 */
function skin(kit, us, vs, at, paint, out) {
  const places = [],
    normals = [],
    colours = [],
    shines = [],
    colour = new THREE.Color(),
    normal = (u, v) => {
      const d = 0.004,
        [a, b, c, e] = [at(u + d, v), at(u - d, v), at(u, v + d), at(u, v - d)],
        [x1, y1, z1] = [0, 1, 2].map((i) => a[i] - b[i]),
        [x2, y2, z2] = [0, 1, 2].map((i) => c[i] - e[i]),
        n = [y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2],
        long = hypot(...n) || 1,
        o = out(...at(u, v)),
        way = n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0 ? -1 : 1;
      return n.map((value) => (value / long) * way);
    };
  for (let i = 1; i < us.length; i += 1)
    for (let k = 1; k < vs.length; k += 1) {
      const [u, v] = [(us[i] + us[i - 1]) / 2, (vs[k] + vs[k - 1]) / 2],
        given = paint(u, v, i, k);
      if (!given) continue;
      const [named, lit] = Array.isArray(given) ? given : [given, 0],
        corners = [
          [us[i - 1], vs[k - 1]],
          [us[i], vs[k - 1]],
          [us[i], vs[k]],
          [us[i - 1], vs[k]],
        ],
        spots = corners.map((one) => at(...one)),
        ways = corners.map((one) => normal(...one)),
        [p, q, r, s] = spots,
        mid = normal(u, v),
        one = [0, 1, 2].map((n) => r[n] - p[n]),
        two = [0, 1, 2].map((n) => s[n] - q[n]),
        turns = (one[1] * two[2] - one[2] * two[1]) * mid[0] + (one[2] * two[0] - one[0] * two[2]) * mid[1] + (one[0] * two[1] - one[1] * two[0]) * mid[2],
        order = turns > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      colour.set(named);
      for (const n of order) {
        places.push(...spots[n]);
        normals.push(...ways[n]);
        colours.push(colour.r, colour.g, colour.b);
        shines.push(lit);
      }
    }
  kit.parts.push([new Float32Array(places), new Float32Array(normals), new Float32Array(colours), new Float32Array(shines), new Float32Array(shines.length)]);
}
const steps = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);

/** The body from its tip to its tail: [height, half as wide, its back, its belly, the line between them]. */
const BODY = [
  [41.4, 0.02, -0.98, -1.02, -1],
  [41.25, 0.62, -0.42, -1.55, -1],
  [40.7, 1.2, 0.1, -2.05, -0.95],
  [39.7, 1.82, 0.62, -2.48, -0.85],
  [38.3, 2.45, 1.1, -2.78, -0.65],
  [36.9, 2.95, 1.55, -2.95, -0.42],
  [35.9, 3.24, 2.05, -3.02, -0.25],
  [34.7, 3.5, 2.92, -3.06, -0.12],
  [33.5, 3.7, 3.48, -3.1, -0.04],
  [32, 3.86, 3.66, -3.1, 0],
  [29.5, 3.9, 3.7, -3.1, 0],
  [10, 3.9, 3.7, -3.1, 0],
  [7.4, 3.9, 3.66, -3.1, 0],
  [5.4, 3.82, 3.4, -3.05, 0],
  [TAIL, 3.66, 3.1, -2.95, 0],
];
function section(y) {
  const i = max(1, min(BODY.length - 1, BODY.findIndex(([at]) => at <= y) === -1 ? BODY.length - 1 : BODY.findIndex(([at]) => at <= y))),
    [a, b] = [BODY[i - 1], BODY[i]],
    [before, after] = [BODY[max(0, i - 2)], BODY[min(BODY.length - 1, i + 1)]],
    k = max(0, min(1, (a[0] - y) / (a[0] - b[0]))),
    long = a[0] - b[0];
  // A smooth curve through all of them.
  return [1, 2, 3, 4].map((n) => {
    const m1 = i > 1 ? ((b[n] - before[n]) / (before[0] - b[0])) * long : b[n] - a[n],
      m2 = i < BODY.length - 1 ? ((after[n] - a[n]) / (a[0] - after[0])) * long : b[n] - a[n],
      flatPart = a[n] === b[n];
    return flatPart ? a[n] : (2 * k ** 3 - 3 * k ** 2 + 1) * a[n] + (k ** 3 - 2 * k ** 2 + k) * m1 + (3 * k ** 2 - 2 * k ** 3) * b[n] + (k ** 3 - k ** 2) * m2;
  });
}
const bent = (value, power) => sign(value) * abs(value) ** power;
/** A place on the body: how high, and how far around (a quarter turn is the middle of its back, three quarters its belly). */
function body(y, a, more = 0) {
  const [w, back, belly, middle] = section(y),
    [c, s] = [cos(a), sin(a)];
  const x = s >= 0 ? w * bent(c, 0.84) : w * bent(c, 0.42),
    z = s >= 0 ? middle + (back - middle) * bent(s, 0.92) : middle - (middle - belly) * abs(s) ** 0.55;
  const off = more / (hypot(x, z - middle) || 1);
  return [x * (1 + off), y, middle + (z - middle) * (1 + off)];
}
const HINGE = 0.15;

/** Closes the body at one height. */
function cap(kit, y, up, paint, from = 0, to = 2 * PI) {
  skin(
    kit,
    steps(0, 1, 4),
    steps(from, to, 28),
    (u, v) => {
      const [x, , z] = body(y, v),
        middle = section(y)[3];
      return [x * u, y, middle + (z - middle) * u];
    },
    paint,
    () => [0, up, 0],
  );
}

function fuselage(kit) {
  const { box, rod, dot } = tools(kit),
    out = (x, y, z) => [x, y > 36 ? 1 : 0, z - section(y)[3]],
    around = steps(0, 2 * PI, 44);
  const white = (y, a, i, k) => {
    if (a > PI + 0.1 && a < 2 * PI - 0.1) return tone([i, k], BLACK);
    if (a > PI || a > 2 * PI - 0.1) return "#8d8f99";
    return i % 5 === 0 ? "#bdbcbc" : tone([i, k], TILES);
  };
  // The nose, with a dark mask around the windows.
  skin(
    kit,
    steps(ROOF, 41.4, 30),
    around,
    body,
    (y, a, i, k) => {
      const aside = abs(a - PI / 2);
      if (y > 40.5) return tone([i, k], ["#4a4d59", "#434652"]);
      if (y > 33.75 && y < 36.25 && aside < 1.2) return tone([i, k], BLACK);
      if (y > 36.9 && a > PI * 0.96 && a < 2 * PI) return tone([i, k], BLACK);
      return white(y, a, i, k);
    },
    out,
  );
  // The hold is open between the hinges of its doors.
  skin(kit, steps(BASE, ROOF, 25), around, body, (y, a, i, k) => (a > HINGE && a < PI - HINGE ? null : white(y, a, i, k)), out);
  skin(kit, steps(TAIL, BASE, 11), around, body, white, out);
  cap(kit, ROOF, -1, (u, v) => (u > 0.8 ? "#8d8f99" : sin(v * 9) > 0.8 ? GOLD : "#5b5e6b"), 0, PI);
  cap(kit, BASE, 1, () => "#8b8d98", 0, PI);
  cap(kit, TAIL, -1, (u, v, i, k) => tone([i, k], ["#3a3d4a", "#333643"]));

  // Six windows around the front, two on top.
  const pane = (y, a, high, wide, shine) =>
    skin(
      kit,
      steps(y - high / 2, y + high / 2, 2),
      steps(a - wide / 2, a + wide / 2, 2),
      (u, v) => body(u, v, 0.1),
      (u, v, i, k) => (i === 2 && k === 2 ? ["#ffffff", 0.9] : [ICE, shine]),
      out,
    );
  for (const s of [-1, 1]) {
    pane(35.2, PI / 2 + s * 0.17, 1.45, 0.28, 0.75);
    pane(35.1, PI / 2 + s * 0.53, 1.45, 0.32, 0.6);
    pane(34.9, PI / 2 + s * 0.92, 1.3, 0.3, 0.5);
    pane(32.6, PI / 2 + s * 0.2, 0.8, 0.22, 0.4);
  }
  // Small thrusters in the nose, the round door at the side, and the edges of the hold.
  for (const a of [-0.28, 0, 0.28]) dot(0.2, INK, ...body(38.2, PI / 2 + a, -0.02));
  for (const s of [0, 1]) for (const y of [38.6, 37.9]) dot(0.19, INK, ...body(y, s ? PI - 0.35 : 0.35, -0.02));
  kit.add(hoop(0.85, 0.13), DARK, body(31.7, PI - 0.08, 0.02), { turned: [0, flat, 0] });
  for (const s of [-1, 1]) {
    box(0.3, FLOORS * HIGH, 0.3, "#8d8f99", s * 3.8, (BASE + ROOF) / 2, 0.62);
    box(0.12, FLOORS * HIGH, 2.5, LIGHT, s * 3.6, (BASE + ROOF) / 2, -0.6);
    for (let f = 0; f < FLOORS; f += 1) box(0.2, 0.3, 0.12, WARM, s * 3.8, BASE + f * HIGH + 1.9, 0.8, { lit: 1.8 });
  }
  box(7, FLOORS * HIGH, 0.12, MID, 0, (BASE + ROOF) / 2, -2.75);
  for (let i = -2; i < 3; i += 1) box(0.5, 0.12, 0.12, WARM, i * 1.1, ROOF - 0.1, 2.6, { lit: 2 });
  // The engines: three big ones, two smaller ones in the pods at the sides of the fin.
  const bell = turned(
    "bell",
    [
      [0.01, 0.4],
      [0.5, 0.4],
      [0.55, 0],
      [0.46, -0.25],
      [0.72, -0.7],
      [1, -1.4],
      [1.2, -2.2],
      [1.27, -2.75],
      [1.16, -2.75],
      [0.95, -1.6],
      [0.4, -0.5],
      [0.01, -0.4],
    ],
    24,
  );
  for (const [x, z] of [
    [0, 1.35],
    [-1.75, -1.2],
    [1.75, -1.2],
  ]) {
    rod(0.95, 1.2, 0.5, DARK, x, TAIL - 0.15, z);
    kit.add(bell, "#7d808d", [x, TAIL - 0.25, z]);
    for (const [y, r] of [
      [-1.05, 0.9],
      [-1.65, 1.1],
      [-2.2, 1.22],
      [-2.7, 1.27],
    ])
      kit.add(hoop(r, 0.06), y < -2.5 ? GOLD : "#a9acb8", [x, TAIL - 0.25 + y, z], { turned: [flat, 0, 0] });
  }
  for (const s of [-1, 1]) {
    skin(
      kit,
      steps(0, 1, 12),
      steps(0, 2 * PI, 16),
      (u, v) => {
        const r = u < 0.5 ? 1.28 * sin((u / 0.5) * (PI / 2)) ** 0.6 : 1.28 - (u - 0.5) * 0.5;
        return [s * 2.55 + cos(v) * r, 10.6 - u * 6.6, 2.75 + sin(v) * r];
      },
      (u, v, i, k) => (u < 0.1 ? "#4a4d59" : u > 0.84 ? tone([i, k], BLACK) : i % 4 === 0 ? "#d5d3d0" : tone([i, k], TILES)),
      (x, y, z) => [x - s * 2.55, 0, z - 2.75],
    );
    rod(1.02, 0.9, 0.2, DARK, s * 2.55, 3.95, 2.75);
    kit.add(bell, "#7d808d", [s * 2.55, 3.9, 2.85], { size: 0.52 });
    for (const y of [5, 5.6]) dot(0.17, INK, s * 3.72, y, 3);
  }
  // The flap under the engines.
  box(6.2, 2, 0.3, "#262934", 0, TAIL - 0.9, -2.85, { turned: [0.12, 0, 0] });
}

/** The doors of the hold lie open at both sides. Their silver insides cool the ship. */
function doors(kit) {
  const { box } = tools(kit);
  for (const s of [-1, 1]) {
    const [hx, , hz] = body(20, HINGE),
      way = -2.5;
    const leaf = (off) => (y, a) => {
      const [x, , z] = body(20, a),
        [dx, dz] = [x - hx, z - hz],
        k = 1 + off / hypot(x, z);
      const [ex, ez] = [dx * k, dz * k];
      return [s * (hx + 0.12 + ex * cos(way) - ez * sin(way)), y, hz + 0.1 + ex * sin(way) + ez * cos(way)];
    };
    const spread = steps(HINGE, PI / 2 - 0.02, 12);
    for (let part = 0; part < 4; part += 1) {
      const long = (FLOORS * HIGH) / 4,
        ys = steps(BASE + part * long + 0.08, BASE + (part + 1) * long - 0.08, 8);
      skin(
        kit,
        ys,
        spread,
        leaf(-0.1),
        (y, a, i, k) => {
          // Pipes run along them.
          if (k === 1 || k === 12 || i === 1 || i === 8) return "#e4e1dc";
          return ["#8d99b0", "#b3bccb", "#c3cad6"][k % 3];
        },
        () => [0, 0, 1],
      );
      skin(kit, ys, spread, leaf(0.12), (y, a, i, k) => tone([i + part * 7, k], TILES), () => [0, 0, -1]);
      const [x, , z] = leaf(0)(0, PI / 2 - 0.02);
      box(0.2, long - 0.2, 0.32, WHITE, x, ys[0] + long / 2 - 0.08, z);
    }
    const [x, , z] = leaf(-0.25)(0, 0.8);
    for (const y of [BASE + 0.5, ROOF - 0.5]) box(0.24, 0.3, 0.4, GOLD, x, y, z);
  }
}

/** The wings: wide triangles whose edges stand the heat. */
const LEAD = [
  [3.5, 26.5],
  [4.6, 22.2],
  [6.2, 17.6],
  [7.2, 15.9],
  [12.9, 9.9],
  [13.5, 8.9],
  [13.9, 7.6],
];
const onLine = (points, x) => {
  const i = max(1, points.findIndex(([at]) => at >= x) === -1 ? points.length - 1 : points.findIndex(([at]) => at >= x)),
    [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
  return ay + ((by - ay) * min(1, max(0, (x - ax) / (bx - ax))));
};
function wing(u, v, face) {
  const x = 3.5 + u * 10.4,
    lead = onLine(LEAD, x),
    trail = 5 + u * 1.5,
    thick = 0.95 * (1 - u * 0.72) * min(1, (lead - trail) / 4),
    bulge = min(1, (v / 0.16) ** 0.5) * (1 - max(0, v - 0.3) / 0.75) ** 0.9;
  return [x, lead + (trail - lead) * v, -2.15 + u * 0.35 + face * thick * (face > 0 ? bulge : bulge * 0.5)];
}
/** Three by five dots for each letter. */
const LETTERS = { C: "###|#..|#..|#..|###", O: "###|#.#|#.#|#.#|###", P: "###|#.#|###|#..|#..", I: "#|#|#|#|#", E: "###|#..|##.|#..|###", R: "##.|#.#|##.|#.#|#.#" };
function wings(kit) {
  const { box, dot } = tools(kit);
  for (const s of [-1, 1]) {
    const at = (face) => (u, v) => {
      const [x, y, z] = wing(u, v, face);
      return [s * x, y, z];
    };
    const across = steps(0, 1, 20),
      along = [0, 0.025, 0.06, 0.1, ...steps(0.16, 0.78, 10), 0.8, 0.86, 0.92, 0.98, 1];
    skin(
      kit,
      across,
      along,
      at(1),
      (u, v, i, k) => {
        const [, y] = wing(u, v, 1),
          [, lead] = wing(u, 0, 1),
          fromEdge = lead - y;
        if (u > 0.95) return "#4a4d59";
        if (fromEdge < 0.55) return "#6b6e7b";
        if (fromEdge < 1.25) return tone([i, k], BLACK);
        if (v > 0.78 && v < 0.8) return "#3a3d4a";
        if (v > 0.98) return "#262934";
        if (v > 0.8) return abs(u - 0.5) < 0.025 ? "#3a3d4a" : tone([i, k], ["#dbd8d3", "#d2cfca"]);
        return tone([i, k], TILES);
      },
      () => [0, 0, 1],
    );
    skin(kit, across, along, at(-1), (u, v, i, k) => tone([i, k], BLACK), () => [0, 0, -1]);
    dot(0.24, s > 0 ? GREEN : RED, s * 13.85, 7.4, -1.7, { lit: 2.6 });
  }
  // The name on one wing, the sign on the other.
  let x = 4.75;
  const size = 0.235;
  for (const letter of "COPPICER") {
    const rows = LETTERS[letter].split("|");
    rows.forEach((row, n) =>
      [...row].forEach((point, i) => {
        if (point !== "#") return;
        const [px, py] = [x + i * size, 9.1 - n * size],
          u = (px - 3.5) / 10.4,
          [, lead] = wing(u, 0, 1),
          [, trail] = wing(u, 1, 1),
          [, , z] = wing(u, (py - lead) / (trail - lead), 1);
        box(size, size, 0.08, "#23262f", px, py, z + 0.03);
      }),
    );
    x += (rows[0].length + 1) * size;
  }
  kit.add(hoop(0.72, 0.17, 4.6), BLUE, [-8.2, 8.5, -1.1], { turned: [0, 0, 0.85] });
  dot(0.24, GREEN, -8.2, 8.5, -1.1, { size: [1, 1, 0.5] });
}

/** The fin stands on the back, between the pods. It's split where the rudder begins. */
function fin(kit) {
  const { box } = tools(kit);
  for (const s of [-1, 1])
    skin(
      kit,
      steps(0, 1, 12),
      [0, 0.04, 0.1, ...steps(0.18, 0.6, 5), 0.63, 0.75, 0.86, 0.96, 1],
      (u, v) => {
        const lead = 10.7 - u * 5.6,
          trail = 6.2 - u * 3.6,
          thick = (0.42 - u * 0.2) * min(1, (v / 0.14) ** 0.5) * (1 - max(0, v - 0.4) * 0.8);
        return [s * (thick + 0.02), lead + (trail - lead) * v, 3.3 + u * 8];
      },
      (u, v, i, k) => {
        if (v < 0.05) return "#dcd9d4";
        if (u > 0.93) return "#3a3d4a";
        if (v > 0.6 && v < 0.63) return "#3a3d4a";
        if (v > 0.63) return abs(u - 0.5) < 0.045 ? "#3a3d4a" : tone([i, k], ["#dbd8d3", "#d2cfca"]);
        return tone([i, k], TILES);
      },
      () => [s, 0, 0],
    );
  box(0.34, 0.22, 9.7, "#e4e1dc", 0, 7.95, 7.3, { turned: [0.611, 0, 0] });
}

/** A bar from one place to another. */
function bar(kit, from, to, thick, colour, { end = thick, lit = 0 } = {}) {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)],
    way = b.clone().sub(a),
    long = way.length();
  kit.base.compose(a.add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()), new THREE.Vector3(1, long, 1));
  kit.add(tube(end, thick, 1, 10), colour, [0, 0, 0], { lit });
  kit.from();
}

function legs(kit) {
  const { box, rod } = tools(kit);
  for (const [x, z] of LEGS) {
    const [sx, sz] = [sign(x), sign(z)],
      low = sink(x, z),
      knee = [x * 0.965, low + 0.95, z * 0.965],
      top = [sx * 3.5, 7.4, sz * (sz > 0 ? 2.1 : 2.4)];
    // The thick part of the leg, the thin one that slides in it, and two bars that hold it.
    const between = top.map((value, i) => value + (knee[i] - value) * 0.56);
    bar(kit, top, between, 0.5, WHITE, { end: 0.56 });
    bar(kit, between, knee, 0.27, FOIL);
    bar(kit, between, top.map((value, i) => value + (knee[i] - value) * 0.52), 0.62, GOLD);
    bar(kit, [sx * 1.2, TAIL + 0.1, sz * 2.6], knee, 0.17, FOIL);
    bar(kit, [sx * 3.4, TAIL + 0.1, sz * 0.4], knee, 0.17, FOIL);
    box(1.3, 1.5, 1.2, GOLD, sx * 3.45, 7.4, sz * 2.1);
    box(1.1, 0.3, 1.3, FOIL, sx * 3.5, 6.9, sz * 2.15);
    rod(0.4, 0.5, 0.5, GOLD, x, low + 0.65, z);
    rod(0.9, 1.45, 0.34, LIGHT, x, low + 0.3, z);
    rod(1.5, 1.35, 0.18, MID, x, low + 0.07, z);
  }
}

/** The platform in front of the hold. The ramp to the ground begins at its right side. */
function platform(kit) {
  const { box } = tools(kit),
    edge = 6.85;
  box(7.4, 0.28, edge - 1.2, "#a9acb8", 0, BASE - 0.14, (edge + 1.2) / 2);
  for (let i = 0; i < 5; i += 1) box(7.2, 0.04, 0.1, "#7d808d", 0, BASE + 0.02, 2.2 + i);
  box(7.6, 0.34, 0.24, ORANGE, 0, BASE - 0.12, edge);
  for (let i = 0; i < 8; i += 1) box(0.46, 0.35, 0.25, i % 2 ? INK : FOIL, -3.4 + i * 0.95, BASE - 0.12, edge + 0.02);
  for (const s of [-1, 1]) {
    box(0.24, 0.34, edge - 1.2, ORANGE, s * 3.7, BASE - 0.12, (edge + 1.2) / 2);
    bar(kit, [s * 3.4, BASE - 0.2, edge - 0.6], [s * 3.6, BASE - 4.2, 2.6], 0.16, FOIL);
    bar(kit, [s * 1, BASE - 0.2, edge - 0.6], [s * 1.9, BASE - 3, 3.4], 0.13, FOIL);
    box(0.16, 1.3, 0.16, LIGHT, s * 3.65, BASE + 0.6, edge - 0.05);
    box(0.3, 0.3, 0.3, WARM, s * 3.65, BASE + 1.35, edge - 0.05, { lit: 2.4 });
  }
  for (let i = 0; i < 4; i += 1) box(0.1, 1, 0.1, LIGHT, -3.65, BASE + 0.5, 3.4 + i * 1.1);
  box(0.12, 0.12, 3.5, LIGHT, -3.65, BASE + 1, 5.05);
  for (let i = 0; i < 7; i += 1) box(0.1, 1, 0.1, LIGHT, -3.65 + i * 1.2, BASE + 0.5, edge - 0.05);
  box(7.3, 0.12, 0.12, LIGHT, 0, BASE + 1, edge - 0.05);
}

/** The ramp: a steep bridge to the ground, with a lane for each way. */
function ramp(kit) {
  const { box, rod } = tools(kit),
    [top, foot] = [new THREE.Vector3(...onRamp(0)), new THREE.Vector3(...onRamp(1))],
    along = foot.clone().sub(top),
    long = along.length(),
    across = new THREE.Vector3(...onRamp(0, 1)).sub(top).normalize(),
    half = RAMP.wide / 2;
  along.normalize();
  // From here on, x goes down the ramp, y away from it and z across it.
  kit.base.makeBasis(along, across.clone().cross(along), across).setPosition(top);
  box(long, 0.2, RAMP.wide, "#a9acb8", long / 2, -0.12, 0);
  for (let i = 0; i < Math.floor(long / 0.62); i += 1) for (const s of [-1, 1]) box(0.13, 0.08, half - 0.3, "#6f7280", 0.4 + i * 0.62, 0.02, (s * half) / 2);
  box(long, 0.1, 0.14, FOIL, long / 2, 0.04, 0);
  // Arrows of light say which lane goes up and which one down.
  for (let i = 0; i < 5; i += 1)
    for (const s of [-1, 1]) for (const k of [-1, 1]) box(0.5, 0.06, 0.14, s < 0 ? GREEN : ICE, 2 + i * 3.5, 0.06, (s * half) / 2 + k * 0.16, { turned: [0, s * k * 0.75, 0], lit: 1.3 });
  for (const s of [-1, 1]) {
    box(long + 0.3, 0.42, 0.18, ORANGE, long / 2, -0.16, s * half);
    box(long, 0.1, 0.1, LIGHT, long / 2, 1, s * half);
    box(long, 0.06, 0.06, GREY, long / 2, 0.55, s * half);
    for (let i = 0; i < 10; i += 1) {
      const x = 0.2 + ((long - 0.4) * i) / 9;
      box(0.1, 1, 0.1, LIGHT, x, 0.5, s * half);
      if (i % 3 === 0) box(0.24, 0.24, 0.24, WARM, x, 1.16, s * half, { lit: 2.4 });
    }
  }
  for (let i = 0; i < 6; i += 1) box(0.34, 0.12, RAMP.wide / 6, i % 2 ? INK : FOIL, long - 0.2, 0.05, -half + (i + 0.5) * (RAMP.wide / 6));
  kit.from();
  // What holds it: two frames that stand on the ground, and two arms from the body of the ship.
  for (const far of [0.5, 0.78]) {
    for (const s of [-1, 1]) {
      const [x, y, z] = onRamp(far, s * (half - 0.15)),
        [fx, , fz] = onRamp(far, s * (half + 0.5)),
        low = sink(fx, fz);
      bar(kit, [x, y - 0.3, z], [fx, low, fz], 0.14, GOLD);
      rod(0.42, 0.55, 0.16, LIGHT, fx, low + 0.1, fz);
    }
    const [a, b] = [-1, 1].map((s) => onRamp(far, s * half));
    bar(kit, [a[0], a[1] - 0.6, a[2]], [b[0], b[1] - 0.6, b[2]], 0.12, ORANGE);
  }
  for (const s of [-1, 1]) {
    const [x, y, z] = onRamp(0.3, s * (half - 0.3));
    bar(kit, [3.5, 7.2, 2.1 + s * 0.5], [x, y - 0.3, z], 0.15, FOIL);
  }
  const [x, , z] = onRamp(1.04);
  rod(2.1, 2.3, 0.16, "#8b8d98", x, sink(x, z) + 0.04, z);
}

// ---- the rooms

/** From the bottom up: left and right, each with the colour of its wall. */
const ROOMS = [
  [
    ["kitchen", "#8a6240"],
    ["gym", "#41686c"],
  ],
  [
    ["beds", "#3c4a74"],
    ["garden", "#6d3f6e"],
  ],
  [
    ["cinema", "#4a3a6e"],
    ["beds", "#35567a"],
  ],
  [
    ["gym", "#5d4a34"],
    ["kitchen", "#2f6a5c"],
  ],
  [
    ["garden", "#2f6a5c"],
    ["bridge", "#2a4a80"],
  ],
];
const MORE = {
  ...HOMES,
  cinema({ box, dot }) {
    box(2.2, 1.3, 0.1, INK, 0, 1.6, -1.3);
    box(2, 1.1, 0.06, "#6fdcf5", 0, 1.6, -1.24, { lit: 0.9 });
    box(0.8, 0.5, 0.06, "#e0603c", -0.3, 1.5, -1.2, { lit: 0.8 });
    box(1.9, 0.4, 0.7, RED, 0, 0.25, 0.2);
    box(1.9, 0.8, 0.25, "#a02c26", 0, 0.5, 0.6);
    dot(0.2, PAPER, 1.1, 0.3, 0.2);
  },
  bridge({ box, rod, dot }) {
    box(2.6, 1.5, 0.1, INK, 0, 1.7, -1.3);
    for (let i = 0; i < 9; i += 1) box(0.09, 0.09, 0.05, "#ffffff", -1.1 + i * 0.27, 1.2 + ((i * 7) % 10) * 0.1, -1.23, { lit: 1.5 });
    dot(0.36, BLUE, 0.6, 1.9, -1.22, { size: [1, 1, 0.2], lit: 0.8 });
    box(2.4, 0.6, 0.6, WHITE, 0, 0.3, -0.7);
    for (let i = 0; i < 6; i += 1) box(0.22, 0.1, 0.22, [GREEN, ICE, RED, GOLD][i % 4], -0.95 + i * 0.38, 0.64, -0.6, { lit: 1.3 });
    rod(0.35, 0.3, 0.5, ORANGE, 0, 0.3, 0.3);
  },
};
const WALL = -2.66;
/** The wall at the back of a room: brightest under its lamp. */
function paper() {
  const shape = new THREE.PlaneGeometry(3.6, HIGH - 0.2, 10, 8),
    at = shape.attributes.position,
    tones = [];
  for (let i = 0; i < at.count; i += 1) {
    const light = 1.4 - (hypot(at.getX(i) * 0.7, at.getY(i) - HIGH / 2) / HIGH) * 0.8;
    tones.push(light, light, light);
  }
  shape.setAttribute("color", new THREE.Float32BufferAttribute(tones, 3));
  return shape;
}
function rooms(all) {
  const kit = new Kit(),
    { box } = tools(kit),
    walls = new THREE.InstancedMesh(paper(), new THREE.MeshBasicMaterial({ vertexColors: true }), FLOORS * 2),
    at = new THREE.Object3D(),
    colourOf = new THREE.Color();
  ROOMS.forEach((pair, f) => {
    const y = BASE + f * HIGH;
    kit.from();
    if (f) {
      box(7.2, 0.26, 4.1, LIGHT, 0, y - 0.13, -0.6);
      box(7.2, 0.3, 0.16, GOLD, 0, y - 0.13, 1.5);
    }
    box(7.1, 0.04, 4, "#8b8d98", 0, y + 0.01, -0.6);
    box(0.14, HIGH - 0.2, 1.2, LIGHT, 0, y + HIGH / 2 - 0.1, WALL + 0.65);
    pair.forEach(([kind, colour], i) => {
      const x = (i ? 1 : -1) * (SIDE + 0.05);
      at.position.set(x, y + HIGH / 2 - 0.1, WALL);
      at.updateMatrix();
      walls.setMatrixAt(f * 2 + i, at.matrix);
      walls.setColorAt(f * 2 + i, colourOf.set(colour));
      kit.from();
      box(1.2, 0.1, 0.4, WARM, x, y + HIGH - 0.34, -0.7, { lit: 1.8 });
      kit.from(x, y, -1.2, 0, 1.06);
      MORE[kind](tools(kit));
    });
  });
  kit.from();
  for (const x of [-1.15, 1.15]) box(0.1, FLOORS * HIGH, 0.1, FOIL, x, BASE + (FLOORS * HIGH) / 2, 1.62);
  const lived = kit.mesh(UPRIGHT);
  lived.castShadow = false;
  all.add(lived, walls);
}

/** Where the engines blew the dust away when it landed. */
function scorch() {
  const kit = new Kit();
  skin(
    kit,
    steps(0, 1, 8),
    steps(0, 2 * PI, 72),
    (u, a) => {
      const far = 1 + u * 15.5;
      return [sin(a) * far, 0.05, cos(a) * far];
    },
    (u, a, i, k) => {
      const reach = 0.46 + 0.5 * abs(sin(k * 12.9) * cos(k * 4.1));
      return u > reach ? null : u > reach * 0.72 ? "#85868f" : u > reach * 0.42 ? "#75767f" : "#62636d";
    },
    () => [0, 1, 0],
  );
  const mesh = kit.mesh();
  mesh.castShadow = false;
  return mesh;
}

export function shuttle(scene) {
  const all = new THREE.Group(),
    kit = new Kit();
  all.rotation.y = TURN;
  all.scale.setScalar(SIZE);
  scene.add(all, scorch());
  rooms(all);
  fuselage(kit);
  doors(kit);
  wings(kit);
  fin(kit);
  legs(kit);
  platform(kit);
  ramp(kit);
  all.add(kit.mesh(UPRIGHT));
  return all;
}
