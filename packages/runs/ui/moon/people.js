// The crew. An AI agent is a mini astronaut and a normal program is a small robot. The colour on them is the one of their
// workflow, and what they do says how their work goes.
import { Kit, SOLID, THREE, ball, block, hoop, pill, tube } from "./kit.js";

const SUIT = "#f2f0ea",
  FOLD = "#c9c8c6",
  GOLD = "#e8a52e",
  BOOT = "#8e9099",
  DARK = "#2c3040",
  INK = "#1a1420",
  flat = Math.PI / 2;
/** Every body part exists once; the whole crew shares it. "own" is the colour of the one it belongs to. */
const PARTS = {
  torso: (kit) =>
    kit
      .add(pill(0.27, 0.18), SUIT, [0, 0.62, 0], { size: [1.04, 1, 0.9] })
      .add(block(0.3, 0.17, 0.1), FOLD, [0, 0.64, 0.22])
      .add(block(0.08, 0.08, 0.03), "#ff5b4a", [-0.07, 0.66, 0.28], { lit: 1.4 })
      .add(block(0.08, 0.08, 0.03), "#6fdcf5", [0.06, 0.66, 0.28], { lit: 1.4 })
      .add(block(0.5, 0.56, 0.26), SUIT, [0, 0.74, -0.33])
      .add(block(0.52, 0.14, 0.28), "own", [0, 0.94, -0.33])
      .add(block(0.3, 0.16, 0.03), FOLD, [0, 0.66, -0.47]),
  head: (kit) =>
    kit
      .add(ball(0.42, 16), SUIT, [0, 0.26, 0])
      .add(hoop(0.27, 0.06), FOLD, [0, -0.05, 0], { turned: [flat, 0, 0] })
      .add(ball(0.36, 16), GOLD, [0, 0.25, 0.13], { size: [1, 0.84, 0.94], lit: 0.15 })
      .add(block(0.18, 0.08, 0.03), "#fff6d0", [-0.13, 0.43, 0.39], { turned: [-0.45, -0.3, 0.2], lit: 0.9 })
      .add(block(0.15, 0.07, 0.54), "own", [0, 0.67, -0.04])
      .add(tube(0.11, 0.11, 0.1, 10), "own", [-0.41, 0.24, 0], { turned: [0, 0, flat] })
      .add(tube(0.11, 0.11, 0.1, 10), "own", [0.41, 0.24, 0], { turned: [0, 0, flat] }),
  look: (kit) => kit.add(block(0.09, 0.15, 0.03), INK, [-0.12, 0, 0]).add(block(0.09, 0.15, 0.03), INK, [0.12, 0, 0]),
  arm: (kit) =>
    kit
      .add(pill(0.1, 0.2), SUIT, [0, -0.14, 0])
      .add(tube(0.115, 0.115, 0.08, 10), "own", [0, -0.1, 0])
      .add(ball(0.11, 8), BOOT, [0, -0.32, 0]),
  leg: (kit) =>
    kit
      .add(pill(0.125, 0.14), SUIT, [0, -0.14, 0])
      .add(tube(0.14, 0.14, 0.07, 10), "own", [0, -0.2, 0])
      .add(block(0.24, 0.15, 0.36), BOOT, [0, -0.35, 0.05]),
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
/** Somebody of the crew. `act` is what they do: walk, work, sleep, sit, ask, wrong, stand, wave, jump, look or dance. */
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
  const body = slot(code ? "base" : "torso", group),
    head = slot(code ? "box" : "head", body, [0, code ? 0.85 : 0.93, 0]),
    look = slot(code ? "eyes" : "look", head, code ? [0, 0.2, 0.225] : [0, 0.22, 0.465]),
    [left, right] = [-1, 1].map((s) => slot(code ? "claw" : "arm", body, code ? [s * 0.4, 0.62, 0] : [s * 0.31, 0.83, 0])),
    legs = code ? [] : [-1, 1].map((s) => slot("leg", body, [s * 0.14, 0.42, 0]));
  const carried = slot("crate", body, [0, 0.5, 0.44]),
    sleep = slot("sleep", group),
    signal = slot("signal", group, [0, 2.2, 0], alarm),
    sparks = [0, 1, 2].map(() => slot("spark", group));
  return {
    group,
    slots,
    pose(act, t, { x, y, z, face, carries = false, lift = 0, pace = 1 }) {
      const at = t + seed * 2.3;
      let blink = Math.sin(at * 1.1) > 0.985;
      body.position.set(0, 0, 0);
      body.rotation.set(0, 0, 0);
      body.scale.y = 1;
      head.rotation.set(0, 0, 0);
      left.rotation.set(0, 0, -0.16);
      right.rotation.set(0, 0, 0.16);
      legs.forEach((leg) => leg.rotation.set(0, 0, 0));
      carried.visible = carries;
      sleep.visible = act === "sleep";
      signal.visible = act === "ask" || act === "wrong";
      for (const one of sparks) one.visible = act === "work";
      alarm.copy(act === "ask" ? AMBER : CORAL);
      if (act === "walk") {
        const beat = Math.sin(at * 8.5 * pace);
        if (!code) {
          body.position.y = Math.abs(beat) * 0.2;
          body.rotation.z = beat * 0.09;
        }
        legs.forEach((leg, i) => (leg.rotation.x = beat * (i ? 1 : -1) * 0.8));
        left.rotation.x = beat * 0.7;
        right.rotation.x = -beat * 0.7;
      } else if (act === "work") {
        const beat = Math.sin(at * 9);
        body.position.y = Math.abs(beat) * 0.08;
        body.rotation.z = beat * 0.03;
        head.rotation.y = Math.sin(at * 1.3) * 0.2;
        left.rotation.set(-1.4 + beat * 0.45, 0, 0.1);
        right.rotation.set(-1.4 - beat * 0.45, 0, -0.1);
        sparks.forEach((one, i) => {
          const u = (at * 1.1 + i * 0.37) % 1,
            a = i * 2.2 + Math.floor(at * 1.1 + i * 0.37) * 1.7;
          one.position.set(Math.cos(a) * u * 0.7, 0.8 + u * 1.3 - u * u * 0.6, 0.7 + Math.sin(a) * u * 0.5);
          one.scale.setScalar(1.2 - u);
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
        signal.position.y = 2.2 + Math.sin(at * 3) * 0.1 + jump * 0.4;
      } else if (act === "wrong") {
        head.rotation.y = Math.sin(at * 2) * 0.4;
        body.rotation.x = 0.16;
        signal.position.y = 2.1;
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
      } else head.rotation.y = Math.sin(at * 0.5) * 0.5;
      if (carries) {
        left.rotation.set(-1.3, 0, 0);
        right.rotation.set(-1.3, 0, 0);
      }
      if (lift) body.position.y += lift;
      group.position.set(x, y, z);
      group.rotation.y = face;
      look.scale.y = blink ? 0.2 : 1;
    },
  };
}
