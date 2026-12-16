// What is in Claude Code's own folder: sessions, the agents they sent out, and
// the workflows ("swarms") whose agents work in phases. The format is Claude
// Code's and can change, so every field may be missing.
import { join } from "node:path";
import type { AppList } from "./app.js";
import { asList, asNumber, asObject, asText, asTime, beginning, changedAt, entries, lastRecords, readJson, Remembered, type Json } from "./files.js";
import { cut, plain, readLog, titleOf, type Log } from "./log.js";

export type WorkState = "todo" | "working" | "ok" | "failed";

export interface AgentFact {
  id: string;
  title: string;
  /** What kind of agent it is, or the rest of its label in a swarm. */
  role: string | null;
  phase: string | null;
  model: string | null;
  state: WorkState;
  startedAt: string | null;
  endedAt: string | null;
  tokens: number;
  now: string | null;
  acts: string;
  result: string | null;
  /** Characters of its result. */
  size: number;
  /** The agent that sent it out. Null for the session itself. */
  parent: string | null;
  log: string;
}

export interface SwarmFact {
  id: string;
  title: string;
  about: string | null;
  state: WorkState;
  startedAt: string;
  endedAt: string | null;
  phases: string[];
  agents: AgentFact[];
  tokens: number;
  result: string | null;
  size: number;
}

export interface SessionFact {
  id: string;
  name: string;
  project: string;
  /** "rest" is open and waits for the next message, "closed" has no program. */
  state: "working" | "asking" | "rest" | "closed";
  waitsFor: string | null;
  archived: boolean;
  lastAt: string;
  log: string;
  folder: string;
}

interface Live {
  status: string;
  waitsFor: string | null;
  name: string | null;
  folder: string | null;
  since: number;
  at: number;
}

/** An agent that was silent for this long isn't working anymore: its program was stopped. */
const SILENT_MS = 15 * 60_000;
const SESSION = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const words = (name: string): string => capital(name.replace(/[-_]+/g, " ").trim());

/** The folder that a person would call the project. Worktrees count as the project they were made from. */
export function projectOf(folder: string): string {
  const [main = folder] = folder.split(/[\\/]\.claude[\\/]worktrees[\\/]/);
  return main.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;
}

const isQuick = (records: Json[]): boolean => records.filter((record) => record.type === "assistant").length >= 4;

export class Facts {
  private readonly swarmsDone = new Remembered<SwarmFact | null>();
  private readonly metas = new Remembered<Json>();
  private readonly heads = new Map<string, string | null>();
  private readonly ends = new Remembered<Log>();
  private readonly named = new Remembered<{ name: string | null; folder: string | null; fromApp: boolean; lastAt: string | null }>();
  private readonly turns = new Map<string, string>();
  private readonly counts = new Remembered<{ agents: number; swarms: number }>();

  constructor(
    private readonly root: string,
    private readonly app: AppList | null = null,
    private readonly now: () => Date = () => new Date(),
    private readonly alive: (pid: number) => boolean = isAlive,
  ) {}

  private live(): Map<string, Live> {
    const found = new Map<string, Live>();
    // Only these files: the ones next to them hold keys.
    for (const { name } of entries(join(this.root, "sessions")).filter((entry) => /^\d+\.json$/.test(entry.name))) {
      const data = readJson(join(this.root, "sessions", name));
      const id = asText(data?.sessionId);
      if (!data || !id || !this.alive(Number.parseInt(name, 10))) continue;
      found.set(id, {
        status: asText(data.status) ?? "idle", waitsFor: asText(data.waitingFor), name: asText(data.name), folder: asText(data.cwd),
        since: asNumber(data.startedAt) ?? 0, at: asNumber(data.statusUpdatedAt) ?? asNumber(data.updatedAt) ?? 0,
      });
    }
    return found;
  }

  /** Every session that Claude Code still has, the last used first. */
  sessions(): SessionFact[] {
    const live = this.live();
    const chats = this.app?.chats() ?? null;
    const found: SessionFact[] = [];
    for (const project of entries(join(this.root, "projects")).filter((entry) => entry.folder)) {
      const home = join(this.root, "projects", project.name);
      for (const { name: file } of entries(home)) {
        const id = file.endsWith(".jsonl") ? file.slice(0, -6) : "";
        if (!SESSION.test(id)) continue;
        const [log, folder] = [join(home, file), join(home, id)];
        const open = live.get(id);
        const known = this.nameOf(log, folder, open !== undefined);
        const changed = changedAt(log);
        const chat = chats?.get(id);
        const deleted = chats !== null && !chat && !open && known.fromApp;
        if (changed === 0 || deleted) continue;
        found.push({
          id, log, folder, archived: chat?.archived ?? false,
          name: chat?.title ?? asText(readJson(join(folder, "custom-title.json"))?.customTitle) ?? open?.name ?? known.name ?? "Without a name",
          project: projectOf(open?.folder ?? known.folder ?? project.name),
          ...this.stateOf(open, log),
          lastAt: (open ? this.logOf(log, "", "", { lead: true }).lastAt : known.lastAt) ?? new Date(changed).toISOString(),
        });
      }
    }
    return found.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }

