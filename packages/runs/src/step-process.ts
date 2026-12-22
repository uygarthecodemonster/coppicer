import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { ACTS, type Act, type List, type Thing, type Trigger } from "./events.js";

/** What one step passes to the next. */
export interface Input {
  title: string | null;
  data: unknown;
  /** Full paths of the files it made. */
  files: string[];
}

/** What a step's program gets as its first line on standard input. */
export interface StepStart {
  type: "start";
  /** "repair" asks a lead what to do about a step of its team that failed. */
  mode: "work" | "repair";
  run: string;
  workflow: string;
  step: string;
  title: string;
  role: string | null;
  attempt: number;
  choice: string | null;
  /** What started the run. With "hand" the operator is there now. */
  trigger: Trigger;
  /** The folder for everything this attempt makes. */
  folder: string;
  instructions: string;
  /** What the operator set for the workflow, by the ids of its settings. */
  settings: Record<string, string | number | boolean>;
  rules: string[];
  /** Words for this step from the operator, from its lead or from a step that sent the work back. */
  notes: string[];
  answers: Record<string, string>;
  /** The results it needs, by the id of the step that made them. */
  inputs: Record<string, Input>;
  /** Only for "repair". */
  about: { step: string; title: string; problem: string; instructions: string } | null;
  /** Only for a Claude Code session. */
  claude: { command: string[]; model: string | null; tools: string[]; folders: string[]; shape: Record<string, unknown> | null } | null;
}

export type ToStep =
  | StepStart
  | { type: "message"; text: string }
  | { type: "answer"; key: string; choice: string; picked?: string[] }
  | { type: "pause" }
  | { type: "resume" };

/** What a step's program may say, one JSON object per line. Any other line is kept as plain output. */
export type FromStep =
  | { type: "activity"; text: string; done: number | null; total: number | null; who?: string; act?: Act }
  | { type: "said"; text: string; who?: string }
  | { type: "reply"; text: string }
  | { type: "file"; name: string; title: string }
  | { type: "check"; name: string; result: "pass" | "warn" | "fail"; evidence: string | null }
  | ({ type: "ask"; key: string; question: string; options: string[] } & List)
  | { type: "helper"; who: string; title: string; task: string }
  | { type: "helper-done"; who: string; ok: boolean; report: string | null }
  | { type: "output"; title: string; data: unknown }
  | { type: "back"; to: string; note: string }
  | { type: "decide"; redo: boolean; note: string | null }
  | { type: "usage"; tokens: number; model: string | null }
  | { type: "problem"; text: string }
  | { type: "alive" }
  | { type: "paused" };

const short = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** More than this is no list that somebody reads. */
const MOST_THINGS = 60;
/** The things of a list, or null when one of them can't be told apart from the others or has no name. */
function thingsOf(raw: unknown): Thing[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MOST_THINGS) return null;
  const things = raw.map((one: Record<string, unknown> | null): Thing => ({
    id: short(one?.id, 80), title: short(one?.title, 80), about: short(one?.about, 160) || null, how: short(one?.how, 30) || null,
    bytes: number(one?.bytes), part: short(one?.part, 60) || null, picked: one?.picked === true,
  }));
  return things.every(({ id, title }) => id && title) && new Set(things.map(({ id }) => id)).size === things.length ? things : null;
}

