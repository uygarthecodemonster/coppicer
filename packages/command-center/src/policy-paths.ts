import path from "node:path";
import { canonicalThrough, isInside } from "./paths.js";

/**
 * What a path means to the rules (docs/command-center/SAFETY.md limits 4 and 9): whether it is inside the agent's
 * worktree, whether it is a file that holds secrets, and whether changing it would change how the repository
 * behaves. A path is judged twice, as written and as the file system resolves it, so a link with a harmless name
 * cannot stand in for a file with a guarded one.
 */

export type PathFinding =
  | { kind: "ok"; resolved: string }
  | { kind: "malformed"; why: string }
  | { kind: "outside"; resolved: string }
  | { kind: "secret"; resolved: string; what: string }
  | { kind: "protected"; resolved: string; what: string };

/** Example and template files hold no values by convention, and agents need them to see which settings exist. */
const ENV_EXAMPLES = /^\.env\.(example|sample|template|dist|defaults)$/;
const KEY_FILES = /^(id_(rsa|dsa|ecdsa|ed25519)(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx))$/;
const CREDENTIAL_FILES = new Set([
  ".npmrc", ".yarnrc.yml", ".pypirc", ".netrc", "_netrc", ".git-credentials", ".envrc", ".pgpass", ".htpasswd", ".dockercfg", "credentials", "credentials.json", ".credentials.json",
  "auth.json", "token.json", "secrets.json", "secrets.yaml", "secrets.yml", "secrets.toml", "terraform.tfstate", "terraform.tfvars",
]);
const CREDENTIAL_FOLDERS = new Set([".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", "gcloud"]);

const CI_FILES = new Set([".gitlab-ci.yml", "azure-pipelines.yml", "bitbucket-pipelines.yml", "jenkinsfile", ".travis.yml"]);
const CI_FOLDERS = new Set([".circleci", ".buildkite"]);
const AGENT_SETTINGS = new Set([".claude", ".codex", ".mcp.json"]);
const HOOK_FOLDERS = new Set([".husky", ".githooks"]);

/** The parts of a path as Windows would open them: lower case, without the trailing dots and spaces it ignores. */
function parts(file: string): string[] {
  return file.split(/[\\/]+/).filter(Boolean).map((part) => part.toLowerCase().replace(/[. ]+$/, ""));
}

/** What kind of secret file this is, or null. Public keys are not secrets. */
export function secretKind(file: string): string | null {
  const segments = parts(file);
  const name = segments.at(-1) ?? "";
  if (segments.slice(0, -1).some((segment) => CREDENTIAL_FOLDERS.has(segment)) || CREDENTIAL_FOLDERS.has(name)) return "a credential folder";
  if (name.endsWith(".pub")) return null;
  if (name === ".env" || (name.startsWith(".env.") && !ENV_EXAMPLES.test(name)) || name.endsWith(".env")) return "an env file";
  if (KEY_FILES.test(name)) return "a key file";
  if (CREDENTIAL_FILES.has(name) || /^service-?account.*\.json$/.test(name)) return "a credentials file";
  return null;
}

/**
 * Whether a pattern for file names is one that picks out secret files, such as *.pem or .env* or a list in braces of such endings. A pattern
 * that matches everything matches them too; this is about a search aimed at them.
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
  if (segments.includes(".git")) return "git's own files";
  if (segments.some((segment) => HOOK_FOLDERS.has(segment))) return "git hooks";
  const hosting = segments.indexOf(".github");
  if (hosting >= 0 && segments[hosting + 1] === "workflows") return "a CI workflow";
  if (hosting >= 0 && hosting === segments.length - 1) return "the folder that holds the CI workflows";
  if (segments.some((segment) => CI_FOLDERS.has(segment)) || CI_FILES.has(segments.at(-1) ?? "")) return "a CI workflow";
  if (segments.some((segment) => AGENT_SETTINGS.has(segment))) return "agent settings";
  if (segments.at(-1) === ".gitmodules") return "the list of submodules, which names remotes";
  return null;
}

/**
 * Judges one path for reading or for writing. `raw` is as the agent wrote it, relative paths against `cwd`.
 * The order is fixed: a secret is reported as a secret wherever it is, then what is outside the worktree as outside.
 */
export function inspectPath(raw: string, cwd: string, worktree: string, use: "read" | "write"): PathFinding {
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
  for (const [view] of views) {
    const what = secretKind(view);
    if (what) return { kind: "secret", resolved, what };
  }
  if (!isInside(resolved, worktree)) return { kind: "outside", resolved };
  if (use === "write") {
    for (const [view, base] of views) {
      const what = protectedKind(path.relative(base, view));
      if (what) return { kind: "protected", resolved, what };
    }
  }
  return { kind: "ok", resolved };
}
