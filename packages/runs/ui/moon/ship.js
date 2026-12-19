// The ship that brought everybody here. Nobody works in it: it's home. Its front is open, so you see who sleeps, eats, plays
// and rides the lift. A ramp leads down to the ground, where the colonies are.
import { Kit, THREE, UPRIGHT, hoop, shell, turned } from "./kit.js";
import { BLUE, DARK, FOIL, GOLD, GREEN, GREY, HOMES, ICE, INK, LIGHT, MID, ORANGE, PAPER, RED, WARM, WHITE, flat, tools } from "./desks.js";

/** How big the ship is. Everything below is drawn at size 1; what others get to know is the real size. */
const SIZE = 1.3,
  foot = 13,
  edge = 5.1,
  base = 3.1,
  high = 3.15,
  lift = 1.5,
  side = 2.95,
  R = 5.7,
  WALL = -1.7,
  OPEN = 1.12,
  WIDE = 3.5;
export const FLOORS = 5,
  FOOT = foot * SIZE,
  EDGE = edge * SIZE,
  BASE = base * SIZE,
  HIGH = high * SIZE,
  LIFT = lift * SIZE,
  SIDE = side * SIZE,
  WIDTH = R * SIZE;
const ROOF = base + FLOORS * high,
  top = ROOF + 8.6;
export const TOP = top * SIZE;
/** The rooms beside the lift, from the bottom up: left and right, each with the colour of its wall. */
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
/** The wall at the back of a room: brightest under its lamp. */
function paper() {
  const shape = new THREE.PlaneGeometry(WIDE, high - 0.25, 10, 8),
    at = shape.attributes.position,
    tones = [];
  for (let i = 0; i < at.count; i += 1) {
    const tone = 1.35 - (Math.hypot(at.getX(i) * 0.7, at.getY(i) - high / 2) / high) * 0.8;
    tones.push(tone, tone, tone);
  }
  shape.setAttribute("color", new THREE.Float32BufferAttribute(tones, 3));
  return shape;
}

function inside(all) {
  const kit = new Kit(),
    { box } = tools(kit),
    walls = new THREE.InstancedMesh(paper(), new THREE.MeshBasicMaterial({ vertexColors: true }), FLOORS * 3),
    at = new THREE.Object3D(),
    tone = new THREE.Color();
  let n = 0;
  const hang = (x, y, wide, colour) => {
    at.position.set(x, y + high / 2 - 0.1, WALL);
    at.scale.set(wide / WIDE, 1, 1);
    at.updateMatrix();
    walls.setMatrixAt(n, at.matrix);
    walls.setColorAt(n, tone.set(colour));
    n += 1;
  };
  ROOMS.forEach((pair, f) => {
    const y = base + f * high;
    hang(0, y, 2.2, "#39405c");
    pair.forEach(([kind, colour], i) => {
      const s = i ? 1 : -1,
        x = s * side;
      hang(x, y, WIDE, colour);
      kit.from();
      box(WIDE + 0.3, 0.24, 4.9, LIGHT, x + s * 0.1, y - 0.12, 0.75);
      box(WIDE, 0.04, 4.4, "#8b8d98", x, y + 0.01, 0.7);
      box(1, 0.08, 0.4, WARM, x, y + high - 0.32, 0, { lit: 1.6 });
      box(0.12, high - 0.2, 1.7, LIGHT, s * 1.18, y + high / 2 - 0.1, WALL + 0.9);
      kit.from(x, y, -0.35);
      MORE[kind](tools(kit));
    });
  });
  kit.from();
  box(2.1, 0.24, 4.9, LIGHT, 0, base - 0.12, 0.75);
  for (const x of [-1, 1]) box(0.12, FLOORS * high, 0.12, FOIL, x, base + (FLOORS * high) / 2, lift - 0.9);
  box(2.1, 0.5, 0.5, FOIL, 0, ROOF - 0.3, lift - 0.7);
  const lived = kit.mesh(UPRIGHT);
  lived.castShadow = false;
  all.add(lived, walls);
}