function understand(raw: Record<string, unknown>): FromStep | null {
  const who = short(raw.who, 60);
  const by = who ? { who } : {};
  switch (raw.type) {
    case "activity":
      return { type: "activity", text: short(raw.text, 160), done: number(raw.done), total: number(raw.total), ...by, ...(ACTS.includes(raw.act as Act) ? { act: raw.act as Act } : {}) };
    case "said":
      return { type: "said", text: short(raw.text, 4000), ...by };
    case "reply":
    case "problem":
      return { type: raw.type, text: short(raw.text, 2000) };
    case "file":
      return { type: "file", name: short(raw.name, 100), title: short(raw.title, 80) || short(raw.name, 80) };
    case "check":
      if (raw.result !== "pass" && raw.result !== "warn" && raw.result !== "fail") return null;
      return { type: "check", name: short(raw.name, 80), result: raw.result, evidence: short(raw.evidence, 500) || null };
    case "ask": {
      const options = Array.isArray(raw.options) ? raw.options.filter((option): option is string => typeof option === "string" && option !== "") : [];
      if (!short(raw.key, 60) || !short(raw.question, 500) || options.length === 0) return null;
      const ask = { type: "ask" as const, key: short(raw.key, 60), question: short(raw.question, 500), options: options.slice(0, 5).map((option) => option.slice(0, 60)) };
      if (raw.pick === undefined) return ask;
      const pick = thingsOf(raw.pick);
      return pick && { ...ask, pick, danger: raw.danger === true };
    }
    case "helper":
      return who ? { type: "helper", who, title: short(raw.title, 60) || who, task: short(raw.task, 500) } : null;
    case "helper-done":
      return who ? { type: "helper-done", who, ok: raw.ok !== false, report: short(raw.report, 4000) || null } : null;
    case "output":
      return { type: "output", title: short(raw.title, 80) || "Result", data: raw.data ?? null };
    case "back":
      return short(raw.to, 60) && short(raw.note, 2000) ? { type: "back", to: short(raw.to, 60), note: short(raw.note, 2000) } : null;
    case "decide":
      return { type: "decide", redo: raw.redo === true, note: short(raw.note, 2000) || null };
    case "usage":
      return { type: "usage", tokens: Math.max(0, Math.round(number(raw.tokens) ?? 0)), model: short(raw.model, 60) || null };
    case "alive":
    case "paused":
      return { type: raw.type };
    default:
      return null;
  }
}

export function parseLine(line: string): FromStep {
  const said: FromStep = { type: "said", text: line.slice(0, 2000) };
  if (!line.startsWith("{")) return said;
  try {
    return understand(JSON.parse(line) as Record<string, unknown>) ?? said;
  } catch {
    return said;
  }
}

const PASSED_ON = [
  "PATH", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE",
  "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "USERNAME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TZ",
];

/**
 * An allowlist, so that keys in the operator's shell never reach a step. One
 * of them matters twice: with ANTHROPIC_API_KEY set, Claude Code bills that
 * key instead of using the subscription.
 */
export function stepEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(source).filter(([name]) => PASSED_ON.includes(name.toUpperCase())));
}

export class StepProcess {
  private readonly child: ChildProcess;

  constructor(program: string[], folder: string, onLine: (line: FromStep) => void, onEnd: (problem: string | null) => void) {
    const [command = "", ...args] = program;
    this.child = spawn(command === "node" ? process.execPath : command, args, {
      cwd: folder,
      env: stepEnvironment(process.env),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      // Its own group, so that everything it starts can be stopped with it.
      detached: process.platform !== "win32",
    });
    let problem: string | null = null;
    const read = (line: string) => {
      if (!line.trim()) return;
      const parsed = parseLine(line);
      if (parsed.type === "problem") problem = parsed.text;
      else onLine(parsed);
    };
    for (const stream of [this.child.stdout, this.child.stderr]) if (stream) createInterface({ input: stream }).on("line", read);
    this.child.stdin?.on("error", () => undefined);
    this.child.on("error", () => {
      problem = `The program "${command}" could not start.`;
      if (this.child.pid === undefined) onEnd(problem);
    });
    this.child.on("close", (code) => {
      if (this.child.pid === undefined) return;
      onEnd(problem ?? (code === 0 ? null : "The program stopped unexpectedly."));
    });
  }

  send(message: ToStep): void {
    if (this.child.stdin?.writable) this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  kill(): void {
    const { pid } = this.child;
    if (pid === undefined || this.child.exitCode !== null) return;
    if (process.platform === "win32") {
      spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => this.child.kill());
      return;
    }
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      this.child.kill("SIGKILL");
    }
  }
}
