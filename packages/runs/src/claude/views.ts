// Turns what Claude Code did into the same shapes as a run of Coppicer, so the
// same map, timeline and log can show it. A session is a team with Claude as its
// lead; a swarm is a team that is led by its script.
import { blank, type Act, type HelperView, type RunEvent, type RunState, type RunView, type StepView } from "../events.js";
import type { History, Mark, Span } from "../history.js";
import type { Node } from "../overview.js";
import type { AgentFact, SessionFact, SwarmFact, WorkState } from "./facts.js";
import type { Log } from "./log.js";

export const LEAD = "lead";
/** A map with more cards than this can't be read. Older ones are counted instead. */
const SHOWN = 24;
const SHOWN_ALL = 120;

export interface WatchedStep extends StepView {
  /** Where the work is passed on: the lead, drawn again at that moment. It only exists in the flow of work. */
  opens?: string;
  /** What to say about it, when its state and result don't say it. */
  line?: string;
  /** The map of its own agents, for a swarm. */
  map?: string;
  /** It ended before the lead began with what it does now. */
  settled?: boolean;
  /** Those of the same group stand together in the chain of command. */
  group?: string | null;
}

export interface WatchedRun extends Omit<RunView, "state" | "steps"> {
  state: RunState | "rest" | "closed" | "archived";
  steps: WatchedStep[];
  /** The steps with the moments in between at which the lead passed things on. */
  flow: WatchedStep[];
  /** The address of its page. */
  path: string;
  watched: "session" | "swarm";
  session: { id: string; name: string; project: string; path: string };
  about: string | null;
  lastAt: string;
  agents: number;
  swarms: number;
  /** How many older ones are left out. */
  earlier: number;
}

// Nobody tries a stopped agent again, so it isn't "failed" in the sense of a run.
const STATES: Record<WorkState, StepView["state"]> = { todo: "todo", working: "working", ok: "ok", failed: "skipped" };

function stepOf(id: string, fact: { title: string; state: WorkState; startedAt: string | null; endedAt: string | null; tokens: number; result: string | null; size: number }, more: Partial<WatchedStep>): WatchedStep {
  return {
    ...blank({ id, title: fact.title, role: "", by: "agent", model: null, needs: [], under: LEAD, once: false }),
    state: STATES[fact.state], attempt: fact.state === "todo" ? 0 : 1, worked: fact.state === "ok",
    startedAt: fact.startedAt, endedAt: fact.endedAt, tokens: fact.tokens,
    reason: fact.state === "failed" ? "It was stopped before it was done" : null,
    output: fact.state === "ok" ? { title: fact.result ?? "Finished", data: null, size: fact.size, at: fact.endedAt ?? fact.startedAt ?? "" } : null,
    ...more,
  };
}

const modelName = (model: string | null): string | null => /(fable|opus|sonnet|haiku)/i.exec(model ?? "")?.[1]?.toLowerCase() ?? model;

const agentStep = (agent: AgentFact, more: Partial<WatchedStep> = {}): WatchedStep =>
  stepOf(agent.id, agent, { role: agent.role ?? "Agent", model: modelName(agent.model), now: agent.now, acts: agent.acts, ...more });

const helperOf = (agent: AgentFact): HelperView => ({
  who: agent.id, title: agent.title, task: agent.phase ?? agent.role ?? "", state: agent.state === "ok" ? "ok" : agent.state === "failed" ? "failed" : "working", now: agent.now, act: (agent.acts.at(-1) ?? "t") as Act, report: agent.result,
  startedAt: agent.startedAt ?? "", endedAt: agent.endedAt,
});

const several = (number: number, one: string): string => `${number} ${one}${number === 1 ? "" : "s"}`;

function swarmStep(swarm: SwarmFact, path: string): WatchedStep {
  const done = swarm.agents.filter(({ state }) => state === "ok").length;
  const at = swarm.agents.find(({ state }) => state === "working");
  return stepOf(swarm.id, swarm, {
    role: `Swarm, ${several(swarm.agents.length, "agent")}`, by: "code", helpers: swarm.agents.map(helperOf), done, total: swarm.agents.length, map: `${path}/${swarm.id}`,
    now: at ? (at.phase ? `${at.phase}: ${at.title}` : at.title) : null, acts: swarm.agents.map(() => "a").join("").slice(-48),
  });
}

