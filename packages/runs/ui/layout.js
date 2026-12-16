// Where everything goes on a map: pure arithmetic, so it can be tested without a browser.

export const UNIT = { width: 184, gapX: 44, gapY: 22, gapRow: 64, pad: 26 };
export const CHIP = { width: 84, gapX: 16, gapY: 6, gapRow: 18, pad: 4 };

/**
 * How much room an agent takes: its round token, `disc` wide, with its words
 * under it. Whoever works is bigger than whoever is done, so the eye finds the work.
 */
export const SIZES = {
  hub: { width: 208, height: 162, disc: 88 },
  team: { width: 176, height: 182, disc: 100 },
  busy: { width: 190, height: 142, disc: 62 },
  calm: { width: 164, height: 78, disc: 36 },
  echo: { width: 130, height: 62, disc: 24 },
  /** In a big team, whoever is done or waits has only a name. */
  small: { width: 112, height: 50, disc: 28 },
  chip: { width: 84, height: 43, disc: 26 },
};

/** Which column everybody stands in. If one would hold more than `most`, it becomes two or more next to each other. */
function layersOf(steps, most = Infinity) {
  const layers = new Map();
  const find = (step) => {
    if (!layers.has(step.id)) {
      const before = steps.filter(({ id }) => step.needs.includes(id)).map(find);
      layers.set(step.id, before.length > 0 ? Math.max(...before) + 1 : 0);
    }
    return layers.get(step.id);
  };
  steps.forEach(find);
  let shift = 0;
  const placed = new Map();
  for (let layer = 0; placed.size < steps.length; layer += 1) {
    const same = steps.filter(({ id }) => layers.get(id) === layer);
    const parts = Math.max(1, Math.ceil(same.length / most));
    same.forEach(({ id }, index) => placed.set(id, layer + shift + Math.floor((index * parts) / same.length)));
    shift += parts - 1;
  }
  return placed;
}

const mean = (numbers) => numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
/** Wires go to the token of an agent, not to the middle of its words. */
const middle = (node) => node.y + node.mid;

/** Puts the nodes of one column as close to where they want to be as their order allows. */
function settle(nodes, wishes, gap) {
  let floor = -Infinity;
  const drift = [];
  for (const [index, node] of nodes.entries()) {
    const wish = wishes[index] - node.mid;
    node.y = Math.max(wish, floor);
    drift.push(node.y - wish);
    floor = node.y + node.height + gap;
  }
  const back = mean(drift);
  for (const node of nodes) node.y -= back;
}

/** A path with round corners through points that are connected at right angles. A small step to the side becomes a gentle bend. */
export function rounded(points, radius = 22) {
  const clean = points.filter(([x, y], index) => index === 0 || x !== points[index - 1][0] || y !== points[index - 1][1]);
  const turns = clean.filter(([x, y], index) => {
    const [before, after] = [clean[index - 1], clean[index + 1]];
    return !before || !after || !((before[0] === x && after[0] === x) || (before[1] === y && after[1] === y));
  });
  const toward = ([x, y], [otherX, otherY], distance) => [x + Math.sign(otherX - x) * distance, y + Math.sign(otherY - y) * distance];
  const round = ([x, y]) => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
  return turns
    .map((point, index) => {
      const [before, after] = [turns[index - 1], turns[index + 1]];
      if (!before) return `M${round(point)}`;
      if (!after) return `L${round(point)}`;
      const far = (other) => Math.abs(other[0] - point[0]) + Math.abs(other[1] - point[1]);
      const [into, out] = [before, after].map((other) => Math.min(radius, far(other) / 2));
      return `L${round(toward(point, before, into))}Q${round(point)} ${round(toward(point, after, out))}`;
    })
    .join("");
}

/**
 * The flow of the work: from left to right by who needs whose result, in as
 * many rows as `columns` asks for. A result that is needed further on gets a
 * free lane past the steps in between.
 */
