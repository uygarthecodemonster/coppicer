// The desk of a colony whose work ends as papers for the operator, such as fixes with their reports. What waits for the
// operator lies on the desk as a pile of folders, and the lamp glows while anything does. What went out hangs on the
// board beside it, with a light when somebody answered, and in a gold frame once it was taken for good. What was let go
// lies crumpled in the bin. Everything that changes its place is carried there by somebody of the colony.
import { Kit, SOLID, THREE, ball, block, lamp, tint, white } from "./kit.js";
import { DARK, FOIL, GREY, LIGHT, MID, PAPER, WOOD, tools } from "./desks.js";

/** Where a paper lies, by the state of a shelf. */
const AREA = { next: "desk", ready: "desk", held: "board", out: "board", done: "board", away: "bin" };
/** So many are drawn in each place. More are there, but not seen. */
const MOST = { desk: 9, board: 12, bin: 6 };
const COLS = 4,
  /** The pile on the desk, the middle of the board and the bin, in the desk's own measure. */
  TRAY = [-0.85, 1.02, 0.12],
  CORK = [1.85, 1.5, -0.2],
  CAN = [-2.1, 0.18],
  SPARKS = 40;
const AMBER = "#ffb13d",
  MANILA = "#e3c27a",
  CORKED = "#d2a06a",
  FRAMED = "#6e4424",
  /** The places where papers will hang, a little lighter than the cork. */
  FREE = "#e4bf8c",
  PIN = new THREE.Color("#e0603c"),
  CRUMPLED = new THREE.Color(PAPER);
const point = new THREE.Object3D();
const board = (i) => [CORK[0] + ((i % COLS) - 1.5) * 0.42, CORK[1] + 0.52 - Math.floor(i / COLS) * 0.54, CORK[2] + 0.1];
const bin = (i) => [CAN[0] + Math.cos(i * 2.4) * 0.12 * (i > 0), 0.66 + Math.floor(i / 3) * 0.12, CAN[1] + Math.sin(i * 2.4) * 0.12 * (i > 0)];
/** Where a paper lies, and where somebody stands who puts it there or takes it. */
const lies = (area, i) => (area === "desk" ? [TRAY[0] + Math.sin(i * 1.7) * 0.03, TRAY[1] + i * 0.06, TRAY[2] + Math.cos(i * 2.3) * 0.02] : area === "board" ? board(i) : bin(i));
const stand = (area, i) => (area === "desk" ? [TRAY[0] + 0.2, 1.4] : area === "board" ? [board(i)[0], 0.95] : [CAN[0] + 0.15, 1.0]);

