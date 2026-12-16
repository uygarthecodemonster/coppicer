import { execFile } from "node:child_process";
import { existsSync } from "node:fs";

/** What became of the work in one folder. */
export interface Saved {
  folder: string;
  /** How many files went into the commit. 0 when only older commits were pushed. */
  files: number;
  commit: string | null;
  pushed: boolean;
  problem: string | null;
}

class GitError extends Error {}

/** Git never asks anybody for a password here: nobody is watching. */
function git(folder: string, args: string[], minutes = 2): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
    execFile("git", ["-C", folder, ...args], { env, windowsHide: true, timeout: minutes * 60_000, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) resolve(stdout.trim());
      else reject(new GitError(lastLine(stderr) || lastLine(stdout) || error.message));
    });
  });
}

const lastLine = (text: string): string => text.trim().split("\n").at(-1)?.trim() ?? "";

/** Commits what is new in this folder and nothing else of its repository. Hooks run as they always do. */
async function commit(folder: string, message: string): Promise<{ files: number; commit: string | null }> {
  await git(folder, ["add", "--all", "--", "."]);
  const changed = (await git(folder, ["diff", "--cached", "--name-only", "--", "."])).split("\n").filter(Boolean);
  if (changed.length === 0) return { files: 0, commit: null };
  await git(folder, ["commit", "--quiet", "--message", message, "--", "."], 5);
  return { files: changed.length, commit: await git(folder, ["rev-parse", "--short", "HEAD"]) };
}

async function push(folder: string): Promise<boolean> {
  const upstream = await git(folder, ["rev-parse", "--abbrev-ref", "@{upstream}"]).catch(() => null);
  if (upstream === null) throw new GitError("Its branch has no place on GitHub yet, so it was only committed here.");
  if ((await git(folder, ["rev-list", "--count", "@{upstream}..HEAD"])) === "0") return false;
  await git(folder, ["push", "--quiet"], 10);
  return true;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Commits the new work in a folder, and pushes it when the run is over. It
 * never forces anything. Gives null when there was nothing to save.
 */
export function save(folder: string, message: string, over: boolean): Promise<Saved | null> {
  const work = async (): Promise<Saved | null> => {
    const saved: Saved = { folder, files: 0, commit: null, pushed: false, problem: null };
    try {
      if (!existsSync(folder)) return null;
      Object.assign(saved, await commit(folder, message));
      if (over) saved.pushed = await push(folder);
    } catch (error) {
      saved.problem = error instanceof Error ? error.message : String(error);
    }
    return saved.commit || saved.pushed || saved.problem ? saved : null;
  };
  // One after the other, because two commits can't be made in one repository at the same time.
  const next = queue.then(work);
  queue = next;
  return next;
}