export function flow(steps, columns, size = UNIT, sizeOf = () => SIZES.calm, most = Infinity) {
  const layers = layersOf(steps, most);
  const depth = Math.max(0, ...layers.values()) + 1;
  const nodes = steps.map((step) => {
    const { height, disc } = sizeOf(step);
    return { id: step.id, step, layer: layers.get(step.id), height, disc, mid: disc / 2 };
  });
  const lanes = new Map();
  for (const step of steps) {
    const last = Math.max(0, ...steps.filter(({ needs }) => needs.includes(step.id)).map(({ id }) => layers.get(id)));
    for (let layer = layers.get(step.id) + 1; layer < last; layer += 1) {
      const lane = { id: `${step.id}@${layer}`, step: null, layer, height: size.gapY / 2, disc: 0, mid: size.gapY / 4 };
      lanes.set(lane.id, lane);
      nodes.push(lane);
    }
  }
  const find = (id) => lanes.get(id) ?? nodes.find((node) => node.id === id);
  const way = (from, to) => {
    const between = [];
    for (let layer = layers.get(from) + 1; layer < layers.get(to); layer += 1) between.push(find(`${from}@${layer}`));
    return [find(from), ...between, find(to)];
  };
  const wires = steps.flatMap((step) => steps.filter(({ id }) => step.needs.includes(id)).map(({ id }) => ({ from: id, to: step.id, way: way(id, step.id) })));
  const links = new Map(nodes.map((node) => [node, { before: new Set(), after: new Set() }]));
  for (const wire of wires) {
    wire.way.slice(1).forEach((node, index) => {
      links.get(node).before.add(wire.way[index]);
      links.get(wire.way[index]).after.add(node);
    });
  }

  const table = Array.from({ length: depth }, (_, layer) => nodes.filter((node) => node.layer === layer));
  for (let sweep = 0; sweep < 6; sweep += 1) {
    const side = sweep % 2 === 0 ? "before" : "after";
    for (const column of sweep % 2 === 0 ? table : [...table].reverse()) {
      const place = new Map(column.map((node, index) => {
        const near = [...links.get(node)[side]];
        return [node, near.length > 0 ? mean(near.map((other) => table[other.layer].indexOf(other) / table[other.layer].length)) : index / column.length];
      }));
      column.sort((a, b) => place.get(a) - place.get(b));
    }
  }

  const rowOf = (node) => Math.floor(node.layer / columns);
  for (const column of table) settle(column, column.map(() => 0), size.gapY);
  for (let pass = 0; pass < 8; pass += 1) {
    for (const column of table) {
      settle(column, column.map((node) => {
        const near = [...links.get(node).before, ...links.get(node).after].filter((other) => rowOf(other) === rowOf(node));
        return near.length > 0 ? mean(near.map(middle)) : middle(node);
      }), size.gapY);
    }
  }

  const rows = [];
  let top = size.pad;
  for (let row = 0; row * columns < depth; row += 1) {
    const own = nodes.filter((node) => rowOf(node) === row);
    const shift = top - Math.min(...own.map((node) => node.y));
    for (const node of own) {
      node.y = Math.round(node.y + shift);
      node.x = size.pad + (node.layer % columns) * (size.width + size.gapX);
    }
    const bottom = Math.max(...own.map((node) => node.y + node.height));
    rows.push({ top, bottom });
    top = bottom + size.gapRow;
  }

  // Wires of the same sender share a track, and different senders never do.
  const track = (layer, from) => {
    const senders = [...new Set(wires.filter((wire) => wire.way.some((node, index) => node.layer === layer && index < wire.way.length - 1)).map((wire) => wire.from))];
    return (senders.indexOf(from) + 1) / (senders.length + 1);
  };
  const port = (wire) => {
    const node = wire.way.at(-1);
    const arriving = wires.filter(({ to }) => to === wire.to).sort((a, b) => middle(a.way.at(-2)) - middle(b.way.at(-2)));
    const span = node.disc * 0.6;
    return middle(node) + span * ((arriving.indexOf(wire) + 1) / (arriving.length + 1) - 0.5);
  };
  /** Where the edge of the round token is, at a height. */
  const edge = (node, y, side) => node.x + size.width / 2 + side * (Math.sqrt(Math.max(0, (node.disc / 2) ** 2 - (y - middle(node)) ** 2)) + 3);

  return {
    width: 2 * size.pad + Math.min(columns, depth) * (size.width + size.gapX) - size.gapX,
    height: top - size.gapRow + size.pad,
    rows,
    nodes: nodes.filter((node) => node.step).map(({ id, x, y, height, disc, layer }) => ({ id, x, y, height, width: size.width, disc, layer, row: Math.floor(layer / columns) })),
    wires: wires.map((wire) => {
      const points = [[edge(wire.way[0], middle(wire.way[0]), 1), middle(wire.way[0])]];
      wire.way.slice(1).forEach((node, index) => {
        const before = wire.way[index];
        const y = node.step ? port(wire) : middle(node);
        const part = track(before.layer, wire.from);
        const same = rowOf(before) === rowOf(node);
        // After the last column of a row there is only the margin to turn in.
        const right = before.x + size.width + part * (same ? size.gapX : Math.min(size.gapX, size.pad));
        if (same) points.push([right, points.at(-1)[1]], [right, y]);
        else {
          const channel = rows[rowOf(before)].bottom + size.gapRow * (0.35 + 0.4 * part);
          const left = node.x - size.pad * 0.8 * (1 - part * 0.7);
          points.push([right, points.at(-1)[1]], [right, channel], [left, channel], [left, y]);
        }
        points.push([node.step ? edge(node, y, -1) : node.x + size.width, y]);
      });
      return { from: wire.from, to: wire.to, path: rounded(points, Math.min(22, size.gapX / 2.6)) };
    }),
  };
}

