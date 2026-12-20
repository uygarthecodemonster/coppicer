// Every workflow has a camp somewhere around the ship: a few tents, and the things its crew works with, standing
// about as people leave them. Nobody has a fixed place.
import { Kit, ROUND, THREE, ball, block, bowl, hoop, lamp, tint, white } from "./kit.js";
import { DARK, DESKS, FOIL, GREY, LIGHT, MID, ORANGE, WARM, WHITE, flat, loose, tools } from "./desks.js";
import { hash } from "./land.js";
import { keyOf } from "./teams.js";

export const MIDDLE = 37;
const MOTES = 12;
const round = (far) => ROUND * Math.sin(far / ROUND);
/** A place on the map: how far around the ship, and how far from it. */
export const polar = (turn, far) => [Math.sin(turn) * far, Math.cos(turn) * far];
export const within = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** How much room a team gets. A team that still grows says how many it should have room for. */
export const roomFor = ({ steps, room = steps.length }) => 2.4 * Math.sqrt(Math.max(room, steps.length, 2) + 2.4);

/** The camps that stand together: those of one project, or one camp alone. Each camp has its place around the middle. */
function villages(teams) {
  const all = [];
  for (const [nth, team] of teams.entries()) {
    const key = keyOf(team);
    const one = all.find((village) => village.key === key) ?? all[all.push({ key, camps: [] }) - 1];
    one.camps.push({ team, nth, r: roomFor(team) });
  }
  for (const one of all) {
    const n = one.camps.length,
      big = Math.max(...one.camps.map(({ r }) => r)),
      // Two stand side by side, more stand around a square, as close as their rings allow.
      out = n === 1 ? 0 : n === 2 ? (one.camps[0].r + one.camps[1].r) / 2 + 0.6 : (big + 0.6) / Math.sin(Math.PI / n);
    one.spots = one.camps.map((_, i) => {
      const a = n === 2 ? Math.PI / 2 + i * Math.PI : (i / n) * 2 * Math.PI + Math.PI;
      return [Math.sin(a) * out, Math.cos(a) * out];
    });
    one.r = out + big;
  }
  return all;
}

/**
 * Where the camps are. The camps of one project are a village. The first two villages are in front of the ship, the next
 * ones go around it, left and right in turns.
 */
export function plan(teams) {
  const all = villages(teams);
  let ring = MIDDLE,
    left = -0.06,
    right = 0.06;
  // A big village lies farther out, so that it doesn't reach the things around the ship.
  const farOf = (r, nth) => Math.max(ring + [0, 1.5, -3, -2][nth % 4] + (r - 8) * 0.4, r + 31);
  const wide = () => all.reduce((sum, { r }, nth) => sum + (2 * (r + 3.3)) / round(farOf(r, nth)), 0.12);
  while (wide() > 6.1) ring += 2;
  return all.flatMap((village, nth) => {
    const far = farOf(village.r, nth),
      half = (village.r + 3.3) / round(far),
      turn = nth % 2 ? right + half : left - half;
    if (nth % 2) right += half * 2;
    else left -= half * 2;
    const [hx, hz] = polar(turn, far),
      hc = Math.cos(turn),
      hs = Math.sin(turn);
    return village.camps.map(({ team, nth: own, r }, i) => {
      const [u, v] = village.spots[i],
        [x, z] = [hx + u * hc + v * hs, hz - u * hs + v * hc],
        around = Math.atan2(x, z),
        c = Math.cos(around),
        s = Math.sin(around);
      /** From the camp's own view (aside, towards the front) to the map. */
      const at = (a, b) => [x + a * c + b * s, z - a * s + b * c];
      return { team, nth: own, turn: around, far: Math.hypot(x, z), x, z, r, at, seats: new Map(), places: [], village: { key: village.key, x: hx, z: hz, r: village.r, turn, alone: village.camps.length === 1 } };
    });
  });
}