function hull(kit) {
  const { box, rod, dot } = tools(kit),
    round = (key, points, colour) => kit.add(turned(key, points, 30), colour),
    full = Math.PI * 2;
  // Open at the front, with a thick edge around the opening, and small windows at the back.
  kit.add(
    shell(
      "hull",
      [
        [R, ROOF],
        [R, base - 0.3],
      ],
      OPEN,
      full - OPEN,
    ),
    WHITE,
  );
  kit.add(
    shell(
      "hull2",
      [
        [R - 0.35, base - 0.3],
        [R - 0.35, ROOF],
      ],
      OPEN,
      full - OPEN,
    ),
    GREY,
  );
  for (const s of [-1, 1]) {
    kit.from(Math.sin(OPEN) * (R - 0.15) * s, 0, Math.cos(OPEN) * (R - 0.15), s * OPEN);
    box(0.6, FLOORS * high + 0.2, 0.6, WHITE, 0, base + (FLOORS * high) / 2, 0);
    for (let f = 0; f < FLOORS; f += 1) box(0.26, 0.26, 0.1, WARM, 0, base + f * high + 1.6, 0.32, { lit: 1.6 });
  }
  for (let f = 0; f < FLOORS; f += 1)
    for (const a of [1.75, 2.45, 3.14, 3.84, 4.53]) {
      kit.from(Math.sin(a) * R, base + f * high + 1.6, Math.cos(a) * R, a);
      kit.add(hoop(0.46, 0.1), GREY);
      rod(0.44, 0.44, 0.08, WARM, 0, 0, 0, { turned: [flat, 0, 0], lit: 1.3 });
    }
  kit.from();
  // Above: the nose with its windows.
  round(
    "crown",
    [
      [0.01, ROOF + 0.7],
      [R + 0.12, ROOF + 0.7],
      [R + 0.12, ROOF - 0.1],
      [0.01, ROOF - 0.1],
    ],
    ORANGE,
  );
  round(
    "nose",
    [
      [0.01, ROOF + 8.2],
      [0.5, ROOF + 8],
      [1.6, ROOF + 6.9],
      [3, ROOF + 5],
      [4.3, ROOF + 3],
      [5.2, ROOF + 1.4],
      [5.6, ROOF + 0.6],
      [0.01, ROOF + 0.6],
    ],
    WHITE,
  );
  round(
    "tip",
    [
      [0.01, ROOF + 8.5],
      [0.56, ROOF + 8.2],
      [1.72, ROOF + 7],
      [2.6, ROOF + 5.75],
      [2.5, ROOF + 5.7],
      [0.01, ROOF + 5.7],
    ],
    ORANGE,
  );
  rod(0.07, 0.1, 1.6, LIGHT, 0, top + 0.6, 0);
  dot(0.26, RED, 0, top + 1.5, 0, { lit: 2.6 });
  for (let i = -2; i < 3; i += 1) {
    const a = i * 0.34;
    kit.base.compose(
      new THREE.Vector3(Math.sin(a) * 4.45, ROOF + 2.75, Math.cos(a) * 4.45),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.56, a, 0, "YXZ")),
      new THREE.Vector3(1, 1, 1),
    );
    box(1.36, 1.3, 0.2, INK, 0, 0, 0);
    box(1.1, 1.04, 0.22, ICE, 0, 0, 0.04, { lit: 0.7 });
    box(0.3, 0.24, 0.24, "#ffffff", -0.26, 0.28, 0.05, { lit: 1 });
  }
  kit.from();
  // Below: a belt, engines and golden legs.
  round(
    "belt",
    [
      [0.01, base - 0.25],
      [R + 0.1, base - 0.25],
      [R + 0.16, base - 0.75],
      [R - 0.2, base - 1.2],
      [0.01, base - 1.2],
    ],
    WHITE,
  );
  round(
    "belt2",
    [
      [0.01, base - 0.6],
      [R + 0.2, base - 0.6],
      [R + 0.2, base - 0.9],
      [0.01, base - 0.9],
    ],
    ORANGE,
  );
  round(
    "under",
    [
      [0.01, base - 1.1],
      [R - 0.6, base - 1.1],
      [R - 1.6, base - 1.6],
      [0.01, base - 1.6],
    ],
    DARK,
  );
  for (const [x, z] of [
    [-2.4, -1.4],
    [2.4, -1.4],
    [0, 1.4],
  ]) {
    kit.add(
      turned("bell", [
        [0.01, 0],
        [0.4, 0],
        [0.55, -0.3],
        [0.95, -1],
        [1.1, -1.3],
        [0.98, -1.3],
        [0.4, -0.4],
        [0.01, -0.4],
      ]),
      MID,
      [x, base - 1.5, z],
    );
    kit.add(hoop(1.06, 0.07), GOLD, [x, base - 2.78, z], { turned: [flat, 0, 0] });
  }
  for (const a of [0.95, 2.3, -2.3, -0.95]) {
    kit.from(0, 0, 0, a);
    rod(0.2, 0.2, 4.2, FOIL, 0, 1.25, 6.35, { turned: [-0.62, 0, 0] });
    rod(0.12, 0.12, 3, GOLD, 0, 1.0, 5.2, { turned: [-1.1, 0, 0] });
    rod(0.85, 1, 0.24, LIGHT, 0, -0.18, 7.6);
    rod(0.3, 0.34, 0.6, GOLD, 0, 0.08, 7.6);
  }
  kit.from();
}

/** From the lift down to the dust. It bends with the ground, like the feet on it. */
function ramp(kit) {
  const { box } = tools(kit),
    long = foot - edge,
    slope = Math.hypot(base, long);
  kit.base.compose(
    new THREE.Vector3(0, base / 2 - 0.42, (foot + edge) / 2),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.atan2(base, long), 0, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  box(2.5, 0.2, slope + 0.2, GREY, 0, 0.3, 0);
  for (let i = 0; i < 11; i += 1) box(2.3, 0.1, 0.22, LIGHT, 0, 0.42, (i / 10 - 0.5) * (slope - 0.6));
  for (const s of [-1, 1]) {
    box(0.2, 0.3, slope + 0.2, ORANGE, s * 1.3, 0.42, 0);
    for (let i = 0; i < 5; i += 1) box(0.24, 0.24, 0.24, WARM, s * 1.32, 0.68, (i / 4 - 0.5) * (slope - 0.4), { lit: 2 });
  }
  kit.from();
  box(2.2, 0.24, edge - 3, LIGHT, 0, base - 0.12, (edge + 3) / 2);
}

export function rocket(scene) {
  const all = new THREE.Group(),
    kit = new Kit(),
    way = new Kit();
  all.scale.setScalar(SIZE);
  scene.add(all);
  inside(all);
  hull(kit);
  all.add(kit.mesh(UPRIGHT));
  ramp(way);
  all.add(way.mesh());
  return all;
}
