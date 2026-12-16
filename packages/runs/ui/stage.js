// The map of one run as a place: a camera that flies, cards that glide to where
// they belong, results that travel along the wires, and light where work is done.
import { fitted, groundOf, near, riseAt, toClip, unproject, viewOf } from "./camera.js";
import { TINT, beat, flight, grown, mount, relight, still, theLight, wake, wireLook } from "./sky.js";

const FAR = 0.72;
/** Room for the buttons above the map and the legend under it. */
const ABOVE = 50;
const BELOW = 34;
/** The edge of the map that only wires use. */
const MARGIN = 16;
/** From where the map is seen when it leans. The chain of command leans further, so its levels stand above each other. */
const ANGLES = { flow: { tilt: 34, turn: -12 }, team: { tilt: 42, turn: -12 } };

const camera = { x: 0, y: 0, zoom: 1, tilt: 0, turn: 0 };
const goal = { ...camera };
/** How fast the camera goes: at once where the operator leads it, and like in a film where it follows the work. */
const FAST = 11;
const FILM = 3.4;
let speed = FAST;
/** How close the camera goes by itself, and how much room it leaves around an agent. */
const CLOSE = 0.92;
const AROUND = 26;
/** A neighbour further away than this isn't worth flying back for. */
const NEARBY = 760;
let came = 0;
/** Somebody who waits for an answer breathes for a while, and then holds still: nobody has to pay for an open page. */
const PATIENCE = 20_000;
let changed = 0;
/** What the operator changed by hand. */
const hand = { moved: false, tilt: 0, turn: 0, speed: { x: 0, y: 0 } };
const pointer = { x: 0, y: 0 };
let world = null;
let lens = null;
let pinned;
let bodies = new Map();
let wires = [];
let parcels = [];
let waves = [];

const stageOf = () => document.querySelector(".stage");
const isDeep = (stage) => stage.classList.contains("deep");

/** The part of the stage that no panel covers. */
function roomOf(stage) {
  const [box, free] = [stage, document.querySelector(".free")].map((item) => item.getBoundingClientRect());
  return { x: free.x - box.x + 12, y: free.y - box.y + ABOVE, width: Math.max(80, free.width - 24), height: Math.max(80, free.height - ABOVE - BELOW) };
}
const middleOf = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });

export function stageSize() {
  const stage = stageOf();
  if (stage) return roomOf(stage);
  const narrow = window.innerWidth < 900;
  return { width: window.innerWidth - (narrow ? 0 : 440), height: narrow ? window.innerHeight * 0.5 : window.innerHeight - 440 };
}

const height = () => Math.min(1, camera.tilt / 24);

function show(stage) {
  const view = viewOf(camera, middleOf(roomOf(stage)));
  const { zoom, x, y, tilt, turn } = camera;
  const flat = Math.abs(tilt) < 0.05 && Math.abs(turn) < 0.05;
  // Text is sharper without a third dimension, so it's only there when it's seen.
  stage.querySelector(".world").style.transform = flat ? `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${zoom.toFixed(4)})` : `matrix3d(${view.map((value) => value.toFixed(7)).join()})`;
  stage.classList.toggle("far", goal.zoom < FAR);
  document.querySelector(".scale").textContent = `${Math.round(goal.zoom * 100)}%`;
  for (const { item, at, sized } of bodies.values()) {
    item.style.transform = flat ? `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)` : `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, ${(at.z * height()).toFixed(1)}px)`;
    if (sized) Object.assign(item.style, { width: `${at.w.toFixed(1)}px`, height: `${at.h.toFixed(1)}px` });
  }
}

const jump = () => still.matches || document.hidden;

