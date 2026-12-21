// The crew. An AI agent is a mini astronaut and a normal program is a small robot. The colour on them is the one of their
// workflow, and what they do says how their work goes.
import { Kit, SOLID, THREE, ball, block, bowl, hoop, pill, tube } from "./kit.js";

const SUIT = "#f2f0ea",
  FOLD = "#c9c8c6",
  GOLD = "#e8a52e",
  BOOT = "#8e9099",
  PACK = "#dcdad5",
  STEEL = "#9aa1b3",
  GLOVE = "#5d6780",
  DARK = "#2c3040",
  INK = "#1a1420",
  flat = Math.PI / 2;
/** Every body part exists once; the whole crew shares it. "own" is the colour of the one it belongs to. */
const PARTS = {
  // A thick suit: a round belly, the box with the switches on the chest, the hoses to it, and the big pack on the back.
  torso: (kit) => {
    kit
      .add(ball(0.41, 16), SUIT, [0, 0.56, 0], { size: [1, 0.94, 0.92] })
      .add(ball(0.33, 14), SUIT, [0, 0.8, -0.01], { size: [1.16, 0.6, 0.94] })
      .add(hoop(0.385, 0.035), FOLD, [0, 0.44, 0], { turned: [flat, 0, 0], size: [1, 0.92, 1] })
      .add(block(0.32, 0.2, 0.12), PACK, [0, 0.62, 0.38])
      .add(block(0.09, 0.08, 0.03), "#ff5b4a", [-0.09, 0.65, 0.45], { lit: 1.4 })
      .add(block(0.09, 0.08, 0.03), "#6fdcf5", [0.06, 0.65, 0.45], { lit: 1.4 })
      .add(block(0.24, 0.04, 0.03), STEEL, [0, 0.57, 0.45])
      .add(block(0.58, 0.6, 0.3), PACK, [0, 0.7, -0.45])
      .add(tube(0.15, 0.15, 0.58, 12), PACK, [0, 1, -0.45], { turned: [0, 0, flat] })
      .add(block(0.6, 0.13, 0.32), "own", [0, 0.86, -0.45])
      .add(block(0.34, 0.2, 0.03), STEEL, [0, 0.6, -0.61])
      .add(tube(0.02, 0.02, 0.42, 6), STEEL, [0.22, 1.3, -0.5])
      .add(ball(0.06, 8), "own", [0.22, 1.53, -0.5], { lit: 0.7 });
    for (const s of [-1, 1]) kit.add(hoop(0.2, 0.035, Math.PI * 0.75), STEEL, [s * 0.2, 0.6, 0.22], { turned: [flat, 0, s > 0 ? -0.5 : 1.3], size: [1, 0.8, 1] });
  },
  // A real helmet: a big white bubble with a metal ring at the neck, a golden visor in its frame, and a lamp at each side.
  head: (kit) => {
    kit
      .add(ball(0.52, 18), SUIT, [0, 0.38, -0.02])
      .add(tube(0.34, 0.38, 0.11, 18), STEEL, [0, -0.07, 0])
      .add(hoop(0.425, 0.05), STEEL, [0, 0.36, 0.25], { size: [1.02, 0.84, 1] })
      .add(ball(0.45, 18), GOLD, [0, 0.36, 0.13], { size: [0.98, 0.8, 0.94], lit: 0.15 })
      .add(bowl(0.456, 0, 1.12), "#ffd56e", [0, 0.36, 0.13], { size: [0.98, 0.8, 0.94], lit: 0.2 })
      .add(block(0.2, 0.09, 0.03), "#fffbe6", [-0.15, 0.6, 0.43], { turned: [-0.6, -0.25, 0.2], lit: 1 })
      .add(hoop(0.52, 0.05, 1.75), "own", [0, 0.38, -0.02], { turned: [0, flat, 0.25] });
    for (const s of [-1, 1]) {
      kit.add(tube(0.15, 0.15, 0.1, 12), "own", [s * 0.51, 0.36, -0.02], { turned: [0, 0, flat] });
      kit.add(block(0.1, 0.12, 0.16), STEEL, [s * 0.46, 0.66, 0.12]).add(block(0.08, 0.09, 0.03), "#fff6d0", [s * 0.46, 0.66, 0.21], { lit: 1.5 });
    }
  },
  look: (kit) => {
    for (const s of [-1, 1]) kit.add(block(0.1, 0.18, 0.03), INK, [s * 0.14, 0, 0]).add(block(0.1, 0.05, 0.03), "#ff8a5c", [s * 0.27, -0.12, -0.05], { turned: [0, s * 0.5, 0], lit: 0.5 });
  },
  arm: (kit) =>
    kit
      .add(pill(0.145, 0.15), SUIT, [0, -0.12, 0])
      .add(tube(0.158, 0.158, 0.07, 12), "own", [0, -0.1, 0])
      .add(tube(0.15, 0.15, 0.05, 12), STEEL, [0, -0.25, 0])
      .add(ball(0.145, 10), GLOVE, [0, -0.36, 0.01]),
  leg: (kit) =>
    kit
      .add(pill(0.175, 0.1), SUIT, [0, -0.1, 0])
      .add(tube(0.19, 0.19, 0.06, 12), "own", [0, -0.14, 0])
      .add(ball(0.21, 12), BOOT, [0, -0.31, 0.05], { size: [0.98, 0.72, 1.22] })
      .add(tube(0.2, 0.2, 0.07, 14), "#6f7688", [0, -0.42, 0.05], { size: [0.94, 1, 1.22] }),
  base: (kit) => {
    for (const s of [-1, 1]) {
      kit.add(block(0.15, 0.22, 0.58), DARK, [s * 0.27, 0.15, 0]);
      for (const at of [-0.22, 0, 0.22]) kit.add(tube(0.09, 0.09, 0.17, 8), BOOT, [s * 0.275, 0.13, at], { turned: [0, 0, flat] });
    }
    kit
      .add(block(0.56, 0.2, 0.48), GOLD, [0, 0.35, 0])
      .add(block(0.6, 0.28, 0.52), SUIT, [0, 0.56, 0])
      .add(block(0.62, 0.09, 0.54), "own", [0, 0.5, 0])
      .add(block(0.16, 0.1, 0.03), "#8ff4ff", [0.12, 0.62, 0.27], { lit: 1.4 })
      .add(tube(0.06, 0.06, 0.2, 8), BOOT, [0, 0.77, 0]);
  },
  box: (kit) =>
    kit
      .add(block(0.66, 0.4, 0.38), SUIT, [0, 0.2, 0])
      .add(block(0.54, 0.28, 0.04), DARK, [0, 0.2, 0.19])
      .add(block(0.09, 0.22, 0.22), "own", [-0.36, 0.2, 0])
      .add(block(0.09, 0.22, 0.22), "own", [0.36, 0.2, 0])
      .add(tube(0.025, 0.025, 0.24, 6), BOOT, [0.18, 0.5, -0.06])
      .add(ball(0.075, 8), "own", [0.18, 0.64, -0.06], { lit: 0.7 }),
  eyes: (kit) => kit.add(block(0.1, 0.14, 0.02), "#8ff4ff", [-0.12, 0, 0], { lit: 2 }).add(block(0.1, 0.14, 0.02), "#8ff4ff", [0.12, 0, 0], { lit: 2 }),
  claw: (kit) => kit.add(block(0.09, 0.3, 0.1), BOOT, [0, -0.13, 0]).add(block(0.14, 0.11, 0.16), "own", [0, -0.3, 0.02]),
  crate: (kit) =>
    kit
      .add(block(0.46, 0.36, 0.42), "#d98f3a", [0, 0.17, 0])
      .add(block(0.48, 0.09, 0.44), "#f5e2b8", [0, 0.17, 0])
      .add(block(0.11, 0.38, 0.44), "#b06a24", [0, 0.17, 0]),
  /** A film in its can. */
  film: (kit) =>
    kit
      .add(tube(0.36, 0.36, 0.16, 14), "own", [0, 0.2, 0], { turned: [Math.PI / 2, 0, 0] })
      .add(tube(0.3, 0.3, 0.19, 14), "#f5e2b8", [0, 0.2, 0], { turned: [Math.PI / 2, 0, 0] })
      .add(tube(0.11, 0.11, 0.22, 10), "#3a3d4a", [0, 0.2, 0], { turned: [Math.PI / 2, 0, 0] }),
  /** A folder with papers in it, with a tab in the colour of the colony that made it. */
  folder: (kit) =>
    kit
      .add(block(0.56, 0.07, 0.42), "#e3c27a", [0, 0.16, 0])
      .add(block(0.5, 0.02, 0.36), "#fff6e2", [0.01, 0.2, 0.01])
      .add(block(0.22, 0.07, 0.09), "own", [-0.15, 0.16, -0.24]),
  signal: (kit) => kit.add(block(0.2, 0.5, 0.2), "own", [0, 0.24, 0], { lit: 1.5 }).add(block(0.2, 0.18, 0.2), "own", [0, -0.22, 0], { lit: 1.5 }),
  sleep: (kit) =>
    kit
      .add(block(0.3, 0.08, 0.06), "#d3f1ff", [0, 0.14, 0], { lit: 1.2 })
      .add(block(0.3, 0.08, 0.06), "#d3f1ff", [0, -0.14, 0], { lit: 1.2 })
      .add(block(0.34, 0.08, 0.06), "#d3f1ff", [0, 0, 0], { turned: [0, 0, 0.85], lit: 1.2 }),
  spark: (kit) => kit.add(block(0.16, 0.16, 0.16), "#fff2b8", [0, 0, 0], { lit: 2.4 }),
};

