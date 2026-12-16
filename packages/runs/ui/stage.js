// The map of one run, seen straight from above. It always shows everybody and
// never moves by itself. Whoever wants to look closer can drag and zoom it.

const FAR = 0.74;
/** A small team may stand a little closer, but text must not get huge. */
const NEAREST = 1.15;
/** Room for the buttons above the map and the legend under it. */
const ABOVE = 58;
const BELOW = 30;

export const still = window.matchMedia("(prefers-reduced-motion: reduce)");

const view = { x: 0, y: 0, zoom: 1 };
/** Whether the operator moved the map. Then it stays where it was put. */
let moved = false;
let world = null;
let lens = null;

const stageOf = () => document.querySelector(".stage");

/** The part of the stage that no panel covers. */
function roomOf(stage) {
  const [box, free] = [stage, document.querySelector(".free")].map((item) => item.getBoundingClientRect());
  return { x: free.x - box.x, y: free.y - box.y + ABOVE, width: Math.max(80, free.width), height: Math.max(80, free.height - ABOVE - BELOW) };
}

export function stageSize() {
  const stage = stageOf();
  if (stage) return roomOf(stage);
  const narrow = window.innerWidth < 900;
  return { width: window.innerWidth - (narrow ? 20 : 440), height: narrow ? window.innerHeight * 0.5 : window.innerHeight - 440 };
}

function show(stage, calm) {
  const map = stage.querySelector(".world");
  map.classList.toggle("calm", calm);
  map.style.transform = `translate(${view.x.toFixed(1)}px, ${view.y.toFixed(1)}px) scale(${view.zoom.toFixed(4)})`;
  stage.classList.toggle("far", view.zoom < FAR);
  document.querySelector(".scale").textContent = `${Math.round(view.zoom * 100)}%`;
}

/** All of the map in the middle of the free room. */
function aim(stage) {
  const room = roomOf(stage);
  const [width, height] = [Number(stage.dataset.width), Number(stage.dataset.height)];
  view.zoom = Math.min(NEAREST, room.width / width, room.height / height);
  view.x = room.x + (room.width - width * view.zoom) / 2;
  view.y = room.y + (room.height - height * view.zoom) / 2;
}

export function fit() {
  const stage = stageOf();
  if (!stage) return;
  moved = false;
  aim(stage);
  show(stage, true);
}

export function zoomBy(factor, point) {
  const stage = stageOf();
  if (!stage) return;
  const room = roomOf(stage);
  const at = point ?? { x: room.x + room.width / 2, y: room.y + room.height / 2 };
  const zoom = Math.min(2.5, Math.max(0.15, view.zoom * factor));
  for (const side of ["x", "y"]) view[side] = at[side] - ((at[side] - view[side]) * zoom) / view.zoom;
  view.zoom = zoom;
  moved = true;
  show(stage, !point);
}

/** Puts everybody in their place after the page was made again. */
export function arrange() {
  const stage = stageOf();
  if (!stage) {
    world = null;
    return;
  }
  const arrived = stage.dataset.run !== world;
  if (arrived || stage.dataset.lens !== lens) moved = false;
  [world, lens] = [stage.dataset.run, stage.dataset.lens];
  for (const item of stage.querySelectorAll("[data-x]")) {
    item.style.transform = `translate(${item.dataset.x}px, ${item.dataset.y}px)`;
    item.style.width = `${item.dataset.w}px`;
  }
  if (!moved) aim(stage);
  show(stage, !arrived);
}

/** What was passed on, as a label that goes along its wire. */
function send({ wire, text, kind, against = false }) {
  const stage = stageOf();
  const path = stage.querySelector(`[data-wire="${CSS.escape(wire)}"]`);
  if (!path) return;
  const item = document.createElement("span");
  item.className = `sent ${kind}`;
  item.textContent = text;
  item.style.offsetPath = `path("${path.getAttribute("d")}")`;
  stage.querySelector(".parcels").append(item);
  const ends = against ? ["100%", "0%"] : ["0%", "100%"];
  const trip = item.animate(
    [{ offsetDistance: ends[0], opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.86 }, { offsetDistance: ends[1], opacity: 0 }],
    { duration: Math.min(2600, 1100 + path.getTotalLength() * 1.6), easing: "cubic-bezier(0.35, 0, 0.25, 1)" },
  );
  trip.finished.catch(() => undefined).then(() => item.remove());
}

let last = null;
/** Shows what happened since the last look: results on their way, and work that goes back. */
export function traffic(run) {
  const before = last?.id === run?.id ? last : null;
  const stage = stageOf();
  const team = stage?.dataset.lens === "team";
  const steps = team ? run?.steps : (run?.flow ?? run?.steps);
  last = run && { id: run.id, steps: new Map((run.flow ?? run.steps).map((step) => [step.id, step.output?.at])), backs: run.backs.length, seen: run.lastSignAt };
  if (!before || !stage || still.matches || document.hidden || run.lastSignAt < before.seen) return;
  for (const step of steps) {
    const line = team && stage.querySelector(`[data-to="${CSS.escape(step.id)}"]`)?.dataset.wire;
    if (line && !before.steps.has(step.id) && step.state === "working") send({ wire: line, text: step.title, kind: "live" });
    if (!step.output || step.output.at === before.steps.get(step.id)) continue;
    if (line) send({ wire: line, text: step.output.title, kind: "live", against: true });
    else for (const to of steps.filter(({ needs }) => needs.includes(step.id))) send({ wire: `${step.id}>${to.id}`, text: step.output.title, kind: "live" });
  }
  for (const back of run.backs.slice(before.backs)) send({ wire: `${back.from}>${back.to}`, text: back.note, kind: "back" });
}

const fingers = new Map();
let dragged = 0;

document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest(".stage") || event.button !== 0) return;
  if (fingers.size === 0) dragged = 0;
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
});
document.addEventListener("pointermove", (event) => {
  const [stage, finger] = [stageOf(), fingers.get(event.pointerId)];
  if (!stage || !finger) return;
  const at = { x: event.clientX, y: event.clientY };
  const other = [...fingers.entries()].find(([id]) => id !== event.pointerId)?.[1];
  dragged += Math.abs(at.x - finger.x) + Math.abs(at.y - finger.y);
  if (other) {
    const box = stage.getBoundingClientRect();
    const far = (point) => Math.hypot(point.x - other.x, point.y - other.y) || 1;
    zoomBy(far(at) / far(finger), { x: (at.x + other.x) / 2 - box.x, y: (at.y + other.y) / 2 - box.y });
  } else if (dragged > 5) {
    for (const side of ["x", "y"]) view[side] += at[side] - finger[side];
    moved = true;
    show(stage, false);
  }
  Object.assign(finger, at);
});
for (const name of ["pointerup", "pointercancel"]) document.addEventListener(name, (event) => fingers.delete(event.pointerId));
// A drag that ends on an agent isn't a click on it.
document.addEventListener("click", (event) => {
  if (dragged > 5 && event.target.closest(".stage")) {
    event.preventDefault();
    event.stopPropagation();
  }
  dragged = 0;
}, true);
document.addEventListener("wheel", (event) => {
  const stage = event.target.closest(".stage");
  if (!stage) return;
  event.preventDefault();
  const box = stage.getBoundingClientRect();
  zoomBy(Math.exp(-event.deltaY * 0.0015), { x: event.clientX - box.x, y: event.clientY - box.y });
}, { passive: false });