  private stateOf(open: Live | undefined, log: string): Pick<SessionFact, "state" | "waitsFor"> {
    if (!open) return { state: "closed", waitsFor: null };
    if (open.status === "idle") return { state: "rest", waitsFor: null };
    const asks = this.logOf(log, "", "", { lead: true }).asks;
    if (asks) return { state: "asking", waitsFor: asks.question };
    return open.status === "busy" ? { state: "working", waitsFor: null } : { state: "asking", waitsFor: open.waitsFor ?? "It waits for you" };
  }

  /** The name and folder from the log itself. While a session works its log changes all the time, so then the first find is kept. */
  private nameOf(log: string, folder: string, open: boolean): { name: string | null; folder: string | null; fromApp: boolean; lastAt: string | null } {
    return this.named.get(log, () => {
      const records = lastRecords(log, (list) => list.some((record) => record.cwd), 4_000_000);
      const last = (key: string): string | null => records.map((record) => asText(record[key])).filter((text) => text !== null).at(-1) ?? null;
      const prompt = last("lastPrompt");
      return { name: last("customTitle") ?? last("aiTitle") ?? (prompt && cut(plain(prompt) || "Without a name", 60)), folder: last("cwd"), fromApp: last("entrypoint") === "claude-desktop", lastAt: asTime(records.filter(({ type }) => type === "user" || type === "assistant").at(-1)?.timestamp) };
    }, open ? changedAt(folder) : changedAt(log));
  }

  /** What an agent or a session did last. */
  logOf(file: string, run: string, step: string, options: { lead?: boolean; all?: boolean } = {}): Log {
    if (options.all) return readLog(lastRecords(file, (records) => records.filter(({ type }) => type === "assistant").length >= 250), run, step, options);
    return this.ends.get(file, () => readLog(lastRecords(file, isQuick, 4_000_000), run, step, options));
  }

  /** When the operator last said something. A long turn has that far back in its log, so it's only looked up once. */
  turnOf(session: SessionFact): string {
    const { turns } = this.logOf(session.log, "", "", { lead: true });
    const said = turns.length > 1 ? turns : this.turns.has(session.log) ? [] : this.logOf(session.log, "", "", { lead: true, all: true }).turns;
    const from = said.at(-1)?.from;
    if (from) this.turns.set(session.log, from);
    return this.turns.get(session.log) ?? session.lastAt;
  }

  private firstRecords(file: string): Json[] {
    return beginning(file, 400_000).split("\n").slice(0, 8).map((line) => {
      try {
        return asObject(JSON.parse(line));
      } catch {
        return {};
      }
    });
  }

  /** What an agent was told to do. It's at the very start of its log. */
  taskOf(file: string): string | null {
    return readLog(this.firstRecords(file), "", "").task;
  }

  private startOf(file: string): string | null {
    if (!this.heads.has(file)) {
// Notes in front of the first message can be older: they were made for the session.
      const time = this.firstRecords(file).filter(({ type }) => type === "user" || type === "assistant").map((record) => asTime(record.timestamp)).find(Boolean);
      // An agent that was only just made may have nothing in its log yet.
      if (!time) return null;
      this.heads.set(file, time);
    }
    return this.heads.get(file) ?? null;
  }

  private agent(folder: string, id: string, working: (file: string) => boolean, more: Partial<AgentFact> = {}): AgentFact {
    const log = join(folder, `agent-${id}.jsonl`);
    const metaFile = join(folder, `agent-${id}.meta.json`);
    const meta = this.metas.get(metaFile, () => readJson(metaFile) ?? {});
    const changed = changedAt(log);
    const done = more.state === "ok" || meta.finished === true;
    const state: WorkState = more.state ?? (done ? "ok" : working(log) ? "working" : "failed");
    const end = this.logOf(log, "", id);
    return {
      id, log, state,
      title: cut(capital(asText(meta.description) ?? "Agent"), 60),
      role: asText(meta.agentType),
      phase: asText(meta.workflowPhase),
      model: asText(meta.model) ?? end.model,
      startedAt: this.startOf(log),
      // The app touches files long after the work, so only the log knows when it ended.
      endedAt: state === "working" || changed === 0 ? null : (end.lastAt ?? new Date(changed).toISOString()),
      tokens: end.tokens,
      now: state === "working" ? end.now : null,
      acts: end.acts,
      result: state === "ok" ? titleOf(end.result) : null,
      size: state === "ok" ? sizeOf(end.result) : 0,
      parent: asText(meta.parentAgentId),
      ...more,
    };
  }