/** Where the camera should be: all of the map in the free room, and leaning when that was asked for. */
function aim(stage) {
  const deep = isDeep(stage);
  const angle = ANGLES[stage.dataset.lens] ?? ANGLES.flow;
  const lean = deep ? { tilt: Math.min(72, Math.max(0, angle.tilt + hand.tilt)), turn: angle.turn + hand.turn } : { tilt: 0, turn: 0 };
  if (hand.moved) return Object.assign(goal, lean);
  const follows = stage.dataset.follow !== undefined;
  const seen = [...bodies].filter(([key, { sized }]) => sized && key !== "frame" && (!follows || inScene(key)));
  const around = follows ? AROUND : 0;
  const boxes = seen.map(([, { goal: { x, y, z, w, h } }]) => ({ x: x - around, y: y - around, z: deep ? z : 0, width: w + 2 * around, height: h + 2 * around }));
  // All of a flat map means the wires at its edge too.
  if (!follows && !deep) boxes.push({ x: MARGIN, y: MARGIN, width: Number(stage.dataset.width) - 2 * MARGIN, height: Number(stage.dataset.height) - 2 * MARGIN });
  Object.assign(goal, fitted(boxes, roomOf(stage), lean, follows ? CLOSE : undefined));
}

/** Who the camera follows: the chosen agent with those it works with, and whoever else is busy or needs help. */
function inScene(key) {
  const { item, kind, goal: at } = bodies.get(key);
  if (item.classList.contains("chosen") || ["working", "consulting", "asking", "stuck"].includes(kind)) return true;
  return wires.some(({ chosen, from, to }) => {
    const other = { [from]: to, [to]: from }[key];
    return chosen && other && Math.hypot(at.x - bodies.get(other).goal.x, at.y - bodies.get(other).goal.y) < NEARBY;
  });
}

export function fit() {
  const stage = stageOf();
  if (!stage) return;
  Object.assign(hand, { moved: false, tilt: 0, turn: 0, speed: { x: 0, y: 0 } });
  aim(stage);
  speed = FAST / 2;
  wake();
}

/** The point of the map under a point of the screen, as the camera measures it. */
function under(stage, point) {
  const at = unproject(viewOf(goal, middleOf(roomOf(stage))), point.x, point.y);
  return { x: at.x * goal.zoom + goal.x, y: at.y * goal.zoom + goal.y };
}

export function zoomBy(factor, point) {
  const stage = stageOf();
  if (!stage) return;
  const at = under(stage, point ?? middleOf(roomOf(stage)));
  const zoom = Math.min(2, Math.max(0.15, goal.zoom * factor));
  for (const side of ["x", "y"]) goal[side] = at[side] - ((at[side] - goal[side]) * zoom) / goal.zoom;
  goal.zoom = zoom;
  hand.moved = true;
  speed = FAST;
  wake();
}

/** Puts everything in its place after the page was made again. */
export function arrange() {
  const stage = stageOf();
  if (!stage) {
    world = null;
    return;
  }
  const now = performance.now();
  const arrived = stage.dataset.run !== world;
  if (arrived) {
    bodies = new Map();
    Object.assign(hand, { moved: false, tilt: 0, turn: 0, speed: { x: 0, y: 0 } });
    parcels = [];
    waves = [];
    came = now;
  }
  // Whoever chooses an agent or another view wants to see it, also after dragging the map away.
  if (stage.dataset.lens !== lens || (stage.dataset.pinned && stage.dataset.pinned !== pinned)) hand.moved = false;
  if (!hand.moved) speed = stage.dataset.follow === undefined ? FAST / 2 : FILM;
  const before = bodies;
  bodies = new Map([...stage.querySelectorAll("[data-x]")].map((item) => {
    const { key, x, y, z = 0, w, h } = item.dataset;
    const to = { x: Number(x), y: Number(y), z: Number(z), w: Number(w ?? 0), h: Number(h ?? 0) };
    const known = before.get(key);
    return [key, { item, at: known && !jump() ? known.at : { ...to }, goal: to, sized: w !== undefined, kind: item.dataset.kind }];
  }));
  // The page is also made again when nothing happened, and that's no reason to breathe again.
  if (arrived || [...bodies].some(([key, { kind }]) => kind !== before.get(key)?.kind)) changed = now;
  wires = [...stage.querySelectorAll(".wires [data-wire]")].map((path) => {
    const { wire, kind, from, to, size, chosen } = path.dataset;
    return { path, key: `${stage.dataset.run}:${wire}`, kind, from, to, size: Number(size ?? 0), chosen: chosen !== undefined };
  });
  aim(stage);
  if (arrived || jump()) Object.assign(camera, goal);
  // A run that is opened comes closer out of the depth, so the eye knows where it is.
  if (arrived && !jump()) {
    const middle = middleOf(roomOf(stage));
    camera.tilt += 26;
    camera.zoom *= 0.78;
    for (const side of ["x", "y"]) camera[side] = middle[side] - (middle[side] - camera[side]) * 0.78;
  }
  world = stage.dataset.run;
  lens = stage.dataset.lens;
  pinned = stage.dataset.pinned;
  show(stage);
  mount(scene);
  if (arrived) for (const { key, kind, path } of wires) if (kind !== "todo") relight(key, now + 260 + path.getPointAtLength(0).x * 0.7);
}