/** The way back of work that wasn't good enough, under the cards. */
export function returnPath(layout, from, to, size = UNIT) {
  const [start, end] = [from, to].map((id) => layout.nodes.find((node) => node.id === id));
  if (!start || !end) return null;
  const below = start.row === end.row;
  const channel = layout.rows[end.row].bottom + size.gapRow * 0.2;
  const [left, right] = [start.x + size.width / 2 - 24, end.x + size.width / 2 + 24];
  return rounded([[left, below ? start.y + start.height : start.y], [left, channel], [right, channel], [right, end.y + end.height]]);
}

const overlap = (a, b, gap) => Math.abs(a.x - b.x) < (a.width + b.width) / 2 + gap && Math.abs(a.y - b.y) < (a.height + b.height) / 2 + gap;

const NEAREST = 14;
const TURN = Math.PI * 2;

/** Walks round the ellipse once and gives everybody the first free place. Null if they don't all fit. */
function walk(team, hub, [a, b], start, gap) {
  const placed = [];
  let angle = start;
  for (const { width, height, disc } of team) {
    let spot;
    do {
      if (angle > start + TURN) return null;
      spot = { x: a * Math.cos(angle), y: b * Math.sin(angle), width, height, disc };
      angle += 0.025;
    } while (overlap(spot, hub, 22) || placed.some((other) => overlap(spot, other, gap)));
    placed.push(spot);
  }
  return placed;
}

/** The same, with as much air between them as there is. */
function spread(team, hub, ellipse, start) {
  let best = walk(team, hub, ellipse, start, NEAREST);
  if (!best) return null;
  let [low, high] = [NEAREST, 420];
  for (let pass = 0; pass < 7; pass += 1) {
    const gap = (low + high) / 2;
    const found = walk(team, hub, ellipse, start, gap);
    if (found) [best, low] = [found, gap];
    else high = gap;
  }
  return best;
}

/** How many wires from the lead run behind somebody else. */
function crossed(team, hub) {
  const token = ({ x, y, height, disc }) => [x, y - height / 2 + disc / 2];
  const [x1, y1] = token(hub);
  return team.filter((spot) => {
    const [x2, y2] = token(spot);
    return team.some((other) => {
      if (other === spot) return false;
      // The part of the wire that lies inside the other one's box.
      let [from, to] = [0, 1];
      for (const [start, way, low, high] of [[x1, x2 - x1, other.x - other.width / 2, other.x + other.width / 2], [y1, y2 - y1, other.y - other.height / 2, other.y + other.height / 2]]) {
        if (way === 0) {
          if (start < low || start > high) return false;
          continue;
        }
        const ends = [(low - start) / way, (high - start) / way];
        from = Math.max(from, Math.min(...ends));
        to = Math.min(to, Math.max(...ends));
      }
      return from < to;
    });
  }).length;
}

