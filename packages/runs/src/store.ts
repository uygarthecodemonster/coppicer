import type { DatabaseSync as Database } from "node:sqlite";
import type { Change, NewChange } from "./changes.js";
import { apply, isOver, type EventBody, type RunEvent, type RunView } from "./events.js";

// Vite 5 strips the "node:" prefix, and sqlite only exists with it.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    run TEXT NOT NULL,
    step TEXT,
    at TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_run ON events (run, seq);
  CREATE TABLE IF NOT EXISTS changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    workflow TEXT,
    step TEXT,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    because TEXT,
    undoneAt TEXT
  );
  CREATE TABLE IF NOT EXISTS notes (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

type Listener = (event: RunEvent | null) => void;

export class Store {
  private readonly db: Database;
  private readonly views = new Map<string, RunView>();
  private readonly listeners = new Set<Listener>();
  /** When the last event of a run was, apart from what programs say: there can be thousands of those in a second. */
  private readonly latest = new Map<string, number>();

  constructor(file: string, private readonly now: () => Date = () => new Date()) {
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
    for (const row of this.db.prepare("SELECT * FROM events ORDER BY seq").iterate()) this.fold(toEvent(row as unknown as EventRow));
  }

  close(): void {
    this.db.close();
  }

  append(run: string, step: string | null, body: EventBody): RunEvent {
    const now = this.now().getTime();
    // No two of them share a millisecond, or a run "as it was then" would already show what came next.
    const at = new Date(body.type === "said" ? now : Math.max(now, (this.latest.get(run) ?? 0) + 1)).toISOString();
    const result = this.db.prepare("INSERT INTO events (run, step, at, body) VALUES (?, ?, ?, ?)").run(run, step, at, JSON.stringify(body));
    const event = { ...body, seq: Number(result.lastInsertRowid), run, step, at } as RunEvent;
    this.fold(event);
    this.tell(event);
    return event;
  }

  /** Newest first. */
  runs(workflow?: string): RunView[] {
    return [...this.views.values()].filter((run) => !workflow || run.workflow === workflow).reverse();
  }

  run(id: string): RunView | null {
    return this.views.get(id) ?? null;
  }

  openRuns(): RunView[] {
    return this.runs().filter((run) => !isOver(run));
  }

  /** The newest events of one step up to a moment, oldest first. */
  stepEvents(run: string, step: string, limit: number, until = "9"): RunEvent[] {
    const rows = this.db.prepare("SELECT * FROM events WHERE run = ? AND step = ? AND at <= ? ORDER BY seq DESC LIMIT ?").all(run, step, until, limit);
    return rows.map((row) => toEvent(row as unknown as EventRow)).reverse();
  }

  /** Everything that happened in a run up to a moment, without the chatter, which changes nothing. */
  events(run: string, until = "9"): RunEvent[] {
    const rows = this.db.prepare("SELECT * FROM events WHERE run = ? AND at <= ? AND json_extract(body, '$.type') <> 'said' ORDER BY seq").all(run, until);
    return rows.map((row) => toEvent(row as unknown as EventRow));
  }

  /** The newest events of some kinds in all runs, newest first. */
  recent(types: EventBody["type"][] | string[], limit: number): RunEvent[] {
    const wanted = types.map(() => "?").join(", ");
    const rows = this.db.prepare(`SELECT * FROM events WHERE json_extract(body, '$.type') IN (${wanted}) ORDER BY seq DESC LIMIT ?`).all(...types, limit);
    return rows.map((row) => toEvent(row as unknown as EventRow));
  }

  changes(): Change[] {
    const rows = this.db.prepare("SELECT * FROM changes ORDER BY id").all() as unknown as (Omit<Change, "value"> & { value: string })[];
    return rows.map((row) => ({ ...row, value: JSON.parse(row.value) as Change["value"] }));
  }

  addChange(change: NewChange): number {
    const result = this.db
      .prepare("INSERT INTO changes (at, workflow, step, field, value, because) VALUES (?, ?, ?, ?, ?, ?)")
      .run(this.now().toISOString(), change.workflow, change.step, change.field, JSON.stringify(change.value), change.because ?? null);
    this.tell(null);
    return Number(result.lastInsertRowid);
  }

  undoChange(id: number): boolean {
    const result = this.db.prepare("UPDATE changes SET undoneAt = ? WHERE id = ? AND undoneAt IS NULL").run(this.now().toISOString(), id);
    this.tell(null);
    return result.changes > 0;
  }

  /** Deletes the runs of a workflow and the operator's changes to it. */
  forget(workflow: string): void {
    const runs = this.runs(workflow).map((run) => run.id);
    this.db.exec("BEGIN");
    for (const run of runs) this.db.prepare("DELETE FROM events WHERE run = ?").run(run);
    this.db.prepare("DELETE FROM changes WHERE workflow = ?").run(workflow);
    this.db.exec("COMMIT");
    for (const run of runs) {
      this.views.delete(run);
      this.latest.delete(run);
    }
    this.tell(null);
  }

  note(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM notes WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setNote(key: string, value: string | null): void {
    if (value === null) this.db.prepare("DELETE FROM notes WHERE key = ?").run(key);
    else this.db.prepare("INSERT INTO notes (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
    this.tell(null);
  }

  /** Calls back after every change. The event is null when something other than a run changed. */
  listen(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(event: RunEvent | null): void {
    for (const listener of this.listeners) listener(event);
  }

  private fold(event: RunEvent): void {
    const view = apply(this.views.get(event.run) ?? null, event);
    if (view) this.views.set(event.run, view);
    if (event.type !== "said") this.latest.set(event.run, Date.parse(event.at));
  }
}

interface EventRow {
  seq: number;
  run: string;
  step: string | null;
  at: string;
  body: string;
}

const toEvent = (row: EventRow): RunEvent => ({ ...(JSON.parse(row.body) as EventBody), seq: row.seq, run: row.run, step: row.step, at: row.at }) as RunEvent;
