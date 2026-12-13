import { execFile, execFileSync } from "node:child_process";
import os from "node:os";
import { programEnvironment } from "./environment.js";

/** The operator's own git settings that Conductor's git keeps: where the config is, and who commits. */
const OPERATOR_GIT = ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"];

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
 * It also runs no hooks and no file-system monitor, and it runs with only what programs need to start, not the
 * worker's environment. Conductor's own git commands work on trees an agent may have changed, and a repository's
 * config can name programs git runs (hooks, core.fsmonitor, filters); those must not see the worker's keys. Agents'
 * own git commands, in their sessions, are a separate matter and are not run through here.
 */
const SAFE = ["-c", `core.hooksPath=${os.devNull}`, "-c", "core.fsmonitor=false"];
const safeEnvironment = (extra: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv => {
  const kept = Object.fromEntries(OPERATOR_GIT.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]!]])));
  return { ...programEnvironment(process.env), ...kept, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...extra };
};

export function git(cwd: string, args: readonly string[], options: GitOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", [...SAFE, ...args], {
      cwd,
      env: safeEnvironment(options.env),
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

/**
 * The same as git(), but waits for git to finish. Only for short reads where the caller cannot wait asynchronously:
 * the rules that decide a tool call read the real state of the worktree with it. Throws a GitError on failure.
 */
export function gitSync(cwd: string, args: readonly string[], options: GitOptions = {}): string {
  try {
    return String(execFileSync("git", [...SAFE, ...args], {
      cwd, env: safeEnvironment(options.env), windowsHide: true, timeout: options.timeoutMs ?? 20_000, maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    })).replace(/\r?\n$/, "");
  } catch (error) {
    const failed = error as { status?: number | null; stderr?: Buffer | string; message?: string };
    throw new GitError(args, typeof failed.status === "number" ? failed.status : null, String(failed.stderr ?? failed.message ?? ""));
  }
}