/** Draws everybody at once: one call for each kind of body part, however many people there are. */
export class Crew {
  constructor(scene, size) {
    this.pools = new Map(
      Object.entries(PARTS).map(([name, build]) => {
        const kit = new Kit();
        build(kit);
        const mesh = new THREE.InstancedMesh(kit.shape(), SOLID, size * 2);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 6), 3);
        mesh.castShadow = !["look", "eyes", "sleep", "signal", "spark"].includes(name);
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        scene.add(mesh);
        return [name, mesh];
      }),
    );
  }
  start() {
    for (const mesh of this.pools.values()) mesh.count = 0;
  }
  put(person) {
    person.group.updateMatrixWorld(true);
    for (const [name, slot, colour] of person.slots) {
      if (!slot.visible) continue;
      const mesh = this.pools.get(name);
      if (mesh.count >= mesh.instanceMatrix.count) continue;
      mesh.setMatrixAt(mesh.count, slot.matrixWorld);
      mesh.setColorAt(mesh.count, colour);
      mesh.count += 1;
    }
  }
  end() {
    for (const mesh of this.pools.values()) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }
}

const AMBER = new THREE.Color("#ffc23a"),
  CORAL = new THREE.Color("#ff5b4a");
/** Seconds from one act to the next. */
const BLEND = 0.22;
const mix = (a, b, k) => a + (b - a) * k;
const soft = (k) => {
  const part = Math.max(0, Math.min(1, k));
  return part * part * (3 - 2 * part);
};
/** Somebody of the crew. `act` is what they do: walk, work, sleep, sit, ask, wrong, stand, wave, jump, look, dance, take, put or cheer. */
export function settler({ code, colour, seed, size = 1.22 }) {
  const group = new THREE.Object3D(),
    own = new THREE.Color(colour),
    alarm = new THREE.Color(),
    slots = [],
    slot = (name, parent, at = [0, 0, 0], tone = own) => {
      const one = new THREE.Object3D();
      one.position.set(...at);
      parent.add(one);
      slots.push([name, one, tone]);
      return one;
    };
  group.scale.setScalar(size);
  /** The colour of the film in their hands: the one of the colony that made it. */
  const reel = new THREE.Color(colour);
  const body = slot(code ? "base" : "torso", group),
    head = slot(code ? "box" : "head", body, [0, code ? 0.85 : 0.93, 0]),
    look = slot(code ? "eyes" : "look", head, code ? [0, 0.2, 0.225] : [0, 0.34, 0.545]),
    [left, right] = [-1, 1].map((s) => slot(code ? "claw" : "arm", body, code ? [s * 0.4, 0.62, 0] : [s * 0.4, 0.82, 0])),
    legs = code ? [] : [-1, 1].map((s) => slot("leg", body, [s * 0.19, 0.42, 0]));
  const hands = code ? [0, 0.5, 0.44] : [0, 0.42, 0.62],
    carried = slot("crate", body, hands),
    can = slot("film", body, hands, reel),
    paper = slot("folder", body, hands, reel),
    sleep = slot("sleep", group),
    signal = slot("signal", group, [0, 2.4, 0], alarm),
    sparks = [0, 1, 2].map(() => slot("spark", group));
  // Where a thing is in their hands: high over the head, down at the ground, and held out in front.
  const HIGH = code ? [0, 1.32, 0.05] : [0, 1.86, 0.08],
    LOW = code ? [0, 0.12, 0.62] : [0, 0.05, 0.8],
    AHEAD = code ? [0, 1.1, 0.75] : [0, 1.45, 0.95];
  const moving = [body, head, left, right, ...legs],
    kept = new Float32Array(moving.length * 5),
    before = new Float32Array(moving.length * 5);
  let shown = null,
    since = -9;
  return {
    group,
    slots,
    paint: (tone) => reel.set(tone),
    /**
     * `u` is how far the act is (0 to 1), for the ones that have a beginning and an end. `gait` is how far they walked, so that
     * the legs move with the ground. `holds` is what is in their hands: "crate", "film", "folder" or nothing.
     */
    pose(act, t, { x, y, z, face, carries = false, film = false, holds = carries ? (film ? "film" : "crate") : null, takes = holds ?? (film ? "film" : "crate"), lift = 0, pace = 1, gait, u = 0 }, smooth = true) {
      const at = t + seed * 2.3;
      let blink = Math.sin(at * 1.1) > 0.985;
      body.position.set(0, 0, 0);
      body.rotation.set(0, 0, 0);
      body.scale.y = 1;
      head.rotation.set(0, 0, 0);
      left.rotation.set(0, 0, code ? -0.16 : -0.38);
      right.rotation.set(0, 0, code ? 0.16 : 0.38);
      legs.forEach((leg) => leg.rotation.set(0, 0, 0));
      carried.visible = holds === "crate";
      can.visible = holds === "film";
      paper.visible = holds === "folder";
      sleep.visible = act === "sleep";
      signal.visible = act === "ask" || act === "wrong";
      for (const one of sparks) one.visible = act === "work";
      alarm.copy(act === "ask" ? AMBER : CORAL);
      // A film is carried high, for everybody to see. A crate is carried in front.
      let [hx, hy, hz] = (holds ?? takes) === "film" ? HIGH : hands;
      if (act === "walk") {
        // On the Moon a step is a small flight: up fast, down slowly, and the body leans into it.
        const beat = Math.sin(gait === undefined ? at * 8.5 * pace : gait * 3.3 + seed);
        if (!code) {
          body.position.y = Math.abs(beat) ** 0.7 * 0.24;
          body.rotation.z = beat * 0.07;
          body.rotation.x = 0.12;
          head.rotation.x = -0.1;
        } else {
          body.rotation.x = 0.07;
          body.position.y = Math.abs(Math.sin(at * 23)) * 0.02;
        }
        legs.forEach((leg, i) => (leg.rotation.x = beat * (i ? 1 : -1) * 0.85));
        left.rotation.x = beat * 0.75;
        right.rotation.x = -beat * 0.75;
        hy += Math.abs(beat) * 0.05;
      } else if (act === "work") {
        const beat = Math.sin(at * 9);
        body.position.y = Math.abs(beat) * 0.08;
        body.rotation.z = beat * 0.03;
        head.rotation.y = Math.sin(at * 1.3) * 0.2;
        left.rotation.set(-1.4 + beat * 0.45, 0, 0.1);
        right.rotation.set(-1.4 - beat * 0.45, 0, -0.1);
        sparks.forEach((one, i) => {
          const part = (at * 1.1 + i * 0.37) % 1,
            a = i * 2.2 + Math.floor(at * 1.1 + i * 0.37) * 1.7;
          one.position.set(Math.cos(a) * part * 0.7, 0.8 + part * 1.3 - part * part * 0.6, 0.7 + Math.sin(a) * part * 0.5);
          one.scale.setScalar(1.2 - part);
        });
      } else if (act === "sleep" || act === "sit") {
        blink = act === "sleep";
        if (!code) {
          body.position.y = -0.3;
          legs.forEach((leg, i) => leg.rotation.set(-1.5, (i ? 1 : -1) * 0.3, 0));
        }
        const breath = Math.sin(at * 1.3);
        body.scale.y = 1 + breath * 0.03;
        body.rotation.z = act === "sleep" ? (seed % 2 ? 1 : -1) * (code ? 0.04 : 0.13) + breath * 0.03 : 0;
        if (act === "sit") head.rotation.y = Math.sin(at * 0.6) * 0.5;
        const rise = (at * 0.33) % 1;
        head.rotation.x = act === "sleep" ? 0.3 : 0;
        sleep.position.set(0.42 + Math.sin(rise * 7) * 0.08, 1.4 + rise * 0.8, 0.1);
        sleep.scale.setScalar(0.5 + rise * 0.6);
      } else if (act === "ask") {
        const jump = Math.abs(Math.sin(at * 2.6));
        body.position.y = jump * 0.55;
        left.rotation.z = -2.6 + Math.sin(at * 12) * 0.3;
        right.rotation.z = 2.6 + Math.sin(at * 12) * 0.3;
        signal.position.y = 2.4 + Math.sin(at * 3) * 0.1 + jump * 0.4;
      } else if (act === "wrong") {
        head.rotation.y = Math.sin(at * 2) * 0.4;
        body.rotation.x = 0.16;
        signal.position.y = 2.3;
      } else if (act === "jump") {
        const high = Math.sin(((at * 0.45) % 1) * Math.PI);
        body.position.y = high * 1.5;
        left.rotation.z = -0.3 - high * 1.9;
        right.rotation.z = 0.3 + high * 1.9;
        legs.forEach((leg, i) => (leg.rotation.z = (i ? 1 : -1) * high * 0.4));
      } else if (act === "wave") {
        right.rotation.z = 2.5 + Math.sin(at * 9) * 0.4;
        body.rotation.z = Math.sin(at * 4.5) * 0.05;
      } else if (act === "look") {
        head.rotation.x = -0.35;
        right.rotation.x = -2.2;
      } else if (act === "dance") {
        const beat = Math.sin(at * 6);
        body.rotation.z = beat * 0.2;
        body.position.y = Math.abs(beat) * 0.2;
        left.rotation.z = -1.4 - beat;
        right.rotation.z = 1.4 - beat;
      } else if (act === "take") {
        // Down to it, and up again with it.
        const bend = Math.sin(u * Math.PI),
          got = soft((u - 0.5) / 0.5),
          arm = mix(-1.1 - bend * 0.5, takes === "film" ? -2.85 : -1.3, got),
          wide = takes === "film" ? 0.2 * got : 0;
        body.rotation.x = bend * (code ? 0.3 : 0.75);
        body.position.y = -bend * (code ? 0 : 0.12);
        if (!code) legs.forEach((leg) => (leg.rotation.x = -bend * 0.5));
        left.rotation.set(arm, 0, wide);
        right.rotation.set(arm, 0, -wide);
        [hx, hy, hz] = [mix(LOW[0], hx, got), mix(LOW[1], hy, got), mix(LOW[2], hz, got)];
      } else if (act === "put") {
        // A film goes up and into its place. A crate goes down in front of whoever gets it.
        const out = soft(u / 0.6),
          back = soft((u - 0.6) / 0.4),
          to = takes === "film" || takes === "folder" ? AHEAD : LOW;
        [hx, hy, hz] = [mix(hx, to[0], out), mix(hy, to[1], out), mix(hz, to[2], out)];
        if (takes === "film") {
          const arm = mix(-2.85, -2.1, out) * (1 - back);
          body.position.y = Math.sin(out * Math.PI) * 0.12;
          body.rotation.x = -0.1 * out * (1 - back);
          left.rotation.set(arm, 0, mix(0.2, -0.38, back));
          right.rotation.set(arm, 0, mix(-0.2, 0.38, back));
        } else {
          const arm = mix(-1.3, -1.6, out) * (1 - back);
          body.rotation.x = out * (1 - back) * (code ? 0.3 : 0.7);
          if (!code) legs.forEach((leg) => (leg.rotation.x = -out * (1 - back) * 0.45));
          left.rotation.set(arm, 0, mix(0, -0.38, back));
          right.rotation.set(arm, 0, mix(0, 0.38, back));
        }
      } else if (act === "cheer") {
        // Done: two jumps with both arms up.
        const high = Math.abs(Math.sin(u * Math.PI * 2)) * (1 - u * 0.35);
        body.position.y = high * 0.9;
        body.rotation.y = Math.sin(u * Math.PI * 2) * 0.35;
        left.rotation.z = -2.7 + Math.sin(at * 14) * 0.25;
        right.rotation.z = 2.7 - Math.sin(at * 14) * 0.25;
        legs.forEach((leg, i) => (leg.rotation.z = (i ? 1 : -1) * high * 0.35));
      } else {
        head.rotation.y = Math.sin(at * 0.5) * 0.5;
        body.scale.y = 1 + Math.sin(at * 1.6) * 0.012;
      }
      if (holds && act !== "take" && act !== "put") {
        const high = holds === "film";
        left.rotation.set(high ? -2.85 : -1.3, 0, high ? 0.2 : 0);
        right.rotation.set(high ? -2.85 : -1.3, 0, high ? -0.2 : 0);
      }
      // A film on its way twinkles, so that it is seen from far away.
      if (holds === "film")
        sparks.forEach((one, i) => {
          const a = at * 2.4 + i * 2.1;
          one.visible = true;
          one.position.set(hx + Math.cos(a) * 0.6, body.position.y + hy + 0.2 + Math.sin(a * 1.3) * 0.25, hz + Math.sin(a) * 0.6);
          one.scale.setScalar(0.6 + 0.35 * Math.sin(at * 9 + i));
        });
      carried.position.set(hx, hy, hz);
      paper.position.set(hx, hy, hz);
      can.position.set(hx, hy, hz);
      can.rotation.y = holds === "film" && act === "walk" ? Math.sin(at * 3) * 0.25 : 0;
      if (lift) body.position.y += lift;
      // From one act to the next the body moves over, it doesn't snap.
      if (act !== shown) {
        if (shown !== null && smooth) {
          before.set(kept);
          since = t;
        }
        shown = act;
      }
      const part = smooth ? Math.min(1, (t - since) / BLEND) : 1,
        k = part * part * (3 - 2 * part);
      for (let i = 0; i < moving.length; i += 1) {
        const { position, rotation, scale } = moving[i],
          o = i * 5;
        if (k < 1) {
          position.y = mix(before[o], position.y, k);
          rotation.set(mix(before[o + 1], rotation.x, k), mix(before[o + 2], rotation.y, k), mix(before[o + 3], rotation.z, k));
          scale.y = mix(before[o + 4], scale.y, k);
        }
        kept[o] = position.y;
        kept[o + 1] = rotation.x;
        kept[o + 2] = rotation.y;
        kept[o + 3] = rotation.z;
        kept[o + 4] = scale.y;
      }
      group.position.set(x, y, z);
      group.rotation.y = face;
      look.scale.y = blink ? 0.2 : 1;
    },
  };
}
