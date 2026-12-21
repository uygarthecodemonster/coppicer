// What everybody does all day. Who works stands at their tool, in the colony. Who waits naps somewhere. Who is done is free:
// a walk, a chat, a jump, a look at the Earth, or up the ramp and home to the ship for a while, and back to the colony.
// While a team is at work, everybody in it is quick and the free ones carry crates. A team that rests sits around its lamp,
// naps, and strolls. A thing that is carried is taken up where it lies and put down where it belongs.
import { Kit, SOLID, THREE, block, tube, white } from "./kit.js";
import { polar, within } from "./camps.js";
import { FLOORS, GATE, SIDE, wayTo } from "./ship.js";

const SPEED = 2.6,
  RIDE = 3.4,
  ROOM = 0.5,
  /** So near two people on their way don't come to each other. */
  APART = 1.05,
  /** The room somebody needs to stand, sit or nap without being in somebody else: a helmet is 1.3 wide. */
  ROOMY = 1.5,
  /** Nearer than this, two who stand are in each other. */
  CLOSE = 1.15,
  STEPS = 700;
const limit = (value, least, most) => Math.max(least, Math.min(most, value));
const dice = (seed) => {
  let n = seed * 7919 + 13;
  return () => {
    n = (n * 1664525 + 1013904223) >>> 0;
    return n / 4294967296;
  };
};

/**
 * `people` have { step, team, seed, camp, place }; `solid` is a list of [x, z, radius] nobody walks through; `sights` are places
 * worth a visit; `kept` are places like `solid` where somebody may walk but nobody stays, because others have to do there;
 * `land(x, z)` is how high the ground is, and `front()` where you look from.
 */
