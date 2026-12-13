import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { runCheck, type CheckResult } from "./check.js";
import { git } from "./git.js";
import { includeProblem } from "./project.js";

/**
 * Preparing a new worktree before its agent starts (docs/command-center/ARCHITECTURE.md section 3): copy the ignored
 * files the project lists, give the agent a port of its own, and run the project's setup command.
 *
 * A worktree is created from a branch an agent may have written, so nothing here trusts what is in it: a file is
 * copied only to a place inside the worktree that no link leads out of, and the setup command, which runs the
 * worktree's code, runs with the agent's scrubbed environment and is held when an agent changed what defines it.
 */

/** The largest file copied from the include list. Test settings are small; anything bigger is a mistake on the list. */
export const LARGEST_INCLUDED_BYTES = 5 * 1024 * 1024;

export type PreparationRequest = {
  /** The operator's checkout: where the included files are copied from. */
  repoPath: string;
  worktree: string;
  /** The commit the worktree's branch started from: what the setup command's definitions are compared with. */
  baseCommit: string;
  include: string[];
  setupCommand: string | null;
  setupTimeoutMs: number;
  /** The scrubbed environment from agentEnvironment. The port is added to it. */
  env: Record<string, string>;
  ports: { from: number; to: number };
  /** Ports already given to other agents. */
  portsInUse: ReadonlySet<number>;
  /** A port given to this worktree before, kept when it is prepared again. */
  port?: number | null;
  signal?: AbortSignal;
};

export type PreparationResult = {
  /** False when the setup command did not pass: the agent should not start in this worktree. */
  ready: boolean;
  /** Included files copied, as the include list names them. */
  copied: string[];
  /** Each included file left out, and why, in words the agent and the operator can act on. */
  notes: string[];
  /** The setup command's run, or null when the project has none. */
  setup: CheckResult | null;
  /** The agent's port, or null when every port in the range is taken. */
  port: number | null;
  /** The environment with COPPICER_AGENT_PORT added. */
  env: Record<string, string>;
  /** One sentence for the account. */
  summary: string;
};

const within = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate);
  // A name inside may begin with two dots ("..cache"); only ".." itself, as a whole first step, leads out.
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

/**
 * Copies the project's included files from the operator's checkout into the worktree. One file that cannot be copied
 * is left out with a note; the others are still copied.
 */
export function copyIncluded(repoPath: string, worktree: string, include: string[]): { copied: string[]; notes: string[] } {
  const copied: string[] = [];
  const notes: string[] = [];
  let repoReal: string;
  let worktreeReal: string;
  try {
    repoReal = fs.realpathSync.native(repoPath);
    worktreeReal = fs.realpathSync.native(worktree);
  } catch (error) {
    return { copied, notes: include.map((entry) => `${entry} was not copied: Coppicer could not open the repository or the worktree (${(error as NodeJS.ErrnoException).code ?? String(error)}).`) };
  }

  for (const entry of include) {
    // The rules a project's settings are checked against, again: the list may have been saved before a rule existed.
    const problem = includeProblem(entry, repoPath);
    if (problem) {
      notes.push(`${entry} was not copied: ${problem}`);
      continue;
    }
    const name = path.posix.normalize(entry.replace(/\\/g, "/"));
    const source = path.join(repoPath, ...name.split("/"));

    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(source);
    } catch {
      notes.push(`${entry} was not copied: there is no such file in ${repoPath}. Create it there, or take it off the project's include list.`);
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      notes.push(`${entry} was not copied: it is ${stat.isSymbolicLink() ? "a link" : "not a plain file"} in ${repoPath}, and only plain files are copied, so that a list entry cannot bring in a file from elsewhere.`);
      continue;
    }
    if (stat.size > LARGEST_INCLUDED_BYTES) {
      notes.push(`${entry} was not copied: it has ${stat.size} bytes, more than the ${LARGEST_INCLUDED_BYTES} an included file may have. Include list entries are for small settings files.`);
      continue;
    }
    let sourceReal: string;
    try {
      sourceReal = fs.realpathSync.native(source);
    } catch {
      notes.push(`${entry} was not copied: Coppicer could not resolve where it is in ${repoPath}.`);
      continue;
    }
    if (!within(repoReal, sourceReal)) {
      notes.push(`${entry} was not copied: a folder on its way is a link that leads out of ${repoPath}.`);
      continue;
    }

    const placed = placeInside(worktreeReal, name);
    if (typeof placed !== "string") {
      notes.push(`${entry} was not copied: ${placed.problem}`);
      continue;
    }
    try {
      // Exclusive: never over a file or a link that appeared since the look above.
      fs.copyFileSync(sourceReal, placed, fs.constants.COPYFILE_EXCL);
      copied.push(name);
    } catch (error) {
      notes.push(`${entry} was not copied: ${(error as NodeJS.ErrnoException).code ?? String(error)} while writing it into the worktree.`);
    }
  }
  return { copied, notes };
}

