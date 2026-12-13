import fs from "node:fs";
import path from "node:path";
import { canonicalThrough, isInside } from "./paths.js";

/**
 * What a path means to the rules (docs/command-center/SAFETY.md limits 4 and 9): whether it is inside the agent's
 * worktree, whether it is a file that holds secrets, and whether changing it would change how the repository
 * behaves. A path is judged twice, as written and as the file system resolves it, so a link with a harmless name
 * cannot stand in for a file with a guarded one.
 */

/** Reading, writing into a file, or changing a name in a folder (deleting, moving): a hard link matters only to the second. */
export type Use = "read" | "write" | "remove";

export type PathFinding =
  | { kind: "ok"; resolved: string }
  | { kind: "malformed"; why: string }
  | { kind: "outside"; resolved: string }
  | { kind: "secret"; resolved: string; what: string }
  | { kind: "protected"; resolved: string; what: string }
  | { kind: "linked"; resolved: string };

/** Example and template files hold no values by convention, and agents need them to see which settings exist. */
const ENV_EXAMPLE = /^(\.env(\.[\w-]+)*\.(example|sample|template|dist|defaults)|(example|sample|template)\.env)$/;
const KEY_FILES = /^(id_(rsa|dsa|ecdsa|ed25519)(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx))$/;
const CREDENTIAL_FILES = new Set([
  ".npmrc", ".yarnrc.yml", ".pypirc", ".netrc", "_netrc", ".git-credentials", ".envrc", ".pgpass", ".htpasswd", ".dockercfg", ".vault-token", ".my.cnf", ".s3cfg", ".boto",
  "credentials.json", ".credentials.json", "secrets.json", "secrets.yaml", "secrets.yml", "secrets.toml", "terraform.tfstate", "terraform.tfvars", "settings-security.xml",
]);
/** Folders that hold nothing but credentials, at any depth. */
const CREDENTIAL_FOLDERS = new Set([".ssh", ".gnupg", ".aws", ".kube", ".azure"]);
/**
 * Credential stores that are known by where they sit, not by a name of their own: gh's token is in a hosts.yml,
 * which in a repository is an ordinary inventory file. Each is a run of path parts that must appear in a row.
 */
const CREDENTIAL_PLACES = [
  [".config", "gcloud"], ["roaming", "gcloud"], [".config", "gh"], ["roaming", "github cli"], [".config", "hub"], [".docker", "config.json"], [".kube", "config"],
  [".m2", "settings.xml"], [".terraform.d", "credentials.tfrc.json"], [".cargo", "credentials"], [".cargo", "credentials.toml"], [".gem", "credentials"],
  [".azure", "accesstokens.json"], [".azure", "msal_token_cache.json"], [".azure", "msal_token_cache.bin"], [".composer", "auth.json"], ["composer", "auth.json"],
  [".config", "git", "credentials"],
];
/** Names that are credential stores at the top of a project (Composer's auth.json, an OAuth token.json) and ordinary files deeper down. */
const CREDENTIAL_AT_TOP = new Set(["auth.json", "token.json"]);

const CI_FILES = new Set([".gitlab-ci.yml", "azure-pipelines.yml", "bitbucket-pipelines.yml", "jenkinsfile", ".travis.yml"]);
const CI_FOLDERS = new Set([".circleci", ".buildkite"]);
const AGENT_SETTINGS = new Set([".claude", ".codex", ".mcp.json"]);
const HOOK_FOLDERS = new Set([".husky", ".githooks", ".lefthook", ".lefthook-local"]);
/** Files that installed hook managers read every time a hook fires, so they decide what a commit runs. */
const HOOK_FILES = new Set([
  ...["lefthook", "lefthook-local"].flatMap((name) => ["yml", "yaml", "json", "jsonc", "toml"].flatMap((ending) => [`${name}.${ending}`, `.${name}.${ending}`])),
  ".pre-commit-config.yaml", ".pre-commit-config.yml", ".overcommit.yml",
]);

/** The parts of a path as Windows would open them: lower case, without the trailing dots and spaces it ignores. */
function parts(file: string): string[] {
  return file.split(/[\\/]+/).filter(Boolean).map((part) => part.toLowerCase().replace(/[. ]+$/, ""));
}

function holdsInARow(segments: string[], run: string[]): boolean {
  return segments.some((_, at) => run.every((part, offset) => segments[at + offset] === part));
}

/**
 * What kind of secret file this is, or null. Public keys are not secrets. Give a path inside the worktree relative
 * to it: the folders above the worktree are the operator's choice and say nothing about the file.
 */
