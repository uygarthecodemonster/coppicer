import os from "node:os";
import path from "node:path";

/**
 * Names for the agents of a coding mission, and the branch and folder each name becomes
 * (docs/command-center/ARCHITECTURE.md section 3). A model writes a worker's short name, and that name ends up as a
 * git ref and a folder on disk, so every name is validated here and nothing else builds a path or a ref by hand.
 */

/** The slug and folder of a mission's lead. */
export const LEAD_SLUG = "lead";
/** The last part of the lead's branch: the lead's branch is the team's result. */
export const TEAM_BRANCH_LEAF = "team";

const SHORT_NAME = /^[a-z][a-z0-9]{1,15}$/;
/** Windows refuses these as file or folder names, with or without an extension. */
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
const MISSION_REF = /^m-[a-z0-9]{4,12}$/;
const PROJECT_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const MAX_PROJECT_SLUG = 40;
/**
 * Three full-length names and their hyphens: as deep as a tree may ever go under its lead (the depth ceiling is four
 * levels). The slug is a folder name on Windows, where the whole path to a file is limited, so it must not grow
 * without bound.
 */
export const MAX_SLUG_LENGTH = 50;

export type NameCheck = { ok: true } | { ok: false; error: string };
export type SlugResult = { ok: true; slug: string } | { ok: false; error: string };

/**
 * Whether a parent may give this short name to a worker. A refusal says what to change, because it goes back to the
 * model that wrote the name. Short names have no hyphen, so two parents can never produce the same slug.
 */
export function checkShortName(name: string): NameCheck {
  if (typeof name !== "string" || !SHORT_NAME.test(name)) {
    return { ok: false, error: `${JSON.stringify(name)} is not a valid worker name. Use 2 to 16 characters: lower-case letters and digits only, starting with a letter, with no spaces, hyphens or dots (for example "refunds").` };
  }
  if (name === LEAD_SLUG || name === TEAM_BRANCH_LEAF) return { ok: false, error: `"${name}" is reserved for the team itself. Choose another worker name.` };
  if (WINDOWS_DEVICE.test(name)) return { ok: false, error: `"${name}" is a Windows device name and cannot be a folder. Choose another worker name.` };
  return { ok: true };
}

/** The slug of a worker: its short name directly under the lead, otherwise its parent's slug, a hyphen, and its name. */
export function childSlug(parentSlug: string, shortName: string): SlugResult {
  if (!isAgentSlug(parentSlug)) return { ok: false, error: `${JSON.stringify(parentSlug)} is not an agent of this mission.` };
  const check = checkShortName(shortName);
  if (!check.ok) return check;
  const slug = parentSlug === LEAD_SLUG ? shortName : `${parentSlug}-${shortName}`;
  if (slug.length > MAX_SLUG_LENGTH) {
    const room = MAX_SLUG_LENGTH - parentSlug.length - 1;
    return { ok: false, error: room >= 2
      ? `"${shortName}" is too long this deep in the tree. Under "${parentSlug}" a worker name can have at most ${room} characters.`
      : `No worker can be named under "${parentSlug}": the tree is too deep here. Do the work in this agent instead.` };
  }
  return { ok: true, slug };
}

/** Whether this is a slug that childSlug could have produced, or the lead's. */
export function isAgentSlug(slug: string): boolean {
  if (slug === LEAD_SLUG) return true;
  return typeof slug === "string" && slug.length > 0 && slug.length <= MAX_SLUG_LENGTH && slug.split("-").every((part) => checkShortName(part).ok);
}

/** The short id of a mission as it appears in paths and branches, for example m-7f3a. */
export function isMissionRef(ref: string): boolean {
  return typeof ref === "string" && MISSION_REF.test(ref);
}

export function isProjectSlug(slug: string): boolean {
  return typeof slug === "string" && PROJECT_SLUG.test(slug) && !WINDOWS_DEVICE.test(slug);
}

/**
 * The folder name Conductor assigns to a project when it is added: the repository's name, made safe, with a number
 * when another project already has it (two owners can each have a repository called "api").
 */
export function projectSlugFor(repositoryName: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  let base = repositoryName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, MAX_PROJECT_SLUG).replace(/-+$/g, "");
  if (!base) base = "project";
  if (WINDOWS_DEVICE.test(base)) base = `p-${base}`;
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, MAX_PROJECT_SLUG - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** conductor/<mission>/team for the lead, conductor/<mission>/<slug> for every other agent. */
export function branchFor(missionRef: string, slug: string): string {
  assertParts({ missionRef, slug });
  return `conductor/${missionRef}/${slug === LEAD_SLUG ? TEAM_BRANCH_LEAF : slug}`;
}

/** The agent slug a mission branch belongs to, or null when the branch is not one of that mission's. */
export function slugOfBranch(missionRef: string, branch: string): string | null {
  const prefix = `conductor/${missionRef}/`;
  if (!isMissionRef(missionRef) || !branch.startsWith(prefix)) return null;
  const leaf = branch.slice(prefix.length);
  if (leaf === TEAM_BRANCH_LEAF) return LEAD_SLUG;
  return leaf !== LEAD_SLUG && isAgentSlug(leaf) ? leaf : null;
}

/** <home>/worktrees/<project>/<mission>/<agent>. Every part is checked, so the result cannot leave <home>/worktrees. */
export function worktreePathFor(home: string, projectSlug: string, missionRef: string, slug: string): string {
  assertParts({ projectSlug, missionRef, slug });
  return path.join(path.resolve(home), "worktrees", projectSlug, missionRef, slug);
}

/** Where Conductor keeps worktrees and manifests: CONDUCTOR_HOME, or .conductor in the operator's home folder. */
export function conductorHome(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.CONDUCTOR_HOME?.trim();
  return path.resolve(configured || path.join(os.homedir(), ".conductor"));
}

function assertParts(parts: { projectSlug?: string; missionRef?: string; slug?: string }): void {
  if (parts.projectSlug !== undefined && !isProjectSlug(parts.projectSlug)) throw new Error(`Invalid project slug: ${JSON.stringify(parts.projectSlug)}`);
  if (parts.missionRef !== undefined && !isMissionRef(parts.missionRef)) throw new Error(`Invalid mission id: ${JSON.stringify(parts.missionRef)}`);
  if (parts.slug !== undefined && !isAgentSlug(parts.slug)) throw new Error(`Invalid agent slug: ${JSON.stringify(parts.slug)}`);
}
