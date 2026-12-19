// The big things around the ship, and the small balconies beside every team: Coppicer's buttons.
import { GLASS, Kit, THREE, ball, block, bowl, hoop, lamp, many, stone, tube, turned, white } from "./kit.js";
import { BLUE, DARK, FOIL, GOLD, GREEN, GREY, ICE, INK, LIGHT, MID, ORANGE, RED, WARM, WHITE, flat, loose, tools } from "./desks.js";

const built = (build) => {
  const kit = new Kit(),
    all = new THREE.Group(),
    moves = build(tools(kit), kit, all);
  all.add(kit.mesh());
  return { group: all, moves: moves ?? (() => {}) };
};

export const PLACES = {
  /** A small rocket for every start by itself: when is the next one? */
  rocket: {
    size: [2.2, 5.2],
    sign: 5.8,
    build: () =>
      built(({ box, rod, dot }, kit, all) => {
        rod(2, 2.2, 0.2, DARK, 0, 0.08, 0);
        for (let i = 0; i < 8; i += 1)
          box(0.3, 0.06, 0.12, "#eeb33f", Math.cos(i * 0.785) * 1.6, 0.2, Math.sin(i * 0.785) * 1.6, { turned: [0, -i * 0.785, 0], lit: 0.5 });
        for (const dz of [-0.3, 0.3]) for (const x of [-1.7, -1.15]) box(0.1, 4.6, 0.1, ORANGE, x, 2.4, dz);
        for (let i = 0; i < 7; i += 1) box(0.6, 0.08, 0.07, RED, -1.42, 0.5 + i * 0.64, 0.3);
        box(0.75, 0.12, 0.34, GREY, -0.85, 3.5, 0);
        dot(0.14, RED, -1.42, 4.85, 0, { lit: 2.4 });
        const ship = loose(all, [0, 0, 0], ({ box, rod, dot }, own) => {
          own
            .add(
              turned("ship", [
                [0.001, 4.9],
                [0.2, 4.7],
                [0.5, 4.05],
                [0.7, 3.2],
                [0.72, 2],
                [0.7, 0.85],
                [0.001, 0.85],
              ]),
              WHITE,
            )
            .add(
              turned("tip2", [
                [0.001, 4.95],
                [0.21, 4.73],
                [0.47, 4.2],
                [0.001, 4.2],
              ]),
              BLUE,
            );
          for (let i = 0; i < 8; i += 1)
            own.add(block(0.32, 0.3, 0.06), INK, [Math.sin(i * 0.785) * 0.705, i % 2 ? 1.2 : 1.5, Math.cos(i * 0.785) * 0.705], { turned: [0, i * 0.785, 0] });
          own.add(hoop(0.27, 0.07), GREY, [0, 2.95, 0.68]);
          dot(0.24, "#9ad3ff", 0, 2.95, 0.64, { size: [1, 1, 0.4], lit: 0.5 });
          rod(0.36, 0.55, 0.4, DARK, 0, 0.62, 0);
          for (let i = 0; i < 4; i += 1) {
            const a = i * flat + 0.785;
            box(0.1, 1.1, 0.62, BLUE, Math.cos(a) * 0.9, 0.92, Math.sin(a) * 0.9, { turned: [0, -a + flat, 0] });
          }
        });
        const smoke = many(
            white(ball(0.3, 8)),
            lamp("#ffffff", 0.9),
            [...Array(6)].map(() => [0, 0, 0, 1, 0, "#e6e4e0"]),
            false,
          ),
          at = new THREE.Object3D();
        all.add(smoke);
        return (t) => {
          for (let i = 0; i < 6; i += 1) {
            const u = (t * 0.22 + i * 0.37) % 1,
              a = i * 2.4;
            at.position.set(Math.cos(a) * (0.5 + u * 1.3), 0.4 + u * 0.9, Math.sin(a) * (0.5 + u * 1.3));
            at.scale.setScalar(Math.sin(u * Math.PI) * 0.8);
            at.updateMatrix();
            smoke.setMatrixAt(i, at.matrix);
          }
          smoke.instanceMatrix.needsUpdate = true;
          ship.position.y = 0;
        };
      }),
  },
  /** Says who needs the operator. */
  tower: {
    size: [1.3, 4.4],
    sign: 5.0,
    build: () =>
      built(({ box, rod }, kit, all) => {
        rod(1.1, 1.3, 0.2, DARK, 0, 0.1, 0);
        rod(0.42, 0.62, 2.7, WHITE, 0, 1.5, 0);
        rod(0.5, 0.52, 0.3, ORANGE, 0, 1.4, 0);
        rod(0.95, 0.6, 0.4, GREY, 0, 3.0, 0);
        rod(0.94, 0.94, 0.5, "#ffd98a", 0, 3.42, 0, { lit: 0.9 });
        for (let i = 0; i < 8; i += 1) box(0.08, 0.54, 0.08, DARK, Math.cos(i * 0.785) * 0.94, 3.42, Math.sin(i * 0.785) * 0.94);
        rod(0.6, 1.05, 0.26, WHITE, 0, 3.8, 0);
        box(0.4, 0.7, 0.08, DARK, 0, 0.5, 0.6);
        box(0.28, 0.5, 0.04, WARM, 0, 0.46, 0.65, { lit: 1.2 });
        const bar = loose(all, [0.25, 3.92, 0], ({ box, rod }) => {
            rod(0.04, 0.04, 0.4, MID, 0, 0.2, 0);
            box(1.1, 0.3, 0.08, WHITE, 0, 0.5, 0);
            box(0.9, 0.08, 0.1, ORANGE, 0, 0.5, 0.01);
          }),
          beacon = new THREE.Mesh(ball(0.24, 10), lamp("#ffb13d"));
        beacon.position.set(-0.35, 4.16, 0);
        all.add(beacon);
        return (t, on) => {
          bar.rotation.y = t * 1.2;
          beacon.material.color.set(on ? "#ffb13d" : "#79d08f").multiplyScalar(on ? 1.6 + Math.sin(t * 6) * 1.5 : 1.4);
        };
      }),
  },
  /** Finds anything and tells anybody something. */
  dish: {
    size: [1.6, 3.4],
    sign: 4.0,
    build: () =>
      built(({ box, rod, dot }, kit, all) => {
        rod(1, 1.2, 0.2, DARK, 0, 0.1, 0);
        rod(0.24, 0.5, 1.6, WHITE, 0, 0.95, 0);
        dot(0.34, GREY, 0, 1.8, 0);
        box(0.55, 0.4, 0.42, GREY, 0.75, 0.4, 0.35);
        box(0.36, 0.16, 0.03, ICE, 0.75, 0.45, 0.57, { lit: 1.2 });
        const head = loose(all, [0, 1.95, 0], ({ rod, dot }, own) => {
          own
            .add(
              turned("dish", [
                [0.001, 0],
                [0.55, 0.08],
                [1.1, 0.34],
                [1.5, 0.78],
                [1.55, 0.74],
                [1.14, 0.24],
                [0.55, -0.02],
                [0.001, -0.12],
              ]),
              WHITE,
            )
            .add(hoop(1.52, 0.06), ORANGE, [0, 0.77, 0], { turned: [flat, 0, 0] });
          for (let i = 0; i < 3; i += 1)
            rod(0.03, 0.03, 1.35, GREY, Math.cos(i * 2.1) * 0.42, 0.85, Math.sin(i * 2.1) * 0.42, {
              turned: [Math.sin(i * 2.1) * -0.6, 0, Math.cos(i * 2.1) * 0.6],
            });
          dot(0.15, ICE, 0, 1.4, 0, { lit: 1.5 });
        });
        return (t) => head.rotation.set(0.75, Math.sin(t * 0.25) * 0.5 - 0.25, 0, "YXZ");
      }),
  },
  /** The rules everybody follows, on a stone like the ones that stay on the Moon. */
  stone: {
    size: [1.1, 2.2],
    sign: 2.8,
    build: () =>
      built(({ box }, kit) => {
        box(1.7, 0.2, 1, DARK, 0, 0.08, 0);
        box(1.35, 2, 0.34, "#6f7588", 0, 1.1, 0, { turned: [-0.08, 0, 0] });
        box(1.15, 1.8, 0.06, "#434a62", 0, 1.1, 0.17, { turned: [-0.08, 0, 0] });
        [0.5, 0.85, 0.7, 0.85, 0.6].forEach((w, i) =>
          box(w, 0.1, 0.04, i ? ICE : FOIL, 0, 1.78 - i * 0.28, 0.16 + i * 0.022, { turned: [-0.08, 0, 0], lit: 0.9 }),
        );
        kit.add(stone(0.36, 3), GREY, [-1.05, 0.2, 0.3]).add(stone(0.24, 5), GREY, [1.05, 0.15, 0.4]);
      }),
  },
  /** The ship that brings a new team. */
  lander: {
    size: [1.8, 3],
    sign: 3.7,
    build: () =>
      built(({ box, rod, dot }, kit) => {
        rod(1.0, 1.0, 0.8, FOIL, 0, 1.15, 0);
        for (let i = 0; i < 8; i += 1)
          box(0.5, 0.66, 0.06, i % 2 ? GOLD : "#ffd977", Math.cos(i * 0.785) * 0.97, 1.15, Math.sin(i * 0.785) * 0.97, { turned: [0, -i * 0.785 + flat, 0] });
        rod(0.4, 0.5, 0.4, DARK, 0, 0.6, 0);
        for (let i = 0; i < 4; i += 1) {
          const a = i * flat + 0.785,
            c = Math.cos(a),
            s = Math.sin(a);
          rod(0.06, 0.06, 1.5, GOLD, c * 1.4, 0.75, s * 1.4, { turned: [-s * 0.62, 0, c * 0.62] });
          rod(0.32, 0.36, 0.1, LIGHT, c * 1.8, 0.1, s * 1.8);
        }
        box(1.15, 0.95, 1.0, LIGHT, 0, 2.0, 0);
        rod(0.42, 0.42, 1.5, GREY, 0, 2.0, 0, { turned: [0, 0, flat] });
        box(0.5, 0.5, 0.2, WHITE, 0, 1.95, 0.56);
        box(0.2, 0.24, 0.05, "#9ad3ff", -0.36, 2.22, 0.52, { lit: 0.8 });
        box(0.2, 0.24, 0.05, "#9ad3ff", 0.36, 2.22, 0.52, { lit: 0.8 });
        box(0.34, 0.42, 0.05, INK, 0, 1.92, 0.67);
        rod(0.25, 0.3, 0.25, GREY, 0, 2.6, 0);
        for (let i = 0; i < 5; i += 1) box(0.4, 0.05, 0.06, LIGHT, 0, 0.25 + i * 0.25, 1.75 - i * 0.14);
        dot(0.1, RED, 0.4, 2.7, 0, { lit: 2.2 });
        rod(0.035, 0.035, 2.1, LIGHT, 2.1, 1.05, 0.9);
        box(1.05, 0.64, 0.04, "#1c6f86", 2.64, 1.76, 0.9);
        kit.add(hoop(0.17, 0.05, 4.6), "#b8f6ff", [2.64, 1.76, 0.94], { turned: [0, 0, 0.85], lit: 0.8 });
      }),
  },
  /** The garden under glass. It gets fuller the more work was done: the level of this place. */
  garden: {
    size: [2.1, 2.2],
    sign: 2.9,
    build: () =>
      built(({ box, rod, dot }, kit, all) => {
        rod(2.1, 2.25, 0.2, DARK, 0, 0.08, 0);
        rod(1.95, 1.95, 0.1, "#4a3426", 0, 0.2, 0);
        box(0.9, 0.9, 0.5, WHITE, 0, 0.45, 1.95);
        box(0.5, 0.66, 0.06, GREEN, 0, 0.4, 2.22, { lit: 0.8 });
        for (let i = 0; i < 17; i += 1) {
          const a = i * 2.4,
            r = Math.sqrt(i / 17) * 1.65,
            x = Math.cos(a) * r,
            z = Math.sin(a) * r * 0.9,
            tall = i < 5 ? 0.8 + (i % 3) * 0.2 : 0.25 + (i % 4) * 0.08,
            tone = ["#3fa26a", "#79cf7f", "#247050", "#c0f09a"][i % 4];
          rod(0.05, 0.07, tall, "#7a4a26", x, 0.24 + tall / 2, z);
          dot(i < 5 ? 0.42 : 0.22, tone, x, 0.3 + tall, z, { size: [1, 0.85, 1], lit: 0.3 });
          if (i % 3 === 1) dot(0.1, ["#ff7ab8", "#ffd977", "#f57f4d"][(i % 5) % 3], x + 0.12, 0.42 + tall, z + 0.16, { lit: 0.8 });
        }
        kit.add(hoop(1.98, 0.08), WHITE, [0, 0.26, 0], { turned: [flat, 0, 0] });
        for (let i = 0; i < 4; i += 1) kit.add(hoop(1.98, 0.04, Math.PI), WHITE, [0, 0.26, 0], { turned: [0, i * 0.785, 0] });
        const glass = new THREE.Mesh(bowl(1.96), GLASS);
        glass.position.y = 0.26;
        all.add(glass);
      }),
  },
  /** Power from the sun: how much of the week's Claude plan is left. */
  power: {
    size: [1.8, 1.2],
    sign: 1.8,
    build: () =>
      built(({ box, rod }) => {
        for (let r = 0; r < 2; r += 1)
          for (let i = 0; i < 2; i += 1) {
            const x = (i - 0.5) * 1.75,
              z = (r - 0.5) * 1.5;
            rod(0.06, 0.07, 0.7, GREY, x, 0.35, z);
            box(1.6, 0.06, 1.05, LIGHT, x, 0.75, z, { turned: [0.6, 0, 0] });
            for (let a = 0; a < 4; a += 1)
              for (let b = 0; b < 2; b += 1) {
                const off = (b - 0.5) * 0.48;
                box(0.34, 0.08, 0.42, (a + b) % 2 ? "#1d4a94" : "#2f78cf", x + (a - 1.5) * 0.385, 0.765 - off * 0.565, z + off * 0.825 + 0.01, {
                  turned: [0.6, 0, 0],
                });
              }
          }
      }),
  },
  /** Homes on the ground: white modules with warm windows. */
  homes: {
    size: [0, 0],
    sign: 0,
    build: () =>
      built(({ rod, dot }) => {
        for (let i = 0; i < 2; i += 1) {
          const at = (i - 0.5) * 2.5;
          rod(0.82, 0.82, 2, WHITE, at, 0.55, 0, { turned: [0, 0, flat] });
          for (const s of [-1, 1]) rod(0.87, 0.87, 0.16, i ? BLUE : ORANGE, at + s * 0.8, 0.55, 0, { turned: [0, 0, flat] });
          for (const w of [-0.4, 0, 0.4]) rod(0.15, 0.15, 0.06, WARM, at + w, 0.82, 0.76, { turned: [flat - 0.34, 0, 0], lit: 1.7 });
          rod(0.03, 0.03, 0.8, LIGHT, at - 0.3, 1.7, 0);
          dot(0.09, RED, at - 0.3, 2.1, 0, { lit: 2 });
        }
        rod(0.42, 0.42, 0.6, GREY, 0, 0.5, 0, { turned: [0, 0, flat] });
      }),
  },
  /** The car of the real Moon trips. */
  rover: {
    size: [0, 0],
    sign: 0,
    build: () =>
      built(({ box, rod, dot }, kit) => {
        box(2.2, 0.12, 0.9, GREY, 0, 0.5, 0);
        box(0.5, 0.34, 0.8, FOIL, -0.85, 0.72, 0);
        for (const z of [-0.24, 0.24]) {
          box(0.36, 0.1, 0.38, "#d6cdbf", 0.05, 0.68, z);
          box(0.09, 0.5, 0.38, "#d6cdbf", -0.16, 0.9, z, { turned: [0, 0, 0.15] });
        }
        box(0.12, 0.4, 0.5, DARK, 0.62, 0.78, 0, { turned: [0, 0, 0.3] });
        rod(0.03, 0.03, 1.3, LIGHT, 0.95, 1.2, 0.3);
        kit.add(
          turned("umbrella", [
            [0.001, 0],
            [0.3, 0.06],
            [0.48, 0.2],
            [0.5, 0.16],
            [0.3, 0],
            [0.001, -0.06],
          ]),
          FOIL,
          [0.95, 1.9, 0.3],
          { turned: [0.5, 0, 0.3] },
        );
        for (const x of [-0.78, 0.78])
          for (const z of [-0.56, 0.56]) {
            rod(0.36, 0.36, 0.26, DARK, x, 0.36, z, { turned: [flat, 0, 0] });
            rod(0.2, 0.2, 0.28, GREY, x, 0.36, z, { turned: [flat, 0, 0] });
            box(0.6, 0.07, 0.32, ORANGE, x, 0.77, z);
          }
        for (const z of [-0.3, 0.3]) dot(0.1, "#fff6d0", 1.12, 0.55, z, { lit: 2.4 });
      }),
  },

  // ---- in every camp
  /** Three big buttons: start, pause and stop. */
  console: {
    size: [1.6, 1.3],
    sign: 1.5,
    caps: [-1, 0, 1],
    build: () =>
      built(({ box }, kit, all) => {
        box(2.9, 0.5, 0.9, WHITE, 0, 0.3, 0);
        box(2.9, 0.12, 1.0, DARK, 0, 0.06, 0);
        for (let i = 0; i < 10; i += 1) box(0.29, 0.16, 0.05, i % 2 ? INK : "#eeb33f", -1.305 + i * 0.29, 0.2, 0.47);
        for (const [i, colour] of [
          [-1, "#3fa26a"],
          [0, "#35b4cf"],
          [1, "#d9403a"],
        ])
          loose(all, [i * 0.92, 0.6, 0.05], ({ rod }, own) => {
            rod(0.4, 0.43, 0.1, DARK, 0, 0, 0);
            rod(0.31, 0.33, 0.2, colour, 0, 0.12, 0, { lit: 0.5 });
            own.add(bowl(0.31), colour, [0, 0.22, 0], { size: [1, 0.45, 1], lit: 0.5 });
            rod(0.06, 0.06, 0.05, "#ffffff", -0.1, 0.35, 0.08, { lit: 1 });
          });
      }),
  },
  /** Looks back in time, like real telescopes do. */
  telescope: {
    size: [1.2, 2],
    sign: 2.15,
    build: () =>
      built(({ rod }, kit, all) => {
        for (let i = 0; i < 3; i += 1)
          rod(0.05, 0.06, 1.2, MID, Math.cos(i * 2.1) * 0.3, 0.55, Math.sin(i * 2.1) * 0.3, {
            turned: [Math.sin(i * 2.1) * -0.45, 0, Math.cos(i * 2.1) * 0.45],
          });
        const scope = loose(all, [0, 1.2, 0], ({ rod }) => {
          rod(0.26, 0.2, 1.4, WHITE, 0, 0.15, 0);
          rod(0.29, 0.29, 0.2, BLUE, 0, 0.8, 0);
          rod(0.22, 0.22, 0.21, ICE, 0, 0.82, 0, { lit: 1 });
          rod(0.1, 0.1, 0.3, DARK, 0, -0.65, 0);
        });
        return (t) => scope.rotation.set(0.5, 0, -0.55 + Math.sin(t * 0.4) * 0.3);
      }),
  },
  /** Changes the team: its settings. */
  workshop: {
    size: [1.3, 1.8],
    sign: 2.0,
    build: () =>
      built(({ box }, kit, all) => {
        box(1.9, 0.1, 0.8, "#a86f3c", 0, 0.75, 0);
        for (const x of [-0.8, 0.8]) box(0.14, 0.7, 0.7, "#7a4a26", x, 0.35, 0);
        box(0.6, 0.36, 0.4, RED, -0.5, 0.98, 0);
        box(0.3, 0.08, 0.1, LIGHT, -0.5, 1.2, 0);
        const gear = loose(all, [0.4, 1.25, 0.05], ({ box }, own) => {
          for (let i = 0; i < 8; i += 1)
            box(0.17, 0.2, 0.18, GOLD, Math.cos(i * 0.785) * 0.42, Math.sin(i * 0.785) * 0.42, 0, { turned: [0, 0, i * 0.785 - flat] });
          own.add(hoop(0.31, 0.11), FOIL);
        });
        return (t) => (gear.rotation.z = t * 0.5);
      }),
  },
  /** What the team keeps ready: its finished films, in cans on a rack. */
  shelf: {
    size: [1.5, 2.4],
    sign: 2.7,
    build: () =>
      built(({ box, rod }, kit, all) => {
        for (const x of [-0.86, 0.86]) for (const z of [-0.3, 0.3]) box(0.1, 2.3, 0.1, MID, x, 1.15, z);
        for (const y of [0.22, 0.95, 1.68]) box(1.9, 0.08, 0.74, LIGHT, 0, y, 0);
        box(1.98, 0.12, 0.82, ORANGE, 0, 2.34, 0);
        // The cans stand on their edge and show their round side, as in a film store.
        for (const [x, y, colour] of [
          [-0.58, 0.58, RED],
          [-0.2, 0.58, GOLD],
          [0.2, 0.58, BLUE],
          [0.58, 0.58, GREEN],
          [-0.5, 1.31, ICE],
          [-0.1, 1.31, ORANGE],
          [0.52, 1.31, RED],
        ]) {
          rod(0.3, 0.3, 0.16, colour, x, y, 0.08, { turned: [flat, 0, 0] });
          rod(0.11, 0.11, 0.18, WHITE, x, y, 0.08, { turned: [flat, 0, 0] });
        }
        rod(0.3, 0.3, 0.12, GOLD, -0.42, 1.78, 0);
        rod(0.3, 0.3, 0.12, BLUE, -0.4, 1.9, 0.03);
        box(0.5, 0.36, 0.3, DARK, 0.42, 1.9, 0);
        const screen = loose(all, [0.42, 1.9, 0.16], ({ box }) => box(0.38, 0.24, 0.03, ICE, 0, 0, 0, { lit: 1.3 }));
        return (t) => (screen.visible = Math.sin(t * 1.3) > -0.85);
      }),
  },
  /** How long everything went well without the operator, like the boards in factories. */
  board: {
    size: [1.7, 3],
    sign: 3.2,
    build: () =>
      built(({ box }, kit, all) => {
        for (const x of [-1.3, 1.3]) box(0.2, 2.6, 0.2, MID, x, 1.3, 0);
        box(3.4, 1.7, 0.2, DARK, 0, 2, 0);
        box(3.1, 1.4, 0.1, "#163f35", 0, 2, 0.1);
        for (let i = 0; i < 3; i += 1) box(0.6, 0.8, 0.1, GREEN, -0.9 + i * 0.9, 2.05, 0.15, { lit: 1.1 });
        box(2.8, 0.12, 0.1, GREEN, 0, 1.45, 0.15, { lit: 0.5 });
        const lights = [-1.3, 1.3].map((x) => loose(all, [x, 2.98, 0], ({ dot }) => dot(0.16, WARM, 0, 0, 0, { lit: 2 })));
        return (t) => lights.forEach((light, i) => light.scale.setScalar(Math.sin(t * 3 + i * 3) > 0 ? 1.2 : 0.7));
      }),
  },

  // ---- around somebody you visit
  /** Writes to them. */
  mailbox: {
    size: [0, 0],
    sign: 0,
    build: () =>
      built(({ box, rod }, kit, all) => {
        box(0.2, 0.9, 0.2, "#7a4a26", 0, 0.45, 0);
        box(1.1, 0.6, 0.75, "#3a86d8", 0, 1.1, 0);
        rod(0.37, 0.37, 1.1, "#3a86d8", 0, 1.4, 0, { turned: [0, 0, flat] });
        box(0.7, 0.1, 0.05, INK, 0, 1.3, 0.38);
        box(0.5, 0.34, 0.06, "#fff6e2", 0, 1.02, 0.39, { lit: 0.3 });
        const flagged = loose(all, [0.6, 1.2, 0], ({ box }) => {
          box(0.08, 0.8, 0.12, RED, 0, 0.4, 0);
          box(0.08, 0.3, 0.4, RED, 0, 0.7, 0.16, { lit: 0.4 });
        });
        return (t) => (flagged.rotation.x = Math.sin(t * 2) * 0.12);
      }),
  },
  /** Changes something about how they work. */
  wrench: {
    size: [0, 0],
    sign: 0,
    build: () =>
      built(({ box }, kit, all) => {
        box(1.3, 0.6, 0.8, RED, 0, 0.3, 0);
        box(1.34, 0.12, 0.84, "#7a1f1c", 0, 0.62, 0);
        box(0.3, 0.2, 0.06, FOIL, 0, 0.5, 0.42);
        const tool = loose(all, [0, 1.35, 0], ({ box }, own) => {
          box(0.2, 1, 0.16, LIGHT, 0, -0.1, 0);
          own.add(hoop(0.27, 0.11, 4.4), LIGHT, [0, 0.6, 0], { turned: [0, 0, 2.5] });
        });
        return (t) => {
          tool.rotation.z = -0.6 + Math.sin(t * 2.4) * 0.2;
          tool.position.y = 1.35 + Math.sin(t * 2) * 0.07;
        };
      }),
  },
  /** Has them do it once more. */
  again: {
    size: [0, 0],
    sign: 0,
    build: () =>
      built(({ rod }, kit, all) => {
        rod(0.5, 0.6, 0.16, MID, 0, 0.08, 0);
        const round = loose(all, [0, 1.1, 0], (_, own) => {
          own
            .add(hoop(0.52, 0.15, 4.7), GREEN, [0, 0, 0], { lit: 0.6 })
            .add(tube(0.36, 0.36, 0.22, 3), GREEN, [0.52, -0.08, 0], { turned: [flat, 0, 0], lit: 0.6 });
        });
        return (t) => (round.rotation.z = -t * 1.4);
      }),
  },
  yes: {
    size: [0, 0],
    sign: 0,
    build: () =>
      built(({ box, rod }, kit) => {
        box(1.5, 0.5, 1.2, WHITE, 0, 0.25, 0);
        rod(0.56, 0.6, 0.16, DARK, 0, 0.55, 0);
        rod(0.46, 0.48, 0.3, GREEN, 0, 0.7, 0, { lit: 0.6 });
        kit.add(bowl(0.46), GREEN, [0, 0.85, 0], { size: [1, 0.5, 1], lit: 0.6 });
      }),
  },
  no: {
    size: [0, 0],
    sign: 0,
    build: () =>
      built(({ box, rod }, kit) => {
        box(1.5, 0.5, 1.2, WHITE, 0, 0.25, 0);
        rod(0.56, 0.6, 0.16, DARK, 0, 0.55, 0);
        rod(0.46, 0.48, 0.3, "#e0503a", 0, 0.7, 0, { lit: 0.6 });
        kit.add(bowl(0.46), "#e0503a", [0, 0.85, 0], { size: [1, 0.5, 1], lit: 0.6 });
      }),
  },
};
