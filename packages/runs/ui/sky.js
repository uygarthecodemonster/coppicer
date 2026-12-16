// One canvas for all light on the page, and the clock that moves it. The clock
// stands still when nothing moves, so an open page costs next to nothing.
import { toClip } from "./camera.js";
import { makeLight } from "./light.js";

export const still = window.matchMedia("(prefers-reduced-motion: reduce)");

/** The same colours as in style.css, as light. */
export const TINT = {
  quiet: [0.2, 0.25, 0.27], passed: [0.4, 0.5, 0.53], text: [0.86, 0.92, 0.92],
  working: [0.36, 0.84, 0.95], asking: [1, 0.66, 0.24], stuck: [1, 0.47, 0.42], ok: [0.45, 0.76, 0.58],
};
for (const [kind, same] of [["live", "working"], ["back", "asking"], ["consulting", "asking"], ["paused", "asking"], ["failed", "stuck"]]) TINT[kind] = TINT[same];

let canvas = null;
let light;
let scene = null;
let pace = null;
let waiting = false;
let last = 0;

export const theLight = () => light ?? null;

function tick(now) {
  waiting = false;
  if (!scene) return;
  // Comets look just as good at half the speed of the screen. Flights don't.
  if (pace === "slow" && now - last < 30) return wake();
  pace = scene(now, Math.min(0.05, (now - last) / 1000));
  last = now;
  if (pace) wake();
}

/** Something changed: draw again. */
export function wake() {
  if (waiting || !scene) return;
  waiting = true;
  window.requestAnimationFrame(tick);
}

/** Hangs the canvas into the page that is shown now. */
export function mount(next) {
  const host = document.querySelector(".sky");
  scene = host ? next : null;
  if (!host) return;
  if (light === undefined) {
    canvas = document.createElement("canvas");
    try {
      light = makeLight(canvas);
    } catch (error) {
      window.console.warn("The map goes on without light.", error);
      light = null;
    }
  }
  if (light && canvas.parentNode !== host) host.append(canvas);
  document.body.classList.toggle("lit", light !== null);
  if (pace === "slow") pace = null;
  wake();
}

/** Seconds for the graphics card. They begin again every hour, because it can't count far in small steps. */
export const beat = (now) => (now / 1000) % 3600;

const lit = new Map();
const eased = (part) => 1 - (1 - Math.min(1, Math.max(0, part))) ** 3;

export const flight = (length) => Math.min(1800, 620 + length * 0.95);

/** How far the light has run along a wire since something was passed on. */
export function grown(key, on, total, now, delay = 0) {
  if (!on) {
    lit.delete(key);
    return 0;
  }
  if (!lit.has(key)) lit.set(key, still.matches ? -Infinity : now + delay);
  return eased((now - lit.get(key)) / flight(total)) * (total + 16);
}
export const relight = (key, at) => lit.set(key, still.matches ? -Infinity : at);

/** How a wire looks, by what is going on with it. */
export function wireLook({ kind, chosen, size = 0, flows = kind === "live" }, grownTo, scale = 1) {
  const on = kind !== "todo";
  const live = kind === "live" || kind === "back";
  return {
    base: TINT.quiet.map((value) => value * (on ? 0.7 : 1)), tint: TINT[live ? kind : "passed"], grown: grownTo,
    lit: !on ? 0 : live ? 0.62 : chosen ? 0.95 : 0.6, core: (chosen ? 1.5 : 1) * scale, wide: 15 * scale, dash: on ? 0 : 9 * scale,
    // The more there is to read, the closer the comets fly behind each other.
    flow: flows && !still.matches ? 1 : 0, gap: Math.max(64, 210 - 34 * Math.log10(Math.max(10, size))) * Math.max(0.55, scale),
  };
}

let maps = [];

/** The small maps of the first page: the same light, over each of them. */
export function lightHome() {
  maps = [...document.querySelectorAll(".small-map")].map((map) => ({
    map, scroller: map.closest(".teams"),
    wires: [...map.querySelectorAll("[data-wire]")].map((path) => ({ path, key: `${map.dataset.run}:${path.dataset.wire}`, kind: path.dataset.kind })),
    chips: [...map.querySelectorAll(".chip[data-kind]")].map((chip) => ({ kind: chip.dataset.kind, at: ["x", "y", "width", "height"].map((side) => Number(chip.firstElementChild.getAttribute(side))) })),
  }));
  mount(homeScene);
}

function homeScene(now) {
  const box = canvas.getBoundingClientRect();
  if (!light || box.width === 0) return null;
  let busy = false;
  const groups = maps.flatMap(({ map, wires, chips }) => {
    const matrix = map.getScreenCTM();
    const place = map.getBoundingClientRect();
    if (!matrix || place.bottom < box.top || place.top > box.bottom) return [];
    const view = toClip([matrix.a, matrix.b, 0, 0, matrix.c, matrix.d, 0, 0, 0, 0, 1, 0, matrix.e - box.x, matrix.f - box.y, 0, 1], box.width, box.height);
    const scale = 0.62 / Math.max(0.6, matrix.a);
    return [{
      view, fine: 4,
      wires: wires.map(({ path, key, kind }) => {
        const total = light.lengthOf(path, 4);
        const to = grown(key, kind !== "todo", total, now, 200 + path.getBBox().x * 1.4);
        if (kind === "live" || (kind !== "todo" && to < total)) busy = true;
        return { path, ...wireLook({ kind, size: 900 }, to, scale) };
      }),
      boxes: chips.filter(({ kind }) => kind !== "todo" && kind !== "ok").map(({ kind, at }) => {
        if (kind === "working") busy = true;
        return { at, reach: 26, tint: TINT[kind], power: kind === "working" ? 0.9 : 0.6, round: 8, spark: kind === "working" && !still.matches ? 1 : 0, over: true };
      }),
    }];
  });
  light.draw({ time: beat(now), ground: null, groups });
  return busy && !still.matches ? "slow" : null;
}
// While the list is scrolled the light has to go along with it.
document.addEventListener("scroll", () => maps.length > 0 && wake(), { capture: true, passive: true });
window.addEventListener("resize", wake);
