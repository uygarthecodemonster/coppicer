// Asks one of a workflow's own programs for something. It runs in the workflow's folder and prints one JSON thing.
import { spawn } from "node:child_process";
import type { Workflow } from "./workflow.js";

const LIMIT_MS = 20_000;
const MOST_BYTES = 4_000_000;

/** What the program says. It fails when the program can't be started, takes too long or says something that isn't JSON. */
export function ask(workflow: Workflow, [command = "", ...rest]: string[], limitMs = LIMIT_MS): Promise<unknown> {
  return new Promise((done, fail) => {
    const child = spawn(command === "node" ? process.execPath : command, rest, { cwd: workflow.folder, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    const parts: Buffer[] = [];
    let size = 0;
    const late = setTimeout(() => child.kill(), limitMs);
    child.stdout.on("data", (part: Buffer) => {
      size += part.length;
      if (size < MOST_BYTES) parts.push(part);
    });
    child.on("error", (error) => {
      clearTimeout(late);
      fail(error);
    });
    child.on("close", () => {
      clearTimeout(late);
      try {
        done(JSON.parse(Buffer.concat(parts).toString("utf8")));
      } catch {
        fail(new Error("The program didn't answer."));
      }
    });
  });
}

/** A text as it may be shown: without space around it, and not longer than `most`. */
export const cut = (value: unknown, most: number): string => (typeof value === "string" ? value.trim().slice(0, most) : "");
/** A moment as the page reads it, or null when it isn't one. */
export const moment = (value: unknown): string | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);
