// What stands in a room says what the work is. Each builds its still part into `kit` and gives back what moves: `(t, live)`.
import { Kit, THREE, ball, block, hoop, lamp, pill, tube, turned } from "./kit.js";

export const WHITE = "#efece6",
  LIGHT = "#cfcdca",
  GREY = "#9a9aa0",
  MID = "#6d6f7a",
  DARK = "#3a3d4a",
  INK = "#171a26",
  GOLD = "#d9982f",
  FOIL = "#f0b945",
  ORANGE = "#e0603c",
  RED = "#c93a30",
  BLUE = "#3a86d8",
  ICE = "#8fe6ff",
  GREEN = "#6fd08a",
  WARM = "#ffd98a",
  WOOD = "#a86f3c",
  PAPER = "#fff6e2";
export const flat = Math.PI / 2;
export const tools = (kit) => ({
  box: (w, h, d, c, x, y, z, o) => kit.add(block(w, h, d), c, [x, y, z], o),
  rod: (top, foot, h, c, x, y, z, o) => kit.add(tube(top, foot, h, 10), c, [x, y, z], o),
  dot: (r, c, x, y, z, o) => kit.add(ball(r, 8), c, [x, y, z], o),
});
/** A part that moves by itself. */
export const loose = (all, at, build) => {
  const kit = new Kit();
  build(tools(kit), kit);
  const mesh = kit.mesh();
  mesh.position.set(...at);
  all.add(mesh);
  return mesh;
};

