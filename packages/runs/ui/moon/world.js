// The Moon with the ship, the camps around it and everybody who lives there. It gets plain data (which teams there are, and
// how their work goes) and shows it. It knows nothing about runs, addresses or buttons.
import { THREE, wrapped } from "./kit.js";
import { camp, plan, polar, roomFor, seat, within } from "./camps.js";
import { days } from "./days.js";
import { ground, heightOf, rocks, sky } from "./land.js";
import { Crew, settler } from "./people.js";
import { pixels } from "./pixels.js";
import { PLACES } from "./places.js";
import { papers } from "./papers.js";
import { rack } from "./rack.js";
import { FEET, GATE, TOP, UNDER, WIDTH, shuttle } from "./ship.js";

/** How wide the camera sees, how many lines the picture has, and where the rover drives. */
const VIEW = 30;
const LINES = 292;
const STREET = 58;
/** More people than this are never drawn. */
const MOST = 190;
const HOME = { turn: 0, down: 17, far: 121, up: 13.8, aside: 0 };
const EYE = Object.keys(HOME);
/** Pictures per second. More would cost more, and pixel art doesn't look better with it. */
const RATE = 31;

const ease = (t) => 1 - (1 - t) ** 3;
const limit = (value, least, most) => Math.max(least, Math.min(most, value));
const soft = (value, from, to) => {
  const t = limit((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
const seedOf = (text) => [...text].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) >>> 0, 7) % 9973;
/** Which tools of a camp stand where: how far aside (in parts of its size), how they are turned, and how much further out. */
const TOOLS = { console: [-0.6, 0.12], telescope: [0.02, 0.6], workshop: [0.6, -0.2], shelf: [0.34, -0.12, 3] };
/** How much bigger the tools of a camp are than they were made. */
const BIG = 1.2;
/** The three buttons of a console. */
const CAPS = ["start", "pause", "stop"];

/**
 * `host` is the element that gets the picture. `teams` are { id, colour, tools, room, steps: [{ id, desk, code, state, needs }] }
 * and `things` are { id, what, at: [how far around the ship, how far from it], size }. `pressed` and `pointed` are called with
 * { team, step }, { team, tool }, { thing }, { offer } or null, and `drawing` before every picture, with the seconds since the last.
 */
export function world(host, { teams, things: wanted, eye: start, calm = false, pressed = () => {}, pointed = () => {}, drawing = () => {} }) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  host.prepend(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(VIEW, 2, 2, 900);
  const art = pixels(renderer);
  const heaven = sky();
  const sun = new THREE.DirectionalLight("#fff4e0", 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.06;
  scene.add(heaven.group, sun, sun.target, new THREE.HemisphereLight("#9db8ea", "#7d7f90", 1.45));

  // ---- the land: level where somebody lives, wild everywhere else

  const plans = plan(teams);
  const things = wanted.map((one) => {
    const [x, z] = polar(...one.at);
    return { ...one, size: one.size ?? 1, x, z };
  });
  const camped = (x, z, more) => Math.max(0, ...plans.map((one) => 1 - soft(Math.hypot(x - one.x, z - one.z) - one.r, more * 0.3, more)));
  const level = (x, z) => {
    const far = Math.hypot(x, z);
    const near = things.map((one) => 1 - soft(Math.hypot(x - one.x, z - one.z), 2.4 * one.size, 4 * one.size));
    return Math.max(1 - soft(far, 17, 25), camped(x, z, 7), 0.6 * (1 - soft(Math.abs(far - STREET), 2, 6)), ...near);
  };
  /** Where many feet go, the dust is trodden: in the camps and on the ways to the ship. */
  const trodden = (x, z) => {
    const ways = plans.map((one) => {
      const [dx, dz] = [one.x - GATE[0], one.z - GATE[2]];
      const part = limit(((x - GATE[0]) * dx + (z - GATE[2]) * dz) / (dx * dx + dz * dz), 0, 1);
      const sway = Math.sin(part * 5 + one.nth) * 1.2 * Math.sin(part * Math.PI);
      return 1 - soft(Math.hypot(x - GATE[0] - dx * part + sway, z - GATE[2] - dz * part), 0.5, 2);
    });
    return Math.max(0.55 * camped(x, z, 3.5), 0.5 * Math.max(0, ...ways));
  };
  const land = (x, z) => heightOf(x, z, level);
  scene.add(ground(level, trodden), rocks(level));
  shuttle(scene);

  // ---- who and what there is

  /** What can be pressed besides people: { x, y, z, r, thing }. */
  const spots = [];
  const people = [];
  const parts = new Map();
  const sights = [];
  /** What nobody walks through, as [x, z, radius]. */
  const solid = [];
  /** Where nobody stays, because films are put in and taken out there: in front of every shelf and its tube. */
  const kept = [];

  for (const one of things) {
    const { build, size: [r, high] } = PLACES[one.what];
    one.thing = build();
    one.thing.group.position.set(one.x, 0, one.z);
    one.thing.group.scale.setScalar(one.size);
    one.thing.group.rotation.y = one.at[0] + (one.turn ?? 0);
    scene.add(one.thing.group);
    spots.push({ x: one.x, y: ((high || 1.6) * one.size) / 2, z: one.z, r: (r || 1.8) * one.size, thing: { thing: one.id } });
    sights.push([one.x, one.z, (r || 2.2) * one.size]);
  }

  function put(one, what, tools, places) {
    const [u, by, out = 0] = TOOLS[what];
    // The shelf stays the same one when the camp is built again, with everything that stands on it.
    // Its films have the colour of the colony that makes them.
    const maker = plans.find(({ team }) => team.stores === one.team.id && team.id !== one.team.id) ?? one;
    const thing = what === "shelf" ? (one.store ??= (one.team.keeps === "papers" ? papers : rack)(maker.team.colour)) : PLACES[what].build();
    const [x, z] = one.at(u * one.r, one.r * (1.12 - u * u * 0.35) + 0.9 + out);
    const a = one.turn + by;
    thing.group.position.set(x, 0, z);
    thing.group.rotation.y = a;
    thing.group.scale.setScalar(BIG);
    tools.push({ what, x, z, a, thing });
    const team = one.team.id;
    if (what !== "console") places.push({ x, y: what === "shelf" ? 1.5 : 0.9, z, r: what === "shelf" ? 2.2 : 1.5, thing: { team, tool: what } });
    else CAPS.forEach((tool, i) => places.push({ x: x + Math.cos(a) * (i - 1) * 1.1, y: 0.8, z: z - Math.sin(a) * (i - 1) * 1.1, r: 0.7, thing: { team, tool } }));
    return thing.group;
  }

  /** Builds a camp, or builds it again after somebody came or left. Whoever stays goes on with what they do. */
  function raise(one, { walks = false } = {}) {
    const { team } = one;
    const old = parts.get(team.id);
    if (old) {
      scene.remove(old.group);
      old.group.traverse(({ geometry }) => geometry?.dispose());
    }
    seat(one);
    const made = camp(one, scene);
    // In front of the first dome, where crates are picked up.
    const [{ x: hx, z: hz, tall }] = made.domes;
    const off = (tall + 1.3) / Math.hypot(one.x - hx, one.z - hz);
    one.door = [hx + (one.x - hx) * off, hz + (one.z - hz) * off];
    const tools = [];
    const places = one.places.map(({ step, x, z, turn }) => ({ x: x + 0.4 * Math.cos(turn), y: 0.7, z: z - 0.4 * Math.sin(turn), r: 1.1, desk: true, thing: { team: team.id, step: step.id } }));
    made.group.add(...team.tools.map((what) => put(one, what, tools, places)));
    // Where somebody stands who puts something on the shelf, and which way they look.
    const shelf = tools.find(({ what }) => what === "shelf");
    /** From the shelf's own measure to the map, with the way to look at it. */
    one.beside = shelf && (([u, v]) => [shelf.x + (u * Math.cos(shelf.a) + v * Math.sin(shelf.a)) * BIG, shelf.z + (v * Math.cos(shelf.a) - u * Math.sin(shelf.a)) * BIG, shelf.a + Math.PI]);
    one.rack = shelf && one.beside([0, 1.7]);
    for (const dome of made.domes) places.push({ x: dome.x, y: dome.tall * 0.5, z: dome.z, r: dome.tall * 1.15, thing: { team: team.id, hub: true } });
    parts.set(team.id, { ...made, plan: one, tools, spots: places, near: true });
    solid.splice(0, solid.length, [0, 0, WIDTH], ...FEET, ...UNDER, ...sights, ...[...parts.values()].flatMap((part) => [...part.solid, ...part.tools.map(({ x, z }) => [x, z, 1.2]), ...(part.plan.store?.solid ?? []).map(([u, v, r]) => [...part.plan.beside([u, v]).slice(0, 2), r * BIG])]));

    kept.splice(0, kept.length, ...[...parts.values()].filter((part) => part.plan.store).flatMap(({ plan }) => [[...plan.beside([0, 1.6]).slice(0, 2), 2.3], [...plan.beside(plan.store.tube).slice(0, 2), 1.3]]));

    const was = new Map(people.filter((person) => person.team.id === team.id).map((person) => [person.step.id, person]));
    for (const place of one.places) {
      const known = was.get(place.step.id);
      was.delete(place.step.id);
      if (known) Object.assign(known, { place, camp: one, team, step: place.step });
      else {
        const seed = seedOf(`${team.id}/${place.step.id}`);
        const person = { step: place.step, team, seed, camp: one, place, who: settler({ code: place.step.code, colour: team.colour, seed }) };
        people.push(person);
        living?.join(person, t, walks);
      }
    }
    for (const gone of was.values()) people.splice(people.indexOf(gone), 1);
    made.group.traverse((part) => (part.frustumCulled = false));
  }

  let t = 0;
  let living = null;
  for (const one of plans) raise(one);
  const crew = new Crew(scene, MOST);
  const eye = { ...HOME, ...start };
  const goal = { ...eye };
  living = days(scene, people, { solid, sights, kept, land, front: () => eye.turn });
  const car = PLACES.rover.build();
  car.group.scale.setScalar(1.4);
  scene.add(car.group);
  scene.traverse((part) => (part.frustumCulled = false));

  // ---- how it goes

  const before = new Map();
  let fresh = true;

  /** Whether these teams still fit in the camps. If not, the Moon has to be made again. */
  const fits = (list) => list.length === plans.length && list.every((team, i) => team.id === plans[i].team.id && team.colour === plans[i].team.colour && roomFor(team) <= plans[i].r + 0.01 && roomFor(team) > plans[i].r - 3.5);

  /** The newest state of everybody. Whoever just got ready brings a crate to the next one. */
  function settle(list) {
    for (const team of list) {
      const { plan: one } = parts.get(team.id);
      const same = team.steps.length === one.team.steps.length && team.steps.every(({ id, desk }, i) => id === one.team.steps[i].id && desk === one.team.steps[i].desk);
      one.team = team;
      if (!same) raise(one, { walks: true });
      const steps = new Map(team.steps.map((step) => [step.id, step]));
      for (const person of people) if (person.team.id === team.id) Object.assign(person, { team, step: steps.get(person.step.id) });
    }
    for (const one of people) {
      const { step, team } = one;
      const last = before.get(one.who);
      if (last && last !== "done" && step.state === "done") {
        const other = people.find((person) => person.team === team && person.step.needs.includes(step.id) && person.step.state === "live");
        one.doneAt = t;
        if (other) living.bring(one, other);
      }
      before.set(one.who, step.state);
    }
    if (calm) living.jump(t);
    else living.wake(t);
    for (const part of parts.values()) {
      const { steps, awake } = part.plan.team;
      part.work(steps.filter(({ state }) => state === "live").map(({ id }) => id), awake);
    }
    fresh = true;
  }

  // ---- somebody you visit: what you can do with them stands around them

  /** Whoever of these has their hands free and was ready last. */
  const freeOf = (list) => list.filter(living.able).toSorted((a, b) => (b.doneAt ?? -1) - (a.doneAt ?? -1) || a.seed - b.seed)[0];

  /**
   * What stands on the shelf of a colony now: `films` are { id, state } with the states of a shelf. The first time they are
   * simply there. After that a new one is carried to the shelf by whoever made it, and one that went out is taken from the
   * shelf to the tube and leaves for the Earth.
   */
  function shelve(id, films) {
    const part = parts.get(id);
    const store = part?.plan.store;
    if (!store) return;
    if (store.papers) return file(part, films);
    const { plan: camp } = part;
    const waits = films.filter(({ state }) => state !== "out");
    const known = camp.films;
    camp.films = new Map(films.map((film) => [film.id, film.state]));
    fresh = true;
    if (!known || calm) {
      store.fill(waits);
      return;
    }
    const own = people.filter((one) => one.team.id === id);
    for (const film of waits) {
      if (store.has(film.id)) store.change(film.id, film.state);
      else {
        const at = store.expect(film, t);
        // Whoever made it brings it over from their own colony. If nobody did, somebody here gets it from the dome.
        const makers = people.filter((one) => one.team.id !== id && one.team.stores === id);
        const one = at === null ? null : (freeOf(makers) ?? freeOf(own));
        const made = one && one.doneAt != null && t - one.doneAt < 900 && one.team.id !== id;
        if (one) living.haul(one, { from: made ? "desk" : [...one.camp.door, undefined], to: camp.beside(store.spot(at)), colour: store.colour, drop: () => store.land(film.id, t) });
        else store.land(film.id, t);
      }
    }
    for (const film of films) {
      // Only one goes for it, however often the shelf is read meanwhile.
      if (film.state !== "out" || !store.has(film.id) || camp.leaving?.has(film.id)) continue;
      (camp.leaving ??= new Set()).add(film.id);
      const one = freeOf(own);
      const at = store.where(film.id);
      if (one) living.haul(one, { from: camp.beside(store.spot(at)), to: camp.beside(store.tube), colour: store.colour, after: "look", grab: () => store.lift(film.id), drop: () => store.launch(t) });
      else {
        store.lift(film.id);
        store.launch(t);
      }
    }
    for (const gone of store.ids()) if (!camp.films.has(gone)) store.lift(gone);
  }

  /**
   * The papers on the desk of a colony, with the states of a shelf. A new one is carried to the desk from the dome where it
   * was made, and one whose state moves it is taken from where it lies to the board or the bin.
   */
  function file({ plan: camp }, list) {
    const store = camp.store;
    const known = camp.films;
    camp.films = new Map(list.map((one) => [one.id, one.state]));
    fresh = true;
    if (!known || calm) {
      store.fill(list);
      return;
    }
    const own = people.filter((one) => one.team.id === camp.team.id);
    for (const paper of list) {
      const way = store.put(paper, t);
      if (!way) continue;
      const one = freeOf(own);
      if (!one) store.land(paper.id, t);
      else
        living.haul(one, {
          from: way.from ? camp.beside(way.from) : [...one.camp.door, undefined], to: camp.beside(way.to), kind: "folder", colour: store.colour, after: way.from ? "look" : "cheer",
          grab: way.from ? () => store.grab(paper.id) : null, drop: () => store.land(paper.id, t),
        });
    }
    for (const gone of store.ids()) if (!camp.films.has(gone)) store.lift(gone);
  }

  let visited = null;
  /** How many pixels at the right the panel about them needs. */
  let needed = 0;
  let offers = [];

  /** From where somebody is seen best: the place for a few things in front of them where the least is in the way. */
  function clearing(one, many, turns) {
    let best = { cost: Infinity };
    for (const turn of turns) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      for (const far of [2.35, 2.9, 3.4]) {
        for (const off of [0, -0.7, 0.9, 1.8]) {
          let cost = Math.abs(off) * 0.25 + (far - 2.35) * 0.5 + Math.abs(turn - turns[0]) * 0.6;
          for (let nth = 0; nth < many; nth += 1) {
            const [a, b] = [off + (nth - 1) * 2.15, far - Math.abs(nth - 1) * 0.35];
            const [x, z] = [one.x + a * c + b * s, one.z - a * s + b * c];
            for (const [ox, oz, r] of solid) cost += Math.max(0, r + 1.1 - Math.hypot(x - ox, z - oz)) * 2;
          }
          if (cost < best.cost) best = { cost, off, far, turn };
        }
      }
    }
    return best;
  }

  function leave() {
    if (visited) visited.held = false;
    visited = null;
    for (const { thing } of offers) scene.remove(thing.group);
    offers = [];
    fresh = true;
  }

  /** Goes to somebody and stays with them, wherever they walk. `wanted` names what stands around them, and `room` is the same as for a camp. */
  function visit(team, step, wanted = [], room = 0) {
    const one = people.find((person) => person.team.id === team && person.step.id === step);
    if (!one) return leave();
    const stays = one === visited;
    needed = room;
    if (stays && offers.map(({ what }) => what).join() === wanted.join()) return undefined;
    leave();
    visited = one;
    one.held = true;
    if (one.way) {
      one.way = null;
      one.goal = [one.x, one.z] = one.camp.at(1.5, 1.5);
      one.y = land(one.x, one.z);
      one.until = t;
    }
    living.clear(one, t);
    const row = clearing(one, Math.max(3, wanted.length), stays ? [eye.turn] : [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05].map((more) => one.camp.turn + more));
    offers = wanted.map((what, nth) => {
      const thing = PLACES[what].build();
      thing.group.traverse((part) => (part.frustumCulled = false));
      scene.add(thing.group);
      return { what, nth, thing, row, since: t, x: 0, z: 0 };
    });
    return aim({ turn: row.turn, far: stays ? goal.far : Math.min(22.5, 17.5 * (1 + (0.3 * room) / Math.max(1, host.clientWidth - room))) });
  }

  // ---- the camera goes around the ship: you turn the Moon, go nearer, and press things

  const middle = new THREE.Vector3();
  const from = new THREE.Vector3();
  const spotted = new THREE.Vector3();
  /** How wide and high the small picture is, and how many real pixels one of its pixels has. */
  let low = [4, 4, 3];
  let gliding = null;
  let dirty = true;
  const dots = () => (low[1] * low[2]) / (2 * Math.tan((VIEW / 360) * Math.PI));

  function onScreen(x, y, z) {
    wrapped(x, y, z, spotted);
    const far = spotted.distanceTo(from);
    spotted.project(camera);
    return { x: (spotted.x * 0.5 + 0.5) * low[0] * low[2], y: (0.5 - spotted.y * 0.5) * low[1] * low[2], far, front: spotted.z < 1 };
  }

  function look() {
    const { turn, down, far, aside, up } = eye;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    // From very far away, where many villages lie, the camera looks more from above: so those behind the ship show too.
    const high = 0.36 - 0.12 * soft(far, 45, 100) + 0.36 * soft(far, 135, 215);
    wrapped(s * down + c * aside, up, c * down - s * aside, middle);
    camera.position.set(middle.x + s * Math.cos(high) * far, middle.y + Math.sin(high) * far, middle.z + c * Math.cos(high) * far);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    from.copy(camera.position);
    heaven.group.position.copy(from);
    heaven.group.rotation.set(-high, turn * 0.82, 0, "YXZ");
    const wide = limit(far * 0.55, 15, 62);
    const [x, z] = [s * down * 0.8 + c * aside, c * down * 0.8 - s * aside];
    Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: 1, far: 260 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.set(x + Math.sin(turn - 0.75) * 70, 74, z + Math.cos(turn - 0.75) * 70);
    sun.target.position.set(x, 0, z);
    for (const part of parts.values()) {
      const at = onScreen(part.plan.x, 1, part.plan.z);
      const r = ((part.plan.r + 4) * dots()) / at.far;
      part.near = at.front && at.x > -r && at.x < host.clientWidth + r && at.y > -r && at.y < host.clientHeight + r * 1.2;
      part.group.visible = part.near;
    }
  }

  function aim(to, seconds = 1.1) {
    Object.assign(goal, { up: seconds ? 1.2 : eye.up }, visited ? {} : { aside: 0 }, to);
    goal.down = limit(goal.down, 0, 60);
    goal.far = limit(goal.far, 13, 215);
    if (to.turn !== undefined && seconds) goal.turn = eye.turn + within(goal.turn, eye.turn);
    gliding = calm || !seconds ? null : { from: { ...eye }, t: 0, seconds };
    if (!gliding) Object.assign(eye, goal);
    dirty = true;
  }

  /** Whether the ship hides something. */
  function behind(x, z, at) {
    const foot = onScreen(0, 2, 0);
    return x * Math.sin(eye.turn) + z * Math.cos(eye.turn) < -2 && Math.abs(at.x - foot.x) / (dots() / foot.far) < WIDTH * 1.08;
  }

  /** What is under the pointer: whoever or whatever is nearest to it. */
  function under(event) {
    const box = canvas.getBoundingClientRect();
    const [x, y] = [event.clientX - box.x, event.clientY - box.y];
    let best = null;
    let least = 1;
    const weigh = (one, thing, r, more) => {
      const at = onScreen(one.x, one.y, one.z);
      if (!at.front || behind(one.x, one.z, at)) return;
      const off = (Math.hypot(at.x - x, at.y - y) / ((r * dots()) / at.far)) * more;
      if (off < least) [least, best] = [off, thing];
    };
    for (const one of people) weigh({ x: one.x, y: one.y + 1.1, z: one.z }, { team: one.team.id, step: one.step.id }, 1.25, 0.7);
    for (const one of [...spots, ...[...parts.values()].flatMap((part) => part.spots)]) weigh(one, one.thing, one.r, one.desk ? 1.3 : 1);
    offers.forEach((one, i) => weigh({ x: one.x, y: 0.7, z: one.z }, { offer: i }, 1.1, 1));
    if (best) return best;
    const [foot, top] = [onScreen(0, 2, 0), onScreen(0, TOP, 0)];
    return Math.abs(x - foot.x) < (WIDTH * dots()) / foot.far && y < foot.y && y > top.y ? { thing: "ship" } : null;
  }

  let drag = null;
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", (event) => {
    drag = { x: event.clientX, y: event.clientY, from: { ...eye }, far: 0 };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) {
      const thing = under(event);
      canvas.style.cursor = thing ? "pointer" : "grab";
      pointed(thing);
      fresh = true;
      return;
    }
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
    drag.far = Math.max(drag.far, Math.hypot(dx, dy));
    if (drag.far <= 5) return;
    if (visited) pressed(null);
    leave();
    const k = eye.far / dots();
    canvas.style.cursor = "grabbing";
    aim({ turn: drag.from.turn - (dx * k) / Math.max(16, drag.from.down), down: drag.from.down - dy * k * 1.6, far: eye.far, aside: drag.from.aside }, 0);
  });
  canvas.addEventListener("pointerup", (event) => {
    const click = drag && drag.far <= 5;
    drag = null;
    if (click) pressed(under(event));
  });
  canvas.addEventListener("pointerleave", () => pointed(null));
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const far = limit(goal.far * Math.exp(event.deltaY * 0.0011), 13, 215);
    aim({ ...goal, far, up: 1.2 + 7.8 * soft(far, 60, 110) }, 0.25);
  }, { passive: false });

  function fit() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    const dense = window.devicePixelRatio || 1;
    const size = Math.max(1, Math.round((h / LINES) * dense)) / dense;
    low = [Math.ceil(w / size), Math.ceil(h / size), size];
    renderer.setSize(low[0], low[1], false);
    Object.assign(canvas.style, { width: `${low[0] * size}px`, height: `${low[1] * size}px` });
    // One pixel of the Moon, and a smaller one for small letters.
    document.documentElement.style.setProperty("--p", `${size}px`);
    document.documentElement.style.setProperty("--q", `${Math.max(1, Math.round(size * dense * 0.6)) / dense}px`);
    art.resize(low[0], low[1]);
    camera.aspect = low[0] / low[1];
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const watcher = new window.ResizeObserver(fit);
  watcher.observe(host);
  fit();

  // ---- every picture

  function glide(step) {
    gliding.t = Math.min(1, gliding.t + step / gliding.seconds);
    for (const key of EYE) eye[key] = gliding.from[key] + (goal[key] - gliding.from[key]) * ease(gliding.t);
    if (gliding.t === 1) gliding = null;
    dirty = true;
  }

  /** Whoever is visited stands in the middle of what the panel leaves free. */
  function follow(step) {
    const [c, s] = [Math.cos(eye.turn), Math.sin(eye.turn)];
    const [u, v] = [visited.x * c - visited.z * s, visited.x * s + visited.z * c];
    Object.assign(goal, { down: v + 0.7, aside: u + (needed / 2) * (goal.far / dots()) + 0.4 });
    if (!gliding) {
      const k = calm ? 1 : Math.min(1, step * 4);
      for (const key of ["down", "aside"]) {
        if (Math.abs(goal[key] - eye[key]) < 0.002) continue;
        eye[key] += (goal[key] - eye[key]) * k;
        dirty = true;
      }
    }
    for (const one of offers) {
      const [a, b] = [one.row.off + (one.nth - 1) * 2.15, one.row.far - Math.abs(one.nth - 1) * 0.35];
      Object.assign(one, { x: visited.x + a * c + b * s, z: visited.z - a * s + b * c });
      const up = calm ? 1 : limit((t - one.since - 0.5 - one.nth * 0.12) * 4, 0, 1);
      one.thing.group.position.set(one.x, land(one.x, one.z), one.z);
      one.thing.group.rotation.y = eye.turn;
      one.thing.group.scale.setScalar(Math.max(0.001, 1.15 * (up + Math.sin(up * Math.PI) * 0.25)));
      one.thing.moves(t, true);
    }
  }

  function draw(step) {
    t += step;
    if (gliding) glide(step);
    crew.start();
    living.draw(t, step, crew, (one) => eye.far > 60 || parts.get(one.team.id).near || one.way || one.held || Math.hypot(one.x - one.camp.x, one.z - one.camp.z) > one.camp.r + 4);
    crew.end();
    if (visited) follow(step);
    if (dirty) look();
    dirty = false;
    fresh = false;
    heaven.moves(t);
    for (const part of parts.values()) {
      if (!part.near) continue;
      part.moves(t);
      for (const { thing } of part.tools) thing.moves(t, true);
    }
    for (const { thing } of things) thing.moves(t, true);
    const [x, z] = polar(t * 0.04, STREET);
    car.group.position.set(x, land(x, z) + 0.05 + Math.abs(Math.sin(t * 7)) * 0.06, z);
    car.group.rotation.y = t * 0.04;
    drawing(step);
    return art.draw(scene, camera);
  }

  let last = 0;
  let ended = false;
  /** While a room is in front of the Moon, nobody sees it, so it isn't drawn. */
  let resting = false;
  function tick(now) {
    if (ended) return;
    window.requestAnimationFrame(tick);
    // Whoever looks at another window only sees this one from the side, so it may move less smoothly.
    if (resting || document.hidden || now - last < (document.hasFocus() ? RATE : RATE * 3)) return;
    const step = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!calm) draw(step);
    // For whoever doesn't want to see things move, there is only a new picture when something is new.
    else if (dirty || fresh) draw(0);
  }

  /** The ring around a camp. It begins at its farthest point, where the line to the name goes up. */
  const around = ({ x, z, r }) => {
    const ring = Array.from({ length: 65 }, (_, i) => {
      const a = eye.turn + Math.PI + (i / 64) * 2 * Math.PI;
      const [px, pz] = [x + Math.sin(a) * (r + 3), z + Math.cos(a) * (r + 3)];
      return onScreen(px, land(px, pz) + 0.1, pz);
    });
    const middle = onScreen(x, 0, z);
    return { shown: ring.every(({ front }) => front) && !behind(x, z, middle), x: ring[0].x, y: ring[0].y, ring: ring.map((one) => [one.x, one.y]) };
  };
  const sign = (x, y, z) => {
    const at = onScreen(x, y, z);
    return { shown: at.front && !behind(x, z, at), far: at.far, x: at.x, y: at.y };
  };
  const [handUp, jumping, standing] = [3.9, 3.3, 2.2];

  settle(teams);
  look();
  window.requestAnimationFrame(tick);
  return {
    aim, draw, eye, fit, fits, leave, settle, shelve, visit,
    rest: (yes) => (resting = yes),
    /** How many real pixels one pixel of the Moon has. */
    pixel: () => low[2],
    /** Everything. With many camps the front ones lie farther out, so it's seen from farther away. */
    whole() {
      const edge = Math.max(0, ...[...parts.values()].map(({ plan: { turn, far, r } }) => Math.cos(turn) * far + r));
      // With villages all around the ship, the farthest one says how far away the camera has to be.
      const out = Math.max(0, ...[...parts.values()].map(({ plan: { far, r } }) => far + r));
      const more = Math.max(0, out - 52);
      return { ...HOME, far: HOME.far + Math.max(Math.max(0, edge - 43) * 2.5, more * 3.1), down: HOME.down + Math.min(12, more * 0.5) };
    },
    /** Where a camp is, to look at it. */
    /** `room` is how many pixels of the window are needed for something else, on the right. */
    camp(id, room = 0) {
      const part = parts.get(id);
      if (!part) return undefined;
      const far = (part.plan.r * 2.4 + 14) * (1 + (0.7 * room) / Math.max(1, host.clientWidth - room));
      return { turn: part.plan.turn, down: part.plan.far + 0.6, far, aside: (room / 2) * (far / dots()) };
    },
    /** Where everything that has a name is on the screen. */
    places() {
      // One ring and one name for every village of more than one camp.
      const hearts = new Map([...parts.values()].filter(({ plan: { village } }) => !village.alone).map(({ plan: { village } }) => [village.key, village]));
      const homes = [...hearts.values()].map(({ key, x, z, r, turn }) => ({ village: key, side: Math.abs(turn) > 1.15 ? Math.sign(turn) : 0, ...around({ x, z, r: r - 2 }) }));
      const [c, s] = [Math.cos(eye.turn), Math.sin(eye.turn)];
      const camps = [...parts].flatMap(([team, part]) => [
        { team, ...around(part.plan) },
        { team, hub: true, ...sign(part.domes[0].x, part.domes[0].tall + 0.5, part.domes[0].z) },
        ...part.tools.flatMap(({ what, x, z, a }) => (what === "console"
          ? CAPS.map((tool, i) => ({ team, tool, ...sign(x + Math.cos(a) * (i - 1) * 1.1, 1.15, z - Math.sin(a) * (i - 1) * 1.1) }))
          : [{ team, tool: what, ...sign(x, PLACES[what].sign * 1.2, z) }])),
      ]);
      const crowd = people.map((one) => ({ team: one.team.id, step: one.step.id, state: one.step.state, held: one.held, ...sign(one.x, one.y + (one.act === "ask" ? handUp : one.act === "jump" ? jumping : standing), one.z) }));
      const near = things.map(({ id, what, x, z, size }) => ({ thing: id, ...sign(x, (PLACES[what].sign || 2.2) * size, z) }));
      const offered = offers.map((one, i) => ({ offer: i, ...sign(one.x + s * 1.3, 0.1, one.z + c * 1.3), shown: true }));
      return [...homes, ...camps, ...crowd, ...near, ...offered, { thing: "ship", ...sign(WIDTH * 0.95 * c, TOP * 0.72, -WIDTH * 0.95 * s) }];
    },
    /** The way that work takes now, through the air: from whoever is done, or from the hub, to whoever goes on with it. */
    flows() {
      return [...parts].flatMap(([team, { near, domes, plan: { team: { steps }, places } }]) => {
        if (!near) return [];
        const at = new Map(places.map((place) => [place.step.id, place]));
        return steps.filter(({ id, state }) => state === "live" && at.has(id)).slice(0, 6).flatMap(({ id, needs }) => {
          const from = needs.filter((need) => at.has(need)).slice(0, 3).map((need) => [at.get(need), 1.5]);
          return (from.length > 0 ? from : [[domes[0], domes[0].tall + 0.75]]).map(([a, high]) => {
            const b = at.get(id);
            const arch = 0.9 + Math.hypot(a.x - b.x, a.z - b.z) * 0.26;
            const points = Array.from({ length: 15 }, (_, i) => sign(a.x + ((b.x - a.x) * i) / 14, high + ((1.5 - high) * i) / 14 + Math.sin((i / 14) * Math.PI) * arch, a.z + ((b.z - a.z) * i) / 14));
            return points.every(({ shown }) => shown) ? { team, points: points.map(({ x, y }) => [x, y]) } : null;
          });
        }).filter(Boolean);
      });
    },
    /** Which way somebody has to turn to see a camp, if it isn't in front: -1 is left, 1 is right, and 0 is in front. */
    side(id) {
      const { turn } = parts.get(id).plan;
      return Math.abs(turn) > 1.15 ? Math.sign(turn) : 0;
    },
    end() {
      ended = true;
      watcher.disconnect();
      art.end();
      scene.traverse(({ geometry }) => geometry?.dispose());
      renderer.dispose();
      canvas.remove();
    },
  };
}
