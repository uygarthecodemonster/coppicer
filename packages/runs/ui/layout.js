// Where everything goes on a map: pure arithmetic, so it can be tested without a browser.

export const UNIT = { width: 222, height: 138, gapX: 66, gapY: 28, gapRow: 80, pad: 44 };
export const CHIP = { width: 84, height: 26, gapX: 22, gapY: 8, gapRow: 26, pad: 6 };
const MAX_CREW = 4;
const CREW_LINE = 21;

/** Helpers hang under the card of the step that sent them out. */
export const crewOf = (step) => step.helpers.slice(0, step.helpers.length > MAX_CREW ? MAX_CREW - 1 : MAX_CREW);
export function unitHeight(step) {
  const lines = Math.min(step.helpers.length, MAX_CREW);
  return UNIT.height + (lines > 0 ? lines * CREW_LINE + 9 : 0);
}

function layersOf(steps) {
  const layers = new Map();
  const find = (step) => {
    if (!layers.has(step.id)) {
      const before = steps.filter(({ id }) => step.needs.includes(id)).map(find);
      layers.set(step.id, before.length > 0 ? Math.max(...before) + 1 : 0);
    }
    return layers.get(step.id);
  };
  steps.forEach(find);
  return layers;
}

const mean = (numbers) => numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
const middle = (node) => node.y + node.height / 2;

/** Puts the nodes of one column as close to where they want to be as their order allows. */
function settle(nodes, wishes, gap) {
  let floor = -Infinity;
  const drift = [];
  for (const [index, node] of nodes.entries()) {
    const wish = wishes[index] - node.height / 2;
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
export function flow(steps, columns, size = UNIT, heightOf = () => size.height) {
  const layers = layersOf(steps);
  const depth = Math.max(0, ...layers.values()) + 1;
  const nodes = steps.map((step) => ({ id: step.id, step, layer: layers.get(step.id), height: heightOf(step) }));
  const lanes = new Map();
  for (const step of steps) {
    const last = Math.max(0, ...steps.filter(({ needs }) => needs.includes(step.id)).map(({ id }) => layers.get(id)));
    for (let layer = layers.get(step.id) + 1; layer < last; layer += 1) {
      const lane = { id: `${step.id}@${layer}`, step: null, layer, height: size.gapY / 2 };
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
    const span = Math.min(size.height, node.height);
    return node.y + (span * (arriving.indexOf(wire) + 1)) / (arriving.length + 1);
  };
  const leave = (node) => node.y + (node.step ? Math.min(size.height, node.height) : node.height) / 2;

  return {
    width: 2 * size.pad + Math.min(columns, depth) * (size.width + size.gapX) - size.gapX,
    height: top - size.gapRow + size.pad,
    rows,
    nodes: nodes.filter((node) => node.step).map(({ id, x, y, height, layer }) => ({ id, x, y, height, width: size.width, layer, row: Math.floor(layer / columns) })),
    wires: wires.map((wire) => {
      const points = [[wire.way[0].x + size.width, leave(wire.way[0])]];
      wire.way.slice(1).forEach((node, index) => {
        const before = wire.way[index];
        const y = node.step ? port(wire) : leave(node);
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
        points.push([node.x + (node.step ? 0 : size.width), y]);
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

/** More people than this stand in columns, or the map would get wider and wider. */
const SIDE_BY_SIDE = 5;
const RAIL = 24;

/** A team as columns. Who has an own team gets a column alone, and a group never shares one with another. */
function columnsOf(team, isLead) {
  if (team.length <= SIDE_BY_SIDE) return team.map((step) => [step]);
  // A screen is wide, so the columns are short.
  const deep = Math.max(2, Math.ceil(Math.sqrt(team.length * 0.35)));
  const columns = [];
  for (const step of team) {
    const last = columns.at(-1);
    if (last && last.length < deep && !isLead(step) && !isLead(last[0]) && last[0].group === step.group) last.push(step);
    else columns.push([step]);
  }
  return columns;
}

/** Who answers to whom. `you` stands above everyone who has no lead. */
export function tree(steps, heightOf = unitHeight, size = UNIT) {
  const nodes = [];
  const wires = [];
  const gap = 20;
  const levels = [{ top: size.pad, height: 46 }];
  const teamOf = (lead) => steps.filter(({ under }) => under === lead);
  const measure = (step, level) => {
    levels[level] ??= { top: 0, height: 0 };
    levels[level].height = Math.max(levels[level].height, heightOf(step));
    for (const member of teamOf(step.id)) measure(member, level + 1);
  };
  for (const step of teamOf(null)) measure(step, 1);
  for (const [index, level] of levels.entries()) if (index > 0) level.top = levels[index - 1].top + levels[index - 1].height + 58;

  let edge = size.pad + 70;
  const place = (id, height, level, team) => {
    const first = edge;
    const below = [];
    const members = columnsOf(team, ({ id: lead }) => teamOf(lead).length > 0).map(([step, ...others]) => {
      if (others.length > 0) edge += RAIL;
      const member = place(step.id, heightOf(step), level + 1, teamOf(step.id));
      let y = member.y + member.height + gap;
      for (const other of others) {
        const node = { id: other.id, x: member.x, y, width: size.width, height: heightOf(other), level: level + 1 };
        nodes.push(node);
        below.push(node);
        y += node.height + gap;
      }
      return member;
    });
    if (members.length === 0) edge += size.width + gap;
    const x = members.length > 0 ? (members[0].x + members.at(-1).x) / 2 : first;
    const node = { id, x, y: levels[level].top, width: size.width, height, level };
    nodes.push(node);
    const bus = levels[level].top + levels[level].height + 26;
    for (const member of members) {
      const [from, to] = [x + size.width / 2, member.x + size.width / 2];
      wires.push({ from: id, to: member.id, path: rounded([[from, node.y + height], [from, bus], [to, bus], [to, member.y]]) });
    }
    for (const member of below) {
      const [from, rail, to] = [x + size.width / 2, member.x - RAIL * 0.6, member.y + size.height / 2];
      wires.push({ from: id, to: member.id, path: rounded([[from, node.y + height], [from, bus], [rail, bus], [rail, to], [member.x, to]], 14) });
    }
    return node;
  };
  place("you", levels[0].height, 0, teamOf(null));
  return { width: edge - gap + size.pad, height: Math.max(...nodes.map((node) => node.y + node.height)) + size.pad, levels, nodes, wires };
}

export const zoomFor = (layout, width, height) => Math.min(1, width / layout.width, height / layout.height);

/** The number of rows that shows the most in the room there is. */
export function bestFlow(steps, roomWidth, roomHeight, size = UNIT, heightOf = unitHeight) {
  const [width, height] = [Math.max(80, roomWidth), Math.max(80, roomHeight)];
  const depth = Math.max(0, ...layersOf(steps).values()) + 1;
  let best = null;
  for (let rows = 1; rows <= Math.min(depth, 12); rows += 1) {
    const layout = flow(steps, Math.ceil(depth / rows), size, heightOf);
    const zoom = zoomFor(layout, width, height);
    if (!best || zoom > best.zoom * 1.06) best = { zoom, layout, columns: Math.ceil(depth / rows) };
  }
  // Room that is left over at the sides gives the wires more space.
  const spare = width / best.zoom - best.layout.width;
  if (spare <= 0 || best.columns < 2) return best.layout;
  return flow(steps, best.columns, { ...size, gapX: size.gapX + Math.min(size.gapX, spare / (best.columns - 1)) }, heightOf);
}
