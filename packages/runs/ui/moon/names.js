// The names. They float in front of the picture, sharp and not in big pixels, and a thin neon line leads from each one to
// what it belongs to. The names of the teams hang in space, above the Moon, where they cover nothing.

/** How long the line of a small name may be. The first one that covers no other name is taken. */
const LINES = { thing: [20, 44, 68, 92, 116], person: [12, 34, 56], tool: [16, 40, 64], offer: [0] };
/** How much the lines of the teams may lean: the most first. */
const LEANS = [0.62, 0.52, 0.42, 0.33, 0.24, 0.15, 0.06, 0, -0.1];

/** The part of a line through these points that is between two lengths. */
function part(points, from, to) {
  const out = [];
  let gone = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const long = Math.hypot(bx - ax, by - ay);
    const [a, b] = [Math.max(0, from - gone), Math.min(long, to - gone)];
    if (b > a) {
      const on = (d) => [ax + ((bx - ax) * d) / long, ay + ((by - ay) * d) / long];
      if (out.length === 0) out.push(on(a));
      out.push(on(b));
    }
    gone += long;
  }
  return out;
}
const length = (points) => points.reduce((sum, [x, y], i) => (i ? sum + Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) : 0), 0);
/** Whether the first piece of a line touches a box, with some air around it. */
function runsThrough([[ax, ay], [bx, by]], [left, top, right, bottom]) {
  const [low, high] = [Math.max(Math.min(ay, by), top - 6), Math.min(Math.max(ay, by), bottom + 6)];
  if (low > high || ay === by) return false;
  const at = (y) => ax + ((bx - ax) * (y - ay)) / (by - ay);
  const [p, q] = [at(low), at(high)];
  return Math.max(p, q) > left - 14 && Math.min(p, q) < right + 14;
}
/** Whether the rising pieces of two lines cross. */
function cross([a, b], [c, d]) {
  const side = ([px, py], [qx, qy], [rx, ry]) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}
const meet = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/**
 * `host` gets a sheet for the lines and the names, which are real buttons: `pressed` and `pointed` are called with the
 * thing that belongs to a name.
 */