/** Gives everybody of a team a place for their tool. Whoever has one keeps it, and somebody new gets a free one. */
export function seat(one) {
  const { team, nth, turn, at, seats } = one,
    begin = hash(nth, 81) * 6.283,
    here = new Set(team.steps.map(({ id }) => id));
  for (const id of seats.keys()) if (!here.has(id)) seats.delete(id);
  const taken = new Set(seats.values());
  let free = 0;
  for (const { id } of team.steps)
    if (!seats.has(id)) {
      while (taken.has(free)) free += 1;
      seats.set(id, free);
      taken.add(free);
    }
  // Like the seeds of a sunflower, with a bit of disorder: always room to walk, never in rows. The middle stays free.
  one.places = team.steps.map((step) => {
    const i = seats.get(step.id),
      n = i + 2.1,
      a = begin + i * 2.39996,
      d = 2.4 * Math.sqrt(n) + (hash(i, nth + 7) - 0.5) * 1.1,
      [px, pz] = at(Math.cos(a) * d, Math.sin(a) * d);
    return { step, x: px, z: pz, turn: turn + (hash(i, nth + 31) - 0.5) * 0.9 };
  });
  return one.places;
}

export function camp({ team, nth, turn, x, z, r, at, places }, scene) {
  const all = new THREE.Group(),
    kit = new Kit(),
    [windows, beacons] = [new Kit(), new Kit()],
    [glow, beacon] = [lamp(WARM), lamp(team.colour)],
    { box, rod } = tools(kit),
    moves = new Map(),
    domes = [],
    solid = [];
  scene.add(all);
  for (const { step, x: px, z: pz, turn: by } of places) {
    const own = new THREE.Group();
    own.position.set(px, 0, pz);
    own.rotation.y = by;
    own.scale.setScalar(1.18);
    all.add(own);
    kit.from(px, 0, pz, by, 1.18);
    moves.set(step.id, (DESKS[step.desk] ?? DESKS.server)(tools(kit), own));
    solid.push([px + 0.45 * Math.cos(by) - 0.6 * Math.sin(by), pz - 0.45 * Math.sin(by) - 0.6 * Math.cos(by), 0.95]);
  }
  // The tent, with light inside, at the side of the ship.
  for (const [u, v, tall, by] of [
    [-r * 0.42, -r * 0.95, 2.2, 0.3],
    [r * 0.62, -r * 0.92, 1.65, -0.35],
    ...(r > 8.5 ? [[-r * 1.02, -r * 0.3, 1.6, 0.9]] : []),
  ]) {
    let more = 1,
      [tx, tz] = at(u, v);
    while (more < 1.6 && places.some((one) => Math.hypot(one.x - tx, one.z - tz) < tall + 1.9)) {
      more += 0.04;
      [tx, tz] = at(u * more, v * more);
    }
    kit.from(tx, 0, tz, turn + by);
    kit.add(bowl(tall), team.colour, [0, 0, 0], { size: [1.15, 1, 1] });
    for (const a of [-0.7, 0.7]) kit.add(hoop(tall * 1.01, 0.1, Math.PI), WHITE, [0, 0, 0], { turned: [0, a, 0], size: [1.12, 1, 1.05] });
    kit.add(hoop(tall * 1.05, 0.14), DARK, [0, 0.08, 0], { turned: [flat, 0, 0], size: [1.15, 1, 1] });
    box(1.05, 1.25, 0.5, DARK, 0, 0.6, tall * 0.86);
    windows.from(tx, 0, tz, turn + by).add(block(0.78, 1.05, 0.1), WARM, [0, 0.56, tall * 0.86 + 0.24]);
    rod(0.05, 0.05, 0.8, LIGHT, 0, tall + 0.3, 0);
    beacons.from(tx, 0, tz).add(ball(0.17, 8), WHITE, [0, tall + 0.75, 0]);
    solid.push([tx, tz, tall + 0.2]);
    domes.push({ x: tx, z: tz, tall });
  }
  // In the middle: a warm lamp to sit around, with a few crates.
  kit.from(x, 0, z, turn);
  rod(0.5, 0.62, 0.3, DARK, 0, 0.15, 0);
  for (let i = 0; i < 3; i += 1) rod(0.06, 0.06, 0.9, MID, Math.cos(i * 2.1) * 0.35, 0.6, Math.sin(i * 2.1) * 0.35);
  rod(0.42, 0.2, 0.22, GREY, 0, 1.08, 0);
  const fire = loose(all, [x, 0.55, z], ({ dot }) => {
    dot(0.28, "#ffb13d", 0, 0, 0, { lit: 2.2 });
    dot(0.17, "#fff2b8", 0, 0.14, 0, { lit: 2.6 });
  });
  solid.push([x, z, 0.6]);
  for (let i = 0; i < 5; i += 1) {
    const a = hash(i, nth + 50) * 6.283,
      [cx, cz] = at(Math.cos(a) * (r + 0.6), Math.sin(a) * (r + 0.4));
    kit.from(cx, 0, cz, a);
    if (i % 2) {
      rod(0.36, 0.36, 0.85, i > 2 ? ORANGE : "#4a9bff", 0, 0.42, 0);
      rod(0.37, 0.37, 0.12, LIGHT, 0, 0.5, 0);
    } else {
      box(0.8, 0.62, 0.7, FOIL, 0, 0.31, 0);
      box(0.82, 0.14, 0.72, "#8f561b", 0, 0.34, 0);
      if (i) box(0.55, 0.45, 0.5, LIGHT, 0.06, 0.84, 0, { turned: [0, 0.4, 0] });
    }
    solid.push([cx, cz, 0.5]);
  }
  kit.from();
  all.add(kit.mesh(), new THREE.Mesh(windows.shape(), glow), new THREE.Mesh(beacons.shape(), beacon));
  // Light rises from the domes while the team is at work.
  const motes = new THREE.InstancedMesh(white(block(0.2, 0.2, 0.2)), beacon, MOTES),
    mote = new THREE.Object3D();
  all.add(motes);
  let busy = new Set(),
    awake = false;
  return {
    group: all,
    places,
    domes,
    solid,
    /** Says whose tools are used now, and whether the team is at work at all. */
    work(ids, works) {
      busy = new Set(ids);
      awake = works;
      motes.visible = works;
    },
    moves(t) {
      for (const [id, move] of moves) move(t, busy.has(id));
      // At rest there is only an ember, dark windows, and a beacon that blinks now and then.
      fire.scale.setScalar(awake ? 1.2 + Math.sin(t * 9 + nth) * 0.16 : 0.6 + Math.sin(t * 1.4 + nth) * 0.06);
      tint(glow, WARM, awake ? 1.5 + Math.sin(t * 3.2 + nth) * 0.4 : 0.1);
      tint(beacon, team.colour, awake ? 1.5 + Math.sin(t * 7 + nth) * 0.9 : Math.sin(t * 0.9 + nth) > 0.93 ? 1.4 : 0.35);
      if (!awake) return;
      for (let i = 0; i < MOTES; i += 1) {
        const dome = domes[i % domes.length],
          u = (t * 0.28 + i / MOTES + nth * 0.13) % 1,
          a = i * 2.4 + t * 0.9;
        mote.position.set(dome.x + Math.cos(a) * (0.35 + u * 0.8), dome.tall + 0.5 + u * 4.6, dome.z + Math.sin(a) * (0.35 + u * 0.8));
        mote.rotation.y = a;
        mote.scale.setScalar(Math.sin(u * Math.PI));
        mote.updateMatrix();
        motes.setMatrixAt(i, mote.matrix);
      }
      motes.instanceMatrix.needsUpdate = true;
    },
  };
}