const startOf = (step: StepView): string => step.startedAt ?? "9";
const endOf = (step: StepView): string => step.endedAt ?? "9";
const byStart = (a: StepView, b: StepView): number => startOf(a).localeCompare(startOf(b));

/** Those whose result went on. If everybody was stopped, the order still has to show. */
const handedOn = (steps: WatchedStep[]): string[] => {
  const done = steps.filter(({ state }) => state !== "skipped");
  return (done.length > 0 ? done : steps).map(({ id }) => id);
};

/** The lead at an earlier moment: it took the results of some and sent out others. */
function echo(lead: WatchedStep, place: number, from: WatchedStep[], to: WatchedStep[], title = lead.title): WatchedStep {
  const results = from.filter(({ state }) => state === "ok").length;
  const begun = to.some(({ state }) => state !== "todo");
  const line = !begun ? `Waits for ${several(from.length, "result")}` : [from.length > 0 && `Takes ${several(results, "result")}`, to.length > 0 && `${from.length > 0 ? "sends" : "Sends"} out ${to.length}`].filter(Boolean).join(", ");
  const at = to.map(startOf).sort()[0] ?? null;
  return {
    ...blank({ id: `${lead.id}@${place}`, title, role: "", by: lead.by, model: null, needs: handedOn(from), under: null, once: false }),
    opens: lead.id, line, state: begun ? "ok" : "todo", startedAt: begun ? at : null, endedAt: begun ? at : null,
  };
}

/** Who worked at the same time stands together, and everyone's result goes back to the session before the next ones begin. */
function flowOfSession(lead: WatchedStep, work: WatchedStep[]): WatchedStep[] {
  if (work.length === 0) return [lead];
  const waves: WatchedStep[][] = [];
  let end = "";
  for (const step of work) {
    const wave = waves.at(-1);
    if (wave && startOf(step) < end) wave.push(step);
    else waves.push([step]);
    end = [end, endOf(step)].sort().at(-1) ?? end;
  }
  const flow: WatchedStep[] = [];
  let before: WatchedStep[] = [];
  for (const [place, wave] of waves.entries()) {
    const hub = echo(lead, place, before, wave);
    before = wave.map((step) => ({ ...step, needs: [hub.id] }));
    flow.push(hub, ...before);
  }
  return [...flow, { ...lead, needs: handedOn(before) }];
}

/**
 * The phases of a swarm from left to right. "verify: login" got the result of
 * "review: login", which the same name shows. Everything else went through the script.
 */
function flowOfSwarm(lead: WatchedStep, phases: WatchedStep[][]): WatchedStep[] {
  const [first = []] = phases;
  const hub = echo(lead, 0, [], first);
  let before = first.map((step) => ({ ...step, needs: [hub.id] }));
  const flow = [hub, ...before];
  const passed = new Set<string>();
  for (const [place, phase] of phases.slice(1).entries()) {
    const ready = (step: WatchedStep) => flow.filter((other) => !other.opens && other.title === step.title && endOf(other) <= startOf(step)).slice(-1);
    const own = new Map(phase.map((step) => [step.id, ready(step)]));
    const through = phase.filter((step) => own.get(step.id)?.length === 0);
    const open = before.filter(({ id }) => ![...own.values()].flat().some((other) => other.id === id));
    const middle = through.length > 0 ? [echo(lead, place + 1, open.length > 0 ? open : before, through)] : [];
    const next = phase.map((step) => ({ ...step, needs: own.get(step.id)?.length ? (own.get(step.id) ?? []).map(({ id }) => id) : middle.map(({ id }) => id) }));
    for (const step of [...middle, ...next]) for (const id of step.needs) passed.add(id);
    flow.push(...middle, ...next);
    before = [...next, ...before.filter(({ id }) => !passed.has(id))];
  }
  return [...flow, { ...lead, needs: handedOn(before) }];
}

export const pathOf = (session: string, swarm?: string): string => `/c/${session}${swarm ? `/${swarm}` : ""}`;

