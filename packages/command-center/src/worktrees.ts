import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GitError, git, gitOk } from "./git.js";
import { LEAD_SLUG, branchFor, childSlug, isAgentSlug, isMissionRef, isProjectSlug, worktreePathFor } from "./names.js";

/**
 * One git worktree per agent, outside the repository, on a branch of its own
 * (docs/command-center/ARCHITECTURE.md section 3). A worktree separates files and nothing else: it is a workspace
 * convention, not a sandbox.
 */

export type WorktreeErrorCode =
  | "git_unavailable" | "invalid_place" | "not_a_repository" | "inside_repository" | "branch_conflict"
  | "invalid_name" | "name_taken" | "unknown_base" | "unknown_parent" | "parent_off_branch"
  | "path_exists" | "path_too_long" | "create_failed" | "not_found" | "nested_repository" | "in_use";

/** A refusal with a message that says what to change. `code` is stable; the message is for the model or the operator. */
export class WorktreeError extends Error {
  constructor(readonly code: WorktreeErrorCode, message: string) {
    super(message);
    this.name = "WorktreeError";
  }
}

export type MissionPlace = {
  /** The operator's checkout of the project. */
  repoPath: string;
  /** CONDUCTOR_HOME. */
  home: string;
  projectSlug: string;
  /** The mission's short id, for example m-7f3a. */
  missionRef: string;
};

export type AgentWorktree = {
  slug: string;
  branch: string;
  path: string;
  /** The commit the branch was created from. */
  baseCommit: string;
  /**
   * True when the parent had uncommitted changes at that moment. The child does not have them: it starts from the
   * parent's last commit, and the parent should be told.
   */
  parentDirty: boolean;
};

export type MissionWorktree = {
  slug: string;
  path: string;
  /** The branch checked out there now, or null when the agent left HEAD detached. */
  branch: string | null;
  head: string;
  /** False when the agent has switched away from the branch Conductor gave it. */
  onOwnBranch: boolean;
};

/** The lead's worktree, on the team branch, from the ref the operator chose when assigning the goal. */
export async function createLeadWorktree(place: MissionPlace, baseRef: string): Promise<AgentWorktree> {
  checkPlace(place);
  const top = await repositoryTop(place);
  if (!baseRef || baseRef.startsWith("-")) throw new WorktreeError("unknown_base", `${JSON.stringify(baseRef)} is not a branch, tag or commit of this repository.`);
  const baseCommit = await resolveCommit(top, baseRef);
  if (!baseCommit) throw new WorktreeError("unknown_base", `The base "${baseRef}" does not exist in ${top}. Choose an existing branch, tag or commit.`);
  return addWorktree(place, top, LEAD_SLUG, baseCommit, false);
}

/**
 * A worker's worktree, branched from its parent's branch as it is now. `shortName` comes from a model, so a refusal
 * names the fix.
 */
