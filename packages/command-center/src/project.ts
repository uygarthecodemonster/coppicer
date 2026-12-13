import fs from "node:fs";
import path from "node:path";
import { gitOk, git } from "./git.js";
import { protectedKind, secretKind } from "./policy-paths.js";

/**
 * A project the operator has added: one repository on this machine and the commands Coppicer runs in it. See
 * docs/command-center/ARCHITECTURE.md section 3 (preparing a worktree) and section 6 (Coppicer verifies).
 *
 * The commands are the operator's, registered here, and never read from a worktree, where an agent could change them.
 */
export type ProjectSettings = {
  /** The repository's owner and name, such as acme/ledger-api. Shown to the operator and to repo-pulse. */
  repo: string;
  /** The repository on this machine: its top folder. */
  path: string;
  defaultBranch: string;
  /** Run in a new worktree before an agent starts, such as an offline install. Optional. */
  setupCommand: string | null;
  /** What tells Coppicer the work holds, such as `pnpm test`. Run in the agent's worktree before "done" is accepted. */
  checkCommand: string;
  /** How long the check may run before it is stopped and counted as not passed. */
  checkTimeoutMs: number;
  /** Ignored files copied into each new worktree, such as a test-only env file. Paths from the repository's top. */
  include: string[];
  /** Ports handed to agents for dev servers, one each. */
  ports: { from: number; to: number };
  enabled: boolean;
};

export type ProjectProblem = { field: keyof ProjectSettings; problem: string };

/**
 * What is wrong with one entry of the include list, or null. Checked when the settings are saved and again before each
 * copy, so a list saved before a rule existed is still held to it. `repoPath` is the repository's top folder.
 */
export function includeProblem(entry: string, repoPath: string): string | null {
  const normal = path.posix.normalize(entry.replace(/\\/g, "/"));
  if (entry.trim() === "" || path.isAbsolute(entry) || /^[A-Za-z]:/.test(entry) || normal.startsWith("../") || normal === ".." || normal === "." || normal.endsWith("/")) {
    return `"${entry}" is not a file inside the repository. Give each file from the repository's top folder, such as config/settings.test.json.`;
  }
  // A pattern, a Windows stream (file:stream) or a short name (ENV~1) can reach a file under a name the checks
  // below do not recognise.
  if (/[*?[\]:]/.test(normal) || /(^|\/)[^/]*~\d/.test(normal)) {
    return `"${entry}" is not a plain file name. Give the file's full name, without patterns, streams or short names, such as config/settings.test.json.`;
  }
  const where = path.isAbsolute(repoPath) ? path.join(repoPath, normal) : null;
  if (where && fs.existsSync(where) && fs.statSync(where).isDirectory()) {
    return `"${entry}" is a folder. Name each file to copy, so that nothing else in the folder is copied with it.`;
  }
  const secret = secretKind(normal);
  if (secret) return `"${entry}" is ${secret}, and those are never copied into a worktree. If the tests need settings, give them a file with test-only values under a name that is not an env file or a key, such as config/settings.test.json.`;
  const guarded = protectedKind(normal);
  if (guarded) return `"${entry}" belongs to ${guarded}, which is not copied into worktrees.`;
  return null;
}

/** GitHub's rules: an owner of letters, digits and single hyphens between them; a name that is not . or .. */
const REPO = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}\/(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;
/** Characters that do not belong in a one-line command: controls (tab aside) and Unicode's line separators. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const NOT_ONE_LINE = /[\u0000-\u0008\u000a-\u001f\u007f\u2028\u2029]/;
const LONGEST_CHECK_MS = 2 * 60 * 60 * 1000;

/**
 * Every problem with the settings, each saying what to change. Empty when the project can be used. It reads the
 * repository (that it is one, and has the default branch) but changes nothing.
 */
export async function checkProjectSettings(settings: ProjectSettings): Promise<ProjectProblem[]> {
  const problems: ProjectProblem[] = [];
  const add = (field: keyof ProjectSettings, problem: string) => problems.push({ field, problem });

  if (!REPO.test(settings.repo) || settings.repo.endsWith(".git")) add("repo", `"${settings.repo}" is not an owner/name such as acme/ledger-api.`);

  if (!path.isAbsolute(settings.path)) {
    add("path", `"${settings.path}" is not a full path. Give the repository's folder from the drive or root, such as C:\\code\\ledger-api.`);
  } else if (!fs.existsSync(settings.path)) {
    add("path", `There is no folder at ${settings.path}.`);
  } else {
    let top: string | null = null;
    let gitDir = "";
    let commonDir = "";
    try {
      top = await git(settings.path, ["rev-parse", "--show-toplevel"]);
      gitDir = await git(settings.path, ["rev-parse", "--absolute-git-dir"]);
      commonDir = await git(settings.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    } catch {
      add("path", `${settings.path} is not inside a git repository.`);
    }
    const same = (a: string, b: string) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
    // Branch names are compared exactly: a file system that ignores case finds refs/heads/MAIN until git packs its refs.
    const branches = top === null ? [] : (await git(settings.path, ["for-each-ref", "--format=%(refname:short)", "refs/heads/"])).split(/\r?\n/).filter(Boolean);
    if (top !== null && !same(path.resolve(top), path.resolve(fs.realpathSync.native(settings.path)))) {
      add("path", `${settings.path} is inside a repository whose top folder is ${path.resolve(top)}. Give the top folder.`);
    } else if (top !== null && !same(path.resolve(gitDir), path.resolve(commonDir))) {
      add("path", `${settings.path} is a worktree of the repository at ${path.dirname(path.resolve(commonDir))}. Give that repository's own folder; Coppicer makes the worktrees.`);
    } else if (top !== null && !(await gitOk(settings.path, ["check-ref-format", "--branch", settings.defaultBranch]))) {
      add("defaultBranch", `"${settings.defaultBranch}" is not a branch name git accepts.`);
    } else if (top !== null && !branches.includes(settings.defaultBranch)) {
      const near = branches.find((name) => name.toLowerCase() === settings.defaultBranch.toLowerCase().replace(/^refs\/heads\//, ""));
      add("defaultBranch", `The repository has no local branch "${settings.defaultBranch}". ${near ? `Did you mean ${near}? Branch names are exact.` : "Name one it has, such as main."}`);
    }
  }

  for (const [field, command, required] of [["checkCommand", settings.checkCommand, true], ["setupCommand", settings.setupCommand, false]] as const) {
    if (command === null || command.trim() === "") {
      if (required) add(field, "Give the command that tells you the work holds, such as pnpm test. Coppicer runs it in the agent's worktree before it accepts done.");
    } else if (NOT_ONE_LINE.test(command)) {
      add(field, "Give one line of plain text, without line breaks or control characters. To run several commands, put them in a script in the repository and name the script.");
    }
  }

  if (!Number.isInteger(settings.checkTimeoutMs) || settings.checkTimeoutMs < 10_000 || settings.checkTimeoutMs > LONGEST_CHECK_MS) {
    add("checkTimeoutMs", "Give the check between 10 seconds and 2 hours to run.");
  }

  for (const entry of settings.include) {
    const problem = includeProblem(entry, settings.path);
    if (problem) add("include", problem);
  }

  const { from, to } = settings.ports;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1024 || to > 65535 || from > to) {
    add("ports", "Give a range of ports from 1024 to 65535, the first no higher than the last, such as 4100 to 4199.");
  }
  return problems;
}
