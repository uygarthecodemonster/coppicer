// The rooms inside the ship and the domes. They look like the Moon because the same engine makes them: its shapes, its
// lights, its few colours and its astronauts. The page lays out what is written and says with `data-fur` which piece of
// furniture belongs behind a part of it. This file builds that furniture where the page put the words, so both always fit.
// Places are given in the points of the window; the wall at the back is the plane z = 0.
import { Kit, THREE, UPRIGHT, ball, block, onBall, tube } from "./kit.js";
import { Crew, settler } from "./people.js";
import { pixels } from "./pixels.js";

/** One pixel of a room is so many of the window. One unit of the room is `UNIT` points wide at the wall. */
const DOT = 4,
  UNIT = 40,
  FAR = 62,
  half = Math.PI / 2;
export const C = { WHITE: "#efece6", LIGHT: "#cfcdca", GREY: "#9a9aa0", MID: "#6d6f7a", DARK: "#3a3d4a", INK: "#171a26", GOLD: "#d9982f", FOIL: "#f0b945", ORANGE: "#e0603c", RED: "#c93a30", BLUE: "#3a86d8", ICE: "#8fe6ff", GREEN: "#6fd08a", WARM: "#ffd98a", WOOD: "#a86f3c", PAPER: "#fff6e2", GLASS: "#0a1226" };
const STEEL = { wall: ["#50566c", "#4d5369", "#535970", "#4b5167"], seam: "#28344e", trim: C.ORANGE };
/** The walls of every room. A colony's dome is made of steel. */
const WALLS = {
  control: { wall: ["#33518a", "#2f4b80", "#375793", "#2c4676"], seam: "#1c2c50", trim: C.GOLD },
  shelves: { wall: ["#a06a34", "#9a6530", "#a66e38", "#94602c"], seam: "#5a3312", trim: C.ORANGE },
  numbers: { wall: ["#2c6b5b", "#296455", "#2f7161", "#275f51"], seam: "#163a31", trim: C.GOLD },
  history: { wall: ["#54468a", "#4f4182", "#594a92", "#4a3d7a"], seam: "#2a2150", trim: C.GOLD },
  workshop: { wall: ["#7c4438", "#753f34", "#83483c", "#6e3b30"], seam: "#3f1f18", trim: C.FOIL },
  crew: { wall: ["#39747a", "#356d73", "#3d7b82", "#31666c"], seam: "#1a3d41", trim: C.GOLD },
};
const LAMPS = { green: C.GREEN, foil: C.FOIL, ice: C.ICE, red: C.RED };
/** What a film on a rack says with its lamp, and somebody at a desk with theirs. */
const FILM = { next: [C.FOIL, 2], ready: [C.GREEN, 2], held: [C.RED, 2], out: [C.GREY, 0], away: [C.MID, 0] };
const SEAT = { live: [C.ICE, 2, "work"], done: [C.GREEN, 1, "stand"], todo: [C.DARK, 0, "sleep"], ask: [C.FOIL, 2.2, "ask"], wrong: [C.RED, 2.2, "wrong"] };

/**
 * What every deck of the menu looks like from the side: the colour of its wall, and what stands in it. `x` is its left
 * edge and `foot` its floor.
 */
