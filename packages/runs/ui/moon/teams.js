// What the Moon shows, worked out from what Coppicer knows: which camps there are, who lives in them, what they work with,
// and what is written above them. Only plain data goes in and comes out.
import { isOpen } from "../parts.js";
import { clock, count, needPath, nextLine, short, unitState } from "../words.js";

/** One for each workflow. Amber, coral and ice aren't here, because they say how the work goes. */
const COLOURS = ["#4a9bff", "#ff7ab8", "#a58cf0", "#5cc46a", "#f0825a", "#2fc9b4", "#b9d25a", "#d98ae8"];
const WATCHED = "#c9d4ee";
/** So many sessions of Claude Code have a camp, and so many of their agents live there. */
const SESSIONS = 3;
const CROWD = 12;

/** What somebody works with, by the words in their title and their role. The first one that fits is taken. */
const DESKS = [
  ["battery", /budget|energy|limit|token|quota/],
  ["judge", /critic|judge|gate|approv|review|check|verif|test/],
  ["lab", /fact|research|analy|experiment|diagnos/],
  ["telescope", /scout|search|find|explor|watch|look for|trend/],
  ["voice", /voice|speak|narrat|record/],
  ["speaker", /sound|music|audio/],
  ["camera", /direct|camera|shoot|photo|scene|picture|thumbnail|cover/],
  ["reel", /film|video|render|cut|edit/],
  ["printer", /draft|print|sketch|draw/],
  ["counter", /count|measur|number|metric|statistic/],
  ["shelf", /report|book|archiv|librar|shelf|log|histor|memory/],
  ["desk", /writ|script|text|story|author|caption|plan/],
  ["dish", /connect|network|signal|mail|message|alert|notif/],
  ["server", /upload|deploy|server|build|publish|post|push|save|store/],
  ["screen", /page|site|web|screen|phone|computer|app|view/],
  ["lens", /eye|detect|inspect|quality|bug/],
];
const REST = ["desk", "screen", "lab", "server", "lens", "shelf", "counter", "dish"];
const number = (text) => [...text].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) >>> 0, 7);

export function deskOf({ id, title, role }) {
  for (const text of [title, role]) {
    const hit = DESKS.find(([, words]) => words.test(String(text ?? "").toLowerCase()));
    if (hit) return hit[0];
  }
  return REST[number(id) % REST.length];
}

const STATES = { asking: "ask", stuck: "wrong", working: "live", failed: "live", consulting: "live", ok: "done", skipped: "done" };
export const stateOf = (step, run) => STATES[unitState(step, run).kind] ?? "todo";

const cut = (text, most = 36) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);
const doing = (step) => step.ask?.question ?? step.now ?? (step.state === "stuck" ? step.reason : null) ?? "";

const personOf = (step, run) => ({ id: step.id, title: step.title, role: step.role, desk: deskOf(step), code: step.by === "code", state: stateOf(step, run), needs: step.needs ?? [], says: cut(doing(step)), map: step.map });

/** Workflows in an order that stays the same: one that goes on with the result of another one is its neighbour. */
export function neighbours(workflows) {
  const under = (id) => workflows.filter(({ after }) => after === id).flatMap((workflow) => [workflow, ...under(workflow.id)]);
  return workflows.filter(({ after }) => !after || !workflows.some(({ id }) => id === after)).flatMap((workflow) => [workflow, ...under(workflow.id)]);
}

/** Those who do something come first, and then the newest. */
function crowd(steps, run) {
  const [lead, ...rest] = steps;
  const order = { ask: 0, wrong: 0, live: 1 };
  const sorted = rest.toSorted((a, b) => (order[stateOf(a, run)] ?? 2) - (order[stateOf(b, run)] ?? 2) || String(b.startedAt).localeCompare(String(a.startedAt)));
  return lead ? [lead, ...sorted.slice(0, CROWD - 1)] : [];
}

/** Whether a team is at work at all. On the Moon, a colony that is moves in another way than one that rests. */
const awake = (run) => Boolean(run && isOpen(run) && !["paused", "pausing"].includes(run.state));

function lineOf(steps, run, rest) {
  if (run && !isOpen(run)) return { tone: "", sub: rest };
  const [ask, wrong] = ["ask", "wrong"].map((state) => steps.find((step) => step.state === state));
  if (ask) return { tone: "ask", sub: `${ask.title} needs you` };
  if (wrong) return { tone: "wrong", sub: `${wrong.title} is stuck` };
  if (run && ["paused", "pausing"].includes(run.state)) return { tone: "", sub: "Paused" };
  const live = steps.filter(({ state }) => state === "live");
  if (live.length === 0) return { tone: "", sub: rest };
  return { tone: "live", sub: live.length > 1 ? `${live.length} at work` : cut([live[0].title, live[0].says].filter(Boolean).join(": ")) };
}

/**
 * Every camp. `view` is the run on the screen, which may be an older one or an earlier moment of it, and `kept` are the
 * sessions that had a camp already: they keep it when they rest, or the Moon would be made again all the time.
 */
