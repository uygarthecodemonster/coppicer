// Everything the pages can ask about Claude Code. It only ever looks: what is
// removed here is only hidden here, and Claude Code's files stay as they are.
import type { RunEvent } from "../events.js";
import type { History } from "../history.js";
import type { Node } from "../overview.js";
import { onDay } from "../schedule.js";
import type { Store } from "../store.js";
import { asObject, asText } from "./files.js";
import type { AgentFact, Facts, SessionFact, SwarmFact } from "./facts.js";
import { titleOf } from "./log.js";
import { asOf, LEAD, nodeOf, pathOf, sessionRun, swarmEvents, swarmRun, watchedHistory, type WatchedRun, type WatchedStep } from "./views.js";

const REMOVED = "claude.removed";
const TICK_MS = 2000;
/** As many agents as the card of a session can show. */
const ON_CARD = 8;
/** How much of what everybody did is read along with a page. */
const FEED = 60;

export interface SessionLine {
  id: string;
  name: string;
  project: string;
  path: string;
  state: WatchedRun["state"];
  waitsFor: string | null;
  lastAt: string;
  agents: number;
  swarms: number;
  /** Only for sessions that are open. */
  live: { startedAt: string; atWork: number; tokens: number; now: string | null; nodes: Node[]; earlier: number } | null;
}

export interface ClaudeFeed {
  at: string;
  path: string;
  who: string;
  name: string;
  kind: "start" | "result" | "stopped";
  text: string;
}

export interface ClaudeHome {
  sessions: SessionLine[];
  removed: number;
  feed: ClaudeFeed[];
  today: { id: string; name: string; path: string; spans: { from: string; to: string | null; state: "working" | "done" | "stopped" }[] }[];
}

interface Passed {
  run: string;
  step: string;
  from: string;
  output: { title: string; data: unknown; size: number; at: string };
  files: never[];
}

const isOpen = (session: SessionFact): boolean => session.state !== "closed";
const busyIn = (agents: AgentFact[]): number => agents.filter(({ state }) => state === "working").length;