/**
 * Where `name` goes in the worktree, creating its folders one at a time. The branch the worktree came from may hold a
 * link where a folder of the name should be, leading out of the worktree, so every step is looked at before it is used
 * and nothing is created through a link.
 */
function placeInside(worktreeReal: string, name: string): string | { problem: string } {
  const parts = name.split("/");
  let folder = worktreeReal;
  for (const [index, part] of parts.entries()) {
    const here = path.join(folder, part);
    const last = index === parts.length - 1;
    let stat: fs.Stats | null = null;
    try {
      stat = fs.lstatSync(here);
    } catch {
      stat = null;
    }
    const shown = parts.slice(0, index + 1).join("/");
    if (stat?.isSymbolicLink()) return { problem: `the worktree's branch has a link at ${shown}, and nothing is written through a link.` };
    if (last) {
      if (stat) return { problem: `the worktree's branch already has ${shown}, and the branch's version is kept.` };
      return here;
    }
    if (stat && !stat.isDirectory()) return { problem: `the worktree's branch has a file at ${shown}, where the include list needs a folder.` };
    if (!stat) {
      try {
        fs.mkdirSync(here);
      } catch (error) {
        return { problem: `Coppicer could not create the folder ${shown} in the worktree (${(error as NodeJS.ErrnoException).code ?? String(error)}).` };
      }
    }
    folder = here;
  }
  return { problem: "the include list entry names no file." };
}

/** Whether nothing listens on the port on this machine's loopback address. */
function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/** The first port of the range that no other agent has and nothing on this machine listens on, or null. */
export async function pickPort(range: { from: number; to: number }, inUse: ReadonlySet<number>): Promise<number | null> {
  for (let port = range.from; port <= range.to; port += 1) {
    if (!inUse.has(port) && (await portIsFree(port))) return port;
  }
  return null;
}

/**
 * Removes every file the project ignores from the worktree, every untracked link that leads out of it, and the files
 * an earlier preparation copied unless the
 * agent committed them: installed dependencies, build output, caches, and anything
 * an agent put there that git does not show. Before Coppicer runs the project's check, so that the check runs on what
 * the branch holds and what preparation puts there, not on dependencies an agent may have changed in place.
 *
 * A link is removed as a link: what it leads to is never entered.
 */