export const DESKS = {
  battery({ box, rod }, all) {
    box(1, 0.14, 0.5, DARK, 0.35, 0.07, -0.6);
    for (let i = 0; i < 3; i += 1) {
      rod(0.15, 0.15, 0.92, WHITE, 0.02 + i * 0.34, 0.58, -0.6);
      rod(0.155, 0.155, 0.46, GREEN, 0.02 + i * 0.34, 0.46, -0.6, { lit: 0.9 });
      rod(0.07, 0.07, 0.1, GOLD, 0.02 + i * 0.34, 1.08, -0.6);
    }
    const needle = loose(all, [-0.7, 1.0, -0.55], ({ box }) => box(0.06, 0.26, 0.04, RED, 0, 0.1, 0.04));
    rod(0.05, 0.05, 0.8, MID, -0.7, 0.4, -0.6);
    rod(0.3, 0.3, 0.07, PAPER, -0.7, 1.0, -0.6, { turned: [flat, 0, 0] });
    return (t) => (needle.rotation.z = -0.5 + Math.sin(t * 1.7) * 0.25);
  },
  telescope({ rod }, all) {
    for (let i = 0; i < 3; i += 1)
      rod(0.035, 0.045, 1.1, MID, 0.45 + Math.cos(i * 2.1) * 0.22, 0.52, -0.5 + Math.sin(i * 2.1) * 0.22, {
        turned: [Math.sin(i * 2.1) * -0.4, 0, Math.cos(i * 2.1) * 0.4],
      });
    const scope = loose(all, [0.45, 1.12, -0.5], ({ rod }) => {
      rod(0.17, 0.14, 0.85, WHITE, 0, 0.1, 0);
      rod(0.19, 0.19, 0.14, BLUE, 0, 0.52, 0);
      rod(0.14, 0.14, 0.15, ICE, 0, 0.53, 0, { lit: 1 });
      rod(0.07, 0.07, 0.2, DARK, 0, -0.42, 0);
    });
    return (t) => scope.rotation.set(0.75, Math.sin(t * 0.6) * 0.8, 0, "YXZ");
  },
  lab({ box, rod }, all) {
    box(1.2, 0.08, 0.52, WHITE, 0.4, 0.62, -0.6);
    for (const x of [-0.12, 0.92]) box(0.08, 0.6, 0.46, GREY, x, 0.3, -0.6);
    box(0.26, 0.06, 0.3, DARK, 0.06, 0.69, -0.55);
    box(0.08, 0.44, 0.08, DARK, 0.06, 0.9, -0.67);
    rod(0.07, 0.06, 0.32, MID, 0.06, 1.04, -0.53, { turned: [0.3, 0, 0] });
    rod(0.12, 0.17, 0.2, "#ff7ab8", 0.48, 0.76, -0.6, { lit: 0.8 });
    rod(0.05, 0.05, 0.16, ICE, 0.48, 0.93, -0.6);
    rod(0.06, 0.15, 0.24, GREEN, 0.8, 0.78, -0.55, { lit: 0.8 });
    const bubble = loose(all, [0.8, 0.95, -0.55], ({ dot }) => dot(0.07, "#c0f09a", 0, 0, 0, { lit: 1.2 }));
    return (t, live) => {
      const u = (t * (live ? 1.6 : 0.5)) % 1;
      bubble.position.y = 0.95 + u * 0.5;
      bubble.scale.setScalar(1 - u);
    };
  },
  desk({ box, rod }, all) {
    box(1.2, 0.08, 0.56, WOOD, 0.4, 0.6, -0.5);
    for (const x of [-0.14, 0.94]) box(0.08, 0.58, 0.5, "#7a4a26", x, 0.29, -0.5);
    box(0.46, 0.18, 0.34, DARK, 0.18, 0.73, -0.48);
    box(0.36, 0.05, 0.12, LIGHT, 0.18, 0.82, -0.36);
    rod(0.05, 0.05, 0.5, MID, 0.18, 0.87, -0.58, { turned: [0, 0, flat] });
    for (let i = 0; i < 4; i += 1) box(0.28, 0.04, 0.34, i % 2 ? PAPER : LIGHT, 0.7, 0.66 + i * 0.04, -0.5, { turned: [0, i * 0.13, 0] });
    rod(0.025, 0.025, 0.5, MID, 0.95, 0.88, -0.68);
    rod(0.08, 0.19, 0.17, ORANGE, 0.95, 1.16, -0.64);
    rod(0.13, 0.13, 0.03, WARM, 0.95, 1.06, -0.64, { lit: 2 });
    const page = loose(all, [0.18, 1.0, -0.6], ({ box }) => {
      box(0.34, 0.36, 0.02, PAPER, 0, 0, 0, { lit: 0.2 });
      for (let i = 0; i < 3; i += 1) box(0.22, 0.04, 0.02, MID, 0, 0.1 - i * 0.09, 0.012);
    });
    return (t, live) => (page.position.y = 0.92 + (live ? (t * 0.25) % 0.24 : 0.1));
  },
  counter({ box, rod }, all) {
    box(1, 0.8, 0.5, WHITE, 0.45, 0.4, -0.6);
    box(1.02, 0.12, 0.52, ORANGE, 0.45, 0.1, -0.6);
    box(0.72, 0.28, 0.05, INK, 0.45, 0.55, -0.34);
    const digits = [0, 1, 2].map((i) => loose(all, [0.24 + i * 0.21, 0.55, -0.31], ({ box }) => box(0.13, 0.19, 0.02, GREEN, 0, 0, 0, { lit: 1.4 })));
    rod(0.05, 0.05, 0.3, MID, 0.45, 0.94, -0.6);
    const bell = loose(all, [0.45, 1.12, -0.6], ({ rod }) => {
      rod(0.07, 0.25, 0.24, GOLD, 0, 0, 0);
    });
    return (t, live) => {
      digits.forEach((digit, i) => (digit.scale.y = live ? 0.4 + 0.6 * Math.abs(Math.sin(t * (6 - i * 2) + i)) : 1));
      bell.rotation.z = live ? Math.sin(t * 14) * 0.12 : 0;
    };
  },
  judge({ box, rod }, all) {
    rod(0.05, 0.07, 1.1, MID, 1.05, 0.55, -0.7);
    box(0.36, 0.76, 0.2, DARK, 1.05, 1.3, -0.7);
    const red = new THREE.Mesh(ball(0.13, 10), lamp(RED)),
      green = new THREE.Mesh(ball(0.13, 10), lamp(GREEN));
    red.position.set(1.05, 1.48, -0.58);
    green.position.set(1.05, 1.14, -0.58);
    all.add(red, green);
    box(0.8, 0.55, 0.42, WOOD, 0.3, 0.28, -0.6);
    box(0.9, 0.08, 0.5, "#c98f52", 0.3, 0.59, -0.6);
    const hammer = loose(all, [0.6, 0.68, -0.5], ({ rod }) => {
      rod(0.035, 0.035, 0.42, WOOD, -0.2, 0.04, 0, { turned: [0, 0, flat] });
      rod(0.1, 0.1, 0.27, "#7a4a26", -0.42, 0.05, 0);
    });
    return (t, live) => {
      hammer.rotation.z = live ? -Math.abs(Math.sin(t * 5)) * 0.8 : 0;
      const yes = !live || Math.sin(t * 2.4) > 0;
      red.material.color.set(yes ? "#4a1a1c" : RED).multiplyScalar(yes ? 1 : 2.4);
      green.material.color.set(yes ? GREEN : "#163f2a").multiplyScalar(yes ? 1.8 : 1);
    };
  },
  voice({ box, rod, dot }, all) {
    box(1, 0.62, 0.42, WHITE, 0.5, 0.31, -0.62);
    box(0.84, 0.26, 0.04, INK, 0.5, 0.4, -0.4);
    const bars = [...Array(6)].map((_, i) => loose(all, [0.2 + i * 0.12, 0.4, -0.37], ({ box }) => box(0.07, 0.2, 0.02, ICE, 0, 0, 0, { lit: 1.3 })));
    rod(0.03, 0.03, 0.8, MID, 0.2, 0.95, -0.5, { turned: [0, 0, 0.5] });
    dot(0.15, DARK, 0.0, 1.3, -0.45);
    dot(0.11, GREY, 0.0, 1.3, -0.35);
    box(0.06, 0.9, 0.06, MID, 0.85, 0.95, -0.78);
    box(0.5, 0.3, 0.08, RED, 0.85, 1.45, -0.78, { lit: 0.6 });
    return (t, live) => bars.forEach((bar, i) => (bar.scale.y = live ? 0.2 + 0.8 * Math.abs(Math.sin(t * 7 + i * 1.7)) : 0.25));
  },
  camera({ box, rod }, all) {
    for (let i = 0; i < 3; i += 1)
      rod(0.035, 0.05, 0.95, MID, 0.55 + Math.cos(i * 2.1 + 0.5) * 0.2, 0.46, -0.48 + Math.sin(i * 2.1 + 0.5) * 0.2, {
        turned: [Math.sin(i * 2.1 + 0.5) * -0.36, 0, Math.cos(i * 2.1 + 0.5) * 0.36],
      });
    box(0.62, 0.4, 0.28, DARK, 0.55, 1.08, -0.48);
    rod(0.15, 0.11, 0.22, MID, 0.14, 1.08, -0.48, { turned: [0, 0, flat] });
    rod(0.12, 0.12, 0.03, ICE, 0.02, 1.08, -0.48, { turned: [0, 0, flat], lit: 1 });
    const reels = [0.37, 0.75].map((x) =>
      loose(all, [x, 1.44, -0.48], ({ rod, box }) => {
        rod(0.2, 0.2, 0.08, "#ff7ab8", 0, 0, 0, { turned: [flat, 0, 0] });
        for (let i = 0; i < 3; i += 1) box(0.08, 0.08, 0.1, INK, Math.cos(i * 2.1) * 0.1, Math.sin(i * 2.1) * 0.1, 0);
      }),
    );
    box(0.05, 1.2, 0.05, MID, -0.95, 0.6, -0.9);
    box(0.36, 0.36, 0.1, DARK, -0.95, 1.3, -0.86);
    box(0.28, 0.28, 0.03, WARM, -0.95, 1.3, -0.8, { lit: 2.2 });
    return (t, live) => reels.forEach((reel) => (reel.rotation.z = live ? -t * 4 : 0));
  },
  printer({ box }, all) {
    box(1.05, 0.14, 0.7, DARK, 0.45, 0.07, -0.6);
    for (const x of [0, 0.9]) box(0.08, 1.25, 0.08, WHITE, x, 0.75, -0.6);
    box(1, 0.1, 0.1, ORANGE, 0.45, 1.38, -0.6);
    for (let i = 0; i < 4; i += 1) box(0.4 - i * 0.05, 0.12, 0.4 - i * 0.05, [BLUE, "#5aa9ff", "#9ad3ff", WHITE][i], 0.45, 0.2 + i * 0.12, -0.6);
    const head = loose(all, [0.45, 0.98, -0.6], ({ box, rod }) => {
      box(0.26, 0.2, 0.22, MID, 0, 0.12, 0);
      rod(0.08, 0.02, 0.16, GOLD, 0, -0.06, 0);
      box(0.06, 0.06, 0.06, WARM, 0, -0.16, 0, { lit: 2.4 });
    });
    return (t, live) => (head.position.x = 0.45 + (live ? Math.sin(t * 3) * 0.28 : 0.28));
  },
  screen({ box, rod }, all) {
    box(1.2, 0.8, 0.08, DARK, 0.4, 1.05, -1.1);
    const views = ["#2f78cf", "#e0603c", "#3fa26a"].map((c, i) =>
      loose(all, [0.4, 1.05, -1.05], ({ box }) => {
        box(1.06, 0.66, 0.02, c, 0, 0, 0, { lit: 0.5 });
        box(0.32, 0.32, 0.03, PAPER, -0.22 + i * 0.22, -0.02, 0, { lit: 0.7 });
        box(1.06, 0.14, 0.03, "#23283e", 0, -0.26, 0);
      }),
    );
    rod(0.05, 0.1, 0.7, MID, 0.4, 0.35, -1.14);
    box(0.42, 0.34, 0.36, ORANGE, 0.5, 0.17, -0.35);
    box(0.42, 0.14, 0.4, "#f57f4d", 0.5, 0.4, -0.35);
    return (t, live) => views.forEach((view, i) => (view.visible = (live ? Math.floor(t / 0.8) % 3 : 0) === i));
  },
  lens({ box }, all) {
    box(1, 0.58, 0.5, WHITE, 0.46, 0.29, -0.6);
    box(0.8, 0.05, 0.42, "#9ad3ff", 0.46, 0.6, -0.58, { lit: 0.7 });
    const glass = loose(all, [0.46, 1.1, -0.5], ({ rod }, kit) => {
      kit.add(hoop(0.29, 0.055), GOLD);
      rod(0.24, 0.24, 0.02, "#d3f1ff", 0, 0, 0, { turned: [flat, 0, 0], lit: 0.4 });
      rod(0.04, 0.04, 0.4, WOOD, 0.35, -0.31, 0, { turned: [0, 0, 0.8] });
    });
    return (t, live) => {
      glass.position.x = 0.46 + Math.sin(t * (live ? 2.2 : 0.5)) * 0.22;
      glass.rotation.x = -0.4;
    };
  },
  speaker({ box, rod }, all) {
    const cones = [];
    for (const [x, z] of [
      [-0.95, -0.95],
      [0.72, -0.65],
    ]) {
      box(0.6, 1.3, 0.46, DARK, x, 0.65, z);
      for (const [y, r] of [
        [0.4, 0.22],
        [0.98, 0.15],
      ]) {
        rod(r + 0.04, r + 0.04, 0.03, LIGHT, x, y, z + 0.235, { turned: [flat, 0, 0] });
        cones.push(
          loose(all, [x, y, z + 0.26], ({ rod }) => {
            rod(r, r * 0.5, 0.05, "#b6e35a", 0, 0, 0, { turned: [flat, 0, 0] });
            rod(r * 0.4, r * 0.4, 0.06, INK, 0, 0, 0.01, { turned: [flat, 0, 0] });
          }),
        );
      }
    }
    return (t, live) => cones.forEach((cone, i) => cone.scale.setScalar(live ? 1 + Math.max(0, Math.sin(t * 12 + i)) * 0.2 : 1));
  },
  reel({ box }, all) {
    box(1.4, 0.4, 0.46, DARK, 0.35, 0.2, -0.65);
    box(1.4, 0.06, 0.48, ORANGE, 0.35, 0.36, -0.65);
    const reels = [-0.05, 0.77].map((x) =>
      loose(all, [x, 0.92, -0.62], ({ rod, box }, kit) => {
        kit.add(hoop(0.38, 0.06), LIGHT);
        rod(0.27, 0.27, 0.08, "#4a2c20", 0, 0, 0, { turned: [flat, 0, 0] });
        for (let i = 0; i < 5; i += 1)
          box(0.08, 0.38, 0.1, LIGHT, Math.cos(i * 1.257) * 0.19, Math.sin(i * 1.257) * 0.19, 0, { turned: [0, 0, i * 1.257 - flat] });
        rod(0.08, 0.08, 0.12, GOLD, 0, 0, 0, { turned: [flat, 0, 0] });
      }),
    );
    return (t, live) => reels.forEach((reel) => (reel.rotation.z = live ? -t * 3 : 0));
  },
  scan({ box }, all) {
    box(1.2, 0.1, 0.6, DARK, 0.45, 0.05, -0.6);
    for (const x of [-0.08, 0.98]) box(0.16, 1.1, 0.5, WHITE, x, 0.6, -0.6);
    box(1.22, 0.2, 0.5, WHITE, 0.45, 1.24, -0.6);
    box(0.4, 0.08, 0.02, GREEN, 0.45, 1.24, -0.34, { lit: 1.5 });
    box(0.42, 0.36, 0.34, "#d98f3a", 0.45, 0.28, -0.6);
    const line = loose(all, [0.45, 0.6, -0.5], ({ box }) => box(0.9, 0.05, 0.5, "#ff5b4a", 0, 0, 0, { lit: 2 }));
    return (t, live) => (line.position.y = live ? 0.6 + Math.sin(t * 3) * 0.42 : 1.1);
  },
  shelf({ box }, all) {
    box(1.35, 1.5, 0.08, "#7a4a26", 0.4, 0.75, -1.0);
    for (let y = 0; y < 3; y += 1) {
      box(1.35, 0.07, 0.36, WOOD, 0.4, 0.04 + y * 0.48, -0.82);
      for (let i = 0; i < 7; i += 1) {
        if ((i * 7 + y * 5) % 8 === 0) continue;
        box(0.13, 0.3 + ((i * 3 + y) % 3) * 0.03, 0.24, [BLUE, RED, GREEN, GOLD, "#a58cf0", WHITE][(i + y * 2) % 6], -0.12 + i * 0.172, 0.24 + y * 0.48, -0.8);
      }
    }
    for (const x of [-0.26, 1.06]) box(0.07, 1.5, 0.36, WOOD, x, 0.75, -0.82);
    const book = loose(all, [0.35, 0.72, -0.2], ({ box }) => {
      box(0.24, 0.04, 0.3, PAPER, -0.12, 0, 0, { turned: [0, 0, -0.15] });
      box(0.24, 0.04, 0.3, PAPER, 0.12, 0, 0, { turned: [0, 0, 0.15] });
    });
    box(0.12, 0.66, 0.12, MID, 0.35, 0.33, -0.2);
    return (t) => (book.position.y = 0.72 + Math.sin(t * 2) * 0.02);
  },
  server({ box }, all) {
    for (const [x, z] of [
      [0.15, -0.75],
      [0.8, -0.65],
    ]) {
      box(0.56, 1.4, 0.46, WHITE, x, 0.7, z);
      box(0.58, 0.1, 0.48, ORANGE, x, 1.42, z);
      for (let i = 0; i < 5; i += 1) box(0.44, 0.13, 0.03, INK, x, 0.28 + i * 0.23, z + 0.235);
    }
    const lights = [...Array(8)].map((_, i) =>
      loose(all, [(i % 2 ? 0.68 : 0.02) + (i % 3) * 0.12, 0.28 + (i % 5) * 0.23, i % 2 ? -0.39 : -0.49], ({ box }) =>
        box(0.07, 0.07, 0.02, i % 3 ? GREEN : ICE, 0, 0, 0, { lit: 1.8 }),
      ),
    );
    return (t, live) => lights.forEach((light, i) => (light.visible = Math.sin(t * (live ? 9 : 2) + i * 2.1) > -0.3));
  },
  dish({ box, rod }, all) {
    box(0.6, 0.5, 0.44, WHITE, 0.5, 0.25, -0.65);
    rod(0.07, 0.12, 0.5, MID, 0.5, 0.7, -0.65);
    const dish = loose(all, [0.5, 1.02, -0.65], ({ rod, dot }, kit) => {
      kit.add(
        turned(
          "small",
          [
            [0.001, 0],
            [0.26, 0.06],
            [0.48, 0.23],
            [0.5, 0.2],
            [0.26, 0],
            [0.001, -0.06],
          ],
          14,
        ),
        WHITE,
      );
      rod(0.025, 0.025, 0.42, MID, 0, 0.2, 0);
      dot(0.08, ORANGE, 0, 0.44, 0, { lit: 1 });
    });
    return (t) => dish.rotation.set(0.8, Math.sin(t * 0.7) * 0.9, 0, "YXZ");
  },
};