export function teamsOf(home, view, { show = "all", kept = [] } = {}) {
  const name = (id) => home.workflows.find((workflow) => workflow.id === id)?.name ?? id;
  const shown = view?.run ?? null;
  const own = neighbours(home.workflows).map((workflow, nth) => {
    const run = shown && !shown.watched && shown.workflow === workflow.id ? shown : null;
    const steps = (run?.steps ?? workflow.nodes).map((step) => personOf(step, run ?? workflow.run));
    const path = run ? `/r/${run.id}` : workflow.run ? `/r/${workflow.run.id}` : null;
    const last = workflow.run && !isOpen(workflow.run) && workflow.run.state !== "done" ? { failed: "Ended without a result", stopped: "Stopped" }[workflow.run.state] : null;
    return {
      id: workflow.id, name: workflow.name, colour: COLOURS[nth % COLOURS.length], steps, path, home: path ?? `/w/${workflow.id}`, workflow: workflow.id,
      run: run ?? workflow.run, awake: awake(run ?? workflow.run), tools: ["console", "telescope", "workshop", ...(workflow.shelf ? ["shelf"] : [])], stores: workflow.fills ?? null, ...lineOf(steps, run ?? workflow.run, last ?? nextLine(workflow, name)),
    };
  });
  if (show === "own") return own;
  const sessions = home.claude?.sessions ?? [];
  const looked = shown?.watched ? (shown.session?.id ?? shown.id) : null;
  const busy = sessions.filter(({ state }) => state === "working" || state === "asking").map(({ id }) => id);
  const wanted = [...new Set([looked, ...kept, ...busy])].filter((id) => id && sessions.some((session) => session.id === id));
  // Whoever rests makes room for whoever works.
  const ranked = wanted.toSorted((a, b) => (a === looked || busy.includes(a) ? 0 : 1) - (b === looked || busy.includes(b) ? 0 : 1)).slice(0, SESSIONS);
  const watched = wanted.filter((id) => ranked.includes(id)).map((id) => {
    const session = sessions.find((one) => one.id === id);
    const run = looked === id ? shown : null;
    const all = run?.steps ?? session.live?.nodes ?? [];
    const steps = crowd(all.length > 0 ? all : [{ id: "lead", title: "Claude", role: "", by: "agent", needs: [], state: "ok" }], run).map((step) => personOf(step, run));
    const line = lineOf(steps, null, "Claude Code, rests");
    return { id: `c/${id}`, session: id, name: cut(session.name, 34), colour: WATCHED, room: CROWD, steps, path: run ? (run.path ?? `/c/${id}`) : session.path, home: session.path, run: null, awake: session.state === "working" || session.state === "asking", tools: ["telescope"], ...line, ...(session.state === "asking" ? { tone: "ask", sub: "Claude asks you" } : {}) };
  });
  return show === "claude" ? watched : [...own, ...watched];
}

/** The level goes up with the finished runs, and every next one needs a few more. */
export function levelOf(home) {
  const runs = home.workflows.reduce((sum, workflow) => sum + workflow.runs, 0);
  const level = Math.floor((1 + Math.sqrt(1 + (4 * runs) / 3)) / 2);
  const from = (at) => 3 * at * (at - 1);
  return { runs, level, left: from(level + 1) - runs, part: (runs - from(level)) / (from(level + 1) - from(level)) };
}

/** The next workflow that starts by itself. */
export const nextOf = (home) => home.workflows.filter(({ next, on }) => next && on).toSorted((a, b) => a.next.localeCompare(b.next))[0] ?? null;

/** What stands around the ship: `at` is how far around it and how far from it. Each thing is one of Coppicer's buttons. */
export function thingsOf(home) {
  const needs = home.needs.length;
  const next = nextOf(home);
  const { level } = levelOf(home);
  return [
    { id: "needs", what: "tower", at: [-0.8, 24], size: 1.5, label: needs > 0 ? `${needs} need${needs === 1 ? "s" : ""} you` : "News", tone: needs > 0 ? "warm" : "", path: needs === 1 ? needPath(home.needs[0]) : null },
    { id: "teams", what: "lander", at: [1.13, 25], size: 1.4, label: "All teams" },
    { id: "find", what: "dish", at: [-1.52, 27], size: 1.7, label: "Search" },
    { id: "next", what: "rocket", at: [1.56, 26], size: 1.6, label: home.hold ? "Everything waits" : next ? `Next start ${clock(next.next)}` : "Today" },
    { id: "rules", what: "stone", at: [0.02, 34], size: 1.2, label: "Rules" },
    { id: "level", what: "garden", at: [0.4, 22.5], size: 1.15, label: `Level ${level}` },
    { id: "energy", what: "power", at: [-0.27, 22.5], size: 1.05, label: `${short(home.tokensToday)} tokens today` },
    { id: "hold", what: "no", at: [-0.085, 47], size: 1.25, turn: 0.1, label: home.hold ? "Continue all" : "Hold all" },
    { id: "map", what: "board", at: [0.07, 48], size: 1, label: "Flat map" },
    { id: "h1", what: "homes", at: [-2.3, 24], size: 1.5 },
    { id: "h2", what: "homes", at: [2.3, 24], size: 1.5 },
  ];
}

/** What the garden and the solar panels say. */
export function goodNews(home) {
  const { runs, level, left, part } = levelOf(home);
  const steps = home.today.length;
  return { level, part, lines: [`${count(runs, "run")} so far. ${left} more to level ${level + 1}.`, `${count(steps, "run")} today, with ${short(home.tokensToday)} tokens.`] };
}
