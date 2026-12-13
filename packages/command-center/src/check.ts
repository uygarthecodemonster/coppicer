import { spawn } from "node:child_process";
import path from "node:path";
import { git } from "./git.js";

/**
 * Conductor runs the project's own check in an agent's worktree before it accepts "done", so that "complete" rests on
 * more than the agent's word (docs/command-center/ARCHITECTURE.md section 6, step 3).
 *
 * The check runs code an agent may have changed: the tests themselves, and whatever the manifest's scripts say. The
 * tests are the agent's work and are what is being checked. What defines the command is another matter: if an agent
 * changed the manifest, a lockfile, the workspace files or a file the command names, `pnpm test` may no longer mean
 * what the operator registered. Then the check is held for the operator instead of run (section 3).
 */

export type CheckRequest = {
  worktree: string;
  /** The commit the mission started from: what the definitions are compared with. */
  baseCommit: string;
  command: string;
  /** The scrubbed environment from agentEnvironment. */
  env: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type CheckState = "passed" | "failed" | "timed_out" | "held" | "stopped" | "not_started";

export type CheckResult = {
  state: CheckState;
  command: string;
  exitCode: number | null;
  /** The end of what the command printed, both streams together. */
  output: string;
  durationMs: number;
  /** For "held": the files that define the command and that the agent changed. */
  changedDefinitions: string[];
  /** One sentence for the account, saying what happened and, if it did not pass, what to do. */
  summary: string;
};

/** Names of files that decide what a project's commands do. */
const DEFINITIONS = new Set([
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "bun.lock", "bun.lockb",
  ".npmrc", ".yarnrc", ".yarnrc.yml", ".pnpmfile.cjs", "turbo.json", "nx.json", "lerna.json",
  "Makefile", "makefile", "GNUmakefile", "justfile", "Justfile", "Taskfile.yml", "pyproject.toml", "setup.py", "setup.cfg", "tox.ini", "noxfile.py",
  "Cargo.toml", "Cargo.lock", "go.mod", "go.sum", "build.gradle", "build.gradle.kts", "settings.gradle", "pom.xml",
]);

/** The most of the command's output kept: its end, where the failure is. */
const KEPT_OUTPUT = 64 * 1024;

/** The files among `changed` that define what the command does: by name, or because the command names them. */
export function definingFiles(changed: string[], command: string): string[] {
  const named = new Set(command.split(/\s+/).map((word) => word.replace(/^["']|["']$/g, "").replace(/\\/g, "/").replace(/^\.\//, "")).filter((word) => word.includes("/") || word.includes(".")));
  return changed.filter((file) => DEFINITIONS.has(path.posix.basename(file)) || named.has(file));
}

export async function runCheck(request: CheckRequest): Promise<CheckResult> {
  const started = Date.now();
  const result = (state: CheckState, summary: string, extra: Partial<CheckResult> = {}): CheckResult => ({
    state, command: request.command, exitCode: null, output: "", durationMs: Date.now() - started, changedDefinitions: [], summary, ...extra,
  });

  let changed: string[];
  try {
    const lines = (text: string) => text.split(/\r?\n/).filter(Boolean);
    changed = [
      ...lines(await git(request.worktree, ["diff", "--name-only", "--no-renames", request.baseCommit])),
      ...lines(await git(request.worktree, ["ls-files", "--others", "--exclude-standard"])),
    ];
  } catch (error) {
    return result("not_started", `Conductor did not run ${request.command}: it could not compare the worktree with the mission's start (${String(error instanceof Error ? error.message : error).split(/\r?\n/)[0]}).`);
  }
  const changedDefinitions = definingFiles(changed, request.command);
  if (changedDefinitions.length > 0) {
    return result("held", `Conductor did not run ${request.command}: the agent changed ${changedDefinitions.join(", ")}, which ${changedDefinitions.length === 1 ? "decides" : "decide"} what it does, so it waits for your approval.`, { changedDefinitions });
  }
  if (request.signal?.aborted) return result("stopped", `Conductor did not run ${request.command}: the mission was stopped.`);

  return new Promise<CheckResult>((resolve) => {
    let output = "";
    let settled = false;
    let why: "timed_out" | "stopped" | null = null;
    const child = spawn(request.command, {
      cwd: request.worktree, env: request.env, shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      // On POSIX the command gets a process group of its own, so the whole group can be stopped.
      detached: process.platform !== "win32",
    });
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString("utf8")).slice(-KEPT_OUTPUT);
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);

    const stop = (reason: "timed_out" | "stopped") => {
      if (settled || why) return;
      why = reason;
      stopTree(child.pid);
    };
    const timer = setTimeout(() => stop("timed_out"), request.timeoutMs);
    const onAbort = () => stop("stopped");
    request.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (value: CheckResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", onAbort);
      resolve(value);
    };
    child.on("error", (error) => finish(result("not_started", `Conductor could not start ${request.command}: ${error.message}.`, { output })));
    child.on("close", (code) => {
      const exitCode = typeof code === "number" ? code : null;
      if (why === "timed_out") finish(result("timed_out", `${request.command} did not finish within ${Math.round(request.timeoutMs / 1000)} seconds and was stopped, so the work is not checked.`, { output, exitCode }));
      else if (why === "stopped") finish(result("stopped", `${request.command} was stopped with the mission.`, { output, exitCode }));
      else if (exitCode === 0) finish(result("passed", `Conductor ran ${request.command} in the worktree and it passed.`, { output, exitCode }));
      else finish(result("failed", `Conductor ran ${request.command} in the worktree and it failed (exit ${exitCode ?? "unknown"}). ${lastLine(output)}`, { output, exitCode }));
    });
  });
}

/** Stops a command and everything it started. A test runner leaves workers behind if only the shell is stopped. */
function stopTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    killer.on("error", () => undefined);
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}

function lastLine(output: string): string {
  const line = output.split(/\r?\n/).map((text) => text.trim()).filter(Boolean).at(-1);
  return line ? `Its last line: "${line.length > 200 ? `${line.slice(0, 200)}...` : line}".` : "It printed nothing.";
}

