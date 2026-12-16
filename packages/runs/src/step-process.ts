import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

/** What a step's program gets as its first line on standard input. */
export interface StepStart {
  type: "start";
  run: string;
  workflow: string;
  step: string;
  attempt: number;
  choice: string | null;
  /** The folder for everything this attempt makes. */
  folder: string;
  instructions: string;
  rules: string[];
  /** Words from the operator for this step, and what went wrong in the attempt before. */
  notes: string[];
  answers: Record<string, string>;
  /** The files that the steps before this one made. */
  earlier: Record<string, string[]>;
}

export type ToStep =
  | StepStart
  | { type: "message"; text: string }
  | { type: "answer"; key: string; choice: string; note: string | null }
  | { type: "pause" }
  | { type: "resume" };

/** What a step's program may say, one JSON object per line. Any other line is kept as plain output. */
export type FromStep =
  | { type: "activity"; text: string; done: number | null; total: number | null }
  | { type: "said"; text: string }
  | { type: "reply"; text: string }
  | { type: "file"; name: string; title: string }
  | { type: "check"; name: string; result: "pass" | "warn" | "fail"; evidence: string | null }
  | { type: "ask"; key: string; question: string; options: string[] }
  | { type: "problem"; text: string }
  | { type: "alive" }
  | { type: "paused" };

const short = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function parseLine(line: string): FromStep {
  const said: FromStep = { type: "said", text: line.slice(0, 2000) };
  if (!line.startsWith("{")) return said;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return said;
  }
  switch (raw.type) {
    case "activity":
      return { type: "activity", text: short(raw.text, 160), done: number(raw.done), total: number(raw.total) };
    case "reply":
    case "problem":
      return { type: raw.type, text: short(raw.text, 2000) };
    case "file":
      return { type: "file", name: short(raw.name, 100), title: short(raw.title, 80) || short(raw.name, 80) };
    case "check":
      if (raw.result !== "pass" && raw.result !== "warn" && raw.result !== "fail") return said;
      return { type: "check", name: short(raw.name, 80), result: raw.result, evidence: short(raw.evidence, 500) || null };
    case "ask": {
      const options = Array.isArray(raw.options) ? raw.options.filter((option): option is string => typeof option === "string" && option !== "") : [];
      if (!short(raw.key, 60) || !short(raw.question, 500) || options.length === 0) return said;
      return { type: "ask", key: short(raw.key, 60), question: short(raw.question, 500), options: options.slice(0, 5).map((option) => option.slice(0, 60)) };
    }
    case "alive":
    case "paused":
      return { type: raw.type };
    default:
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