function frame(id: string, name: string, startedAt: string, path: string, lastSignAt: string): Omit<WatchedRun, "state" | "steps" | "flow" | "watched" | "session" | "about" | "lastAt" | "agents" | "swarms" | "earlier"> {
  return { id, workflow: id, name, path, trigger: "hand", choice: null, due: null, source: null, why: null, reason: null, startedAt, endedAt: null, lastSignAt, hold: null, answers: {}, picked: {}, backs: [], rounds: {}, handoffs: 0, saved: [] };
}

const brief = (session: SessionFact) => ({ id: session.id, name: session.name, project: session.project, path: pathOf(session.id) });

export function sessionRun(session: SessionFact, log: Log, agents: AgentFact[], swarms: SwarmFact[], options: { all?: boolean; most?: number; began?: string } = {}): WatchedRun {
  const path = pathOf(session.id);
  const began = options.began ?? log.turns.at(-1)?.from ?? session.lastAt;
  const parents = new Map(agents.map(({ id, parent }) => [id, parent]));
  const everyone = [...agents.map((agent) => agentStep(agent)), ...swarms.map((swarm) => swarmStep(swarm, path))].sort(byStart);
  const most = options.all ? SHOWN_ALL : (options.most ?? SHOWN);
  const newest = new Set([...everyone.filter(({ state }) => state === "working"), ...[...everyone].reverse()].slice(0, Math.max(most, 0)).map(({ id }) => id));
  const work = everyone.filter(({ id }) => newest.has(id)).map((step) => {
    const parent = parents.get(step.id);
    return { ...step, under: parent && newest.has(parent) ? parent : LEAD, settled: step.endedAt !== null && step.endedAt < began };
  });
  const open = session.state === "working" || session.state === "asking";
  const lead: WatchedStep = {
    ...blank({ id: LEAD, title: "Claude", role: "Leads the session", by: "agent", model: modelName(log.model), needs: [], under: null, once: false }),
    state: open ? "working" : "ok", attempt: 1, worked: true, startedAt: began, endedAt: open ? null : (log.turns.at(-1)?.to ?? session.lastAt), tokens: log.tokens,
    now: open ? (log.now ?? "Thinks") : null, acts: log.acts, line: open ? undefined : session.state === "rest" ? "Done for now. Your turn." : "Closed",
    ask: session.state === "asking" ? { key: "", question: session.waitsFor ?? "It waits for you", options: [], at: session.lastAt } : null,
  };
  return {
    ...frame(session.id, session.name, [log.turns[0]?.from, work[0]?.startedAt].filter((at) => typeof at === "string").sort()[0] ?? session.lastAt, path, session.lastAt),
    watched: "session", state: session.archived && !open ? "archived" : session.state, session: brief(session), about: null, lastAt: session.lastAt, endedAt: open ? null : session.lastAt,
    steps: [lead, ...work], flow: flowOfSession(lead, work), agents: agents.length, swarms: swarms.length, earlier: everyone.length - work.length,
    handoffs: everyone.filter(({ output }) => output).length,
  };
}

export function swarmRun(session: SessionFact, swarm: SwarmFact): WatchedRun {
  const path = pathOf(session.id, swarm.id);
  const work = swarm.agents.map((agent) => agentStep(agent, { role: agent.role ?? agent.phase ?? "Agent", group: agent.phase }));
  const known = new Set(swarm.phases);
  const phases = [...swarm.phases.map((phase) => work.filter(({ group }) => group === phase)), work.filter(({ group }) => !group || !known.has(group))];
  // A planned phase without an agent is still to come.
  const steps = phases.map((phase, place) => {
    const title = swarm.phases[place];
    if (phase.length > 0 || !title || swarm.state !== "working") return phase;
    return [stepOf(`phase-${place}`, { title, state: "todo", startedAt: null, endedAt: null, tokens: 0, result: null, size: 0 }, { role: "Comes later", line: "Not begun yet", group: title })];
  }).filter((phase) => phase.length > 0);
  const lead = stepOf(LEAD, { ...swarm, title: "Script", tokens: 0 }, { role: "Leads the swarm", by: "code", under: null, now: "Waits for its agents", acts: swarm.agents.map(() => "a").join("").slice(-48), done: work.filter(({ state }) => state === "ok").length, total: work.length });
  return {
    ...frame(swarm.id, swarm.title, swarm.startedAt, path, session.lastAt),
    watched: "swarm", state: swarm.state === "working" ? "working" : swarm.state === "ok" ? "done" : "stopped", session: brief(session), about: swarm.about, lastAt: swarm.endedAt ?? session.lastAt, endedAt: swarm.endedAt,
    steps: [lead, ...steps.flat()], flow: steps.length > 0 ? flowOfSwarm(lead, steps) : [lead], agents: swarm.agents.length, swarms: 0, earlier: 0, handoffs: swarm.agents.filter(({ state }) => state === "ok").length,
  };
}

