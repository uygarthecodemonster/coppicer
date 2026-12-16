// A made-up folder of Claude Code, in the shape in which Claude Code writes it.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Json = Record<string, unknown>;
export const minute = (number: number): string => new Date(Date.UTC(2026, 0, 5, 10, 0) + number * 60_000).toISOString();

export const user = (at: string, content: unknown, more: Json = {}): Json => ({ type: "user", timestamp: at, cwd: "C:\\work\\garden", entrypoint: "claude-desktop", message: { role: "user", content }, ...more });
export const says = (at: string, text: string, end = true): Json => answer(at, [{ type: "text", text }], end);
export const uses = (at: string, name: string, input: Json, id = "tool"): Json => answer(at, [{ type: "tool_use", id, name, input }], false);
const answer = (at: string, content: Json[], end: boolean): Json => ({
  type: "assistant", timestamp: at, cwd: "C:\\work\\garden", entrypoint: "claude-desktop",
  message: { role: "assistant", model: "claude-opus-5-5", content, stop_reason: end ? "end_turn" : "tool_use", usage: { input_tokens: 10, cache_read_input_tokens: 900, output_tokens: 90 } },
});

export class FakeFolder {
  readonly home = mkdtempSync(join(tmpdir(), "coppicer-claude-"));
  readonly root = join(this.home, "claude");
  readonly app = join(this.home, "app");
  private readonly project = join(this.root, "projects", "C--work-garden");

  constructor() {
    for (const folder of [join(this.root, "sessions"), this.project]) mkdirSync(folder, { recursive: true });
  }

  private write(file: string, content: string): void {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, content);
  }

  log(session: string, records: Json[]): void {
    this.write(join(this.project, `${session}.jsonl`), records.map((record) => `${JSON.stringify(record)}\n`).join(""));
  }

  add(session: string, ...records: Json[]): void {
    for (const record of records) appendFileSync(join(this.project, `${session}.jsonl`), `${JSON.stringify(record)}\n`);
  }

  delete(session: string): void {
    for (const name of [`${session}.jsonl`, session]) rmSync(join(this.project, name), { recursive: true, force: true });
  }

  /** A program that has the session open. */
  open(session: string, status: string, more: Json = {}, pid = process.pid): void {
    this.write(join(this.root, "sessions", `${pid}.json`), JSON.stringify({ pid, sessionId: session, cwd: "C:\\work\\garden", startedAt: 1, status, ...more }));
  }

  /** The same session in the list of the desktop app. */
  inApp(session: string, title: string, archived = false): void {
    this.write(join(this.app, "claude-code-sessions", "account", "team", `local_${session}.json`), JSON.stringify({ sessionId: `local_${session}`, cliSessionId: session, title, isArchived: archived }));
  }

  deleteInApp(session: string): void {
    rmSync(join(this.app, "claude-code-sessions", "account", "team", `local_${session}.json`));
  }

  agent(session: string, id: string, meta: Json, records: Json[], swarm?: string): void {
    const folder = join(this.project, session, "subagents", ...(swarm ? ["workflows", swarm] : []));
    this.write(join(folder, `agent-${id}.meta.json`), JSON.stringify(meta));
    this.write(join(folder, `agent-${id}.jsonl`), records.map((record) => `${JSON.stringify(record)}\n`).join(""));
  }

  script(session: string, swarm: string, name: string, script: string): void {
    this.write(join(this.project, session, "workflows", "scripts", `${name}-${swarm}.js`), script);
  }

  journal(session: string, swarm: string, ...lines: Json[]): void {
    const folder = join(this.project, session, "subagents", "workflows", swarm);
    mkdirSync(folder, { recursive: true });
    for (const line of lines) appendFileSync(join(folder, "journal.jsonl"), `${JSON.stringify(line)}\n`);
  }

  /** What is only written once the swarm has ended. */
  ended(session: string, swarm: string, data: Json): void {
    this.write(join(this.project, session, "workflows", `${swarm}.json`), JSON.stringify({ runId: swarm, ...data }));
  }

  clean(): void {
    rmSync(this.home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}