/** A result that is JSON in a text is shown as what it is. */
function unpacked(result: unknown): unknown {
  if (typeof result !== "string" || !/^\s*[{[]/.test(result)) return result;
  try {
    return JSON.parse(result) as unknown;
  } catch {
    return result;
  }
}

export class ClaudeWatch {
  private readonly listeners = new Set<() => void>();
  private timer: NodeJS.Timeout | null = null;
  private last = "";

  constructor(private readonly facts: Facts, private readonly store: Store) {}

  /** Calls back when something happened in Claude Code. It only looks while somebody listens. */
  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    if (!this.timer) {
      this.last = this.facts.pulse();
      this.timer = setInterval(() => {
        const pulse = this.facts.pulse();
        if (pulse === this.last) return;
        this.last = pulse;
        for (const tell of this.listeners) tell();
      }, TICK_MS);
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.close();
    };
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private removed(): Record<string, string> {
    return asObject(JSON.parse(this.store.note(REMOVED) ?? "{}")) as Record<string, string>;
  }

  /** Hidden until somebody works in it again. */
  remove(session: string, swarm: string | null): void {
    const found = this.find(session);
    if (!found) return;
    this.store.setNote(REMOVED, JSON.stringify({ ...this.removed(), [swarm ? `${session}/${swarm}` : session]: found.lastAt }));
  }

  restore(): void {
    this.store.setNote(REMOVED, null);
  }

  private sessions(): { shown: SessionFact[]; removed: number } {
    const removed = this.removed();
    const all = this.facts.sessions();
    const shown = all.filter(({ id, lastAt }) => !removed[id] || lastAt > removed[id]);
    const swarms = Object.keys(removed).filter((key) => key.includes("/") && all.some(({ id }) => key.startsWith(id))).length;
    return { shown, removed: all.length - shown.length + swarms };
  }

  private find(id: string): SessionFact | null {
    return this.facts.sessions().find((session) => session.id === id) ?? null;
  }

  private swarmsOf(session: SessionFact): SwarmFact[] {
    const removed = this.removed();
    return this.facts.swarms(session).filter(({ id }) => !removed[`${session.id}/${id}`]);
  }

  home(now: Date): ClaudeHome {
    const { shown, removed } = this.sessions();
    const midnight = onDay(now, "00:00").toISOString();
    const home: ClaudeHome = { sessions: [], removed, feed: [], today: [] };
    for (const session of shown) {
      const { id, name, project, lastAt, waitsFor } = session;
      const line = { id, name, project, lastAt, waitsFor, path: pathOf(id), state: session.archived && !isOpen(session) ? ("archived" as const) : session.state };
      if (!isOpen(session) && lastAt < midnight) {
        home.sessions.push({ ...line, ...this.facts.countOf(session), live: null });
        continue;
      }
      const [agents, swarms] = [this.facts.agents(session), this.swarmsOf(session)];
      const log = this.facts.logOf(session.log, "", "", { lead: true });
      const began = this.facts.turnOf(session);
      const run = sessionRun(session, log, agents, swarms, { most: ON_CARD, began });
      const [lead] = run.steps;
      home.sessions.push({
        ...line, agents: agents.length, swarms: swarms.length,
        live: !isOpen(session) ? null : {
          startedAt: began, atWork: busyIn(agents) + swarms.reduce((sum, swarm) => sum + busyIn(swarm.agents), 0) + (session.state === "working" ? 1 : 0),
          tokens: log.tokens, now: lead?.now ?? null, nodes: run.steps.map(nodeOf), earlier: run.earlier,
        },
      });
      home.feed.push(...feedOf(session, agents, swarms));
      home.today.push({
        id, name, path: pathOf(id),
        spans: [
          ...log.turns.map(({ from, to }, place) => ({ from, to: place === log.turns.length - 1 && session.state === "working" ? null : to, state: place === log.turns.length - 1 && session.state === "working" ? ("working" as const) : ("done" as const) })),
          ...[...agents, ...swarms].flatMap(({ startedAt, endedAt, state }) => (startedAt ? [{ from: startedAt, to: endedAt, state: state === "ok" ? ("done" as const) : state === "working" ? ("working" as const) : ("stopped" as const) }] : [])),
        ].filter(({ to }) => (to ?? now.toISOString()) >= midnight).map((span) => ({ ...span, from: span.from < midnight ? midnight : span.from })),
      });
    }
    home.today = home.today.filter(({ spans }) => spans.length > 0);
    home.feed = home.feed.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
    return home;
  }

  /** The page of a session, or of one of its swarms. */
  page(id: string, swarmId: string | null, options: { all?: boolean; at?: string | undefined }): { run: WatchedRun; tokens: number; endedAt: string | null; history: History; feed: RunEvent[] } | null {
    const session = this.find(id);
    if (!session) return null;
    const log = swarmId ? null : this.facts.logOf(session.log, id, LEAD, { lead: true, all: true });
    const swarm = swarmId ? this.facts.swarm(session, swarmId) : null;
    if (swarmId && !swarm) return null;
    const [agents, swarms] = swarm ? [swarm.agents, []] : [this.facts.agents(session), this.swarmsOf(session)];
    const run = swarm ? swarmRun(session, swarm) : sessionRun(session, log ?? this.facts.logOf(session.log, id, LEAD), agents, swarms, { ...options, began: this.facts.turnOf(session) });
    return {
      run: options.at ? asOf(run, options.at) : run, tokens: swarm?.tokens ?? log?.tokens ?? 0, endedAt: run.endedAt, history: watchedHistory(run, log),
      feed: this.everyone(run.id, agents, swarms, log?.events ?? [], options.at),
    };
  }

  /** What all of them did lately, one after the other. What an agent in a swarm did is said by the swarm. */
  private everyone(run: string, agents: AgentFact[], swarms: SwarmFact[], lead: RunEvent[], at = "9"): RunEvent[] {
    const did = (agent: AgentFact): RunEvent[] => this.facts.logOf(agent.log, "", agent.id).events;
    return [
      ...lead, ...agents.flatMap(did),
      ...swarms.flatMap((swarm) => (swarm.state === "working" ? swarm.agents.flatMap((agent) => did(agent).map((event) => ({ ...event, step: swarm.id, who: agent.id }) as RunEvent)) : swarmEvents(swarm, run, swarm.id))),
    ].filter((event) => event.at <= at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, FEED);
  }

  /** What one of them did, was told and handed back. */
  step(id: string, swarmId: string | null, stepId: string, at = "9"): { events: RunEvent[]; instructions: string | null; rules: never[]; inputs: Passed[]; output: Passed["output"] | null } | null {
    const session = this.find(id);
    if (!session) return null;
    const shown = this.page(id, swarmId, { all: true, at: at === "9" ? undefined : at })?.run;
    const step = shown?.steps.find((candidate) => candidate.id === stepId);
    if (!shown || !step) return null;
    const until = (events: RunEvent[]): RunEvent[] => events.filter((event) => event.at <= at).slice(-500);
    const full = (data: unknown): Passed["output"] | null => (step.output ? { ...step.output, title: titleOf(data) ?? step.output.title, data: unpacked(data) } : null);
    const swarm = swarmId ?? (stepId.startsWith("wf_") ? stepId : null);

    if (swarm && (stepId === LEAD || stepId === swarm)) {
      const fact = this.facts.swarm(session, swarm);
      const { script, result } = this.facts.scriptOf(session, swarm);
      return { events: fact ? until(swarmEvents(fact, shown.id, stepId)) : [], instructions: script, rules: [], inputs: [], output: full(result) };
    }
    if (stepId === LEAD) return { events: until(this.facts.logOf(session.log, id, LEAD, { lead: true, all: true }).events), instructions: null, rules: [], inputs: [], output: null };

    const agent = (swarmId ? this.facts.swarm(session, swarmId)?.agents : this.facts.agents(session))?.find((candidate) => candidate.id === stepId);
    // A phase that is still to come has nobody yet.
    if (!agent) return { events: [], instructions: "This phase hasn't begun yet.", rules: [], inputs: [], output: null };
    const log = this.facts.logOf(agent.log, shown.id, stepId, { all: true });
    const inputs = swarmId ? (shown.flow.find((candidate) => candidate.id === stepId)?.needs ?? []) : [];
    return {
      events: until(log.events), instructions: this.facts.taskOf(agent.log), rules: [],
      inputs: inputs.flatMap((need): Passed[] => {
        const from = shown.steps.find((candidate) => candidate.id === need);
        const data = swarmId && from?.output ? this.facts.resultOf(session, swarmId, need) : null;
        return from?.output ? [{ run: shown.id, step: need, from: from.title, output: { ...from.output, data: unpacked(data) }, files: [] }] : [];
      }),
      output: full((swarmId && this.facts.resultOf(session, swarmId, stepId)) || log.result),
    };
  }
}

function feedOf(session: SessionFact, agents: AgentFact[], swarms: SwarmFact[]): ClaudeFeed[] {
  const path = pathOf(session.id);
  const of = (who: AgentFact | SwarmFact, at: string, what: string): ClaudeFeed[] => {
    const base = { path: at, who: who.title, name: session.name };
    return [
      ...(who.startedAt ? [{ ...base, at: who.startedAt, kind: "start" as const, text: what }] : []),
      ...(who.endedAt && who.state === "ok" ? [{ ...base, at: who.endedAt, kind: "result" as const, text: who.result ?? "Finished" }] : []),
      ...(who.endedAt && who.state === "failed" ? [{ ...base, at: who.endedAt, kind: "stopped" as const, text: "Was stopped" }] : []),
    ];
  };
  return [
    ...agents.flatMap((agent) => of(agent, `${path}/${agent.id}`, asText(agent.role) ?? "Agent")),
    ...swarms.flatMap((swarm) => [...of(swarm, `${path}/${swarm.id}`, `${swarm.agents.length} agents`), ...(swarm.state === "working" ? swarm.agents.flatMap((agent) => of(agent, `${path}/${swarm.id}/${agent.id}`, agent.phase ?? "Agent")) : [])]),
  ];
}

export type { WatchedRun, WatchedStep };