const bars = [12, 26, 20, 40, 34, 56];
const DECKS = {
  control: ["#2a5a9a", ({ box, x, y, foot }) => {
    box(x + 16, foot - 34, 74, 34, C.LIGHT, 3, 0.8);
    box(x + 20, y + 62, 66, 30, C.INK, 2.5, 0.2);
    for (let i = 0; i < 4; i += 1) box(x + 26 + i * 15, y + 68, 8, 16, [C.GREEN, C.ICE, C.FOIL, C.GREEN][i], 2.6, 0.1, { lit: 1.4 });
  }],
  shelves: ["#9a6a3c", ({ box, x, foot }) => {
    for (const r of [0, 1]) {
      box(x + 14, foot - 8 - r * 36, 120, 5, C.WOOD, 3, 0.6);
      for (let i = 0; i < 6; i += 1) box(x + 18 + i * 19, foot - 34 - r * 36, 14, 26, ["#3a86d8", "#e0603c", "#f0b945", "#6fd08a", "#a58cf0"][(i + r * 2) % 5], 2.9, 0.4, { lit: 0.3 });
    }
  }],
  numbers: ["#2f7a66", ({ box, x, foot }) => {
    for (let i = 0; i < 6; i += 1) box(x + 18 + i * 18, foot - 14 - bars[i], 12, 14 + bars[i], i === 5 ? C.FOIL : C.ICE, 2.8, 0.3, { lit: 0.8 });
  }],
  history: ["#5a4a8e", ({ box, x, foot }) => {
    for (let r = 0; r < 3; r += 1)
      for (let i = 0; i < 4; i += 1) {
        box(x + 16 + i * 29, foot - 26 - r * 26, 26, 23, C.GREY, 2.8, 0.5);
        box(x + 24 + i * 29, foot - 18 - r * 26, 10, 4, C.INK, 2.9, 0.2);
      }
  }],
  workshop: ["#8a4a3c", ({ box, x, foot }) => {
    box(x + 14, foot - 30, 118, 8, C.WOOD, 3, 0.8);
    for (const a of [20, 118]) box(x + a, foot - 22, 8, 22, C.WOOD, 3, 0.6);
    for (let i = 0; i < 3; i += 1) {
      box(x + 30 + i * 32, foot - 44, 18, 14, C.DARK, 3.1, 0.5);
      box(x + 37 + i * 32, foot - 64, 4, 22, C.LIGHT, 3.2, 0.2);
      box(x + 33 + i * 32, foot - 70, 12, 10, [C.RED, C.GREEN, C.FOIL][i], 3.3, 0.3, { lit: 0.8 });
    }
  }],
  crew: ["#3f7f86", ({ box, x, foot }) => {
    for (const r of [0, 1]) {
      box(x + 16, foot - 16 - r * 38, 96, 8, C.GREY, 3, 0.6);
      box(x + 18, foot - 28 - r * 38, 92, 12, C.WHITE, 2.9, 0.6);
      box(x + 44, foot - 32 - r * 38, 66, 16, r ? C.BLUE : C.ORANGE, 3, 0.6);
    }
  }],
  now: ["#b5642c", ({ box, x, foot }) => {
    for (let i = 0; i < 3; i += 1) {
      box(x + 16 + i * 40, foot - 26, 30, 26, C.LIGHT, 3, 0.6);
      box(x + 20 + i * 40, foot - 48, 22, 18, i === 1 ? C.ICE : C.GREEN, 3, 0.3, { lit: 1.1 });
    }
  }],
};
for (const [like, name] of [["history", "runs"], ["shelves", "shelf"], ["numbers", "figures"], ["workshop", "dials"]]) DECKS[name] = DECKS[like];

const SAID = ["fur", "deck", "on", "lift", "lamp", "level", "mark", "state", "picture", "tone", "colour", "code", "people", "desks", "asleep", "of", "full", "count"];

/** Whether all of it is seen: what its room cuts off isn't there for the furniture either. */
function fits(one, root) {
  const box = one.getBoundingClientRect();
  for (let up = one.parentElement; up && up !== root; up = up.parentElement) {
    if (window.getComputedStyle(up).overflowX === "visible") continue;
    const edge = up.getBoundingClientRect();
    if (box.left < edge.left - 1 || box.top < edge.top - 1 || box.right > edge.right + 1 || box.bottom > edge.bottom + 1) return false;
  }
  return box.width > 0 && box.height > 0;
}

/** What the page wants behind its words: every part with `data-fur`, where it is, and its pieces with `data-bit`. */
export function planOf(root) {
  const frame = root.getBoundingClientRect();
  const at = (one) => {
    const { x, y, width, height } = one.getBoundingClientRect();
    // Only what the furniture is made from: what a button does isn't its business.
    const said = Object.fromEntries(SAID.filter((name) => one.dataset[name] !== undefined).map((name) => [name, one.dataset[name]]));
    return { ...said, x: Math.round(x - frame.x), y: Math.round(y - frame.y), w: Math.round(width), h: Math.round(height) };
  };
  const parts = [...root.querySelectorAll("[data-fur]")].filter((one) => fits(one, root)).map((one) => ({ ...at(one), bits: [...one.querySelectorAll("[data-bit]")].filter((bit) => fits(bit, root)).map(at) }));
  return { w: Math.round(frame.width), h: Math.round(frame.height), tone: root.dataset.tone ?? "", parts };
}