export function names(host, { pressed, pointed, calm = false }) {
  const sheet = document.createElement("canvas");
  const pen = sheet.getContext("2d");
  const list = document.createElement("div");
  sheet.className = "lines";
  list.className = "names";
  host.append(sheet, list);
  const all = new Map();
  let linked = 0;
  document.fonts?.ready.then(() => all.forEach((one) => (one.size = null)));

  /** Makes the button of a name, or brings it up to date. */
  function known({ key, kind, text, sub = "", colour, tone = "", thing, pinned }) {
    let one = all.get(key);
    if (!one) {
      const button = document.createElement("button");
      button.type = "button";
      button.append(document.createElement("b"), document.createElement("span"));
      one = { button, said: "", grown: 0, size: null, at: null };
      button.addEventListener("click", () => pressed(one.thing));
      button.addEventListener("pointerenter", () => pointed(one.thing));
      button.addEventListener("pointerleave", () => pointed(null));
      list.append(button);
      all.set(key, one);
    }
    one.thing = thing;
    const said = [kind, text, sub, colour, tone, Boolean(pinned)].join("\n");
    if (said !== one.said) {
      Object.assign(one, { said, size: null });
      one.button.className = `${kind} ${tone}${pinned ? " pinned" : ""}`;
      one.button.style.setProperty("--c", colour);
      [one.button.firstChild.textContent, one.button.lastChild.textContent] = [text, sub];
    }
    one.size ??= [one.button.offsetWidth, one.button.offsetHeight];
    return one;
  }

  /**
   * The names of the teams, left and right of the ship: the nearer to it, the higher. Their lines lean away from the ship as
   * far as there is room, and as long as no line runs through a name or, if it can be, through another line.
   */
  function hang(teams, w, h, sky) {
    const half = w / 2;
    const apart = Math.max(0, ...teams.map(({ one }) => one.size[1])) + 8 + Math.max(16, h * 0.034);
    for (const left of [true, false]) {
      const side = teams.filter(({ x }) => x < half === left).sort((a, b) => Math.abs(a.x - half) - Math.abs(b.x - half));
      const out = left ? -1 : 1;
      const placed = [];
      side.forEach((item, row) => Object.assign(item, { row }));
      for (const item of side.toReversed()) {
        const [wide, high] = item.one.size;
        const top = sky + item.row * apart;
        const y = top + high + 8;
        const [least, most] = [24, w - wide - 24];
        const tries = LEANS.map((lean) => {
          const near = item.x + out * lean * Math.max(0, item.y - y);
          const x = Math.max(least, Math.min(most, left ? near - wide : near));
          return { box: [x, top, x + wide, top + high + 10], line: [[item.x, item.y], [left ? x + wide : x, y], [left ? x : x + wide, y]] };
        });
        const free = tries.filter(({ box, line }) => placed.every((other) => !meet(box, other.box) && !runsThrough(line, other.box) && !runsThrough(other.line, box)));
        Object.assign(item, free.find(({ line }) => placed.every((other) => !cross(line, other.line))) ?? free[0] ?? tries.at(-1));
        placed.push(item);
      }
    }
  }

  /** A line that glows. The glow adds light, and the line itself covers what is behind it, so that it shows on the grey ground too. */
  function neon(points, colour, { strength = 1, thick = 1.8, dash = null, from = 0 } = {}) {
    if (points.length < 2) return;
    pen.strokeStyle = colour;
    if (dash) pen.setLineDash(dash);
    pen.lineDashOffset = -from;
    for (const [wide, alpha, how] of [[6.5, 0.06, "lighter"], [3.6, 0.12, "lighter"], [1.9, 0.3, "source-over"], [1, 1, "source-over"]]) {
      pen.globalCompositeOperation = how;
      pen.lineWidth = wide * thick;
      pen.globalAlpha = Math.min(1, alpha * strength);
      pen.beginPath();
      points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
      pen.stroke();
    }
    pen.globalCompositeOperation = "source-over";
    if (dash) pen.setLineDash([]);
  }

  /** Work on its way to somebody: a faint line with small square lights that run along it. */
  function stream({ points, colour }, t, dot) {
    const long = length(points);
    if (long < dot * 6) return;
    neon(points, colour, { strength: 0.4, thick: 1.5 });
    if (calm) return;
    const many = Math.max(2, Math.min(6, Math.round(long / 70)));
    for (let i = 0; i < many; i += 1) {
      const [[x, y] = []] = part(points, ((t * 0.42 + i / many) % 1) * long, long);
      if (x === undefined) continue;
      for (const [size, alpha, fill] of [[4, 0.16, colour], [2.4, 0.5, colour], [1.2, 1, "#ffffff"]]) {
        pen.globalAlpha = alpha;
        pen.fillStyle = fill;
        pen.fillRect(x - (size * dot) / 2, y - (size * dot) / 2, size * dot, size * dot);
      }
    }
  }

  /**
   * `items` are { key, kind, text, sub, colour, tone, thing, x, y, ring, rank, live, lit, pinned }, in pixels of the page. `ring` goes
   * around a camp and begins where its line touches it, and `sky`
   * is how far from the top the names of the teams begin. `awake` says that a team is at work. `link` is one more line:
   * { points, colour }, and `flows` are more of them, for work on its way. `dot` is how big its lights are. Every name that
   * isn't in the list goes away.
   */
  function draw(items, { w, h, t, step, sky = 26, link = null, flows = [], dot = 3 }) {
    const dense = window.devicePixelRatio || 1;
    if (sheet.width !== Math.round(w * dense) || sheet.height !== Math.round(h * dense)) {
      Object.assign(sheet, { width: Math.round(w * dense), height: Math.round(h * dense) });
      // In another window the letters have another size.
      for (const one of all.values()) one.size = null;
    }
    pen.setTransform(dense, 0, 0, dense, 0, 0);
    pen.clearRect(0, 0, w, h);
    pen.lineJoin = "round";
    pen.lineCap = "round";

    for (const item of items) item.one = known(item);
    const [teams, small] = [items.filter(({ kind, pinned }) => kind === "team" && !pinned), items.filter(({ kind, pinned }) => kind !== "team" && !pinned).sort((a, b) => (a.rank ?? 5) - (b.rank ?? 5))];
    hang(teams, w, h, sky);
    const pinned = items.filter((item) => item.pinned);
    for (const item of pinned) item.box = [...item.pinned, item.pinned[0] + item.one.size[0], item.pinned[1] + item.one.size[1]];
    const taken = [...teams, ...pinned].map(({ box }) => box);
    for (const item of small) {
      const [wide, high] = item.one.size;
      const lean = item.x < w / 2 ? -0.5 : 0.5;
      const tries = LINES[item.kind].map((long) => {
        const end = item.x + long * lean;
        const x = Math.max(6, Math.min(w - wide - 6, end - wide / 2));
        return { long, box: [x, item.y - long - high, x + wide, item.y - long], line: [[item.x, item.y], [end, item.y - long]] };
      });
      const free = tries.find(({ box }) => item.lit || !taken.some((other) => meet(box, other))) ?? (item.must ? tries.find(({ box }) => !teams.some((team) => meet(box, team.box))) : null);
      item.box = free?.box ?? null;
      if (free) taken.push(free.box);
      if (free?.long) item.line = free.line;
    }

    linked = link ? Math.min(1, linked + step * 2.2) : 0;
    if (link) neon(part(link.points, 0, length(link.points) * (calm ? 1 : linked)), link.colour, { strength: 0.85, thick: 2.4 });

    // The rings lie under everything else. Around a team at work the light flows, and then it runs up to its name. The ring
    // of a team that rests is faint and breathes slowly.
    for (const { ring, colour, lit, one, pinned: here, awake } of items) {
      if (!ring) continue;
      const line = part(ring, 0, length(ring) * (calm || here ? 1 : Math.min(1, one.grown * 1.6)));
      const rests = 0.3 + (calm ? 0 : Math.sin(t * 0.9 + one.size[0]) * 0.07);
      neon(line, colour, { strength: lit ? 0.95 : awake ? 0.45 : rests, thick: awake ? 3 : 2.2 });
      if (awake) neon(line, colour, { strength: 1, thick: 3.4, dash: [dot * 9, dot * 13], from: calm ? 0 : t * dot * 22 });
    }
    for (const flow of flows) stream(flow, t, dot);

    const shown = new Set();
    for (const { key, kind, one, box, line, ring = [], colour, live, lit, awake } of items) {
      if (!box) continue;
      shown.add(key);
      one.grown = calm ? 1 : Math.min(1, one.grown + step * (kind === "team" ? 1.6 : 4));
      const follows = kind === "person" || calm || !one.at;
      const to = [box[0], box[1]];
      one.at = follows ? to : one.at.map((old, i) => old + (to[i] - old) * Math.min(1, step * 12));
      const { style } = one.button;
      style.transform = `translate(${one.at[0].toFixed(1)}px, ${one.at[1].toFixed(1)}px)`;
      style.opacity = Math.max(0, one.grown * 2 - 1);
      style.visibility = "visible";
      one.button.classList.toggle("lit", Boolean(lit));
      if (!line) continue;
      // The line follows its name while that one still glides to its place.
      const [dx, dy] = [one.at[0] - to[0], one.at[1] - to[1]];
      const path = line.map(([px, py], i) => (i === 0 ? [px, py] : [px + dx, py + dy]));
      const long = length(path);
      neon(part(path, 0, long * one.grown), colour, kind === "team" ? { strength: lit ? 1 : awake ? 0.85 : 0.5, thick: awake ? 3 : 2.4 } : { strength: lit ? 1 : 0.75 });
      if (live && !calm && one.grown === 1) {
        const round = length(ring);
        const at = (t * 230) % (round + long + 200);
        neon(part(ring, at - 70, at), "#ffffff", { strength: 0.75, thick: 2.2 });
        neon(part(path, at - round - 70, at - round), "#ffffff", { strength: 0.75, thick: 2.2 });
      }
    }
    pen.globalAlpha = 1;
    for (const [key, one] of all) {
      if (shown.has(key)) continue;
      Object.assign(one, { grown: 0, at: null });
      one.button.style.visibility = "hidden";
    }
  }

  return {
    draw,
    forget(keep) {
      for (const [key, one] of all) {
        if (keep(key)) continue;
        one.button.remove();
        all.delete(key);
      }
    },
    end() {
      sheet.remove();
      list.remove();
    },
  };
}
