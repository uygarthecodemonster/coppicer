// The map moves: zoom, drag, and the parcels that travel along the wires.

const FAR = 0.69;
/** Room for the buttons above the map and the legend under it. */
const ABOVE = 46;
const BELOW = 24;
const camera = { zoom: 1, x: 0, y: 0, free: false, world: null };
const still = window.matchMedia("(prefers-reduced-motion: reduce)");

const stageOf = () => document.querySelector(".stage");

function show(stage) {
  const { zoom, x, y } = camera;
  const world = stage.querySelector(".world");
  world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  // Far away only the name and the state are big enough to read.
  stage.classList.toggle("far", zoom < FAR);
  stage.style.backgroundSize = `${32 * zoom}px ${32 * zoom}px`;
  stage.style.backgroundPosition = `${x}px ${y}px`;
  stage.querySelector(".scale").textContent = `${Math.round(zoom * 100)}%`;
}

export function fit() {
  const stage = stageOf();
  if (!stage) return;
  const [width, height] = [Number(stage.dataset.width), Number(stage.dataset.height)];
  camera.free = false;
  camera.zoom = Math.min(1.15, stage.clientWidth / width, (stage.clientHeight - ABOVE - BELOW) / height);
  camera.x = (stage.clientWidth - width * camera.zoom) / 2;
  camera.y = ABOVE + (stage.clientHeight - ABOVE - BELOW - height * camera.zoom) / 2;
  show(stage);
}

export function zoomBy(factor, point) {
  const stage = stageOf();
  if (!stage) return;
  const at = point ?? { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
  const zoom = Math.min(2, Math.max(0.15, camera.zoom * factor));
  camera.x = at.x - ((at.x - camera.x) * zoom) / camera.zoom;
  camera.y = at.y - ((at.y - camera.y) * zoom) / camera.zoom;
  Object.assign(camera, { zoom, free: true });
  show(stage);
}

/** Puts everything in its place after the page was made again. */
export function arrange() {
  const stage = stageOf();
  if (!stage) return;
  for (const item of stage.querySelectorAll("[data-x]")) {
    item.style.transform = `translate(${item.dataset.x}px, ${item.dataset.y}px)`;
    if (item.dataset.w) Object.assign(item.style, { width: `${item.dataset.w}px`, height: `${item.dataset.h}px` });
  }
  const world = stage.querySelector(".world").dataset.key;
  if (!camera.free || camera.world !== world) fit();
  else show(stage);
  camera.world = world;
}

export const stageSize = () => {
  const stage = stageOf();
  if (stage) return { width: stage.clientWidth, height: stage.clientHeight - ABOVE - BELOW };
  const narrow = window.innerWidth < 900;
  return { width: window.innerWidth - (narrow ? 0 : 400), height: narrow ? window.innerHeight * 0.6 : window.innerHeight - 330 };
};

function travel(path, kind) {
  const length = path.getTotalLength();
  const parcel = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  parcel.setAttribute("class", `parcel-dot ${kind}`);
  for (const [name, value] of [["width", 12], ["height", 12], ["x", -6], ["y", -6]]) parcel.setAttribute(name, value);
  path.parentNode.append(parcel);
  const began = performance.now();
  const lasts = Math.min(1600, 500 + length * 0.8);
  const move = (now) => {
    const part = Math.min(1, (now - began) / lasts);
    const { x, y } = path.getPointAtLength(length * (1 - (1 - part) ** 2));
    parcel.setAttribute("transform", `translate(${x} ${y})`);
    if (part < 1 && path.isConnected) window.requestAnimationFrame(move);
    else parcel.remove();
  };
  window.requestAnimationFrame(move);
}

let last = null;
/** Sends a parcel along a wire when something was really passed on since the last look. */
export function traffic(run) {
  const before = last?.id === run?.id ? last : null;
  last = run && { id: run.id, tries: new Map(run.steps.map((step) => [step.id, step.attempt])), backs: run.backs.length, seen: run.lastSignAt };
  const stage = stageOf();
  if (!before || !stage || still.matches || run.lastSignAt < before.seen) return;
  const wire = (name) => stage.querySelector(`[data-wire="${CSS.escape(name)}"]`);
  for (const step of run.steps) {
    if (step.attempt <= before.tries.get(step.id)) continue;
    for (const need of step.needs) if (wire(`${need}>${step.id}`)) travel(wire(`${need}>${step.id}`), "");
  }
  for (const back of run.backs.slice(before.backs)) if (wire(`${back.from}>${back.to}`)) travel(wire(`${back.from}>${back.to}`), "back");
}

const fingers = new Map();
let moved = 0;

document.addEventListener("pointerdown", (event) => {
  const stage = event.target.closest(".stage");
  if (!stage || event.target.closest("button") || event.button !== 0) return;
  if (fingers.size === 0) moved = 0;
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
});
document.addEventListener("pointermove", (event) => {
  const finger = fingers.get(event.pointerId);
  const stage = stageOf();
  if (!finger || !stage) return;
  const [dx, dy] = [event.clientX - finger.x, event.clientY - finger.y];
  const other = [...fingers.entries()].find(([id]) => id !== event.pointerId)?.[1];
  if (other) {
    const box = stage.getBoundingClientRect();
    const far = (point) => Math.hypot(point.x - other.x, point.y - other.y) || 1;
    zoomBy(far({ x: event.clientX, y: event.clientY }) / far(finger), { x: (event.clientX + other.x) / 2 - box.x, y: (event.clientY + other.y) / 2 - box.y });
  } else {
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 5) {
      Object.assign(camera, { x: camera.x + dx, y: camera.y + dy, free: true });
      show(stage);
    }
  }
  Object.assign(finger, { x: event.clientX, y: event.clientY });
});
for (const name of ["pointerup", "pointercancel"]) document.addEventListener(name, (event) => fingers.delete(event.pointerId));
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