export async function clearIgnored(worktree: string, copied: string[] = []): Promise<{ removed: string[]; problems: string[] }> {
  const worktreeReal = fs.realpathSync.native(worktree);
  // --directory lists a folder the project ignores whole (node_modules) as one entry. The files preparation copied
  // go too, ignored or not: an agent may have changed them, and they are copied again from the operator's checkout.
  const ignored = (await git(worktree, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"])).split("\0").filter(Boolean);
  const tracked = new Set((await git(worktree, ["ls-files", "-z", "--", ...copied.map((file) => `:(literal)${file}`)])).split("\0").filter(Boolean));
  const removed: string[] = [];
  const problems: string[] = [];
  // Outside Windows git sees a link as a file, and applies no ignore rule behind it, so a link where the project
  // ignores a folder (node_modules pointing elsewhere) is not listed above. Every untracked link that leads out of the
  // worktree, or nowhere, goes as well: the check must not run on files outside the worktree. --directory lists an
  // untracked folder as one entry and a junction as itself (without it, git on Windows lists the files behind a
  // junction and leaves out one that leads to an empty folder or nowhere). Untracked folders are walked without
  // following links, to find links inside them.
  const linksOut: string[] = [];
  const examine = (name: string) => {
    const target = path.join(worktreeReal, ...name.split("/"));
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(target);
    } catch (error) {
      problems.push(`${name}: git lists it, but it could not be examined (${(error as NodeJS.ErrnoException).code ?? String(error)}), so it is not known whether it leads out of the worktree.`);
      return;
    }
    if (stat.isSymbolicLink()) {
      let leadsTo: string | null = null;
      try {
        leadsTo = fs.realpathSync.native(target);
      } catch {
        leadsTo = null;
      }
      if (leadsTo === null || !within(worktreeReal, leadsTo)) linksOut.push(name);
      return;
    }
    if (!stat.isDirectory()) return;
    let children: fs.Dirent[];
    try {
      children = fs.readdirSync(target, { withFileTypes: true });
    } catch (error) {
      problems.push(`${name}: its contents could not be listed (${(error as NodeJS.ErrnoException).code ?? String(error)}), so it is not known whether a link inside leads out of the worktree.`);
      return;
    }
    for (const child of children) if (child.isSymbolicLink() || child.isDirectory()) examine(`${name}/${child.name}`);
  };
  for (const entry of (await git(worktree, ["ls-files", "-z", "--others", "--exclude-standard", "--directory"])).split("\0").filter(Boolean)) {
    examine(entry.replace(/\/$/, ""));
  }
  // What the project ignores behind a link that goes is not the worktree's: it leaves with the link, untouched.
  const behindLinkOut = (entry: string) => linksOut.some((link) => entry.startsWith(`${link}/`));
  const listed = [...new Set([...ignored.filter((entry) => !behindLinkOut(entry)), ...linksOut, ...copied.filter((file) => !tracked.has(file))])];
  for (const entry of listed) {
    const name = entry.replace(/\/$/, "");
    const target = path.join(worktreeReal, ...name.split("/"));
    try {
      // The folder holding it must itself be inside the worktree: never remove through a link to elsewhere.
      if (!within(worktreeReal, fs.realpathSync.native(path.dirname(target)))) {
        problems.push(`${name}: it is reached through a link that leads out of the worktree, so it was left alone.`);
        continue;
      }
      const stat = fs.lstatSync(target);
      // A link or junction to a folder is removed without its contents: those are not the worktree's.
      if (stat.isSymbolicLink()) fs.rmSync(target, { force: true });
      else fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 });
      removed.push(name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      problems.push(`${name}: ${(error as NodeJS.ErrnoException).code ?? String(error)}${(error as NodeJS.ErrnoException).code === "EBUSY" || (error as NodeJS.ErrnoException).code === "EPERM" ? " (a program may still be using it)" : ""}.`);
    }
  }
  return { removed, problems };
}

/** Copies the included files, picks a port and runs the setup command. */
export async function prepareWorktree(request: PreparationRequest): Promise<PreparationResult> {
  const { copied, notes } = copyIncluded(request.repoPath, request.worktree, request.include);
  const port = request.port ?? (await pickPort(request.ports, request.portsInUse));
  const env = port === null ? { ...request.env } : { ...request.env, COPPICER_AGENT_PORT: String(port) };
  if (port === null) notes.push(`No port was given: every port from ${request.ports.from} to ${request.ports.to} is taken. A dev server will have to find its own.`);

  const setup = request.setupCommand
    ? await runCheck({
      purpose: "setup", worktree: request.worktree, baseCommit: request.baseCommit, command: request.setupCommand, env,
      timeoutMs: request.setupTimeoutMs, signal: request.signal, ignoredByCoppicer: true, preparedFiles: copied,
    })
    : null;
  const ready = setup === null || setup.state === "passed";

  const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  const parts = [
    request.include.length === 0 ? null : `copied ${count(copied.length, "included file", "included files")}${notes.length > 0 && copied.length < request.include.length ? ` of ${request.include.length}` : ""}`,
    setup === null ? null : setup.state === "passed" ? `ran ${setup.command}` : null,
    port === null ? null : `gave the agent port ${port}`,
  ].filter((part): part is string => part !== null);
  const summary = ready
    ? parts.length === 0 ? "Coppicer prepared the worktree; the project lists nothing to copy or set up." : `Coppicer prepared the worktree: it ${parts.join(", ")}.`
    : `Coppicer could not prepare the worktree. ${setup!.summary}`;
  return { ready, copied, notes, setup, port, env, summary };
}