export async function createChildWorktree(place: MissionPlace, parentSlug: string, shortName: string): Promise<AgentWorktree> {
  checkPlace(place);
  const top = await repositoryTop(place);
  const named = childSlug(parentSlug, shortName);
  if (!named.ok) throw new WorktreeError(isAgentSlug(parentSlug) ? "invalid_name" : "unknown_parent", named.error);
  const parentBranch = branchFor(place.missionRef, parentSlug);
  const baseCommit = await resolveCommit(top, `refs/heads/${parentBranch}`);
  if (!baseCommit) throw new WorktreeError("unknown_parent", `The agent "${parentSlug}" has no branch in mission ${place.missionRef}, so nothing can be branched from it.`);

  const parentPath = worktreePathFor(place.home, place.projectSlug, place.missionRef, parentSlug);
  let parentDirty = false;
  if ((await isRegistered(top, parentPath)) && fs.existsSync(parentPath)) {
    // A worker starts from its parent's own branch. A parent that has wandered off it would get a child without its
    // latest commits and never know, so it is told to go back first.
    const current = await git(parentPath, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch((error: unknown) => (error instanceof GitError && error.exitCode !== null ? "" : Promise.reject(error)));
    if (current !== parentBranch) {
      throw new WorktreeError("parent_off_branch", `"${parentSlug}" is ${current ? `on the branch ${current}` : "not on any branch"}, and a worker starts from ${parentBranch}. Switch back (git switch ${parentBranch}), commit what the worker needs there, then spawn it.`);
    }
    parentDirty = (await git(parentPath, ["status", "--porcelain"])) !== "";
  }
  return addWorktree(place, top, named.slug, baseCommit, parentDirty);
}

/**
 * The worktrees of one mission that exist now, lead first, then by slug. An agent is found by its folder, not by the
 * branch it has checked out: the operator may check a mission branch out elsewhere, and an agent may switch branch.
 */
export async function listMissionWorktrees(place: MissionPlace): Promise<MissionWorktree[]> {
  checkPlace(place);
  const top = await repositoryTop(place);
  const missionRoot = path.dirname(worktreePathFor(place.home, place.projectSlug, place.missionRef, LEAD_SLUG));
  const found: MissionWorktree[] = [];
  for (const entry of await registeredWorktrees(top)) {
    const slug = path.basename(entry.path);
    if (!isAgentSlug(slug) || !fs.existsSync(entry.path) || !samePath(path.dirname(entry.path), missionRoot)) continue;
    found.push({ slug, path: worktreePathFor(place.home, place.projectSlug, place.missionRef, slug), branch: entry.branch, head: entry.head, onOwnBranch: entry.branch === branchFor(place.missionRef, slug) });
  }
  return found.sort((a, b) => (a.slug === LEAD_SLUG ? -1 : b.slug === LEAD_SLUG ? 1 : a.slug.localeCompare(b.slug)));
}

export type ArchivedWorktree = {
  slug: string;
  /** The branch is kept: only the operator deletes branches. */
  branch: string;
  /** Set when the worktree held work its branch does not: the ref that now holds a commit of it. */
  snapshotRef: string | null;
  snapshotCommit: string | null;
};

/**
 * Removes an agent's worktree and keeps its branch. Work the branch does not hold is first saved under
 * refs/conductor/snapshots/: uncommitted and untracked files as a commit on top of what the agent had checked out,
 * and commits the agent made off its branch (a detached HEAD, an unfinished rebase) as they are. Files the project
 * ignores (dependency folders, build output) are not saved. The branch and the agent's own index are not touched.
 *
 * It can be called again after a failure. On Windows a folder that a running program still uses cannot be removed;
 * the work is saved by then, and the next call finishes the removal.
 */
export async function archiveAgentWorktree(place: MissionPlace, slug: string): Promise<ArchivedWorktree> {
  checkPlace(place);
  const top = await repositoryTop(place);
  if (!isAgentSlug(slug)) throw new WorktreeError("not_found", `${JSON.stringify(slug)} is not an agent of mission ${place.missionRef}.`);
  return oneAtATime(top, () => archiveNow(place, top, slug));
}

async function archiveNow(place: MissionPlace, top: string, slug: string): Promise<ArchivedWorktree> {
  const where = worktreePathFor(place.home, place.projectSlug, place.missionRef, slug);
  const branch = branchFor(place.missionRef, slug);
  const snapshotRef = `refs/conductor/snapshots/${place.missionRef}/${slug}`;
  const registered = await isRegistered(top, where);
  const present = fs.existsSync(where);
  // A folder that git does not know and no branch goes with was not made by this mission: it is left alone.
  if (!registered && !(await branchExists(top, branch))) throw new WorktreeError("not_found", `The agent "${slug}" has no worktree in mission ${place.missionRef}.`);

  if (registered && present) {
    const head = await git(where, ["rev-parse", "HEAD"]);
    let unsaved: string | null = null;
    if ((await git(where, ["status", "--porcelain"])) !== "") unsaved = await snapshotCommit(where, slug, head);
    else if (!(await gitOk(top, ["merge-base", "--is-ancestor", head, `refs/heads/${branch}`]))) unsaved = head;
    if (unsaved) await git(top, ["update-ref", snapshotRef, unsaved]);
    await git(top, ["worktree", "remove", "--force", where]).catch((error: unknown) => (error instanceof GitError ? undefined : Promise.reject(error)));
  }
  // What is left is a registration without a folder (removed by hand), a folder git no longer knows (an earlier
  // attempt that Windows would not let finish), or nothing.
  await git(top, ["worktree", "prune"]);
  removeFolder(where);
  const snapshot = await resolveCommit(top, snapshotRef);
  if (fs.existsSync(where)) {
    throw new WorktreeError("in_use", `The folder ${where} could not be removed because another program is using it, for example a server the agent started. ${snapshot ? `Its unsaved work is kept at ${snapshotRef}. ` : ""}Stop that program, then archive again.`);
  }
  return { slug, branch, snapshotRef: snapshot ? snapshotRef : null, snapshotCommit: snapshot };
}

/** A commit on top of `head` holding the worktree as it is on disk: changed, deleted and untracked files. */
async function snapshotCommit(where: string, slug: string, head: string): Promise<string> {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "conductor-snapshot-"));
  try {
    const env = { GIT_INDEX_FILE: path.join(scratch, "index") };
    await git(where, ["read-tree", head], { env });
    const nested = (paths: string[]) => new WorktreeError("nested_repository", `The worktree of "${slug}" holds a git repository of its own${paths.length ? ` at ${paths.join(", ")}` : ""}. A snapshot cannot save its contents, so nothing was removed. Move or delete that folder, then archive again.`);
    try {
      await git(where, ["add", "--all"], { env });
    } catch (error) {
      if (error instanceof GitError && /does not have a commit checked out/.test(error.stderr)) throw nested([]);
      throw error;
    }
    // A repository inside the worktree is recorded as a bare pointer to a commit, without its files. The project's
    // own submodules are already such pointers in `head`; anything new is something the agent made or cloned.
    const pointers = (listing: string) => listing.split("\0").filter((line) => line.startsWith("160000 ")).map((line) => line.slice(line.indexOf("\t") + 1));
    const before = new Set(pointers(await git(where, ["ls-tree", "-r", "-z", head])));
    const added = pointers(await git(where, ["ls-files", "--stage", "-z"], { env })).filter((entry) => !before.has(entry));
    if (added.length > 0) throw nested(added);
    const tree = await git(where, ["write-tree"], { env });
    // The snapshot is Conductor's commit, not the operator's and not the agent's, and must not depend on a
    // configured identity being present.
    const identity = { GIT_AUTHOR_NAME: "Conductor", GIT_AUTHOR_EMAIL: "conductor@localhost", GIT_COMMITTER_NAME: "Conductor", GIT_COMMITTER_EMAIL: "conductor@localhost" };
    return await git(where, ["commit-tree", tree, "-p", head, "-m", `Snapshot of ${slug} before its worktree was archived`], { env: identity });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function addWorktree(place: MissionPlace, top: string, slug: string, baseCommit: string, parentDirty: boolean): Promise<AgentWorktree> {
  return oneAtATime(top, () => addWorktreeNow(place, top, slug, baseCommit, parentDirty));
}

async function addWorktreeNow(place: MissionPlace, top: string, slug: string, baseCommit: string, parentDirty: boolean): Promise<AgentWorktree> {
  const branch = branchFor(place.missionRef, slug);
  const where = worktreePathFor(place.home, place.projectSlug, place.missionRef, slug);
  if (isInside(where, top)) {
    throw new WorktreeError("inside_repository", `Worktrees must be outside the repository, and ${where} is inside ${top}. Set CONDUCTOR_HOME to a folder outside it.`);
  }
  // git stores a branch as a file, so a branch named "conductor" leaves no room for a folder of that name.
  for (const blocking of ["conductor", `conductor/${place.missionRef}`]) {
    if (await branchExists(top, blocking)) throw new WorktreeError("branch_conflict", `This repository has a branch named "${blocking}", which blocks every branch under ${blocking}/. Rename it (git branch -m ${blocking} <new name>).`);
  }
  if (await branchExists(top, branch)) throw new WorktreeError("name_taken", nameTaken(place, slug, branch));
  if (fs.existsSync(where)) throw new WorktreeError("path_exists", `The folder ${where} already exists and is not this mission's worktree. Remove it, or start the mission under a new id.`);
  fs.mkdirSync(path.dirname(where), { recursive: true });
  try {
    await git(top, ["worktree", "add", "-b", branch, where, baseCommit]);
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    // Another process made an agent of this name between the check above and this command. What is there is that
    // agent's, so nothing is undone.
    if (/a branch named .* already exists/.test(error.stderr) || (await isRegistered(top, where))) throw new WorktreeError("name_taken", nameTaken(place, slug, branch));
    await undoFailedAdd(top, branch, where, baseCommit);
    if (/File ?name too long|path too long/i.test(error.stderr)) {
      throw new WorktreeError("path_too_long", `Files in ${where} would have paths longer than this machine allows. Set CONDUCTOR_HOME to a shorter folder, or turn on long paths for git (core.longpaths).`);
    }
    throw new WorktreeError("create_failed", `git could not create the worktree at ${where}: ${error.stderr.trim().split(/\r?\n/).pop() ?? "no message"}`);
  }
  return { slug, branch, path: where, baseCommit, parentDirty };
}

function nameTaken(place: MissionPlace, slug: string, branch: string): string {
  return slug === LEAD_SLUG
    ? `Mission ${place.missionRef} already has a team branch (${branch}). Start the new mission under another id.`
    : `An agent named "${slug}" already exists in this mission. Choose another worker name.`;
}

/**
 * A failed `git worktree add` can leave the new branch and part of the folder behind, which would refuse every retry
 * as a taken name. The branch is deleted only if it is still exactly what this call created: at the base commit.
 */
async function undoFailedAdd(top: string, branch: string, where: string, baseCommit: string): Promise<void> {
  removeFolder(where);
  await gitOk(top, ["worktree", "prune"]);
  await gitOk(top, ["update-ref", "-d", `refs/heads/${branch}`, baseCommit]);
}

/** Removes a folder if it can. A folder a running program still uses stays on Windows; the caller checks. */
function removeFolder(where: string): void {
  try {
    fs.rmSync(where, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch (error) {
    if (!["EPERM", "EBUSY", "ENOTEMPTY", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
}

/**
 * Creating and archiving worktrees in one repository happen one after another within this process. Two spawns with
 * the same name then cannot both pass the "is the name free" check, and a failed attempt can be undone without
 * touching what another attempt has just made.
 */
const queues = new Map<string, Promise<void>>();

function oneAtATime<T>(top: string, work: () => Promise<T>): Promise<T> {
  const key = canonical(top);
  const result = (queues.get(key) ?? Promise.resolve()).then(work);
  const settled = result.then(() => undefined, () => undefined);
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return result;
}

async function isRegistered(top: string, where: string): Promise<boolean> {
  return (await registeredWorktrees(top)).some((entry) => samePath(entry.path, where));
}

type RegisteredWorktree = { path: string; head: string; branch: string | null };

async function registeredWorktrees(top: string): Promise<RegisteredWorktree[]> {
  const entries: RegisteredWorktree[] = [];
  for (const block of (await git(top, ["worktree", "list", "--porcelain"])).split(/\r?\n\r?\n/)) {
    const field = (name: string) => block.split(/\r?\n/).find((line) => line.startsWith(`${name} `))?.slice(name.length + 1);
    const where = field("worktree");
    if (where) entries.push({ path: path.resolve(where), head: field("HEAD") ?? "", branch: field("branch")?.replace(/^refs\/heads\//, "") ?? null });
  }
  return entries;
}

function branchExists(top: string, branch: string): Promise<boolean> {
  return gitOk(top, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
}

function checkPlace(place: MissionPlace): void {
  if (!isProjectSlug(place.projectSlug)) throw new WorktreeError("invalid_place", `${JSON.stringify(place.projectSlug)} is not a project folder name Conductor assigned.`);
  if (!isMissionRef(place.missionRef)) throw new WorktreeError("invalid_place", `${JSON.stringify(place.missionRef)} is not a mission id. A mission id looks like m-7f3a.`);
}

/** The top folder of the operator's checkout, as git reports it. Refuses a folder that is not one. */
async function repositoryTop(place: MissionPlace): Promise<string> {
  if (!fs.existsSync(place.repoPath)) throw new WorktreeError("not_a_repository", `${place.repoPath} does not exist.`);
  let top: string;
  try {
    top = path.resolve(await git(place.repoPath, ["rev-parse", "--show-toplevel"]));
  } catch (error) {
    if (error instanceof GitError && error.exitCode === null) throw new WorktreeError("git_unavailable", `git could not be run or did not answer (${error.stderr.trim()}). Install git and make sure it is on the PATH.`);
    throw new WorktreeError("not_a_repository", `${place.repoPath} is not a git repository with a checkout.`);
  }
  if (!samePath(top, place.repoPath)) throw new WorktreeError("not_a_repository", `${place.repoPath} is a folder inside the repository at ${top}. Register the repository's top folder.`);
  return top;
}

/** The commit a ref names, or null when git says there is none. A git that cannot run is an error, not a missing ref. */
async function resolveCommit(top: string, ref: string): Promise<string | null> {
  try {
    return await git(top, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]);
  } catch (error) {
    if (error instanceof GitError && error.exitCode !== null) return null;
    throw error;
  }
}

function canonical(p: string): string {
  const resolved = fs.existsSync(p) ? fs.realpathSync.native(p) : path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function samePath(a: string, b: string): boolean {
  return canonical(a) === canonical(b);
}

/** Whether `child` is `parent` or lies inside it. `child` may not exist yet, so its existing ancestor is resolved. */
function isInside(child: string, parent: string): boolean {
  let existing = path.resolve(child);
  const missing: string[] = [];
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    missing.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  const relative = path.relative(canonical(parent), path.join(canonical(existing), ...missing.map((part) => (process.platform === "win32" ? part.toLowerCase() : part))));
  // A folder whose own name begins with two dots ("..conductor") is inside; only ".." itself leads out.
  return relative === "" || !(relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative));
}