/** A picture as so many pixels, cut to fit and made as dark as the room's light expects it. */
async function sheetOf(url, wide, high) {
  const image = new window.Image();
  image.src = url;
  await image.decode();
  const paper = Object.assign(document.createElement("canvas"), { width: wide, height: high }).getContext("2d");
  const k = Math.max(wide / image.naturalWidth, high / image.naturalHeight),
    [w, h] = [wide / k, high / k];
  paper.imageSmoothingQuality = "high";
  paper.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 2, w, h, 0, 0, wide, high);
  const { data } = paper.getImageData(0, 0, wide, high),
    out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 1) {
    const row = Math.floor(i / 4 / wide);
    out[i + (high - 1 - 2 * row) * wide * 4] = i % 4 === 3 ? 255 : 255 * (data[i] / 255) ** 1.9;
  }
  const map = new THREE.DataTexture(out, wide, high);
  map.needsUpdate = true;
  return map;
}

/** Makes the rooms in `host`. `show(plan)` builds the one the page asks for, and `hide()` puts it away. */
export function inside(host, { calm = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  const canvas = renderer.domElement;
  host.append(canvas);
  const scene = new THREE.Scene(),
    art = pixels(renderer),
    crew = new Crew(scene, 60),
    camera = new THREE.PerspectiveCamera(30, 1, 1, 900),
    sun = new THREE.DirectionalLight("#fff0d8", 1.9),
    pictures = new Map(),
    sheets = [];
  camera.position.set(0, 0, FAR);
  sun.position.set(-14, 26, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.001;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, new THREE.HemisphereLight("#a9c2ee", "#77748a", 1.6));
  let [W, H] = [1600, 1000];
  let kit = new Kit();
  let mesh = null;
  let people = [];
  let [said, round, shown, ended] = ["", 0, false, false];
  const started = performance.now();

  /** Where something has to be to be seen at a point of the window. */
  const on = (x, y, z = 0) => [((x - W / 2) / UNIT) * ((FAR - z) / FAR), ((H / 2 - y) / UNIT) * ((FAR - z) / FAR), z];
  /** A box that covers a part of the window, with its front at `z`. */
  const box = (x, y, w, h, c, z = 0, deep = 0.4, more) => {
    const [a, b] = on(x + w / 2, y + h / 2, z),
      k = (FAR - z) / FAR / UNIT;
    kit.add(block(1, 1, 1), c, [a, b, z - deep / 2], { size: [w * k, h * k, deep], ...more });
  };
  const rod = (x, y, z, r, long, c, { lies = false, ...more } = {}) => kit.add(tube(r, r, 1, 12), c, on(x, y, z), { size: [1, long, 1], turned: lies ? [0, 0, half] : [0, 0, 0], ...more });
  const dot = (x, y, z, r, c, more) => kit.add(ball(r, 10), c, on(x, y, z), more);
  /** Where in the window the floor is, so far in front of the wall. */
  const floorAt = (z) => H / 2 + (H / 2 - 88) * (FAR / (FAR - z));
  const pick = (n, list) => list[Math.abs(Math.floor(Math.sin(n * 127.1) * 43758.5)) % list.length];
  /** Somebody. `x` and `y` are where the feet are in the window. */
  const person = (x, y, z, colour, act = "stand", { face = 0, code = false, size = 1.75, ...more } = {}) => {
    const one = settler({ code, colour, seed: people.length * 7 + 3, size }),
      [a, b, c] = on(x, y, z);
    people.push((t) => {
      one.pose(act, t, { x: a, y: b, z: c, face, ...more }, false);
      crew.put(one);
    });
  };
  /** A picture from a file on the front of a box. It comes a moment later, when it is read. */
  const picture = (url, x, y, w, h, z = 1) => {
    const [wide, high, mine] = [Math.max(1, Math.round(w / DOT)), Math.max(1, Math.round(h / DOT)), round];
    const key = `${url} ${wide} ${high}`;
    if (!pictures.has(key)) pictures.set(key, sheetOf(url, wide, high).catch(() => null));
    pictures.get(key).then((map) => {
      if (!map || mine !== round || ended) return;
      const k = (FAR - z) / FAR / UNIT,
        sheet = new THREE.Mesh(new THREE.PlaneGeometry(w * k, h * k), new THREE.MeshBasicMaterial({ map }));
      sheet.position.set(...on(x + w / 2, y + h / 2, z + 0.06));
      scene.add(sheet);
      sheets.push(sheet);
      if (calm) draw();
    });
  };
  const api = { box, rod, dot, person, picture };

  /** The wall is made of plates with rivets, the floor is a grid, and a rail with lamps runs under the ceiling. */
  function shell({ wall, seam, trim }, top) {
    for (let x = 0; x < W; x += 100)
      for (let y = 0; y < H - 90; y += 100) {
        box(x + 1.5, y + 1.5, 97, 97, pick(x + y * 3.3, wall), -0.5);
        if ((x + y) % 300 === 0) for (const [a, b] of [[10, 10], [86, 10], [10, 86], [86, 86]]) box(x + a, y + b, 5, 5, seam, -0.42, 0.1);
      }
    box(-20, -20, W + 40, H + 40, seam, -1, 0.2);
    const [ground, wide] = [-H / 2 / UNIT + 2.05, Math.ceil(W / UNIT / 4) + 2];
    for (let z = 0; z < 14; z += 1) for (let i = -wide; i < wide; i += 1) kit.add(block(1.94, 0.3, 0.94), pick(i * 5 + z * 11, ["#8b8d98", "#8b8d98", "#83858f", "#94969f"]), [i * 2 + 1, ground, z]);
    for (let i = -Math.ceil(wide / 2); i <= Math.ceil(wide / 2); i += 1) kit.add(block(0.5, 0.34, 14), C.DARK, [i * 4, ground + 0.02, 6.5]);
    kit.add(block(W / UNIT + 4, 0.7, 0.5), trim, [0, ground + 0.35, -0.3]);
    for (const [y, r, c] of [[20, 0.28, C.GREY], [36, 0.18, trim], [48, 0.14, C.MID]]) rod(W / 2, top + y, 1, r, W / UNIT + 4, c, { lies: true });
    for (let x = 250; x < W; x += 200) box(x, top + 10, 18, 44, C.DARK, 1.6, 0.6);
  }

  const furniture = {
    /** The ship from the side, cut open: its decks are the menu, and the lift stands where you are. */
    decks({ x, y, w, h, bits }) {
      box(x, y - 20, w - 6, h + 40, C.DARK, 2.2, 1.6);
      box(x + w - 14, y - 20, 14, h + 40, C.WHITE, 2.6, 2);
      box(x, y - 20, 8, h + 40, C.WHITE, 2.6, 2);
      for (let a = y; a < y + h; a += 60) {
        box(x + w - 13, a, 12, 4, C.GREY, 2.7, 0.2);
        if ((a / 60) % 2 < 1) box(x + w - 11, a + 26, 8, 10, C.INK, 2.7, 0.2);
      }
      for (const a of [148, 184]) rod(x + a, y + h / 2, 3.1, 0.05, h / UNIT + 2, C.FOIL);
      for (const bit of bits) {
        const [tone, build] = DECKS[bit.deck] ?? ["#50566c", null],
          lit = bit.on === "yes",
          foot = bit.y + bit.h - 12;
        box(x + 8, bit.y, w - 22, bit.h - 10, tone, 2.3, 0.1, { lit: lit ? 0.85 : 0.12 });
        box(x + 8, foot, w - 22, 12, lit ? C.FOIL : C.GOLD, 2.9, 1.4, { lit: lit ? 0.5 : 0 });
        box(x + 60, bit.y + 3, 76, 6, lit ? "#ffffff" : C.WARM, 2.8, 0.5, { lit: lit ? 2.2 : 0.9 });
        if (bit.h > 96) build?.({ box, x, y: bit.y, foot });
        if (!lit) continue;
        const lift = bit.lift || C.ORANGE;
        box(x + 146, bit.y + 14, 40, 5, lift, 3.5, 0.8);
        box(x + 146, foot - 3, 40, 6, lift, 3.5, 0.8);
        for (const a of [146, 183]) box(x + a, bit.y + 14, 4, bit.h - 28, lift, 3.5, 0.2);
        person(x + 166, foot - 2, 3.2, "#5aa9ff", "wave", { size: 0.92 });
      }
    },
    /** A screen in its frame. What it says is written over it by the page. */
    screen({ x, y, w, h, lamp }) {
      box(x - 16, y - 16, w + 32, h + 32, C.MID, 0.5, 0.9);
      box(x - 12, y - 12, w + 24, 12, C.LIGHT, 0.8, 0.5);
      box(x - 12, y + h, w + 24, 12, C.LIGHT, 0.8, 0.5);
      box(x - 12, y, 12, h, C.LIGHT, 0.8, 0.5);
      box(x + w, y, 12, h, C.LIGHT, 0.8, 0.5);
      for (const [a, b] of [[x - 9, y - 9], [x + w + 3, y - 9], [x - 9, y + h + 3], [x + w + 3, y + h + 3]]) box(a, b, 6, 6, C.GOLD, 1, 0.3);
      box(x, y, w, h, "#0b1430", 0.55, 0.1, { lit: 0.5 });
      box(x + w - 36, y + h + 3, 20, 6, LAMPS[lamp] ?? C.GREEN, 1.05, 0.3, { lit: 2.2 });
    },
    /** A board on the wall that carries dials. */
    board({ x, y, w, h }) {
      box(x, y, w, h, "#2c3855", 0.6, 1);
      box(x, y, w, 8, C.LIGHT, 0.9, 0.6);
      box(x, y + h - 8, w, 8, C.GREY, 0.9, 0.6);
      for (const [a, b] of [[x + 10, y + 16], [x + w - 18, y + 16], [x + 10, y + h - 24], [x + w - 18, y + h - 24]]) box(a, b, 8, 8, C.GOLD, 0.9, 0.3);
    },
    /** A tank that stands: `level` is how full it is, and `mark` where it must stop, both from 0 to 1. */
    tank({ x, y, w, h, level = "0", mark }) {
      const [cx, cy, glass] = [x + w / 2, y + h / 2, h - 142];
      box(x, y, w, h, "#8a94ab", 0.6, 0.8);
      box(x + 8, y + 8, w - 16, h - 16, "#a3b4d2", 0.7, 0.4);
      rod(cx, cy, 2.2, 1.55, (h - 108) / UNIT, C.GREY);
      for (const s of [-1, 1]) rod(cx, cy + (s * (h - 100)) / 2, 2.3, 1.62, 0.5, C.GOLD);
      box(cx - 39, cy - glass / 2, 78, glass, C.GLASS, 4, 0.3);
      const full = Math.max(8, Math.min(1, Number(level)) * (glass - 8));
      box(cx - 35, cy + glass / 2 - 4 - full, 70, full, C.FOIL, 4.1, 0.3, { lit: 1.3 });
      for (let i = 1; i < 10; i += 1) box(cx + 39, cy - glass / 2 + (i * glass) / 10, 14, 4, C.WHITE, 4.1, 0.2, { lit: 0.3 });
      if (mark) box(cx + 39, cy + glass / 2 - Number(mark) * glass - 2, 34, 4, C.RED, 4.2, 0.2, { lit: 1.6 });
    },
    /** The same lying down, for a dial. */
    gauge({ x, y, w, h, level = "0", mark }) {
      const [cx, cy, glass] = [x + w / 2, y + h / 2, w - 40];
      rod(cx, cy, 2.2, Math.min(1.5, h / UNIT / 2.2), w / UNIT, C.GREY, { lies: true });
      for (const s of [-1, 1]) rod(cx + (s * w) / 2, cy, 2.3, Math.min(1.6, h / UNIT / 2), 0.5, C.GOLD, { lies: true });
      box(cx - glass / 2, cy - 30, glass, 60, C.GLASS, 3.9, 0.3);
      box(cx - glass / 2 + 4, cy - 26, Math.max(8, Math.min(1, Number(level)) * (glass - 8)), 52, C.FOIL, 4, 0.3, { lit: 1.4 });
      if (!mark) return;
      const at = cx - glass / 2 + Number(mark) * glass;
      box(at - 4, cy - 54, 8, 106, C.RED, 4.2, 0.4, { lit: 1.6 });
      box(at - 16, cy - 66, 32, 18, C.RED, 4.4, 0.5, { lit: 0.7 });
    },
    /** A rack with a film in every place. Whoever has its time has a yellow lamp, and a free place only its hooks. */
    rack({ x, w, bits }) {
      if (bits.length === 0) return;
      const [top, high] = [bits[0].y, bits[0].h];
      box(x, top - 12, w, high + 22, "#3a281e", 0.3, 0.4);
      for (const a of [x - 6, x + w - 10]) box(a, top - 26, 16, high + 96, C.FOIL, 2.6, 2);
      box(x - 6, top + high + 9, w + 12, 16, C.GOLD, 2.8, 2.6);
      for (const bit of bits) {
        const [lamp, lit] = FILM[bit.state] ?? [C.DARK, 0];
        if (bit.state === "free") {
          for (let i = 0; i < 4; i += 1) for (const b of [bit.y + 6, bit.y + bit.h - 12]) box(bit.x + 8 + (i * (bit.w - 30)) / 3, b, 14, 6, "#8f561b", 1, 0.2);
          continue;
        }
        box(bit.x - 8, bit.y - 8, bit.w + 16, bit.h + 16, bit.state === "next" ? C.FOIL : C.GREY, 1.6, 1.4);
        if (bit.picture) picture(bit.picture, bit.x, bit.y, bit.w, bit.h, 1.6);
        else box(bit.x, bit.y, bit.w, bit.h, bit.tone || C.INK, 1.7, 0.1, { lit: 0.2 });
        box(bit.x + bit.w / 2 - 20, bit.y + bit.h + 14, 40, 6, lamp, 3, 0.2, { lit });
      }
    },
    /** A window to space. */
    window({ x, y, w, h }) {
      box(x - 14, y - 14, w + 28, h + 28, C.WHITE, 0.4, 0.8);
      box(x - 6, y - 6, w + 12, h + 12, C.DARK, 0.6, 0.5);
      box(x, y, w, h, "#05060d", 0.64, 0.1);
      for (let i = 0; i < (w * h) / 2600; i += 1) box(x + ((i * 97.3) % (w - 6)), y + ((i * 61.7) % (h - 6)), i % 6 ? 4 : 8, 4, i % 4 ? "#b8c8ea" : "#ffffff", 0.7, 0.05, { lit: 1.2 });
    },
    /** The hatch that films leave through, with its warning stripes and its lamp. */
    hatch({ x, y, w, h, colour }) {
      box(x - 18, y, w + 36, h, C.WHITE, 1, 1.2);
      box(x, y + 18, w, h - 18, C.DARK, 1.2, 1);
      box(x + 12, y + 30, w - 24, h - 30, "#05060d", 1.3, 0.2);
      for (let i = 0; i < Math.ceil((w + 36) / 22); i += 1) box(x - 18 + i * 22, y - 18, 22, 18, i % 2 ? C.INK : C.FOIL, 1.4, 0.4);
      box(x + w / 2 - 29, y - 42, 58, 14, C.RED, 1.6, 0.4, { lit: 2 });
      person(x + w / 2 - 20, floorAt(5), 5, colour || "#5aa9ff", "stand", { face: 0.2 });
    },
    /** A row of desks on a shelf, with somebody at every one. Work runs along the pipe above them, from lamp to lamp. */
    bench({ x, w, bits }) {
      const rows = new Map();
      for (const bit of bits) rows.set(bit.y, [...(rows.get(bit.y) ?? []), bit]);
      for (const [top, row] of rows) {
        const k = Math.min(1, row[0].w / 138),
          line = top + 186 * k;
        box(x - 20, line + 2, w + 40, 16, C.GOLD, 4.5, 4.6);
        for (let a = x - 16; a < x + w + 16; a += 49) box(a, line + 18, 26, 6, Math.round(a - x) % 98 ? C.INK : C.FOIL, 4.5, 0.4);
        row.forEach((bit, i) => {
          const cx = bit.x + bit.w / 2,
            [lamp, lit, act] = SEAT[bit.state] ?? SEAT.todo,
            on = bit.state !== "todo";
          if (i > 0) box(cx - bit.w, line - 170 * k, bit.w, 10, on ? C.GREEN : C.DARK, 1, 0.5, { lit: on ? 1.2 : 0 });
          box(cx - 18, line - 183 * k, 36, 36, lamp, 1.6, 0.8, { lit });
          box(cx - 46 * k, line - 52 * k, 92 * k, 10 * k, C.WHITE, 2.4, 1.6);
          box(cx - 40 * k, line - 42 * k, 80 * k, 42 * k, C.LIGHT, 2.2, 1.3);
          box(cx - 30 * k, line - 106 * k, 60 * k, 46 * k, C.DARK, 1.7, 0.4);
          box(cx - 25 * k, line - 101 * k, 50 * k, 36 * k, bit.state === "live" ? C.ICE : bit.state === "done" ? "#3fa26a" : bit.state === "ask" ? C.FOIL : bit.state === "wrong" ? C.RED : "#23283e", 1.8, 0.1, { lit: bit.state === "live" ? 1.3 : on ? 0.5 : 0 });
          person(cx + 18 * k, line, 4.2, bit.colour || "#5aa9ff", bit.state === "done" && i % 3 === 0 ? "sit" : act, { face: bit.state === "live" ? Math.PI * 0.85 : bit.state === "done" ? -0.4 + (i % 3) * 0.4 : 0.2, code: bit.code === "yes", size: 1.42 * k });
        });
      }
    },
    /** A crate with something that was made. */
    crate({ x, y, w, h, tone }) {
      box(x, y, w, h, { paper: C.PAPER, blue: C.BLUE, green: C.GREEN, orange: C.ORANGE }[tone] ?? C.GOLD, 6, 2);
      box(x - 4, y - 4, w + 8, 12, C.FOIL, 6.2, 2.3);
      box(x + w / 2 - 10, y + 20, 20, 14, C.INK, 6.2, 0.4);
    },
    /** A clock with flaps: the hours left and the minutes right. Its numbers are the page's. */
    flaps({ x, y, w, h }) {
      box(x, y, w, h, C.DARK, 2, 1.6);
      for (const k of [0, 1]) {
        box(x + 12 + (k * (w - 16)) / 2, y + 12, (w - 32) / 2, h / 2 - 15, "#0d1020", 2.3, 0.4);
        box(x + 12 + (k * (w - 16)) / 2, y + h / 2 + 1, (w - 32) / 2, h / 2 - 13, "#171b30", 2.3, 0.4);
      }
    },
    /** A big lever. Up is on. */
    lever({ x, y, w, h, on: up }) {
      const [cx, yes] = [x + w / 2, up === "yes"];
      box(cx - 46, y, 92, h, C.DARK, 1.6, 1.2);
      box(cx - 22, y + 14, 16, h - 28, C.INK, 1.7, 0.2);
      box(cx - 21, yes ? y + 6 : y + h / 2 + 4, 14, h / 2 - 8, C.LIGHT, 3, 0.5, { turned: [yes ? -0.3 : 0.3, 0, 0] });
      dot(cx - 14, yes ? y + 10 : y + h - 8, 3.4, 0.62, yes ? C.GREEN : C.RED, { lit: 0.5 });
      box(cx + 16, y + 12, 18, 18, yes ? C.GREEN : "#5e1f22", 1.75, 0.3, { lit: yes ? 2.2 : 0.2 });
    },
    /** Crates that say a number: `value` of them are there, and `of` have a place. `full` are filled. */
    stock({ x, y, w, h, count: value = "0", of = "10", full = "0" }) {
      const [n, places, cols] = [Number(value), Math.max(Number(of), Number(value)), Math.ceil(Math.max(Number(of), Number(value)) / 2)];
      const [side, gap] = [Math.min(60, (w - (cols - 1) * 10) / cols, (h - 10) / 2), 10];
      for (let i = 0; i < places; i += 1) {
        const [a, b] = [x + (i % cols) * (side + gap), y + h - side - Math.floor(i / cols) * (side + gap + 2)];
        if (i < n) {
          box(a, b, side, side, C.GOLD, 2.4, 1.6);
          box(a + side * 0.1, b + side * 0.13, side * 0.8, side * 0.13, C.FOIL, 2.6, 0.3);
          box(a + side / 3, b + side * 0.45, side / 3, side * 0.3, i < Number(full) ? C.GREEN : C.INK, 2.6, 0.3, { lit: i < Number(full) ? 1 : 0 });
        } else for (const [c, d] of [[0, 0], [side - 16, 0], [0, side - 6], [side - 16, side - 6]]) box(a + c, b + d, 16, 6, C.GREY, 1, 0.2);
      }
    },
    /** A radio that says who is chosen. */
    radio({ x, y, w, h }) {
      box(x, y, w, h, C.WOOD, 2.4, 1.8);
      box(x + 12, y + 12, w * 0.46, h - 24, "#3a281e", 2.5, 0.3);
      for (let i = 0; i < Math.floor((h - 34) / 24); i += 1) box(x + 20, y + 22 + i * 24, w * 0.46 - 16, 8, C.GOLD, 2.6, 0.2);
      rod(x + w * 0.76, y + h * 0.7, 2.6, 0.8, 0.7, C.LIGHT, { turned: [half, 0, 0] });
      box(x + w * 0.76 - 4, y + h * 0.7 - 22, 8, 22, C.RED, 4, 0.3, { lit: 0.8 });
    },
    /** A cabinet with drawers, one for every day or run. */
    drawers({ x, y, w, h }) {
      box(x, y, w, h, C.GREY, 0.8, 1.2);
      const [cols, rows] = [Math.max(1, Math.floor(w / 62)), Math.max(1, Math.floor(h / 50))];
      for (let r = 0; r < rows; r += 1)
        for (let c = 0; c < cols; c += 1) {
          box(x + 5 + (c * (w - 6)) / cols, y + 5 + (r * (h - 6)) / rows, (w - 6) / cols - 5, (h - 6) / rows - 5, C.LIGHT, 1.4, 0.5);
          box(x + (c + 0.5) * ((w - 6) / cols) - 6, y + (r + 0.5) * ((h - 6) / rows), 18, 5, C.INK, 1.7, 0.2);
        }
    },
    /** A bunk bed, with somebody asleep in it if `asleep` says so. */
    bunks({ x, y, w, h, asleep, colour }) {
      for (const r of [0, 1]) {
        const foot = y + h - r * (h / 2);
        box(x, foot - 14, w, 12, C.GREY, 2.4, 3);
        box(x + 4, foot - 30, w - 8, 16, C.WHITE, 2.3, 2.8);
        box(x + w * 0.3, foot - 36, w * 0.66, 22, r ? C.BLUE : C.ORANGE, 2.5, 2.8);
      }
      for (const a of [x - 4, x + w - 6]) box(a, y, 10, h, C.MID, 2.6, 0.4);
      if (asleep === "yes") person(x + w * 0.2, y + h - 30, 2.6, colour || "#5aa9ff", "sleep", { face: half, size: 1.2 });
    },
    /** The people of the floor: `people` is a list of [colour, what they do, whether it's a program, whether they carry]. With `desks` each one has a console. */
    crowd({ x, w, people: list = "[]", desks }) {
      const all = JSON.parse(list),
        foot = floorAt(8);
      all.forEach(([colour, act, code, carries], i) => {
        const cx = x + ((i + 0.5) * w) / all.length;
        if (desks === "yes") {
          box(cx - 66, foot - 110, 132, 14, C.WHITE, 5, 2);
          box(cx - 58, foot - 96, 116, 60, C.LIGHT, 4.7, 1.5);
          box(cx - 40, foot - 144, 80, 36, C.DARK, 4.2, 0.5);
          for (let k = 0; k < 4; k += 1) box(cx - 50 + k * 28, foot - 88, 14, 8, [C.GREEN, C.ICE, C.RED, C.FOIL][(k + i) % 4], 4.9, 0.2, { lit: 1.5 });
        }
        person(cx, foot, 8, colour, act, { face: act === "work" || act === "look" ? Math.PI * (0.9 + (i % 3) * 0.05) : act === "walk" ? (i % 2 ? -1.2 : 1.2) : 0.3 - (i % 3) * 0.3, code: Boolean(code), carries: Boolean(carries), film: carries === 2 });
      });
    },
  };

  function draw() {
    if (ended || !shown) return;
    const t = calm ? 4.2 : 4.2 + (performance.now() - started) / 1000;
    crew.start();
    for (const one of people) one(t);
    crew.end();
    onBall(false);
    art.draw(scene, camera);
    onBall(true);
  }

  function build(plan) {
    round += 1;
    if (mesh) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    for (const sheet of sheets.splice(0)) {
      scene.remove(sheet);
      sheet.geometry.dispose();
      sheet.material.dispose();
    }
    [W, H, kit, people] = [plan.w, plan.h, new Kit(), []];
    const [wide, high] = [Math.ceil(W / DOT), Math.ceil(H / DOT)];
    renderer.setSize(wide, high, false);
    art.resize(wide, high);
    Object.assign(canvas.style, { width: `${wide * DOT}px`, height: `${high * DOT}px` });
    camera.fov = (Math.atan(H / UNIT / 2 / FAR) * 360) / Math.PI;
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    Object.assign(sun.shadow.camera, { left: -W / UNIT / 2 - 6, right: W / UNIT / 2 + 6, top: H / UNIT / 2 + 6, bottom: -H / UNIT / 2 - 6, near: 1, far: 90 });
    sun.shadow.camera.updateProjectionMatrix();
    const strip = plan.parts.find(({ fur }) => fur === "strip");
    shell(WALLS[plan.tone] ?? STEEL, strip ? strip.y + strip.h : 56);
    for (const part of plan.parts) furniture[part.fur]?.(part);
    mesh = kit.mesh(UPRIGHT);
    scene.add(mesh);
  }

  let frame = 0;
  function tick() {
    if (ended) return;
    frame += 1;
    // Half as often as the screen is enough for a room.
    if (shown && !calm && !document.hidden && frame % 2 === 0) draw();
    window.requestAnimationFrame(tick);
  }
  window.requestAnimationFrame(tick);

  return {
    api,
    /** Builds the room again only when the page asks for another one. */
    show(plan) {
      const next = JSON.stringify(plan);
      shown = true;
      canvas.hidden = false;
      if (next === said) return;
      said = next;
      build(plan);
      draw();
    },
    hide() {
      shown = false;
      canvas.hidden = true;
    },
    end() {
      ended = true;
      art.end();
      mesh?.geometry.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