  /** How many it sent out, without reading what they did. */
  countOf(session: SessionFact): { agents: number; swarms: number } {
    const folder = join(session.folder, "subagents");
    const done = join(session.folder, "workflows");
    return this.counts.get(folder, () => {
      const ids = new Set([...entries(done), ...entries(join(folder, "workflows"))].map(({ name }) => name.replace(/\.json$/, "")).filter((name) => /^wf_[\w-]+$/.test(name)));
      return { agents: entries(folder).filter(({ name }) => name.endsWith(".meta.json")).length, swarms: ids.size };
    }, changedAt(folder) + changedAt(join(folder, "workflows")) + changedAt(done));
  }

  /** The agents that the session sent out one by one. */
  agents(session: SessionFact): AgentFact[] {
    const folder = join(session.folder, "subagents");
    return entries(folder)
      .map(({ name }) => /^agent-([\w-]+)\.meta\.json$/.exec(name)?.[1])
      .filter((id) => id !== undefined)
      .map((id) => this.agent(folder, id, (file) => this.isBusy(session, file)))
      .filter((agent) => agent.startedAt !== null);
  }

  private isBusy(session: SessionFact, file: string): boolean {
    return session.state !== "closed" && this.now().getTime() - changedAt(file) < SILENT_MS;
  }

  /** The agents that the session let work in phases, by a script. */
  swarms(session: SessionFact): SwarmFact[] {
    const ids = new Set([...entries(join(session.folder, "workflows")).map(({ name }) => name.replace(/\.json$/, "")), ...entries(join(session.folder, "subagents", "workflows")).map(({ name }) => name)]);
    return [...ids].filter((id) => /^wf_[\w-]+$/.test(id)).map((id) => this.swarm(session, id)).filter((swarm) => swarm !== null);
  }

  swarm(session: SessionFact, id: string): SwarmFact | null {
    const file = join(session.folder, "workflows", `${id}.json`);
    // The file with everything is only written when the swarm has ended.
    return changedAt(file) > 0 ? this.swarmsDone.get(file, () => this.endedSwarm(session, id, file)) : this.workingSwarm(session, id);
  }

  private endedSwarm(session: SessionFact, id: string, file: string): SwarmFact | null {
    const data = readJson(file);
    const startedAt = asTime(data?.startTime);
    if (!data || !startedAt) return null;
    const folder = join(session.folder, "subagents", "workflows", id);
    const progress = asList(data.workflowProgress).map(asObject);
    const sizes = new Map(lastRecords(join(folder, "journal.jsonl"), () => false).filter(({ type }) => type === "result").map((record) => [String(record.agentId), sizeOf(record.result)]));
    const agents = progress.filter(({ type, agentId }) => type === "workflow_agent" && asText(agentId)).map((item): AgentFact => {
      const start = asTime(item.startedAt) ?? startedAt;
      const lasted = asNumber(item.durationMs);
      const ok = item.state === "done";
      return {
        id: String(item.agentId), ...labelOf(asText(item.label)), phase: asText(item.phaseTitle), model: asText(item.model), state: ok ? "ok" : "failed", startedAt: start,
        endedAt: asTime(lasted === null ? item.lastProgressAt : Date.parse(start) + lasted) ?? start,
        tokens: asNumber(item.tokens) ?? 0, now: null, acts: this.logOf(join(folder, `agent-${String(item.agentId)}.jsonl`), "", String(item.agentId)).acts, result: ok ? titleOf(asText(item.resultPreview)) : null, size: ok ? (sizes.get(String(item.agentId)) ?? 0) : 0, parent: null, log: join(folder, `agent-${String(item.agentId)}.jsonl`),
      };
    });
    const ok = data.status === "completed";
    return {
      id, agents, startedAt,
      title: cut(words(asText(data.workflowName) ?? "Swarm"), 60),
      about: asText(data.summary),
      state: ok ? "ok" : "failed",
      endedAt: new Date(Date.parse(startedAt) + (asNumber(data.durationMs) ?? 0)).toISOString(),
      phases: phasesOf(asList(data.phases).map((phase) => asText(asObject(phase).title)), agents),
      tokens: asNumber(data.totalTokens) ?? 0,
      result: ok ? (titleOf(data.result) ?? "Finished") : null,
      size: ok ? sizeOf(data.result) : 0,
    };
  }

