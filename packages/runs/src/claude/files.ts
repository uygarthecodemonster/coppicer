// Reading what Claude Code writes. Nothing here ever writes, and everything
// expects that a file is missing, half written or of a newer format.
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";

export type Json = Record<string, unknown>;

export const asObject = (value: unknown): Json => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {});
export const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const asText = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
export const asNumber = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
export const asTime = (value: unknown): string | null => {
  const time = new Date(typeof value === "number" || typeof value === "string" ? value : Number.NaN);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
};

function parse(line: string): Json | null {
  try {
    return asObject(JSON.parse(line));
  } catch {
    return null;
  }
}

export function readJson(file: string): Json | null {
  try {
    return parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** When a file was written last, in milliseconds. Zero if there is none. */
export function changedAt(file: string): number {
  return statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
}

/** Two changes can be so close that the clock of the disk doesn't tell them apart, but a log gets longer with each of them. */
function stateOf(file: string): string {
  const stats = statSync(file, { throwIfNoEntry: false });
  return stats ? `${stats.mtimeMs} ${stats.size}` : "";
}

export function entries(folder: string): { name: string; folder: boolean }[] {
  try {
    return readdirSync(folder, { withFileTypes: true }).map((entry) => ({ name: entry.name, folder: entry.isDirectory() }));
  } catch {
    return [];
  }
}

function slice(file: string, bytes: number, end: boolean): { text: string; whole: boolean } {
  let handle: number;
  try {
    handle = openSync(file, "r");
  } catch {
    return { text: "", whole: true };
  }
  try {
    const { size } = fstatSync(handle);
    const length = Math.min(size, bytes);
    const buffer = Buffer.alloc(length);
    const read = readSync(handle, buffer, 0, length, end ? size - length : 0);
    return { text: buffer.toString("utf8", 0, read), whole: length === size };
  } finally {
    closeSync(handle);
  }
}

export const beginning = (file: string, bytes: number): string => slice(file, bytes, false).text;

/**
 * The last records of a log. Logs grow to hundreds of megabytes and some lines
 * are huge, so it reads more only until it has seen enough.
 */
export function lastRecords(file: string, enough = (records: Json[]): boolean => records.length >= 60, most = 8_000_000): Json[] {
  for (let bytes = 256_000; ; bytes *= 4) {
    const { text, whole } = slice(file, Math.min(bytes, most), true);
    const lines = text.split("\n");
    // The first line began before the slice did.
    if (!whole) lines.shift();
    const records = lines.filter(Boolean).map(parse).filter((record) => record !== null);
    if (whole || bytes >= most || enough(records)) return records;
  }
}

/** Remembers what was made of a file until the file changes. */
export class Remembered<Value> {
  private readonly known = new Map<string, { at: number | string; value: Value }>();

  get(file: string, make: () => Value, at: number | string = stateOf(file)): Value {
    const known = this.known.get(file);
    if (known && known.at === at) return known.value;
    const value = make();
    this.known.set(file, { at, value });
    return value;
  }
}