export function days(scene, people, { solid, sights, kept = [], land, front }) {
  // Footprints stay where somebody walked, until newer ones take their place.
  const prints = new THREE.InstancedMesh(white(block(1, 0.02, 1)), SOLID, STEPS),
    mark = new THREE.Object3D(),
    dust = new THREE.Color("#6f6d72");
  let next = 0;
  prints.frustumCulled = false;
  prints.castShadow = false;
  mark.scale.setScalar(0);
  mark.updateMatrix();
  for (let i = 0; i < STEPS; i += 1) {
    prints.setMatrixAt(i, mark.matrix);
    prints.setColorAt(i, dust);
  }
  scene.add(prints);
  const stamp = ({ x, z, y, heading, side }) => {
    mark.position.set(x + Math.cos(heading) * side * 0.18, y + 0.03, z - Math.sin(heading) * side * 0.18);
    mark.rotation.set(0, heading, 0);
    mark.scale.set(0.2, 1, 0.3);
    mark.updateMatrix();
    prints.setMatrixAt(next, mark.matrix);
    next = (next + 1) % STEPS;
    prints.instanceMatrix.needsUpdate = true;
  };
  // Everybody in the lift stands on a plate of their own.
  const plates = new THREE.InstancedMesh(
    new Kit()
      .add(tube(0.95, 0.95, 0.16, 16), "#f0b945", [0, -0.08, 0])
      .add(tube(0.78, 0.78, 0.06, 16), "#ffd98a", [0, 0.02, 0], { lit: 0.25 })
      .shape(),
    SOLID,
    12,
  );
  plates.frustumCulled = false;
  plates.castShadow = false;
  scene.add(plates);

  const free = (x, z) =>
    solid.every(([ox, oz, r]) => (x - ox) ** 2 + (z - oz) ** 2 > (r + ROOM) ** 2) && kept.every(([ox, oz, r]) => (x - ox) ** 2 + (z - oz) ** 2 > r * r) && Math.hypot(x - GATE[0], z - GATE[2]) > 2.6;
  const aboard = (one) => one.way && one.leg > 0;
  /** Whether nobody goes to this place, or stands there now. */
  const alone = (one, [x, z], room = 1.9) =>
    people.every(
      (other) =>
        other === one ||
        aboard(other) ||
        ((!other.goal || Math.hypot(other.goal[0] - x, other.goal[1] - z) > room) && ((other.until == null && !other.held) || Math.hypot(other.x - x, other.z - z) > room)),
    );
  /** The place nearest to [x, z] where nothing stands and nobody is or goes; [x, z] itself when there is none. */
  const spot = (one, [x, z], open = free) => {
    if (open(x, z) && alone(one, [x, z], ROOMY)) return [x, z];
    const turn = one.dice() * 6.283;
    for (let d = 0.6; d <= 5.4; d += 0.6)
      for (let i = 0, n = Math.max(8, Math.round(d * 7)); i < n; i += 1) {
        const a = turn + (i / n) * 6.283,
          p = [x + Math.cos(a) * d, z + Math.sin(a) * d];
        if (open(...p) && alone(one, p, ROOMY)) return p;
      }
    return [x, z];
  };
  const near = (one, far) => {
    const { x, z, r } = one.camp;
    let p = [x, z];
    for (let i = 0; i < 16; i += 1) {
      const a = one.dice() * 6.283,
        d = Math.sqrt(one.dice()) * (r + far);
      p = [x + Math.cos(a) * d, z + Math.sin(a) * d];
      if (free(...p) && alone(one, p)) return p;
    }
    // A full camp: the nearest room there is to the last place they thought of.
    return spot(one, p);
  };
  /** In front of their tool, a bit to its left, so you see both. */
  const desk = ({ place: { x, z, turn } }) => ({
    goal: [x - 0.95 * Math.cos(turn) + 0.6 * Math.sin(turn), z + 0.95 * Math.sin(turn) + 0.6 * Math.cos(turn)],
    face: turn + 0.75,
  });
  /** The emptiest place in front of their colony, where nobody can be overlooked. */
  const open = (one) => {
    let best = [0, 0],
      most = -9;
    for (let u = -1; u <= 1; u += 0.1)
      for (let v = 0.2; v < 1.7; v += 0.1) {
        const p = one.camp.at(u * one.camp.r, v * one.camp.r),
          [gx, gz] = one.camp.at(u * one.camp.r, v * one.camp.r + 2.2),
          room = Math.min(4, ...solid.map(([x, z, r]) => Math.min(Math.hypot(x - p[0], z - p[1]), Math.hypot(x - gx, z - gz)) - r)) - v * 0.5;
        if (room > most) {
          most = room;
          best = p;
        }
      }
    return best;
  };
  /**
   * Somebody goes somewhere to do something for a while. A place is moved a little when somebody else is or goes there, except
   * an `exact` one: their own tool, a shelf, the ramp, or where they already stand.
   */
  const go = (one, goal, act, stay, { exact = false, ...more } = {}) =>
    Object.assign(one, { goal: exact ? goal : spot(one, goal), act, stay, carries: false, film: false, errand: null, face2: undefined, way: null, then: null, grab: null, drop: null, takes: null, job: false, began: null, best: null, ...more });

  /** Up the ramp, over the platform, up in front of the rooms and into one. `out` is the way back. */
  const trip = (one) => {
    const taken = people.filter((other) => other.way).map((other) => other.bed),
      all = [...Array(FLOORS * 4)].map((_, i) => i).filter((i) => !taken.includes(i));
    if (!all.length) return null;
    const bed = all[Math.floor(one.dice() * all.length)],
      floor = Math.floor(bed / 4),
      at = [(bed % 2 ? 1 : -1) * SIDE + (bed % 4 > 1 ? 0.75 : -0.75), 0.5 + one.dice() * 0.5];
    return { bed, way: wayTo(floor, at, false), out: wayTo(floor, at, true) };
  };
  /** A look at what stands on the shelf of the colony. */
  const browse = (one) => {
    const [x, z, a] = one.camp.rack,
      off = (one.dice() - 0.5) * 2.4,
      p = [x + Math.cos(a) * off, z - Math.sin(a) * off];
    return alone(one, p, 1.2) ? go(one, p, "look", 4 + one.dice() * 5, { face2: a, exact: true }) : null;
  };
  /** Puts down what they carry, and waves to whoever gets it. */
  const hand = (one, goal) => go(one, goal, "put", 0.8, { carries: true, takes: "crate", then: (who) => go(who, [who.x, who.z], "wave", 1.4, { exact: true }) });
  const moodOf = ({ step, team }) => `${step.state} ${team.awake}`;
  /** To the ship and back, with something to do there. */
  const visitShip = (one, acts) => {
    const home = trip(one);
    return home && go(one, [home.way[0][0], home.way[0][2]], acts[Math.floor(one.dice() * acts.length)], 9 + one.dice() * 14, { face2: "you", ...home, leg: 0, back: false, exact: true });
  };
  /** What somebody does while their team has nothing to do. */
  function rest(one) {
    const roll = one.dice(),
      { x, z } = one.camp;
    if (roll < 0.13 && visitShip(one, ["sleep", "sit", "sleep", "stand"])) return one;
    if (one.camp.rack && one.dice() < 0.05 && browse(one)) return one;
    for (let i = 0; i < 10 && roll < 0.55; i += 1) {
      const a = one.dice() * 6.283,
        d = 2 + one.dice() * 1.6,
        p = [x + Math.cos(a) * d, z + Math.sin(a) * d];
      if (free(...p) && alone(one, p, 1.75)) return go(one, p, "sit", 25 + one.dice() * 45, { face2: Math.atan2(x - p[0], z - p[1]) });
    }
    if (roll < 0.84) return go(one, near(one, -0.5), "sleep", 30 + one.dice() * 50, { face2: "you" });
    return go(one, near(one, 1.5), one.dice() < 0.5 ? "look" : "stand", 9 + one.dice() * 14, { face2: "you" });
  }
  function decide(one, t, first = false) {
    const roll = one.dice(),
      { state } = one.step,
      { errand } = one;
    one.mood = moodOf(one);
    if (!one.team.awake) return rest(one);
    if (state === "live") {
      const { goal, face } = desk(one);
      return go(one, goal, "work", 1e9, { face2: face, exact: true });
    }
    if (state === "wrong") return go(one, desk(one).goal, "wrong", 1e9, { face2: "you", exact: true });
    if (state === "ask") return go(one, (one.asks ??= open(one)), "ask", 1e9, { face2: "you" });
    if (errand?.step?.state === "live") {
      const { goal } = desk(errand);
      return hand(one, [goal[0] - 1.2, goal[1] + 0.7]);
    }
    if (roll < (state === "todo" ? 0.06 : first ? 0.2 : 0.07) && visitShip(one, ["stand", "dance", "sit", "wave"])) return one;
    // Whoever's turn is still to come is ready for it.
    if (state === "todo") return go(one, near(one, -0.5), ["stand", "look", "jump", "stand", "sit"][Math.floor(one.dice() * 5)], 6 + one.dice() * 12, { face2: "you" });
    if (one.camp.rack && one.dice() < 0.07 && !first && browse(one)) return one;
    if (one.dice() < 0.45 && !first) {
      const busy = people.filter((other) => other.camp === one.camp && other.step.state === "live");
      if (busy.length) return go(one, one.camp.door, "take", 0.7, { takes: "crate", errand: busy[Math.floor(one.dice() * busy.length)] });
    }
    if (roll < 0.32) {
      const others = people.filter((other) => other !== one && other.camp === one.camp && !other.way),
        other = others[Math.floor(one.dice() * others.length)];
      if (other) {
        const a = one.dice() * 6.283,
          p = [other.x + Math.cos(a) * 1.8, other.z + Math.sin(a) * 1.8];
        if (free(...p) && alone(one, p, 1.6))
          return go(one, p, one.dice() < 0.5 ? "wave" : "stand", 4 + one.dice() * 5, { face2: Math.atan2(other.x - p[0], other.z - p[1]) });
      }
    }
    if (roll < 0.4 && !first) {
      const [x, z, r] = sights[Math.floor(one.dice() * sights.length)],
        a = one.dice() * 6.283,
        p = [x + Math.cos(a) * (r + 1), z + Math.sin(a) * (r + 1)];
      if (free(...p)) return go(one, p, "look", 5 + one.dice() * 5, { face2: Math.atan2(x - p[0], z - p[1]) });
    }
    if (roll < 0.5) {
      const p = polar(one.camp.turn + (one.dice() - 0.5) * 0.7, one.camp.far + one.camp.r + 1 + one.dice() * 9);
      if (free(...p)) return go(one, p, one.dice() < 0.6 ? "jump" : "look", 5 + one.dice() * 6, { face2: "you" });
    }
    return go(one, near(one, 2), ["stand", "jump", "wave", "look", "dance", "sit", "stand"][Math.floor(one.dice() * 7)], 4 + one.dice() * 9, { face2: "you" });
  }
  /** Who stays when two stand in each other: whoever you visit, then who works, then who carries, then who was there first. */
  const rank = (one) => (one.held ? 4 : one.stay > 1e8 ? 3 : one.job ? 2 : 1);
  const yields = (one, other) => {
    const [mine, theirs] = [rank(one), rank(other)];
    return mine < theirs || (mine === theirs && mine < 3 && ((one.since ?? 0) > (other.since ?? 0) || ((one.since ?? 0) === (other.since ?? 0) && one.seed > other.seed)));
  };
  const standing = (one) => !aboard(one) && (one.until != null || one.held);
  /** Whoever stands in somebody they have to make room for. */
  const inSomebody = (one) => people.some((other) => other !== one && standing(other) && Math.hypot(other.x - one.x, other.z - one.z) < CLOSE && yields(one, other));
  /**
   * Two who stand in each other: one of them takes a step aside, and goes on with what they did. Somebody who can't get
   * anywhere after a few tries looks for room somewhere else in the colony.
   */
  function untangle() {
    for (const one of people) {
      if (one.held || one.until == null || aboard(one) || !inSomebody(one)) continue;
      one.tangles = (one.tangles ?? 0) + 1;
      one.goal = one.tangles > 3 ? near(one, 2) : spot(one, [one.x, one.z]);
      one.until = null;
      one.began = null;
      one.best = null;
    }
  }
  /** Puts somebody where they are going, without the way there. */
  function arrive(one, until) {
    if (one.way) {
      one.leg = one.way.length;
      one.back = false;
      [one.x, one.y, one.z] = one.way.at(-1);
    } else {
      [one.x, one.z] = one.goal;
      one.y = land(one.x, one.z);
    }
    one.until = until;
    one.since = 0;
    one.face = front();
  }
  /** Somebody new. Whoever `walks` comes out of the ship, and everybody else is simply there. */
  function join(one, t, walks = false) {
    Object.assign(one, { dice: dice(one.seed + 1), x: one.place.x, y: 0, z: one.place.z, face: front(), legs: 0, side: 1, way: null });
    decide(one, t, true);
    if (!walks) return arrive(one, t + one.dice() * 10);
    if (one.way) {
      one.way = null;
      go(one, near(one, 1), "wave", 5, { face2: "you" });
    }
    [one.x, one.z] = [GATE[0] + (one.dice() - 0.5) * 1.5, GATE[2] + 0.4];
    one.until = null;
  }
  for (const one of people) join(one, 0);

  /** One step over the ground, around everything that stands there. Says when they arrived. */
  function walk(one, step, t) {
    let dx = one.goal[0] - one.x,
      dz = one.goal[1] - one.z;
    one.began ??= t;
    // Nobody is at full speed at once, and nobody stops dead: a step or two to get going, and a few to arrive.
    const long = Math.hypot(dx, dz),
      going = Math.min(1, 0.3 + (t - one.began) / 0.35) * Math.min(1, 0.35 + long / 0.9),
      far = Math.min(long, SPEED * step * (one.carries && !one.film ? 1.3 : 1) * one.pace * going);
    if (long < 0.08) return true;
    // Who gets no nearer for a while, because others are in the way, thinks of something else, unless it is their work.
    if (one.best == null || long < one.best - 0.3) [one.best, one.gained] = [long, t];
    else if (t - one.gained > 3 && !one.job && one.stay < 1e8) {
      one.lost = true;
      return false;
    }
    dx /= long;
    dz /= long;
    let x = one.x + dx * far,
      z = one.z + dz * far;
    for (const [ox, oz, r] of solid) {
      const ex = x - ox,
        ez = z - oz,
        off = Math.hypot(ex, ez),
        room = r + ROOM;
      if (off > room || Math.hypot(one.goal[0] - ox, one.goal[1] - oz) < room) continue;
      const nx = ex / (off || 1),
        nz = ez / (off || 1),
        side = dx * -nz + dz * nx >= 0 ? 1 : -1;
      x = ox + nx * room - nz * side * far * 0.9;
      z = oz + nz * room + nx * side * far * 0.9;
    }
    // Whoever stands still is gone around like a thing, unless that is where they go: then one of them makes room.
    for (const other of people) {
      if (other === one || !standing(other)) continue;
      const ex = x - other.x,
        ez = z - other.z,
        off = Math.hypot(ex, ez);
      if (off > CLOSE || Math.hypot(one.goal[0] - other.x, one.goal[1] - other.z) < CLOSE) continue;
      const nx = ex / (off || 1),
        nz = ez / (off || 1),
        side = dx * -nz + dz * nx >= 0 ? 1 : -1;
      x = other.x + nx * CLOSE - nz * side * far * 0.9;
      z = other.z + nz * CLOSE + nx * side * far * 0.9;
    }
    // Two who meet on their way step aside, each to their own right.
    if (long > 1.1 && !(one.slow > 0.4))
      for (const other of people) {
        if (other === one || aboard(other) || standing(other)) continue;
        const ex = x - other.x,
          ez = z - other.z,
          off = Math.hypot(ex, ez);
        if (off >= APART || off < 1e-4) continue;
        const nx = ex / off,
          nz = ez / off,
          side = dx * -nz + dz * nx >= 0 ? 1 : -1,
          push = (APART - off) * 0.5;
        x += nx * push - nz * side * far * 0.6;
        z += nz * push + nx * side * far * 0.6;
      }
    const moved = Math.hypot(x - one.x, z - one.z);
    one.legs += moved;
    one.gait = (one.gait ?? 0) + moved;
    one.heading = Math.atan2(x - one.x, z - one.z);
    one.x = x;
    one.z = z;
    one.y = land(x, z);
    one.slow = moved < far * 0.3 ? (one.slow ?? 0) + step : 0;
    if (one.legs > 0.6) {
      one.legs = 0;
      one.side = -one.side;
      stamp(one);
    }
    return one.slow > 1.5;
  }
  /** Whether somebody who goes the same way is right in front. Then there is no room yet, neither in the lane nor in the lift. */
  function queues(one) {
    const left = ({ way, leg, x, y, z }) => Math.hypot(way[leg][0] - x, way[leg][1] - y, way[leg][2] - z);
    return people.some((other) => {
      if (other === one || !other.way || other.leg < 1 || other.leg >= other.way.length || other.until != null || other.back !== one.back) return false;
      const ahead = (other.leg - one.leg) * (one.back ? -1 : 1) || left(one) - left(other) || one.seed - other.seed;
      return ahead > 0 && Math.hypot(other.x - one.x, other.y - one.y, other.z - one.z) < (other.rides || one.rides ? 2.8 : 1.7);
    });
  }
  /** Whether somebody on their way to the ramp has to wait, because somebody else is at its foot before them. */
  function waitsBelow(one) {
    const [fx, fz] = one.goal,
      left = (who) => Math.hypot(fx - who.x, fz - who.z);
    return people.some(
      (other) =>
        other !== one &&
        other.way &&
        !other.back &&
        other.leg <= 1 &&
        Math.hypot(other.way[0][0] - fx, other.way[0][2] - fz) < 0.5 &&
        (other.leg === 1 || left(other) < left(one) || (left(other) === left(one) && other.seed < one.seed)) &&
        Math.hypot(other.x - one.x, other.z - one.z) < 1.4,
    );
  }
  /** One step of the way in the ship, or back out. */
  function climb(one, step) {
    const [x, y, z] = one.way[one.leg],
      dx = x - one.x,
      dy = y - one.y,
      dz = z - one.z,
      long = Math.hypot(dx, dy, dz),
      rides = Math.hypot(dx, dz) < 0.05,
      far = Math.min(long, (rides ? RIDE : SPEED) * step);
    one.rides = rides && long > 0.05;
    one.waits = long >= 0.06 && queues(one);
    if (one.waits) return false;
    if (long < 0.06) {
      one.leg += one.back ? -1 : 1;
      return one.leg < 0 || one.leg >= one.way.length;
    }
    one.x += (dx / long) * far;
    one.y += (dy / long) * far;
    one.z += (dz / long) * far;
    if (!rides) {
      one.heading = Math.atan2(dx, dz);
      one.gait = (one.gait ?? 0) + far;
    }
    return false;
  }
  const goOut = (one) => {
    one.back = true;
    one.until = null;
    one.leg = Math.min(one.leg, one.way.length - 1);
    one.way = one.out;
  };

  return {
    join,
    /** For whoever doesn't want to see things move: everybody is at once where they belong. */
    jump(t) {
      for (const one of people) {
        if (one.mood !== moodOf(one)) {
          one.way = null;
          decide(one, t);
        }
        arrive(one, 1e9);
      }
      for (const one of people)
        if (!one.held && !aboard(one) && inSomebody(one)) {
          one.goal = spot(one, [one.x, one.z]);
          arrive(one, 1e9);
        }
    },
    /** Somebody just got ready and brings a crate to whoever goes on with it. */
    bring(one, other) {
      if (one.job) return;
      if (one.way && one.leg > 0) [one.x, one.y, one.z] = GATE;
      const { goal } = desk(other);
      hand(one, [goal[0] - 1.2, goal[1] + 0.7]);
      one.mood = moodOf(one);
      one.until = null;
    },
    /** Whether somebody has their hands free for something that has to be carried. */
    able: (one) => !one.job && !one.held && !(one.way && one.leg > 0) && !["live", "ask", "wrong"].includes(one.step.state),
    /**
     * Somebody takes a thing up at one place and puts it down at another. `from` and `to` are [x, z, where to look], and `from`
     * may be "desk": their own tool. `grab` is called when it is in their hands and `drop` when it has left them.
     */
    haul(one, { from, to, kind = "film", colour = one.team.colour, grab = null, drop = null, after = "cheer" }) {
      one.who.paint(colour);
      // Whoever stands where the thing has to go makes room.
      for (const other of people)
        if (other !== one && !other.way && !other.job && !["live", "ask", "wrong"].includes(other.step.state) && Math.hypot(other.goal[0] - to[0], other.goal[1] - to[1]) < 1.6) {
          go(other, near(other, 1.5), "stand", 8 + other.dice() * 6, { face2: "you" });
          other.until = null;
        }
      const start = from === "desk" ? [...desk(one).goal, desk(one).face] : from,
        film = kind === "film";
      const done = (who) => go(who, [who.x, who.z], after, after === "cheer" ? 2.4 : 3.5, { face2: after === "cheer" ? "you" : who.face, exact: true });
      const there = (who) => go(who, to.slice(0, 2), "put", 1.3, { carries: true, film, takes: kind, job: true, face2: to[2], drop, then: done, exact: true });
      go(one, start.slice(0, 2), "take", 1, { film, takes: kind, job: true, face2: start[2], grab, then: there, exact: true });
      one.mood = moodOf(one);
      one.until = null;
    },
    /** Wakes everybody whose work changed. Who is in the ship comes out first. */
    wake(t) {
      for (const one of people)
        if (one.mood !== moodOf(one) && !one.carries && !one.job) {
          if (one.way && one.leg > 0) goOut(one);
          else {
            decide(one, t);
            one.until = null;
          }
        }
    },
    /** Makes room around somebody who is visited. */
    clear(one) {
      for (const other of people)
        if (other !== one && !other.way && !other.carries && !other.job && other.step.state !== "live" && Math.hypot(other.x - one.x, other.z - one.z) < 6) {
          let p = near(other, 2);
          for (let i = 0; i < 30 && Math.hypot(p[0] - one.x, p[1] - one.z) < 6.4; i += 1) p = near(other, 4);
          go(other, p, other.step.state === "todo" ? "sit" : "stand", 14, { face2: Math.atan2(one.x - p[0], one.z - p[1]) });
          other.until = null;
        }
    },
    draw(t, step, crew, shown) {
      plates.count = 0;
      if (step > 0) untangle();
      for (const one of people) {
        // Somebody you talk to stops and looks at you, except at work and on the way.
        // Who comes back out climbs down to the very end of the ramp before they walk again.
        const inside = one.way && (one.leg > 0 || one.back),
          held = one.held && one.step.state !== "live" && one.step.state !== "ask" && (!one.way || one.leg >= one.way.length);
        let act = held ? "wave" : one.act,
          face = held ? front() : one.face2 === "you" ? front() + ((one.seed % 5) - 2) * 0.14 : (one.face2 ?? one.face);
        one.rides = false;
        one.pace = one.job ? 1 : one.team.awake ? 1.2 : 0.55;
        if (!held && one.until == null) {
          const below = !inside && one.way && waitsBelow(one),
            there = inside ? climb(one, step) : below ? false : walk(one, step, t);
          act = one.rides || (inside && one.waits) || below ? "stand" : "walk";
          face = one.rides ? front() : (one.heading ?? face);
          if (one.lost) {
            one.lost = false;
            decide(one, t);
          } else if (there && one.way && !inside) {
            one.leg = 1;
            one.back = false;
          } else if (there && one.way && one.back) {
            one.way = null;
            decide(one, t);
          } else if (there) {
            one.until = t + one.stay;
            one.since = t;
            one.carries = false;
            // Who got where they wanted to is no longer tangled. Who gave up on the way may still be.
            if (!(one.slow > 1.5)) one.tangles = 0;
          }
        } else if (!held && t > one.until) {
          one.until = null;
          if (one.then) {
            const next = one.then;
            one.then = null;
            next(one);
            // Whoever goes on at the same place doesn't take a step for it.
            if (!one.way && Math.hypot(one.goal[0] - one.x, one.goal[1] - one.z) < 0.08) one.until = t + one.stay;
          } else if (one.way) goOut(one);
          else decide(one, t);
        }
        // What is in their hands: on the way all the time, and where it is taken up or put down for a part of it.
        const staying = !held && one.until != null,
          kind = one.takes ?? (one.film ? "film" : "crate");
        one.u = staying && one.stay < 1e8 ? limit((t - one.until + one.stay) / one.stay, 0, 1) : 0;
        if (staying && one.act === "take" && one.u >= 0.5 && one.grab) {
          one.grab(one);
          one.grab = null;
        }
        if (staying && one.act === "put" && one.u >= 0.6 && one.drop) {
          one.drop(one);
          one.drop = null;
        }
        one.holds = !staying ? (one.carries ? kind : null) : one.act === "take" ? (one.u >= 0.5 ? kind : null) : one.act === "put" && one.u < 0.6 ? kind : null;
        one.face += within(face, one.face) * Math.min(1, step * 9);
        if (one.rides && plates.count < 12) {
          mark.position.set(one.x, one.y, one.z);
          mark.rotation.set(0, 0, 0);
          mark.scale.setScalar(1);
          mark.updateMatrix();
          plates.setMatrixAt(plates.count, mark.matrix);
          plates.count += 1;
        }
        if (shown(one)) {
          one.who.pose(act, t, one, step > 0);
          crew.put(one.who);
        }
      }
      plates.visible = plates.count > 0;
      plates.instanceMatrix.needsUpdate = true;
    },
  };
}