/** Everybody as they were at a moment. */
export function asOf(run: WatchedRun, at: string): WatchedRun {
  const then = (step: WatchedStep): WatchedStep => {
    if (step.startedAt === null || step.startedAt > at) return { ...blank(step), opens: step.opens, line: step.opens ? step.line : "Not begun yet", group: step.group, map: step.map };
    if (step.opens || (step.endedAt !== null && step.endedAt <= at)) return step;
    return { ...step, state: "working", output: null, endedAt: null, line: undefined, reason: null, now: step.now ?? "At work", done: null, total: null, helpers: step.helpers.filter(({ startedAt }) => startedAt <= at).map((helper) => ((helper.endedAt ?? "9") <= at ? helper : { ...helper, state: "working" as const })) };
  };
  return { ...run, steps: run.steps.map(then), flow: run.flow.map(then) };
}

export function watchedHistory(run: WatchedRun, log: Log | null): History {
  const spans = run.steps.filter(({ id, startedAt }) => startedAt !== null && !(log && id === LEAD)).map((step): Span => ({
    step: step.id, from: step.startedAt ?? "", to: step.endedAt, attempt: 1, result: step.state === "ok" ? "ok" : step.state === "working" ? "working" : "dropped",
  }));
  const marks = run.steps.flatMap((step): Mark[] => (step.output && !(log && step.id === LEAD) ? [{ step: step.id, at: step.output.at, kind: "output", text: step.output.title }] : []));
  if (log) {
    const busy = run.steps[0]?.state === "working";
    log.turns.forEach(({ from, to }, place) => spans.unshift({ step: LEAD, from, to: busy && place === log.turns.length - 1 ? null : to, attempt: 1, result: busy && place === log.turns.length - 1 ? "working" : "ok" }));
    for (const event of log.events) if (event.type === "message") marks.push({ step: LEAD, at: event.at, kind: "you", text: event.text });
  }
  return { spans, marks };
}

/** What a swarm or its script did: who it sent out and who reported back. */
export function swarmEvents(swarm: SwarmFact, run: string, step: string): RunEvent[] {
  let seq = 0;
  return swarm.agents
    .flatMap((agent): { at: string; body: RunEvent }[] => {
      const make = (at: string | null, body: object) => (at ? [{ at, body: { ...body, at, run, step, seq: 0 } as RunEvent }] : []);
      return [
        ...make(agent.startedAt, { type: "helper.started", who: agent.id, title: agent.title, task: agent.phase ?? agent.role ?? "" }),
        ...(agent.state === "ok" || agent.state === "failed" ? make(agent.endedAt, { type: "helper.ended", who: agent.id, ok: agent.state === "ok", report: agent.result }) : []),
      ];
    })
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ body }) => ({ ...body, seq: (seq += 1) }));
}

export const nodeOf = (step: WatchedStep): Node => ({
  id: step.id, title: step.title, role: step.role, by: step.by, model: step.model, needs: step.needs, under: step.under, once: false, state: step.state, asking: step.ask !== null, helpers: step.helpers.filter(({ state }) => state === "working").length,
  acts: step.acts ?? "", now: step.ask?.question ?? step.now, result: step.output?.title ?? null, startedAt: step.startedAt, endedAt: step.endedAt, map: step.map, done: step.done, total: step.total,
  ...(step.settled ? { settled: true } : {}),
});