const boundsOf = (spots) => ({
  left: Math.min(...spots.map(({ x, width }) => x - width / 2)), right: Math.max(...spots.map(({ x, width }) => x + width / 2)),
  top: Math.min(...spots.map(({ y, height }) => y - height / 2)), bottom: Math.max(...spots.map(({ y, height }) => y + height / 2)),
});

/** A straight line from the edge of one token to the edge of another, or a bend past the ones in between. */
function spoke(from, to, centre) {
  const at = (node) => [node.x + node.width / 2, node.y + node.disc / 2];
  const [[x1, y1], [x2, y2]] = [at(from), at(to)];
  const round = (value) => Math.round(value * 10) / 10;
  const toward = ([x, y], [toX, toY], distance) => {
    const far = Math.hypot(toX - x, toY - y) || 1;
    return `${round(x + ((toX - x) / far) * distance)} ${round(y + ((toY - y) / far) * distance)}`;
  };
  if (!centre) return `M${toward([x1, y1], [x2, y2], from.disc / 2 + 4)}L${toward([x2, y2], [x1, y1], to.disc / 2 + 4)}`;
  const bend = [(x1 + x2) / 2 + (centre[0] - (x1 + x2) / 2) * 0.4, (y1 + y2) / 2 + (centre[1] - (y1 + y2) / 2) * 0.4];
  return `M${toward([x1, y1], bend, from.disc / 2 + 4)}Q${round(bend[0])} ${round(bend[1])} ${toward([x2, y2], bend, to.disc / 2 + 4)}`;
}

/** Everybody in `team` around the lead, as big as the room allows, with no wire behind somebody else if that's possible. */
function circle(team, centre, width, height) {
  const widest = Math.max(0, ...team.map((member) => member.width));
  const tallest = Math.max(0, ...team.map((member) => member.height));
  const least = { a: (centre.width + widest) / 2 + 46, b: (centre.height + tallest) / 2 + 8 };
  let best = null;
  for (const tall of [0, 0.45, 0.7, 0.85, 1, 1.2, 1.5, 2, 2.8, 4]) {
    for (const wide of [1, 1.25, 1.6, 2.1, 2.8]) {
      const ellipse = [least.a * wide, Math.max(1, least.b * tall)];
      // On a narrow page only the top and the bottom are used, so the width says nothing yet.
      const rough = Math.min(1, height / Math.max(centre.height + 40, 2 * ellipse[1] + 40));
      // On the left first, so a small team stands beside its lead and not under it.
      for (const start of [Math.PI, Math.PI * 1.15, Math.PI * 1.3, Math.PI * 1.5]) {
        if (best && rough < best.worth) continue;
        const spots = spread(team, centre, ellipse, start);
        if (!spots) continue;
        const { left, right, top, bottom } = boundsOf([centre, ...spots]);
        const zoom = Math.min(1, width / (right - left + 2 * UNIT.pad), height / (bottom - top + 2 * UNIT.pad));
        const worth = zoom * 0.93 ** crossed(spots, centre);
        if (!best || worth > best.worth * 1.02) best = { worth, spots };
      }
    }
  }
  return best?.spots ?? null;
}

/** More than this can't stand around one lead. The others wait in rows below. */
const ROUND = 18;

const inOrder = (members) => members.toSorted((a, b) => a.order - b.order);

/**
 * A team from above: the lead in the middle and everybody else around it.
 * `hub` and the members have an id and a size. The most important members come
 * first, and `order` says how they stand next to each other. A member that
 * answers to another member names it in `under`, and stands next to it.
 */
