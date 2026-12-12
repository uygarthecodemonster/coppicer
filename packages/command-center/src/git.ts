import { execFile } from "node:child_process";
import os from "node:os";

/** A git command that exited with an error. `stderr` is git's own message. */
export class GitError extends Error {
  constructor(readonly args: readonly string[], readonly exitCode: number | null, readonly stderr: string) {
    super(`git ${args.join(" ")} failed${exitCode === null ? "" : ` (exit ${exitCode})`}: ${stderr.trim() || "no message"}`);
    this.name = "GitError";
  }
}

export type GitOptions = { env?: NodeJS.ProcessEnv; timeoutMs?: number };

/**
 * Runs git without a shell, so no argument is ever interpreted, and returns its standard output without the trailing
 * newline. It never prompts: a command that would ask for a password fails instead of hanging the worker.
 *
 * It also runs no hooks. Conductor's own git commands work on trees an agent may have changed, and with the worker's
 * environment; a checkout or commit hook would run code there with everything the worker can reach. Agents' own git
 * commands, in their sessions, are a separate matter and are not run through here.
 */
export function git(cwd: string, args: readonly string[], options: GitOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-c", `core.hooksPath=${os.devNull}`, ...args], {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...options.env },
      windowsHide: true,
      timeout: options.timeoutMs ?? 120_000,
      maxBuffer: 16 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        const code = typeof (error as NodeJS.ErrnoException).code === "number" ? ((error as unknown as { code: number }).code) : null;
        reject(new GitError(args, code, String(stderr || error.message)));
        return;
      }
      resolve(String(stdout).replace(/\r?\n$/, ""));
    });
  });
}

/** True when the command succeeds, false when git exits with an error. Other failures (git missing) still throw. */
export async function gitOk(cwd: string, args: readonly string[], options: GitOptions = {}): Promise<boolean> {
  try {
    await git(cwd, args, options);
    return true;
  } catch (error) {
    if (error instanceof GitError && error.exitCode !== null) return false;
    throw error;
  }
}