/** `colour` is the one of the colony. Papers are { id, state }, with the states of a shelf. */
export function papers(colour) {
  const all = new THREE.Group(),
    kit = new Kit(),
    { box, rod } = tools(kit),
    own = new THREE.Color(colour);
  // The desk, with its colour at the front, a tray for the pile, a mug and the foot of the lamp.
  box(2.1, 0.1, 0.95, WOOD, -0.35, 0.9, 0.05);
  box(2.14, 0.08, 0.05, colour, -0.35, 0.86, 0.54);
  for (const x of [-1.32, 0.62]) for (const z of [-0.36, 0.46]) box(0.1, 0.86, 0.1, DARK, x, 0.43, z);
  box(0.6, 0.34, 0.06, MID, 0.25, 0.66, 0.5);
  box(0.16, 0.04, 0.04, LIGHT, 0.25, 0.7, 0.54);
  box(0.74, 0.04, 0.54, MID, TRAY[0], 0.97, TRAY[2]);
  for (const s of [-1, 1]) box(0.04, 0.1, 0.54, DARK, TRAY[0] + s * 0.37, 1.0, TRAY[2]);
  rod(0.08, 0.08, 0.16, "#c9584a", -0.05, 1.03, 0.28);
  rod(0.15, 0.17, 0.05, DARK, 0.35, 0.97, -0.22);
  box(0.05, 0.62, 0.05, GREY, 0.35, 1.28, -0.22, { turned: [0, 0, -0.35] });
  box(0.05, 0.05, 0.42, GREY, 0.46, 1.56, -0.06, { turned: [0.5, 0, 0] });
  box(0.3, 0.16, 0.26, DARK, 0.46, 1.6, 0.12, { turned: [0.5, 0, 0] });
  // The board on two legs, with the colony's colour on top.
  for (const x of [-0.9, 0.9]) box(0.09, 2.3, 0.09, DARK, CORK[0] + x, 1.15, CORK[2] - 0.06);
  box(1.9, 1.78, 0.08, FRAMED, CORK[0], CORK[1], CORK[2] - 0.04);
  box(1.74, 1.62, 0.06, CORKED, CORK[0], CORK[1], CORK[2]);
  for (let i = 0; i < MOST.board; i += 1) box(0.3, 0.4, 0.01, FREE, board(i)[0], board(i)[1], CORK[2] + 0.032);
  box(1.96, 0.14, 0.12, colour, CORK[0], CORK[1] + 0.95, CORK[2] - 0.03);
  // The bin, a little apart.
  rod(0.32, 0.25, 0.62, GREY, CAN[0], 0.31, CAN[1]);
  rod(0.34, 0.34, 0.05, MID, CAN[0], 0.63, CAN[1]);
  rod(0.27, 0.27, 0.04, DARK, CAN[0], 0.6, CAN[1]);
  const frame = kit.mesh();

  // The lamp's light, which is warm while something waits.
  const light = lamp("#fff0c8", 0.7),
    bulb = new THREE.Mesh(block(0.22, 0.04, 0.18), light);
  bulb.position.set(0.46, 1.5, 0.16);
  bulb.rotation.x = 0.5;
  // Over the pile, for everybody to see from far away: something waits here.
  const warm = lamp(AMBER, 1.6),
    sign = new THREE.Mesh(block(0.32, 0.32, 0.1), warm);

  const folder = new Kit()
    .add(block(0.56, 0.05, 0.4), MANILA, [0, 0, 0])
    .add(block(0.5, 0.012, 0.34), PAPER, [0.01, 0.028, 0.01])
    .add(block(0.2, 0.05, 0.08), "own", [-0.15, 0, -0.22])
    .shape();
  const sheet = new Kit()
    .add(block(0.32, 0.42, 0.02), PAPER, [0, 0, 0])
    .add(block(0.32, 0.08, 0.026), "own", [0, 0.17, 0])
    .add(block(0.22, 0.025, 0.024), MID, [-0.02, 0.06, 0])
    .add(block(0.24, 0.025, 0.024), MID, [0, -0.01, 0])
    .add(block(0.18, 0.025, 0.024), MID, [-0.03, -0.08, 0])
    .shape();
  const gilt = new Kit().add(block(0.42, 0.52, 0.02), FOIL, [0, 0, 0], { lit: 0.35 }).shape();
  const folders = new THREE.InstancedMesh(folder, SOLID, MOST.desk + 4),
    sheets = new THREE.InstancedMesh(sheet, SOLID, MOST.board + 4),
    frames = new THREE.InstancedMesh(gilt, SOLID, MOST.board),
    pins = new THREE.InstancedMesh(white(ball(0.04, 6)), SOLID, MOST.board),
    call = lamp(AMBER, 2.4),
    calls = new THREE.InstancedMesh(block(0.12, 0.12, 0.06), call, MOST.board),
    balls = new THREE.InstancedMesh(white(ball(0.13, 5)), SOLID, MOST.bin + 4),
    /** The paper in a folder that waits glows. */
    glows = new THREE.InstancedMesh(block(0.5, 0.014, 0.34), warm, MOST.desk + 4),
    sparks = new THREE.InstancedMesh(white(block(0.1, 0.1, 0.1)), lamp("#fff2b8", 2.4), SPARKS);
  const moving = [folders, sheets, frames, pins, calls, balls, glows, sparks];
  for (const mesh of moving) {
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
  }
  for (const mesh of [folders, sheets]) mesh.setColorAt(0, own);
  for (const [mesh, tone] of [[pins, PIN], [balls, CRUMPLED]]) mesh.setColorAt(0, tone);
  all.add(frame, bulb, sign, ...moving);

  /** Every paper by its id: its state and place, whether it is there yet, and where it lay before somebody took it. */
  const papers = new Map();
  let order = 0,
    dirty = true;
  const inside = (area) => [...papers.values()].filter((one) => one.area === area).sort((a, b) => a.order - b.order);
  const indexOf = (one) => inside(one.area).indexOf(one);
  const set = (x, y, z, size = 1, turn = 0) => {
    point.position.set(x, y, z);
    point.rotation.set(0, turn, 0);
    point.scale.setScalar(size);
    point.updateMatrix();
    return point.matrix;
  };

  function moves(t) {
    for (const one of papers.values())
      if (!one.shown && t > one.due) {
        Object.assign(one, { shown: true, born: t, from: null });
        dirty = true;
      }
    const waits = [...papers.values()].some((one) => one.area === "desk");
    tint(light, waits ? AMBER : "#fff0c8", waits ? 2.1 + Math.sin(t * 2.4) * 0.5 : 0.7);
    tint(warm, AMBER, 1.5 + Math.sin(t * 2.4) * 0.5);
    sign.visible = waits;
    sign.position.set(TRAY[0], TRAY[1] + 0.95 + Math.min(inside("desk").length, MOST.desk) * 0.06 + Math.sin(t * 3) * 0.1, TRAY[2]);
    sign.rotation.set(0, t * 1.6, Math.PI / 4, "YXZ");
    tint(call, AMBER, Math.sin(t * 5) > 0 ? 2.6 : 0.6);
    const lively = [...papers.values()].some((one) => one.shown && t - one.born < 0.9);
    if (!dirty && !lively) return;
    dirty = lively;
    const n = { folders: 0, sheets: 0, frames: 0, pins: 0, calls: 0, balls: 0, glows: 0, sparks: 0 };
    /** `here` is false for a paper that is drawn where it lay until somebody takes it. */
    const draw = (area, at, one, age, here = true) => {
      const [x, y, z] = at,
        size = age < 0.35 ? 1 + Math.sin((age / 0.35) * Math.PI) * 0.4 : 1;
      if (area === "desk") {
        folders.setMatrixAt(n.folders++, set(x, y, z, size, Math.sin(one.order * 1.3) * 0.08));
        if (here) glows.setMatrixAt(n.glows++, set(x + 0.01, y + 0.03, z + 0.01, size, Math.sin(one.order * 1.3) * 0.08));
      }
      else if (area === "bin") balls.setMatrixAt(n.balls++, set(x, y, z, size, one.order));
      else {
        sheets.setMatrixAt(n.sheets++, set(x, y, z, size));
        if (one.state === "done") frames.setMatrixAt(n.frames++, set(x, y, z - 0.02, size));
        if (one.state === "held") calls.setMatrixAt(n.calls++, set(x, y + 0.27, z + 0.03));
        else pins.setMatrixAt(n.pins++, set(x, y + 0.2, z + 0.03));
      }
      // A paper that just arrived swells for a moment, and sparks fly from it.
      if (age < 0.8)
        for (let k = 0; k < 6 && n.sparks < SPARKS; k += 1) {
          const a = k * 1.05 + one.order;
          sparks.setMatrixAt(n.sparks++, set(x + Math.cos(a) * age * 1.5, y + Math.sin(a) * age * 1.5 + 0.1, z + 0.2, 1.2 - age / 0.7, a));
        }
    };
    for (const area of ["desk", "board", "bin"])
      inside(area).forEach((one, i) => {
        if (one.shown && i < MOST[area]) draw(area, lies(area, i), one, t - one.born);
        else if (!one.shown && one.from) draw(one.from.area, one.from.at, one, 9, false);
      });
    for (const [mesh, key] of [[folders, "folders"], [sheets, "sheets"], [frames, "frames"], [pins, "pins"], [calls, "calls"], [balls, "balls"], [glows, "glows"], [sparks, "sparks"]]) {
      mesh.count = n[key];
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    group: all,
    colour,
    papers: true,
    moves,
    /** Everything at once, as it lies there now. */
    fill(list) {
      papers.clear();
      for (const { id, state } of list) papers.set(id, { state, area: AREA[state] ?? "desk", order: (order += 1), shown: true, born: -9, due: 0, from: null });
      dirty = true;
    },
    has: (id) => papers.has(id),
    ids: () => [...papers.keys()],
    /**
     * A paper is new or has another state now. Gives back where somebody has to take it from (nowhere for a new one) and
     * where to put it, as places to stand in the desk's own measure, or null when it stays where it is.
     */
    put({ id, state }, t) {
      const area = AREA[state] ?? "desk",
        was = papers.get(id);
      if (was?.area === area) {
        if (was.state !== state) dirty = true;
        was.state = state;
        return null;
      }
      const from = was?.shown ? { area: was.area, at: lies(was.area, indexOf(was)), i: indexOf(was) } : null;
      // If nobody ever brings it, it is simply there after a while.
      const one = { state, area, order: (order += 1), shown: false, born: 0, due: t + 150, from };
      papers.set(id, one);
      dirty = true;
      const i = indexOf(one);
      if (i >= MOST[area]) {
        Object.assign(one, { shown: true, born: -9, from: null });
        return null;
      }
      return { from: from && stand(from.area, from.i), to: stand(area, i) };
    },
    /** Somebody took it up from where it lay. */
    grab(id) {
      const one = papers.get(id);
      if (one) one.from = null;
      dirty = true;
    },
    /** It is put in its place. */
    land(id, t) {
      const one = papers.get(id);
      if (!one || one.shown) return;
      Object.assign(one, { shown: true, born: t, from: null });
      dirty = true;
    },
    /** It is gone from the list. */
    lift(id) {
      papers.delete(id);
      dirty = true;
    },
    waiting: () => inside("desk").length,
    /** Where to stand in front of the board, in its own measure. */
    tube: [CORK[0], 0.95],
    /** What nobody walks through: [x, z, radius] in its own measure. */
    solid: [[-0.9, 0.05, 0.7], [0.2, 0.05, 0.7], [CORK[0] - 0.5, CORK[2], 0.55], [CORK[0] + 0.5, CORK[2], 0.55], [CAN[0], CAN[1], 0.4]],
  };
}