/** Rooms without work, where the crew lives. They fill the empty places of a floor. */
export const HOMES = {
  garden({ box, rod, dot }) {
    box(2.6, 0.4, 0.8, "#7a4a26", 0, 0.2, -0.9);
    box(2.5, 0.06, 0.7, "#3a281e", 0, 0.42, -0.9);
    for (let i = 0; i < 9; i += 1) {
      const x = -1.1 + i * 0.275,
        tall = 0.2 + ((i * 5) % 4) * 0.12;
      rod(0.03, 0.04, tall, "#247050", x, 0.45 + tall / 2, -0.9 + (i % 2) * 0.2);
      dot(0.16, ["#3fa26a", "#79cf7f", "#5fb86f"][i % 3], x, 0.5 + tall, -0.9 + (i % 2) * 0.2, { lit: 0.3 });
      if (i % 2) dot(0.07, [RED, "#ffd977", "#ff7ab8"][i % 3], x + 0.07, 0.56 + tall, -0.6, { lit: 0.8 });
    }
    box(2.3, 0.08, 0.2, "#ff9ad6", 0, 1.95, -0.8, { lit: 1.6 });
  },
  beds({ box }) {
    for (const y of [0.3, 1.2]) {
      box(1.9, 0.12, 0.8, GREY, 0.3, y, -0.9);
      box(1.8, 0.14, 0.74, WHITE, 0.3, y + 0.12, -0.9);
      box(1.2, 0.17, 0.76, y > 1 ? BLUE : ORANGE, 0.6, y + 0.13, -0.89);
      box(0.36, 0.14, 0.5, PAPER, -0.4, y + 0.24, -0.9);
    }
    for (const x of [-0.65, 1.25]) box(0.09, 1.6, 0.8, MID, x, 0.8, -0.9);
    box(0.4, 0.5, 0.4, WOOD, -1.1, 0.25, -0.9);
    box(0.16, 0.2, 0.16, WARM, -1.1, 0.6, -0.9, { lit: 1.8 });
  },
  kitchen({ box, rod, dot }) {
    box(2.2, 0.7, 0.5, WHITE, 0, 0.35, -1.1);
    box(2.3, 0.08, 0.56, WOOD, 0, 0.74, -1.1);
    box(0.5, 0.36, 0.05, INK, -0.6, 0.35, -0.84);
    box(0.36, 0.2, 0.03, ORANGE, -0.6, 0.35, -0.81, { lit: 1 });
    rod(0.17, 0.15, 0.22, RED, -0.6, 0.89, -1.1);
    rod(0.1, 0.1, 0.26, LIGHT, 0.1, 0.91, -1.1);
    box(0.36, 0.42, 0.36, GREY, 0.75, 0.99, -1.1);
    box(0.2, 0.14, 0.03, GREEN, 0.75, 1.04, -0.91, { lit: 1.2 });
    rod(0.45, 0.45, 0.06, LIGHT, 0.2, 0.55, -0.25);
    rod(0.06, 0.16, 0.5, MID, 0.2, 0.27, -0.25);
    dot(0.09, RED, 0.05, 0.64, -0.2);
    dot(0.09, "#79cf7f", 0.3, 0.64, -0.3);
    box(1.8, 0.4, 0.3, GREY, 0, 1.75, -1.2);
  },
  gym({ box, rod, dot }) {
    box(1.3, 0.16, 0.6, DARK, 0.4, 0.14, -0.7);
    box(1.1, 0.03, 0.46, MID, 0.4, 0.24, -0.7);
    box(0.07, 0.9, 0.5, LIGHT, 1.0, 0.65, -0.7, { turned: [0, 0, -0.15] });
    box(0.04, 0.26, 0.36, ICE, 1.02, 1.1, -0.7, { turned: [0, 0, -0.15], lit: 1 });
    rod(0.05, 0.05, 1.1, LIGHT, -0.85, 0.95, -0.8, { turned: [0, 0, flat] });
    for (const x of [-1.4, -0.3]) {
      rod(0.26, 0.26, 0.14, RED, x, 0.95, -0.8, { turned: [0, 0, flat] });
      box(0.07, 0.9, 0.07, MID, x + (x < -1 ? 0.2 : -0.2), 0.45, -0.8);
    }
    dot(0.22, BLUE, -0.8, 0.22, -0.2);
  },
  tanks({ box, rod, dot }) {
    for (const [x, c] of [
      [-0.9, BLUE],
      [0, ORANGE],
      [0.9, GREEN],
    ]) {
      rod(0.38, 0.38, 1.4, WHITE, x, 0.85, -0.9);
      dot(0.38, WHITE, x, 1.55, -0.9, { size: [1, 0.5, 1] });
      rod(0.39, 0.39, 0.3, c, x, 0.9, -0.9);
      box(0.12, 0.5, 0.03, ICE, x, 0.9, -0.5, { lit: 1 });
    }
    rod(0.06, 0.06, 2.3, GREY, 0, 1.95, -0.9, { turned: [0, 0, flat] });
  },
};
export { pill };