  private workingSwarm(session: SessionFact, id: string): SwarmFact | null {
    const folder = join(session.folder, "subagents", "workflows", id);
    const journal = join(folder, "journal.jsonl");
    const records = lastRecords(journal, () => false);
    const script = entries(join(session.folder, "workflows", "scripts")).find(({ name }) => name.endsWith(`-${id}.js`))?.name ?? null;
    const files = entries(folder).map(({ name }) => join(folder, name));
    const last = Math.max(0, ...files.map(changedAt));
    if (last === 0) return null;
    const busy = session.state !== "closed" && this.now().getTime() - last < SILENT_MS;
    const results = new Map(records.filter(({ type }) => type === "result").map((record) => [String(record.agentId), record.result]));
    const agents = records.filter(({ type, agentId }) => type === "started" && asText(agentId)).map((record) => {
      const agent = String(record.agentId);
      const done = results.has(agent);
      return this.agent(folder, agent, () => busy, {
        ...labelOf(asText(record.label)), phase: asText(record.phase), state: done ? "ok" : busy ? "working" : "failed", parent: null,
        ...(done ? { result: titleOf(results.get(agent)), size: sizeOf(results.get(agent)) } : {}),
      });
    });
    const text = script ? beginning(join(session.folder, "workflows", "scripts", script), 60_000) : "";
    return {
      id, agents,
      title: cut(words(script?.slice(0, -id.length - 4) ?? "Swarm"), 60),
      about: /\bdescription\s*:\s*(["'`])(.*?)\1/.exec(text)?.[2] ?? null,
      state: busy ? "working" : "failed",
      startedAt: agents.map(({ startedAt }) => startedAt).filter((at) => at !== null).sort()[0] ?? new Date(script ? changedAt(join(session.folder, "workflows", "scripts", script)) : last).toISOString(),
      endedAt: busy ? null : new Date(last).toISOString(),
      phases: phasesOf([...(/\bphases\s*:\s*\[([\s\S]*?)\]/.exec(text)?.[1] ?? "").matchAll(/\btitle\s*:\s*(["'`])(.*?)\1/g)].map((match) => match[2] ?? null), agents),
      tokens: agents.reduce((sum, agent) => sum + agent.tokens, 0),
      result: null,
      size: 0,
    };
  }

  /** The script of a swarm, and what came of it. */
  scriptOf(session: SessionFact, swarm: string): { script: string | null; result: unknown } {
    const data = readJson(join(session.folder, "workflows", `${swarm}.json`));
    const name = entries(join(session.folder, "workflows", "scripts")).find((entry) => entry.name.endsWith(`-${swarm}.js`))?.name;
    return { script: asText(data?.script) ?? (name ? beginning(join(session.folder, "workflows", "scripts", name), 60_000) : null), result: data?.result ?? null };
  }

  /** The whole result of an agent in a swarm, which its own log only has in parts. */
  resultOf(session: SessionFact, swarm: string, agent: string): unknown {
    const journal = join(session.folder, "subagents", "workflows", swarm, "journal.jsonl");
    return lastRecords(journal, () => false, 16_000_000).find(({ type, agentId }) => type === "result" && agentId === agent)?.result ?? null;
  }

  /** Changes whenever something happened. Cheap enough to ask every two seconds. */
  pulse(): string {
    const live = this.live();
    const parts = [...live].map(([id, { status, at, name }]) => `${id}${status}${at}${name ?? ""}`);
    if (this.app) parts.push(this.app.pulse());
    for (const session of this.sessions()) {
      parts.push(session.id, session.name);
      if (session.state === "closed") continue;
      parts.push(session.lastAt);
      const agents = join(session.folder, "subagents");
      for (const folder of [agents, ...entries(join(agents, "workflows")).map(({ name }) => join(agents, "workflows", name))]) {
        const at = changedAt(folder);
        parts.push(String(at));
        // Only where something was made lately can somebody still be writing.
        if (this.now().getTime() - at < 6 * 3_600_000) for (const { name } of entries(folder)) if (name.endsWith(".jsonl")) parts.push(String(changedAt(join(folder, name))));
      }
    }
    return parts.join();
  }
}

const sizeOf = (result: unknown): number => (result === null || result === undefined ? 0 : typeof result === "string" ? result.length : JSON.stringify(result).length);

/** "review:login page" is the login page, under review. */
function labelOf(label: string | null): { title: string; role: string | null } {
  const [first = "", ...rest] = (label ?? "Agent").split(":");
  const second = rest.join(":").trim();
  return second ? { title: cut(words(second), 60), role: words(first) } : { title: cut(words(first), 60), role: null };
}

/** The phases that were planned, and those that only turned up. */
function phasesOf(planned: (string | null)[], agents: AgentFact[]): string[] {
  return [...new Set([...planned, ...agents.map(({ phase }) => phase)].filter((phase) => phase !== null))];
}
