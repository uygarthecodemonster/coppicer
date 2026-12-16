// The line of time under a run, and the one of the whole day.
import { html } from "./html.js";
import { counter } from "./words.js";

const ms = (value) => new Date(value).getTime();
const percent = (ratio) => `${(ratio * 100).toFixed(3)}%`;

/**
 * Time as a ratio from 0 to 1. A long wait in which nobody worked is drawn
 * short, because a run that waited all night would otherwise show nothing else.
 */
export function scaleOf(spans, from, to) {
  const start = ms(from);
  const end = Math.max(start + 1000, ms(to));
  const busy = [];
  for (const [a, b] of spans.map((span) => [ms(span.from), Math.min(end, span.to ? ms(span.to) : end)]).sort((x, y) => x[0] - y[0])) {
    const last = busy.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else busy.push([a, b]);
  }
  const work = busy.reduce((sum, [a, b]) => sum + b - a, 0) || end - start;
  const longest = Math.max(1500, work * 0.07);
  const pieces = [];
  const add = (a, b, length) => b > a && pieces.push({ a, b, at: 0, length, short: length < b - a });
  let at = start;
  for (const [a, b] of [...busy, [end, end]]) {
    add(at, a, Math.min(a - at, longest));
    add(a, b, b - a);
    at = b;
  }
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  let sum = 0;
  for (const piece of pieces) {
    piece.at = sum;
    sum += piece.length;
  }
  return {
    breaks: pieces.filter((piece) => piece.short).map((piece) => (piece.at + piece.length / 2) / total),
    ratio(time) {
      const value = Math.min(end, Math.max(start, ms(time)));
      const piece = pieces.find(({ b }) => value <= b) ?? pieces.at(-1);
      return (piece.at + ((value - piece.a) / (piece.b - piece.a)) * piece.length) / total;
    },
    time(ratio) {
      const wanted = Math.min(1, Math.max(0, ratio)) * total;
      const piece = pieces.find(({ at: begin, length }) => wanted <= begin + length) ?? pieces.at(-1);
      return new Date(piece.a + ((wanted - piece.at) / piece.length) * (piece.b - piece.a)).toISOString();
    },
  };
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600, 7200, 14_400, 43_200, 86_400];

/** The times above the lanes. None may touch the next, also where a long wait is drawn short. */
export function ticks(scale, from, to, narrow = false) {
  const apart = narrow ? 0.17 : 0.06;
  const seconds = (ms(to) - ms(from)) / 1000;
  const found = [];
  const step = STEPS.find((size) => seconds / size <= (narrow ? 5 : 12)) ?? seconds / 12;
  for (let second = 0; second <= seconds; second += step) {
    const at = scale.ratio(new Date(ms(from) + second * 1000));
    if (found.length === 0 || at - found.at(-1).at > apart) found.push({ at, second });
  }
  return found;
}

const LANE = 16;
const TOP = 20;
const MARKS = {
  output: html`<rect x="-3" y="-3" width="6" height="6"></rect>`,
  back: html`<path d="M4 -5L-4 0L4 5z"></path>`,
  ask: html`<circle r="4"></circle>`,
  stuck: html`<path d="M-4 -4L4 4M4 -4L-4 4"></path>`,
  you: html`<path d="M0 -5L5 0L0 5L-5 0z"></path>`,
};

