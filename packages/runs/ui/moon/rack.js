// The shelf of a colony. Every film that waits stands here as a can, in the place it was put. A new one is carried here and
// put in, and one that goes out is taken to the tube beside the shelf, which shoots it to the Earth.
import { GLASS, Kit, SOLID, THREE, ball, block, lamp, tint, tube, white } from "./kit.js";
import { DARK, GREY, LIGHT, MID, ORANGE, flat, tools } from "./desks.js";

/** So many films have a place of their own. */
export const SLOTS = 15;
const COLS = 5,
  ROWS = [1.94, 1.22, 0.5],
  /** Where the tube stands beside the shelf. */
  TUBE = 2.45,
  MOST = 40;
const HELD = new THREE.Color("#ff5b4a"),
  AWAY = new THREE.Color("#8a8f9e");
const point = new THREE.Object3D();
const place = (i) => [((i % COLS) - 2) * 0.58, ROWS[Math.floor(i / COLS)], 0.1];

/** `colour` is the one of the colony. Films are { id, state }, with the states of a shelf: ready, next, held or away. */
export function rack(colour) {
  const all = new THREE.Group(),
    kit = new Kit(),
    { box, rod } = tools(kit),
    own = new THREE.Color(colour);
  for (const x of [-1.56, 1.56]) for (const z of [-0.3, 0.3]) box(0.1, 2.5, 0.1, MID, x, 1.25, z);
  box(3.1, 2.3, 0.05, DARK, 0, 1.3, -0.3);
  for (const y of [0.2, 0.92, 1.64]) box(3.2, 0.08, 0.72, LIGHT, 0, y, 0);
  box(3.3, 0.14, 0.82, DARK, 0, 2.45, 0);
  box(3.34, 0.2, 0.08, colour, 0, 2.45, 0.42);
  // A film reel as its sign.
  rod(0.3, 0.3, 0.1, ORANGE, -1.25, 2.86, 0, { turned: [flat, 0, 0] });
  rod(0.1, 0.1, 0.12, DARK, -1.25, 2.86, 0, { turned: [flat, 0, 0] });
  box(0.06, 0.2, 0.06, MID, -1.25, 2.56, 0);
  // The tube: a foot, a glass pipe, and a ring at the top where the films leave.
  rod(0.46, 0.55, 0.3, DARK, TUBE, 0.15, 0);
  rod(0.4, 0.4, 0.1, GREY, TUBE, 0.36, 0);
  for (const y of [1.0, 1.75]) rod(0.41, 0.41, 0.07, ORANGE, TUBE, y, 0);
  for (let i = 0; i < 4; i += 1) rod(0.035, 0.035, 2.2, GREY, TUBE + Math.cos(i * flat + 0.785) * 0.4, 1.45, Math.sin(i * flat + 0.785) * 0.4);
  rod(0.44, 0.44, 0.1, GREY, TUBE, 2.52, 0);
  rod(0.58, 0.44, 0.22, colour, TUBE, 2.68, 0);
  box(0.5, 0.1, 0.3, MID, TUBE - 0.45, 1.3, -0.2);
  const frame = kit.mesh();
  const glass = new THREE.Mesh(tube(0.36, 0.36, 2.1, 14), GLASS);
  glass.position.set(TUBE, 1.45, 0);
  const light = lamp("#7df0c0", 1.6),
    bulb = new THREE.Mesh(ball(0.1, 8), light);
  bulb.position.set(TUBE + 0.42, 2.75, 0);
  const can = new Kit()
    .add(tube(0.25, 0.25, 0.16, 14), "own", [0, 0, 0], { turned: [flat, 0, 0] })
    .add(tube(0.17, 0.17, 0.19, 14), "#f5e2b8", [0, 0, 0], { turned: [flat, 0, 0] })
    .add(tube(0.06, 0.06, 0.22, 8), "#3a3d4a", [0, 0, 0], { turned: [flat, 0, 0] })
    .shape();
  const cans = new THREE.InstancedMesh(can, SOLID, SLOTS + 1),
    mark = lamp("#ffc23a", 2.2),
    marks = new THREE.InstancedMesh(block(0.2, 0.07, 0.06), mark, SLOTS),
    sparks = new THREE.InstancedMesh(white(block(0.11, 0.11, 0.11)), lamp("#fff2b8", 2.4), MOST);
  for (const mesh of [cans, marks, sparks]) {
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.count = 0;
  }
  cans.receiveShadow = true;
  cans.setColorAt(0, own);
  all.add(frame, glass, bulb, cans, marks, sparks);

  const slots = Array(SLOTS).fill(null);
  /** The one in the tube: since when. */
  let flight = null,
    dirty = true;
  const find = (id) => slots.find((slot) => slot?.id === id);
  const set = (x, y, z, size = 1, turn = 0) => {
    point.position.set(x, y, z);
    point.rotation.set(0, 0, turn);
    point.scale.setScalar(size);
    point.updateMatrix();
    return point.matrix;
  };

  function moves(t) {
    for (const slot of slots)
      if (slot && !slot.shown && t > slot.due) {
        slot.shown = true;
        slot.born = t;
      }
    const leaves = flight ? t - flight.t0 : -1,
      lively = leaves >= 0 || slots.some((slot) => slot?.shown && t - slot.born < 0.9);
    tint(mark, "#ffc23a", Math.sin(t * 5) > 0 ? 2.4 : 0.8);
    if (leaves >= 0 && leaves < 0.9) tint(light, "#ffffff", Math.sin(t * 40) > 0 ? 3 : 0.4);
    else tint(light, "#7df0c0", 1.6);
    if (!dirty && !lively) return;
    dirty = lively;
    let [n, m, s] = [0, 0, 0];
    slots.forEach((slot, i) => {
      if (!slot?.shown) return;
      const [x, y, z] = place(i),
        age = t - slot.born;
      // A film that just arrived swells for a moment, and sparks fly from it.
      cans.setMatrixAt(n, set(x, y, z, age < 0.35 ? 1 + Math.sin((age / 0.35) * Math.PI) * 0.45 : 1));
      cans.setColorAt(n, slot.state === "held" ? HELD : slot.state === "away" ? AWAY : own);
      n += 1;
      if (slot.state === "next") {
        marks.setMatrixAt(m, set(x, y - 0.3, 0.37));
        m += 1;
      }
      if (age < 0.8)
        for (let k = 0; k < 7 && s < MOST; k += 1) {
          const a = k * 0.9 + i;
          sparks.setMatrixAt(s, set(x + Math.cos(a) * age * 1.7, y + Math.sin(a) * age * 1.7 + 0.1, z + 0.25, 1.3 - age / 0.62, a));
          s += 1;
        }
    });
    if (leaves > 2.8) flight = null;
    else if (leaves >= 0) {
      // First it waits in the tube while the lamp counts down, then it is gone in a blink, with a tail of light.
      const up = Math.max(0, leaves - 0.9),
        y = 0.7 + Math.min(leaves, 0.9) * 0.5 + up * up * 34;
      cans.setMatrixAt(n, set(TUBE, y, 0, 1 - Math.min(0.6, up * 0.3)));
      cans.setColorAt(n, own);
      n += 1;
      for (let k = 1; k < 9 && up > 0 && s < MOST; k += 1) {
        const low = y - k * (0.4 + up * 2.2);
        if (low < 2.6) break;
        sparks.setMatrixAt(s, set(TUBE + Math.sin(k * 2.4 + t * 9) * 0.12, low, Math.cos(k * 1.7) * 0.12, 1.5 - k * 0.14, k));
        s += 1;
      }
    }
    cans.count = n;
    marks.count = m;
    sparks.count = s;
    for (const mesh of [cans, marks, sparks]) mesh.instanceMatrix.needsUpdate = true;
    cans.instanceColor.needsUpdate = true;
  }

  return {
    group: all,
    colour,
    moves,
    /** Everything at once, as it stands there now. */
    fill(films) {
      slots.fill(null);
      films.slice(0, SLOTS).forEach(({ id, state }, i) => (slots[i] = { id, state, shown: true, born: -9, due: 0 }));
      dirty = true;
    },
    has: (id) => Boolean(find(id)),
    ids: () => slots.filter(Boolean).map(({ id }) => id),
    /** Keeps a place free for a film that is on its way here, and says which one. Null if the shelf is full. */
    expect({ id, state }, t) {
      const i = slots.indexOf(null);
      if (i < 0) return null;
      // If nobody ever brings it, it is simply there after a while.
      slots[i] = { id, state, shown: false, born: 0, due: t + 150 };
      return i;
    },
    /** The film is put in its place. */
    land(id, t) {
      const slot = find(id);
      if (!slot || slot.shown) return;
      Object.assign(slot, { shown: true, born: t });
      dirty = true;
    },
    change(id, state) {
      const slot = find(id);
      if (!slot || slot.state === state) return;
      slot.state = state;
      dirty = true;
    },
    /** Somebody takes it out, or it is gone. */
    lift(id) {
      const i = slots.findIndex((slot) => slot?.id === id);
      if (i >= 0) slots[i] = null;
      dirty = true;
      return i;
    },
    /** A film is in the tube and leaves for the Earth. */
    launch(t) {
      flight = { t0: t };
      dirty = true;
    },
    where: (id) => slots.findIndex((slot) => slot?.id === id),
    waiting: () => slots.filter((slot) => slot?.shown).length,
    /** Where to stand, in the shelf's own measure: in front of a place, and at the tube. */
    spot: (i) => [place(Math.max(0, i))[0], 1.45],
    tube: [TUBE - 0.1, 1.3],
    /** What nobody walks through: [x, z, radius] in its own measure. */
    solid: [[-1.1, 0, 0.75], [0, 0, 0.75], [1.1, 0, 0.75], [TUBE, 0, 0.55]],
  };
}