export function yard(hub, members, roomWidth, roomHeight) {
  const [width, height] = [Math.max(200, roomWidth), Math.max(200, roomHeight)];
  const centre = { ...hub, x: 0, y: 0 };
  const full = Math.min(ROUND, members.length);
  let best = null;
  for (const number of new Set([full, ...[14, 10, 7, 5].filter((few) => members.length > 9 && few < full)])) {
    const team = inOrder(members.slice(0, number));
    const below = members.slice(number);
    const cell = { width: Math.max(0, ...below.map((member) => member.width)) + NEAREST, height: Math.max(0, ...below.map((member) => member.height)) + NEAREST };
    for (const part of below.length > 0 ? [0.75, 0.5] : [1]) {
      const spots = team.length > 0 ? circle(team, centre, width, height * part) : [];
      if (!spots) continue;
      const bounds = boundsOf([centre, ...spots]);
      const ring = { width: bounds.right - bounds.left, height: bounds.bottom - bounds.top };
      for (let columns = below.length > 0 ? Math.min(below.length, Math.max(3, Math.floor(ring.width / cell.width))) : 0; columns <= below.length; columns += 1) {
        const rows = columns > 0 ? Math.ceil(below.length / columns) : 0;
        const size = { width: Math.max(ring.width, columns * cell.width) + 2 * UNIT.pad, height: ring.height + 2 * UNIT.pad + (rows > 0 ? rows * cell.height + 12 : 0) };
        const worth = Math.min(1, width / size.width, height / size.height) * 0.93 ** crossed(spots, centre);
        if (!best || worth > best.worth * 1.01) best = { worth, size, ring, bounds, team, spots, below, cell, columns };
      }
    }
  }
  const { size, ring, bounds, team, spots, below, cell, columns } = best;
  const shift = { x: (size.width - ring.width) / 2 - bounds.left, y: UNIT.pad - bounds.top };
  const place = ({ id, width: w, height: h, disc }, { x, y }) => ({ id, width: w, height: h, disc, x: Math.round(x - w / 2 + shift.x), y: Math.round(y - h / 2 + shift.y) });
  const middleNode = place(hub, centre);
  const around = team.map((member, index) => place(member, spots[index]));
  const left = (size.width - columns * cell.width) / 2;
  const rows = below.map(({ id, width: w, height: h, disc }, index) => ({
    id, width: w, height: h, disc,
    x: Math.round(left + (index % columns) * cell.width + (cell.width - w) / 2),
    y: Math.round(UNIT.pad + ring.height + 12 + NEAREST + Math.floor(index / columns) * cell.height),
  }));
  const at = new Map([middleNode, ...around].map((node) => [node.id, node]));
  const heart = [middleNode.x + hub.width / 2, middleNode.y + hub.disc / 2];
  const wires = team.map(({ id, under }) => {
    const lead = under !== hub.id ? at.get(under) : null;
    return { from: (lead ?? middleNode).id, to: id, path: spoke(lead ?? middleNode, at.get(id), lead ? heart : null) };
  });
  return { width: size.width, height: size.height, nodes: [middleNode, ...around, ...rows], wires };
}

export const zoomFor = (layout, width, height) => Math.min(1, width / layout.width, height / layout.height);

/** The number of rows, and of agents in a column, that shows the most in the room there is. */
export function bestFlow(steps, roomWidth, roomHeight, size = UNIT, sizeOf = () => SIZES.calm) {
  const [width, height] = [Math.max(80, roomWidth), Math.max(80, roomHeight)];
  const widest = (layers) => Math.max(0, ...[...layers.values()].map((layer, _, all) => all.filter((other) => other === layer).length));
  let best = null;
  for (const most of [Infinity, ...[8, 6, 5, 4, 3].filter((few) => few < widest(layersOf(steps)))]) {
    const depth = Math.max(0, ...layersOf(steps, most).values()) + 1;
    for (let rows = 1; rows <= Math.min(depth, most === Infinity ? 12 : 3); rows += 1) {
      const layout = flow(steps, Math.ceil(depth / rows), size, sizeOf, most);
      const zoom = zoomFor(layout, width, height);
      if (!best || zoom > best.zoom * (most === Infinity ? 1.06 : 1.15)) best = { zoom, layout, most, columns: Math.ceil(depth / rows) };
    }
  }
  // Room that is left over at the sides gives the wires more space.
  const spare = width / best.zoom - best.layout.width;
  if (spare <= 0 || best.columns < 2) return best.layout;
  return flow(steps, best.columns, { ...size, gapX: size.gapX + Math.min(size.gapX, spare / (best.columns - 1)) }, sizeOf, best.most);
}