/** One lane for each agent. Drawn in per cent, so it fits any width without being told. */
export function timeline({ steps, history, from, to, at, selected, scale, narrow }) {
  const height = TOP + steps.length * LANE + 4;
  const lane = new Map(steps.map((step, index) => [step.id, TOP + index * LANE]));
  return html`<ol class="lanes">${steps.map((step) => html`<li class="${step.id === selected && "chosen"}" title="${step.title}">${step.group && step.group !== step.title && html`<i>${step.group}</i> `}${step.title}</li>`)}</ol>
    <svg class="track" height="${height}" role="img" aria-label="When each agent worked">
      ${ticks(scale, from, to, narrow).map(({ at: place, second }) => html`<line class="tick" x1="${percent(place)}" x2="${percent(place)}" y1="14" y2="${height}"></line><text x="${percent(place)}" y="10" dx="3">${counter(second)}</text>`)}
      ${steps.map((step) => html`<line class="base" x1="0" x2="100%" y1="${lane.get(step.id) + LANE / 2}" y2="${lane.get(step.id) + LANE / 2}"></line>`)}
      ${scale.breaks.map((place) => html`<svg x="${percent(place)}" overflow="visible" class="gap"><path d="M-3 ${height}L3 14"></path></svg>`)}
      ${history.spans.map((span) => {
        const [a, b] = [scale.ratio(span.from), scale.ratio(span.to ?? to)];
        return html`<rect class="span ${span.result}" x="${percent(a)}" y="${lane.get(span.step) + 3}" width="${percent(Math.max(0.002, b - a))}" height="${LANE - 6}"></rect>`;
      })}
      ${history.marks.map((mark) => html`<svg class="mark ${mark.kind}" x="${percent(scale.ratio(mark.at))}" y="${lane.get(mark.step) + LANE / 2}" overflow="visible"><title>${mark.text}</title>${MARKS[mark.kind]}</svg>`)}
      <line class="head" x1="${percent(at ? scale.ratio(at) : 1)}" x2="${percent(at ? scale.ratio(at) : 1)}" y1="0" y2="${height}"></line>
    </svg>`;
}

/** All runs since midnight, what is still to come, and where the day is now. */
export function day({ workflows, today, claude }, now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const place = (time) => Math.min(1, Math.max(0, (ms(time) - midnight) / 86_400_000));
  const sessions = claude?.today ?? [];
  const height = TOP + (sessions.length + workflows.length) * LANE + 4;
  return html`<ol class="lanes">${[...sessions, ...workflows].map(({ name }) => html`<li title="${name}">${name}</li>`)}</ol>
    <svg class="track" height="${height}" role="img" aria-label="The runs of today">
      ${Array.from({ length: 24 }, (_, hour) => html`<line class="tick ${hour % 6 === 0 && "strong"}" x1="${percent(hour / 24)}" x2="${percent(hour / 24)}" y1="14" y2="${height}"></line>${hour % 2 === 0 && html`<text x="${percent(hour / 24)}" y="10" dx="3">${String(hour).padStart(2, "0")}</text>`}`)}
      ${sessions.map(({ path, spans }, index) => {
        const y = TOP + index * LANE;
        return html`<line class="base" x1="0" x2="100%" y1="${y + LANE / 2}" y2="${y + LANE / 2}"></line>
          <a href="${path}">${spans.map(({ from, to, state }) => html`<rect class="span ${state}" x="${percent(place(from))}" y="${y + 3}" width="${percent(Math.max(0.002, place(to ?? now) - place(from)))}" height="${LANE - 6}"></rect>`)}</a>`;
      })}
      ${workflows.map((workflow, index) => {
        const y = TOP + (sessions.length + index) * LANE;
        const next = workflow.next && ms(workflow.next) < midnight + 86_400_000 ? place(workflow.next) : null;
        return html`<line class="base" x1="0" x2="100%" y1="${y + LANE / 2}" y2="${y + LANE / 2}"></line>
          ${next !== null && html`<svg class="next" x="${percent(next)}" y="${y + LANE / 2}" overflow="visible"><circle r="4.5"></circle></svg>`}
          ${today.filter((run) => run.workflow === workflow.id).map((run) => {
            const [a, b] = [place(run.startedAt), place(run.endedAt ?? now)];
            return html`<a href="/r/${run.id}"><rect class="span ${run.state}" x="${percent(a)}" y="${y + 3}" width="${percent(Math.max(0.003, b - a))}" height="${LANE - 6}"></rect></a>`;
          })}`;
      })}
      <line class="head" x1="${percent(place(now))}" x2="${percent(place(now))}" y1="0" y2="${height}"></line>
    </svg>`;
}