const middleOfBody = ({ at }) => ({ x: at.x + at.w / 2, y: at.y + at.h / 2 });

function settle(seconds) {
  let moving = false;
  const go = (from, to, names, speed) => {
    for (const name of names) {
      if (from[name] === to[name]) continue;
      from[name] = near(from[name], to[name], seconds, speed);
      moving = true;
    }
  };
  const lean = goal.tilt > 0 && !still.matches ? { tilt: goal.tilt - pointer.y * 4, turn: goal.turn + pointer.x * 7 } : goal;
  go(camera, goal, ["x", "y", "zoom"], speed);
  go(camera, lean, ["tilt", "turn"], Math.min(6, speed * 1.4));
  for (const { at, goal: to } of bodies.values()) go(at, to, ["x", "y", "z", "w", "h"], 8.5);
  if (Math.hypot(hand.speed.x, hand.speed.y) > 4 && fingers.size === 0) {
    for (const side of ["x", "y"]) {
      goal[side] += hand.speed[side] * seconds;
      hand.speed[side] *= Math.exp(-seconds * 5);
    }
    moving = true;
  }
  return moving;
}

function fly(now) {
  parcels = parcels.filter((parcel) => {
    const part = (now - parcel.began) / parcel.lasts;
    if (part >= 1 || !parcel.path.isConnected) {
      if (part >= 1) wave(parcel.to, parcel.kind, 0.8, now);
      parcel.item.remove();
      return false;
    }
    const along = 1 - (1 - Math.max(0, part)) ** 3;
    const { x, y } = parcel.path.getPointAtLength(parcel.length * (parcel.against ? 1 - along : along));
    const [a, b] = [parcel.from, parcel.to].map((key) => bodies.get(key)?.at.z ?? 0);
    parcel.item.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${((riseAt(a, b, along) + 12) * height()).toFixed(1)}px) translate(-50%, -50%)`;
    parcel.item.style.opacity = Math.min(1, part * 8, (1 - part) * 7).toFixed(2);
    return true;
  });
  return parcels.length > 0;
}

function scene(now, seconds) {
  const stage = stageOf();
  if (!stage || stage.dataset.run !== world) return null;
  const moving = settle(seconds);
  if (moving) show(stage);
  const flying = fly(now);
  waves = waves.filter(({ began }) => now - began < 2600);
  const light = theLight();
  if (!light) return moving || flying ? "fast" : null;

  const [width, height_] = [stage.clientWidth, stage.clientHeight];
  const view = viewOf(camera, middleOf(roomOf(stage)));
  const lift = height();
  let busy = false;
  const waits = still.matches ? 0 : Math.max(0, 1 - (now - changed) / PATIENCE);
  const breath = 1 - 0.2 * waits * (1 - Math.sin(now / 420));
  const active = [...bodies.values()].filter(({ kind }) => kind && TINT[kind] && kind !== "ok" && kind !== "todo");
  const works = new Set([...bodies].filter(([, { kind }]) => kind === "working").map(([key]) => key));
  if (works.size > 0 || (active.length > 0 && waits > 0)) busy = true;
  const lamps = active.map((body) => {
    const { x, y } = middleOfBody(body);
    return { at: [x, y, body.kind === "working" ? 300 : 380, body.kind === "working" ? 0.85 : breath], tint: TINT[body.kind] };
  });
  const boxes = [];
  for (const { at, kind, sized } of bodies.values()) {
    if (!kind || !sized) continue;
    const place = [at.x, at.y, at.w, at.h];
    const rise = at.z * lift;
    if (rise > 1) boxes.push({ at: place, rise: 0, reach: 34 + rise * 0.5, shade: 0.5 * Math.min(1, Math.max(0, (now - came - 250) / 700)) });
    if (!TINT[kind] || kind === "ok") continue;
    const working = kind === "working";
    boxes.push({ at: place, rise: 0, reach: 190, tint: TINT[kind], power: (working ? 0.2 : 0.26) * breath });
    boxes.push({ at: place, rise, reach: 46, tint: TINT[kind], power: working ? 1 : breath * 0.8, round: 16, spark: working && !still.matches ? 1 : 0, over: true });
  }
  const drawn = wires.map(({ path, key, kind, from, to, size, chosen }) => {
    const total = light.lengthOf(path);
    const reach = grown(key, kind !== "todo", total, now);
    const flows = kind === "live" || (kind === "back" && (works.has(from) || works.has(to)));
    if (flows || (kind !== "todo" && reach < total)) busy = true;
    const look = wireLook({ kind, chosen, size, flows }, reach, Math.max(1, 0.62 / camera.zoom));
    return { path, rise: [from, to].map((id) => (bodies.get(id)?.at.z ?? 0) * lift), ...look };
  });
  light.draw({
    time: beat(now),
    ground: {
      matrix: groundOf(toClip(view, width, height_)), lamps,
      waves: waves.map(({ x, y, began, power, kind }) => ({ at: [x, y, (now - began) / 1000, power], tint: TINT[kind] })),
    },
    groups: [{ view: toClip(view, width, height_), fine: 7, boxes, wires: drawn }],
  });
  return moving || flying || waves.length > 0 ? "fast" : busy && !still.matches ? "slow" : null;
}

function wave(id, kind, power, now) {
  const body = bodies.get(id);
  if (!body || still.matches) return;
  waves.push({ ...middleOfBody(body), began: now, kind, power });
  waves = waves.slice(-12);
}

/** What was passed on, as a label that travels along its wire. */
function send({ wire, from, to, text, kind, against = false }, now) {
  const stage = stageOf();
  const path = stage.querySelector(`[data-wire="${CSS.escape(wire)}"]`);
  if (!path) return;
  const length = path.getTotalLength();
  const item = document.createElement("span");
  item.className = `sent ${kind}`;
  item.textContent = text;
  stage.querySelector(".parcels").append(item);
  parcels.push({ item, path, from, to, kind, length, against, began: now, lasts: flight(length) });
  relight(`${stage.dataset.run}:${wire}`, now);
}

let last = null;
/** Shows what happened since the last look: results on their way, work that goes back, signs of life. */
export function traffic(run) {
  const before = last?.id === run?.id ? last : null;
  const stage = stageOf();
  const team = stage?.dataset.lens === "team";
  const steps = team ? run?.steps : (run?.flow ?? run?.steps);
  last = run && { id: run.id, steps: new Map((run.flow ?? run.steps).map((step) => [step.id, { out: step.output?.at, now: step.now, state: step.state }])), backs: run.backs.length, seen: run.lastSignAt };
  if (!before || !stage || still.matches || document.hidden || run.lastSignAt < before.seen) return;
  const now = performance.now();
  for (const step of steps) {
    const was = before.steps.get(step.id);
    const line = team && step.under && `${step.under}/${step.id}`;
    if (line && !was && step.state === "working") send({ wire: line, from: step.under, to: step.id, text: step.title, kind: "live" }, now);
    if (step.output && step.output.at !== was?.out) {
      wave(step.id, "ok", 1, now);
      if (line) send({ wire: line, from: step.id, to: step.under, text: step.output.title, kind: "live", against: true }, now);
      else for (const to of steps.filter(({ needs }) => needs.includes(step.id))) send({ wire: `${step.id}>${to.id}`, from: step.id, to: to.id, text: step.output.title, kind: "live" }, now);
    } else if (step.state !== was?.state && step.state === "stuck") wave(step.id, "stuck", 1.5, now);
    else if (step.now !== was?.now && step.state === "working") wave(step.id, "working", 0.35, now);
  }
  for (const back of run.backs.slice(before.backs)) send({ wire: `${back.from}>${back.to}`, from: back.from, to: back.to, text: back.note, kind: "back" }, now);
  wake();
}

const fingers = new Map();
let moved = 0;

document.addEventListener("pointerdown", (event) => {
  const stage = event.target.closest(".stage");
  const turns = event.button === 2 && stage && isDeep(stage);
  if (!stage || event.target.closest("button") || (event.button !== 0 && !turns)) return;
  if (fingers.size === 0) moved = 0;
  hand.speed = { x: 0, y: 0 };
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY, at: event.timeStamp, turns });
});
document.addEventListener("pointermove", (event) => {
  const stage = stageOf();
  if (!stage) return;
  if (event.pointerType === "mouse" && isDeep(stage)) {
    Object.assign(pointer, { x: (event.clientX / window.innerWidth) * 2 - 1, y: (event.clientY / window.innerHeight) * 2 - 1 });
    wake();
  }
  const finger = fingers.get(event.pointerId);
  if (!finger) return;
  const box = stage.getBoundingClientRect();
  const [dx, dy] = [event.clientX - finger.x, event.clientY - finger.y];
  const other = [...fingers.entries()].find(([id]) => id !== event.pointerId)?.[1];
  moved += Math.abs(dx) + Math.abs(dy);
  if (other) {
    const far = (point) => Math.hypot(point.x - other.x, point.y - other.y) || 1;
    zoomBy(far({ x: event.clientX, y: event.clientY }) / far(finger), { x: (event.clientX + other.x) / 2 - box.x, y: (event.clientY + other.y) / 2 - box.y });
  } else if (finger.turns) {
    hand.turn += dx * 0.25;
    hand.tilt -= dy * 0.2;
    speed = FAST;
    aim(stage);
  } else if (moved > 5) {
    const [a, b] = [finger, { x: event.clientX, y: event.clientY }].map((point) => under(stage, { x: point.x - box.x, y: point.y - box.y }));
    const seconds = Math.max(0.004, (event.timeStamp - finger.at) / 1000);
    for (const side of ["x", "y"]) {
      goal[side] += b[side] - a[side];
      camera[side] += b[side] - a[side];
      hand.speed[side] = hand.speed[side] * 0.6 + ((b[side] - a[side]) / seconds) * 0.4;
    }
    hand.moved = true;
    speed = FAST;
    show(stage);
  }
  Object.assign(finger, { x: event.clientX, y: event.clientY, at: event.timeStamp });
  wake();
});
for (const name of ["pointerup", "pointercancel"]) {
  document.addEventListener(name, (event) => {
    const finger = fingers.get(event.pointerId);
    // Only a throw goes on by itself, not a map that was put down.
    if (finger && (event.timeStamp - finger.at > 60 || still.matches)) hand.speed = { x: 0, y: 0 };
    fingers.delete(event.pointerId);
    wake();
  });
}
document.addEventListener("contextmenu", (event) => event.target.closest?.(".stage.deep") && event.preventDefault());
// A drag that ends on an agent isn't a click on it.
document.addEventListener("click", (event) => {
  if (moved > 5 && event.target.closest(".stage")) {
    event.preventDefault();
    event.stopPropagation();
  }
  moved = 0;
}, true);
document.addEventListener("wheel", (event) => {
  const stage = event.target.closest(".stage");
  if (!stage) return;
  event.preventDefault();
  const box = stage.getBoundingClientRect();
  zoomBy(Math.exp(-event.deltaY * 0.0015), { x: event.clientX - box.x, y: event.clientY - box.y });
}, { passive: false });
