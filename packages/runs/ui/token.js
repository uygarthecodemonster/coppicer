// An agent, seen from above: a round token. The picture in the middle says what
// it does right now, and the ring around it gets one piece for everything it did.
import { html } from "./html.js";
import { glyph } from "./icons.js";

/** The kinds of things that agents do. Those of one `look` share a colour. */
export const ACTS = {
  r: { look: "look", sign: "book-open", says: "reads" },
  s: { look: "look", sign: "search", says: "searches" },
  b: { look: "look", sign: "globe", says: "is on the web" },
  w: { look: "make", sign: "pencil", says: "writes" },
  x: { look: "run", sign: "terminal", says: "runs something" },
  a: { look: "think", sign: "users", says: "leads others" },
  t: { look: "think", sign: "lightbulb", says: "thinks" },
};
export const LOOKS = [["look", "looks things up"], ["make", "writes"], ["run", "runs something"], ["think", "thinks or leads"]];

export const actOf = (letter) => ACTS[letter] ?? ACTS.t;

/** A ring that isn't full yet has room for this many pieces. */
const ROOM = 24;
const TURN = Math.PI * 2;
const round = (value) => Math.round(value * 100) / 100;
const spot = (part, radius) => `${round(50 + radius * Math.sin(part * TURN))} ${round(50 - radius * Math.cos(part * TURN))}`;

const pieceOf = (index, slots, radius) => `M${spot((index + 0.14) / slots, radius)}A${radius} ${radius} 0 0 1 ${spot((index + 0.86) / slots, radius)}`;

/** The pieces of the ring, as one path for each colour. They go round like the hand of a clock, and a space leaves its place free. */
export function ringOf(acts, radius = 45) {
  const slots = Math.max(ROOM, acts.length);
  const paths = {};
  [...acts].forEach((letter, index) => {
    if (letter === " ") return;
    const { look } = actOf(letter);
    paths[look] = `${paths[look] ?? ""}${pieceOf(index, slots, radius)}`;
  });
  return paths;
}

const SIGNS = { todo: "hourglass", ok: "check", failed: "rotate-ccw", consulting: "users", stuck: "octagon-x", skipped: "x", asking: "hand", paused: "pause" };

/** Its own agents go round it as dots. */
function moons(helpers) {
  const size = Math.min(7, 190 / Math.max(1, helpers.length));
  return helpers.slice(0, 60).map(({ state, act }, index, all) => {
    const [x, y] = spot(index / all.length, 69).split(" ");
    return html`<circle class="moon ${state} ${state === "working" && actOf(act).look}" cx="${x}" cy="${y}" r="${round(size)}"></circle>`;
  });
}

/** `kind` is the state as the operator sees it. A program has a square heart and an AI a round one. */
export function token({ acts = "", by, helpers = [], opens }, kind) {
  // The newest piece of somebody at work is what it does now, so it blinks.
  const now = kind === "working" && acts.length > 0;
  const rings = ringOf(now ? `${acts.slice(0, -1)} ` : acts);
  const act = actOf(acts.at(-1) ?? (by === "code" ? "x" : "t"));
  const withMoons = Array.isArray(helpers) && helpers.length > 0 && !["ok", "skipped", "todo"].includes(kind);
  return html`<svg class="token ${kind} ${act.look} ${withMoons && "with-moons"}" viewBox="${withMoons ? "-28 -28 156 156" : "0 0 100 100"}" aria-hidden="true">
    <circle class="track" cx="50" cy="50" r="45"></circle>${Object.entries(rings).map(([look, path]) => html`<path class="piece ${look}" d="${path}"></path>`)}${now && html`<path class="piece now ${act.look}" d="${pieceOf(acts.length - 1, Math.max(ROOM, acts.length), 45)}"></path>`}
    ${by === "code" ? html`<rect class="heart" x="18" y="18" width="64" height="64" rx="17"></rect>` : html`<circle class="heart" cx="50" cy="50" r="35"></circle>`}
    ${glyph(opens ? "arrow-right" : kind === "working" ? act.sign : SIGNS[kind], 50, 50, 36)}${withMoons && moons(helpers)}</svg>`;
}