export function secretKind(file: string): string | null {
  const segments = parts(file);
  const name = segments.at(-1) ?? "";
  if (segments.some((segment) => CREDENTIAL_FOLDERS.has(segment))) return "a credential folder";
  if (CREDENTIAL_PLACES.some((run) => holdsInARow(segments, run))) return "a credential store";
  if (name.endsWith(".pub")) return null;
  if ((name === ".env" || name.startsWith(".env.") || name.endsWith(".env")) && !ENV_EXAMPLE.test(name)) return "an env file";
  if (KEY_FILES.test(name)) return "a key file";
  if (CREDENTIAL_FILES.has(name) || /^service-?account.*\.json$/.test(name)) return "a credentials file";
  if (segments.length === 1 && CREDENTIAL_AT_TOP.has(name)) return "a credentials file";
  return null;
}

/**
 * Whether a pattern for file names is one that picks out secret files, such as *.pem or .env* or a list in braces
 * of such endings. A pattern that matches everything matches them too; this is about a search aimed at them.
 */
export function secretPattern(pattern: string): string | null {
  const group = /\{([^{}]*)\}/.exec(pattern);
  const variants = group ? group[1].split(",").map((choice) => pattern.replace(group[0], choice)) : [pattern];
  for (const variant of variants) {
    const what = secretKind(variant) ?? secretKind(variant.replace(/[*?]/g, ""));
    if (what) return what;
  }
  return null;
}

/**
 * Why changing this path, given relative to the worktree, would change how the repository behaves, or null. The
 * names count at any depth, so that a folder cannot be prepared somewhere else and moved into place.
 */
export function protectedKind(relative: string): string | null {
  const segments = parts(relative);
  const name = segments.at(-1) ?? "";
  if (segments.includes(".git")) return "git's own files";
  if (segments.some((segment) => HOOK_FOLDERS.has(segment)) || HOOK_FILES.has(name)) return "git hooks";
  const hosting = segments.indexOf(".github");
  if (hosting >= 0 && (segments[hosting + 1] === "workflows" || segments[hosting + 1] === "actions")) return "a CI workflow";
  if (hosting >= 0 && hosting === segments.length - 1) return "the folder that holds the CI workflows";
  if (segments.some((segment) => CI_FOLDERS.has(segment)) || CI_FILES.has(name)) return "a CI workflow";
  if (segments.some((segment) => AGENT_SETTINGS.has(segment))) return "agent settings";
  if (name === ".gitmodules") return "the list of submodules, which names remotes";
  return null;
}

/** `view` relative to `base` when it is inside it, or null. */
function within(view: string, base: string): string | null {
  const relative = path.relative(base, view);
  if (relative === "") return "";
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : relative;
}

/** Whether writing to this file in place would change another file too: a hard link, as a package store makes. */
function sharedByHardLink(file: string): boolean {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.nlink > 1;
  } catch {
    return false;
  }
}

/**
 * Judges one path for reading or for writing. `raw` is as the agent wrote it, relative paths against `cwd`.
 * The order is fixed: a secret is reported as a secret wherever it is, then what is outside the worktree as outside.
 */
export function inspectPath(raw: string, cwd: string, worktree: string, use: Use): PathFinding {
  if (raw.trim() === "" || raw.includes("\0")) return { kind: "malformed", why: "it is empty or holds a character no file name has" };
  // On Windows a colon after the drive letter names a hidden stream of a file, which no check here would see.
  if (process.platform === "win32" && raw.replace(/^[A-Za-z]:/, "").includes(":")) return { kind: "malformed", why: "it has a colon in it, which on Windows names a hidden stream of a file" };
  // A tool may trim a path or put the home folder in place of ~ before it opens the file. Neither is guessed at.
  if (raw !== raw.trim()) return { kind: "malformed", why: "it starts or ends with a space" };
  if (raw.startsWith("~")) return secretKind(raw) ? { kind: "secret", resolved: raw, what: secretKind(raw)! } : { kind: "outside", resolved: raw };
  const resolved = path.resolve(cwd, raw);

  // As written, and as the file system resolves it: through links, and from the short names Windows keeps for
  // folders (GITHUB~1), as far as the path exists.
  const views = [[resolved, path.resolve(worktree)], [canonicalThrough(resolved), canonicalThrough(worktree)]] as const;
  for (const [view, base] of views) {
    const what = secretKind(within(view, base) ?? view);
    if (what) return { kind: "secret", resolved, what };
  }
  if (!isInside(resolved, worktree)) return { kind: "outside", resolved };
  if (use !== "read") {
    for (const [view, base] of views) {
      const what = protectedKind(within(view, base) ?? view);
      if (what) return { kind: "protected", resolved, what };
    }
    // Git takes a folder that holds a HEAD file (with objects and refs beside it) for a repository, and runs what its
    // config says. Only writing such a file matters: a folder named Head, or deleting one, makes no repository.
    if (use === "write" && /^head$/i.test(path.basename(resolved))) return { kind: "protected", resolved, what: "a file named HEAD, which would make its folder a git repository" };
    if (use === "write" && sharedByHardLink(resolved)) return { kind: "linked", resolved };
  }
  return { kind: "ok", resolved };
}
