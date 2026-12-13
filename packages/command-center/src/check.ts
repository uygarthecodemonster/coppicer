import { spawn } from "node:child_process";
import fs from "node:fs";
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
 *
 * What counts as defining: the manifests and lockfiles of the usual tools, the config files of the usual test runners,
 * any file a manifest's scripts name, and any file the command names. Files the project ignores count too: an ignored
 * `.npmrc` changes what `npm test` does as much as a committed one. Installed dependencies (`node_modules`) are not
 * compared: when the mission prepares worktrees, every ignored file is removed and the setup command installs them
 * again before the check (mission.ts, checkLead).
 */

export type CheckRequest = {
  /** What the command is for, in its messages: the project's check (the default) or its setup command. */
  purpose?: "check" | "setup";
  worktree: string;
  /** The commit the mission started from: what the definitions are compared with. */
  baseCommit: string;
  command: string;
  /** The scrubbed environment from agentEnvironment. */
  env: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Files Conductor itself copied into the worktree just before, from the operator's checkout: not the agent's changes. */
  preparedFiles?: string[];
  /**
   * True when every ignored file in the worktree was put there by Conductor's preparation (a new worktree, or one
   * whose ignored files were cleared before it was prepared again). Then ignored files are not compared: what the
   * setup command produced is not the agent's.
   */
  ignoredByConductor?: boolean;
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

/** Names of files that decide what a project's commands do, in lower case: file systems that ignore case read `.NPMRC`. */
const DEFINITIONS = new Set([
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "bun.lock", "bun.lockb",
  ".npmrc", ".yarnrc", ".yarnrc.yml", ".pnpmfile.cjs", "turbo.json", "nx.json", "lerna.json", "deno.json", "deno.jsonc",
  "makefile", "gnumakefile", "justfile", "taskfile.yml", "pyproject.toml", "setup.py", "setup.cfg", "tox.ini", "noxfile.py", "pytest.ini", "conftest.py",
  "cargo.toml", "cargo.lock", "go.mod", "go.sum", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "pom.xml",
]);

/** Config files of test runners and the tools they load, by the start of their name, in lower case. */
const CONFIG_PREFIXES = [
  "vitest.config.", "vitest.workspace.", "vite.config.", "jest.config.", "playwright.config.", "cypress.config.", "karma.conf.",
  ".mocharc", "babel.config.", ".babelrc", "tsconfig", "jsconfig", ".swcrc",
];

const definesByName = (file: string): boolean => {
  const name = path.posix.basename(file).toLowerCase();
  return DEFINITIONS.has(name) || CONFIG_PREFIXES.some((prefix) => name.startsWith(prefix));
};

/** Paths a command or a script names, relative to `folder` and in lower case: words with a slash or a dot, and option values. */
function namedPaths(text: string, folder: string): string[] {
  return text
    .split(/[\s;&|()<>"'`]+/)
    .map((word) => word.replace(/^-[^=]*=/, ""))
    .filter((word) => !word.startsWith("-") && !/^[a-z][a-z0-9+.-]*:\/\//i.test(word) && (word.includes("/") || word.includes(".") || word.includes("\\")))
    .map((word) => path.posix.normalize(path.posix.join(folder, word.replace(/\\/g, "/").replace(/^\.\//, ""))).toLowerCase())
    .filter((file) => file !== "." && !file.startsWith("../"));
}

/** The most of the command's output kept: its end, where the failure is. */
const KEPT_OUTPUT = 64 * 1024;

/**
 * How long to wait for the output to end once the command has exited or been stopped. Something it started in the
 * background (a server, a watcher) can hold the output open for as long as it runs; the check does not wait for that.
 */
const OUTPUT_GRACE_MS = 3_000;

/**
 * The files among `changed` that define what the command does: by name, because the command names them, or because a
 * script names them (`scriptFiles`, from the manifests).
 */
export function definingFiles(changed: string[], command: string, scriptFiles: string[] = []): string[] {
  const named = new Set([...namedPaths(command, ""), ...scriptFiles.map((file) => file.toLowerCase())]);
  return changed.filter((file) => definesByName(file) || named.has(file.toLowerCase()));
}

/**
 * The files every `package.json` in the worktree names in its scripts, relative to the worktree. Read from disk, which
 * is only right once no manifest has changed since the start: runCheck asks only then.
 */
function scriptFiles(worktree: string, tracked: string[]): string[] {
  const files: string[] = [];
  for (const manifest of tracked.filter((file) => path.posix.basename(file).toLowerCase() === "package.json" && !file.split("/").includes("node_modules"))) {
    let scripts: unknown;
    try {
      scripts = (JSON.parse(fs.readFileSync(path.join(worktree, manifest), "utf8")) as { scripts?: unknown }).scripts;
    } catch {
      continue;
    }
    if (typeof scripts !== "object" || scripts === null) continue;
    const folder = path.posix.dirname(manifest) === "." ? "" : path.posix.dirname(manifest);
    for (const script of Object.values(scripts)) if (typeof script === "string") files.push(...namedPaths(script, folder));
  }
  return files;
}

export async function runCheck(request: CheckRequest): Promise<CheckResult> {
  const started = Date.now();
  const purpose = request.purpose ?? "check";
  const result = (state: CheckState, summary: string, extra: Partial<CheckResult> = {}): CheckResult => ({
    state, command: request.command, exitCode: null, output: "", durationMs: Date.now() - started, changedDefinitions: [], summary, ...extra,
  });

  let changed: string[];
  let tracked: string[];
  try {
    // NUL-separated, so git does not quote names with other than plain letters in them.
    const names = (text: string) => text.split("\0").filter(Boolean);
    changed = [
      ...names(await git(request.worktree, ["diff", "--name-only", "-z", "--no-renames", request.baseCommit])),
      ...names(await git(request.worktree, ["ls-files", "-z", "--others", "--exclude-standard"])),
      // Ignored files as well, folders the project ignores whole (node_modules) as one entry.
      ...(request.ignoredByConductor ? [] : names(await git(request.worktree, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"])).filter((name) => !name.endsWith("/"))),
    ];
    const prepared = new Set((request.preparedFiles ?? []).map((file) => file.toLowerCase()));
    changed = changed.filter((file) => !prepared.has(file.toLowerCase()));
    tracked = names(await git(request.worktree, ["ls-files", "-z"]));
  } catch (error) {
    return result("not_started", `Conductor did not run ${request.command}: it could not compare the worktree with the mission's start (${String(error instanceof Error ? error.message : error).split(/\r?\n/)[0]}).`);
  }
  let changedDefinitions = definingFiles(changed, request.command);
  if (changedDefinitions.length === 0) changedDefinitions = definingFiles(changed, request.command, scriptFiles(request.worktree, tracked));
  if (changedDefinitions.length > 0) {
    return result("held", `Conductor did not run ${request.command}: the agent changed ${changedDefinitions.join(", ")}, which ${changedDefinitions.length === 1 ? "decides" : "decide"} what it does, so it waits for your approval.`, { changedDefinitions });
  }
  if (request.signal?.aborted) return result("stopped", `Conductor did not run ${request.command}: the mission was stopped.`);

  return new Promise<CheckResult>((resolve) => {
    let output = "";
    let settled = false;
    let why: "timed_out" | "stopped" | null = null;
    let exitCode: number | null = null;
    let lingering = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(request.command, {
        cwd: request.worktree, env: request.env, shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
        // On POSIX the command gets a process group of its own, so the whole group can be stopped.
        detached: process.platform !== "win32",
      });
    } catch (error) {
      resolve(result("not_started", `Conductor could not start the ${purpose}: ${String(error instanceof Error ? error.message : error).split(/\r?\n/)[0]}.`));
      return;
    }
    const keep = (chunk: string) => {
      output = (output + chunk).slice(-KEPT_OUTPUT);
      // Cutting the start may have split a character in two; drop the half.
      if (/^[\udc00-\udfff]/.test(output)) output = output.slice(1);
    };
    // Decoding per stream keeps a character split across two chunks whole.
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);

    let grace: NodeJS.Timeout | undefined;
    /** Ends the wait for the output after a while: what is still holding it open is not waited for. */
    const giveUpOnOutput = () => {
      if (grace) return;
      grace = setTimeout(() => {
        lingering = true;
        child.stdout?.destroy();
        child.stderr?.destroy();
        conclude();
      }, OUTPUT_GRACE_MS);
    };
    const stop = (reason: "timed_out" | "stopped") => {
      if (settled || why) return;
      why = reason;
      stopTree(child.pid);
      giveUpOnOutput();
    };
    const timer = setTimeout(() => stop("timed_out"), request.timeoutMs);
    const onAbort = () => stop("stopped");
    request.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (value: CheckResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (grace) clearTimeout(grace);
      request.signal?.removeEventListener("abort", onAbort);
      resolve(value);
    };
    const conclude = () => {
      const left = lingering ? " Something it started was still running and holding its output; Conductor stopped waiting for it." : "";
      if (why === "timed_out") finish(result("timed_out", `${request.command} did not finish within ${Math.round(request.timeoutMs / 1000)} seconds and was stopped, so ${purpose === "check" ? "the work is not checked" : "the worktree is not set up"}.${left}`, { output, exitCode }));
      else if (why === "stopped") finish(result("stopped", `${request.command} was stopped with the mission.${left}`, { output, exitCode }));
      else if (exitCode === 0) finish(result("passed", `Conductor ran ${request.command} in the worktree and it passed.${left}`, { output, exitCode }));
      else finish(result("failed", `Conductor ran ${request.command} in the worktree and it failed (exit ${exitCode ?? "unknown"}). ${lastLine(output, exitCode)}${left}`, { output, exitCode }));
    };
    child.on("error", (error) => finish(result("not_started", `Conductor could not start ${request.command}: ${error.message}.`, { output })));
    child.on("exit", (code) => {
      exitCode = typeof code === "number" ? code : null;
      giveUpOnOutput();
    });
    child.on("close", (code) => {
      if (exitCode === null && typeof code === "number") exitCode = code;
      conclude();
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

function lastLine(output: string, exitCode: number | null): string {
  const lines = output.split(/\r?\n/).map((text) => text.trim()).filter(Boolean);
  // cmd.exe and sh say a program was not found in their own words, cmd's over two lines; say it plainly.
  if (exitCode === 9009 || exitCode === 127 || /is not recognized as an internal or external command/i.test(lines.slice(-2).join(" "))) {
    return "The shell did not find the program it names; check the command in the project's settings.";
  }
  const line = lines.at(-1);
  return line ? `Its last line: "${line.length > 200 ? `${line.slice(0, 200)}...` : line}".` : "It printed nothing.";
}

