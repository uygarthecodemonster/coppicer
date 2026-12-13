import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONDUCTOR_TOOL_PREFIX, type GateDecision, type ToolCall } from "./driver.js";
import { GitError, gitSync } from "./git.js";
import { canonicalThrough, isInside, samePath } from "./paths.js";
import { inspectPath, protectedKind, secretKind, secretPattern, type Use } from "./policy-paths.js";
import { recognise } from "./policy-shapes.js";
import { parseShell, type Connector, type Redirect, type SimpleCommand, type Word } from "./shell.js";

/**
 * The rules that decide every tool call (docs/command-center/SAFETY.md limits 4, 5, 6 and 9). Three answers:
 * allow, ask, deny. The list of what runs without asking is short and specific; whatever is not on it asks, and
 * what is never allowed is refused whoever asks. Every refusal says what to do instead, because the agent reads it.
 *
 * This is a judgment about what a call says, not a wall around what it does. A listed test command runs the
 * project's own code, and that code can do anything. A shell command is checked by the names written in it, so a
 * pattern or a search through folders can still reach a file the rules would refuse by name. SAFETY.md names
 * those weaknesses; the rules do not hide them.
 */

/** The five kinds of action that wait for a decision (SAFETY.md limit 6). */
export type RiskClass = "dependencies" | "network" | "outside" | "history" | "other_command";

export type Verdict =
  | { decision: "allow"; rule: string }
  | { decision: "ask"; rule: string; riskClass: RiskClass; reason: string }
  | { decision: "deny"; rule: string; reason: string };

export type PolicyContext = {
  /** The agent's worktree. */
  worktree: string;
  /** The project's own check, test and build commands, as the operator registered them. */
  allowedCommands: string[];
  /**
   * How shell commands are judged. "strict", the default: a command runs without asking only if each part has a
   * recognised shape (policy-shapes.ts), on top of everything else here. "interpreted": the rules' own reading decides.
   */
  shell?: "strict" | "interpreted";
};

/**
 * Where a command of a list runs. A cd that may not have happened (after && or ||, or into a folder an earlier
 * command was to create) leaves two places the next command may run in; it is judged from each.
 */
type ShellState = {
  cwd: string;
  made: Set<string>;
  /** Set by a cd that may fail: the shell is then in the new folder or still in the old one. */
  maybe: boolean;
  /** Set by a cd whose effect cannot be known (in a loop, through a link, pushd): every later command asks. */
  lost: boolean;
  /** Whether an earlier command of the list may have changed files, so a folder that is there now may be gone. */
  changed: boolean;
  /** What is known of how the command ended: a cd that certainly worked, one that certainly failed, or neither. */
  ended: Status;
};
/** How the last command ended in one of the places a list may be in: && and || decide by it whether the next runs. */
type Status = "ok" | "failed" | "unknown";
type Place = { cwd: string; status: Status; lost: boolean };
/** Read-only results: after only these, a folder that exists is still there. */
const READ_ONLY_RULES = /^(shell\.(read|cd|assignment)|git\.read|file\.read)$/;
/** How many places a list may leave open before it is too tangled to judge. */
const MOST_PLACES = 8;

const allow = (rule: string): Verdict => ({ decision: "allow", rule });
const ask = (rule: string, riskClass: RiskClass, reason: string): Verdict => ({ decision: "ask", rule, riskClass, reason });
const deny = (rule: string, reason: string): Verdict => ({ decision: "deny", rule, reason });
/** For what may not even be asked: a reach outside the worktree by something that has no business there. */
const never = (what: string, verdict: Verdict): Verdict =>
  verdict.decision === "ask" && verdict.riskClass === "outside" ? deny(verdict.rule, `${what} was refused: ${verdict.reason} Work only on files inside it.`) : verdict;

const READ_TOOLS = new Set(["Read", "Glob", "Grep"]);
const WRITE_TOOLS = new Set(["Write", "Edit", "NotebookEdit"]);
/** Tools that touch nothing outside the session: the agent's own task list, tool loading, and its own background commands. */
const HARMLESS_TOOLS = new Set(["TodoWrite", "TaskCreate", "TaskGet", "TaskList", "TaskUpdate", "TaskStop", "TaskOutput", "BashOutput", "KillShell", "KillBash", "ToolSearch"]);
const NETWORK_TOOLS = new Set(["WebFetch", "WebSearch"]);
const AGENT_TOOLS = new Set(["Agent", "Task", "Workflow", "SendMessage", "CronCreate", "RemoteTrigger"]);
const PATH_FIELDS = ["file_path", "notebook_path", "path"];

/** Decides one call. It never throws: rules that fail refuse. */
export function decide(call: ToolCall, context: PolicyContext): Verdict {
  try {
    return decideCall(call, context);
  } catch (error) {
    return deny("rules.failed", `The call was refused because the rules that decide on it failed (${error instanceof Error ? error.message : String(error)}).`);
  }
}

function decideCall(call: ToolCall, context: PolicyContext): Verdict {
  const name = typeof call?.name === "string" ? call.name : "";
  const input: Record<string, unknown> = call?.input !== null && typeof call?.input === "object" && !Array.isArray(call.input) ? call.input : {};
  // Where the session's shell is, when the engine says. A `cd` in one command carries over to the next.
  const cwd = typeof call?.cwd === "string" && call.cwd !== "" ? call.cwd : context.worktree;
  if (name === "") return deny("tool.unlisted", "The call was refused: it names no tool.");
  if (name.startsWith(CONDUCTOR_TOOL_PREFIX)) return allow("conductor.tool");
  if (name.startsWith("mcp__")) return deny("mcp.other", `${name} was refused: agents use no MCP tools except Conductor's own. Do the work with the built-in tools.`);
  if (READ_TOOLS.has(name) || WRITE_TOOLS.has(name)) return decideFile(name, input, cwd, context);
  if (name === "Bash") return typeof input.command === "string" ? decideShell(input.command, cwd, context) : deny("shell.malformed", "Bash was refused: the call has no command.");
  if (name === "PowerShell") return deny("shell.powershell", "PowerShell was refused: its commands cannot be checked here. Use the Bash tool.");
  if (NETWORK_TOOLS.has(name)) return ask("network.tool", "network", `${name} reaches the network.`);
  if (AGENT_TOOLS.has(name)) return deny("agent.other", `${name} was refused: an agent does not start or message other agents with it. Do the work yourself, and name anything left over under gaps in your report.`);
  if (HARMLESS_TOOLS.has(name)) return allow("tool.harmless");
  return deny("tool.unlisted", `${name} was refused: it is not on the list of tools agents may use. The tools are Read, Glob, Grep, Write, Edit, NotebookEdit and Bash.`);
}

function decideFile(tool: string, input: Record<string, unknown>, cwd: string, context: PolicyContext): Verdict {
  const use = WRITE_TOOLS.has(tool) ? "write" : "read";
  const given = PATH_FIELDS.filter((field) => input[field] !== undefined && input[field] !== null);
  for (const field of given) {
    if (typeof input[field] !== "string") return deny("file.malformed", `${tool} was refused: ${field} is not a file path.`);
  }
  // Glob and Grep search the worktree when no folder is named; the others need a file.
  if (given.length === 0 && tool !== "Glob" && tool !== "Grep") return deny("file.malformed", `${tool} was refused: the call names no file.`);
  for (const field of given) {
    // A file tool never reaches outside the worktree, for reading either: there is nothing to ask about.
    const problem = pathProblem(tool, input[field] as string, cwd, context, use);
    if (problem) return never(tool, problem);
  }
  // A file pattern is a path too: "../**" or "/etc/*" would look outside. Grep's own pattern is text to find.
  for (const field of tool === "Grep" ? ["glob"] : ["pattern", "glob"]) {
    const pattern = input[field];
    if (typeof pattern !== "string") continue;
    if (patternLeaves(pattern)) return deny("file.outside", `${tool} was refused: the pattern ${JSON.stringify(pattern)} reaches outside your worktree (${context.worktree}). Search only inside it.`);
    // Grep shows what is in the files it matches, so a pattern aimed at secret files is a way to read them.
    const secret = tool === "Grep" ? secretPattern(pattern) ?? aimedAtSecrets(pattern) : null;
    if (secret) return deny("file.secret", `Grep was refused: the pattern ${JSON.stringify(pattern)} picks out ${secret}, and agents never read those.`);
  }
  return allow(`file.${use}`);
}

/** What is wrong with a path, or null. Outside is "ask" here; the caller says whether that may be asked at all. */
function pathProblem(what: string, file: string, cwd: string, context: PolicyContext, use: Use): Verdict | null {
  const finding = inspectPath(file, cwd, context.worktree, use);
  if (finding.kind === "ok") return null;
  if (finding.kind === "malformed") return deny("file.malformed", `${what} was refused: the path ${JSON.stringify(file)} is not usable, because ${finding.why}.`);
  if (finding.kind === "outside") return ask("file.outside", "outside", `${finding.resolved} is outside your worktree (${context.worktree}).`);
  const shown = isInside(finding.resolved, context.worktree) ? path.relative(context.worktree, finding.resolved).split(path.sep).join("/") : finding.resolved;
  if (finding.kind === "linked") {
    return deny("file.linked", `${what} was refused: ${shown} is the same file as another one, by a hard link (package managers make these in node_modules), so writing to it would change that file too, which may be outside your worktree. Delete it first and write a new file in its place.`);
  }
  if (finding.kind === "secret") {
    return deny("file.secret", `${what} was refused: ${shown} is ${finding.what}, and agents never read or write those. If the work needs configuration, say so in your report; the operator provides a file with test-only values.`);
  }
  return deny("file.protected", `${what} was refused: ${shown} belongs to ${finding.what}, which agents do not change. If the goal needs this change, describe it under gaps in your report so the operator can make it.`);
}

/** Names that hold secrets, and ordinary names: a pattern that matches some of the first and none of the second is aimed at secrets. */
const SECRET_SAMPLES = [".env", ".env.local", ".env.production", "id_rsa", "id_ed25519", "server.pem", "server.key", "cert.p12", ".npmrc", ".pypirc", ".netrc", ".git-credentials", "credentials.json", "secrets.yaml", "terraform.tfvars", ".envrc"];
const ORDINARY_SAMPLES = [
  "package.json", "tsconfig.json", "config.json", "turbo.json", "index.ts", "server.ts", "test.ts", "README.md", "main.py", "src", "Makefile", "config.yaml", "values.yaml",
  ".eslintrc", ".prettierrc", "app.local", "settings.local.json", "terraform.tf", "id.ts", "cert.ts",
];

/**
 * Whether a pattern of file names, as git or a search tool reads it, is aimed at secret files: '.en?', '*.pe[m]',
 * ':(icase).ENV'. A pattern that matches ordinary files too is not aimed; it reaches what a search with no pattern
 * reaches, which SAFETY.md names as a weakness.
 */
function aimedAtSecrets(pattern: string): string | null {
  // A list in braces is several patterns: {.en?,x} is aimed if one of them is.
  const group = /\{([^{}]*)\}/.exec(pattern);
  if (group) {
    for (const choice of group[1].split(",")) {
      const aimed = aimedAtSecrets(pattern.replace(group[0], choice));
      if (aimed) return aimed;
    }
    return null;
  }
  const { name: bare } = pathspec(pattern);
  const last = bare.split(/[\\/]/).at(-1) ?? bare;
  let source = "";
  for (let at = 0; at < last.length; at += 1) {
    const char = last[at];
    if (char === "*") source += ".*";
    else if (char === "?") source += ".";
    else if (char === "[" && last.indexOf("]", at + 1) > at) {
      const close = last.indexOf("]", at + 1);
      source += `[${last.slice(at + 1, close).replace(/^!/, "^").replace(/[\\\]]/g, "\\$&")}]`;
      at = close;
    } else source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  let matcher: RegExp;
  try {
    matcher = new RegExp(`^${source}$`, "i");
  } catch {
    return null;
  }
  const hit = SECRET_SAMPLES.find((name) => matcher.test(name));
  return hit && !ORDINARY_SAMPLES.some((name) => matcher.test(name)) ? `files such as ${hit}` : null;
}

/** Pathspec magic: :(exclude,icase)name, :!name, :/name, :/:name. Returns the name and whether it leaves files out. */
function pathspec(text: string): { name: string; excludes: boolean; top: boolean; magic: boolean } {
  const long = /^:\(([^)]*)\)/.exec(text);
  if (long) return { name: text.slice(long[0].length), excludes: /(^|,)exclude(,|$)/.test(long[1]), top: /(^|,)top(,|$)/.test(long[1]), magic: true };
  const short = /^:([/!^]*):?/.exec(text);
  if (short) return { name: text.slice(short[0].length), excludes: /[!^]/.test(short[1]), top: short[1].includes("/"), magic: true };
  return { name: text, excludes: false, top: false, magic: false };
}

/**
 * What secret a git word picks out, or null: a file named as written, after a colon (HEAD:./auth.json), judged where
 * it is in the worktree, or a pattern aimed at secrets.
 */
function gitSecret(text: string, cwd: string, context: PolicyContext): string | null {
  const { name, excludes, top, magic } = pathspec(text);
  if (excludes) return null;
  // A name is from where git runs; :/name and :(top)name from the top of the repository. A bare :name is a pathspec
  // from here or, as a revision, a path from the top, so it is judged from both. After a colon (HEAD:path) a path is
  // from the top, unless it starts with ./ or ../.
  const body = name.replace(/^[A-Za-z]:[\\/]/, "");
  const colon = body.lastIndexOf(":");
  const forms: [string, string][] = top ? [[name, context.worktree]] : magic ? [[name, cwd], [name, context.worktree]] : [[name, cwd]];
  if (colon >= 0) {
    const after = body.slice(colon + 1);
    forms.push([after, /^\.\.?[\\/]/.test(after) ? cwd : context.worktree]);
  }
  for (const [form, from] of forms) {
    if (form === "") continue;
    if (/[*?[]/.test(form)) {
      const aimed = aimedAtSecrets(form);
      if (aimed) return aimed;
      // The folders named before the pattern starts: '.kube/*' is everything in a credential folder.
      const segments = form.split(/[\\/]/);
      const base = segments.slice(0, segments.findIndex((segment) => /[*?[]/.test(segment))).join("/");
      if (base === "") continue;
      const finding = inspectPath(base, from, context.worktree, "read");
      if (finding.kind === "secret") return finding.what;
      continue;
    }
    if (process.platform === "win32" && form.replace(/^[A-Za-z]:/, "").includes(":")) continue;
    const finding = inspectPath(form, from, context.worktree, "read");
    if (finding.kind === "secret") return finding.what;
  }
  return null;
}

/** Whether a word, read as a path, starts outside or climbs out of the folder it is used in. */
function leavesFolder(text: string): boolean {
  return text.startsWith("~") || path.isAbsolute(text) || /^[A-Za-z]:/.test(text) || text.startsWith("\\\\") || text.split(/[\\/]/).includes("..");
}

/** The same for a pattern of file names, in any of the choices a list in braces gives: {..,src}/x. */
function patternLeaves(pattern: string): boolean {
  return leavesFolder(pattern) || /(^|[\\/{,])\.\.($|[\\/},])/.test(pattern) || /[{,](~|[\\/]|[A-Za-z]:)/.test(pattern);
}

// ---------------------------------------------------------------------------------------------------------------
// Shell commands

const HOSTING = new Set(["gh", "glab", "hub"]);
const PRIVILEGE = new Set(["sudo", "su", "doas", "runas", "pkexec", "gsudo"]);
const OTHER_AGENTS = new Set(["claude", "codex", "gemini", "aider", "opencode", "cursor-agent", "goose", "amp"]);
const NETWORK = new Set(["curl", "wget", "nc", "ncat", "netcat", "telnet", "ssh", "scp", "sftp", "rsync", "ftp", "ping", "nslookup", "dig", "host", "http", "https", "aria2c"]);
const EVERY = new Set(["*"]);
/** Package managers, with the subcommands that change or download dependencies. EVERY is every subcommand. */
const DEPENDENCIES: Record<string, Set<string>> = {
  npm: new Set(["install", "i", "add", "ci", "update", "up", "upgrade", "uninstall", "remove", "rm", "un", "link", "dedupe", "audit", "exec", "x", "publish", "login", "adduser", "create", "init"]),
  pnpm: new Set(["install", "i", "add", "update", "up", "upgrade", "remove", "rm", "uninstall", "un", "dlx", "import", "link", "fetch", "store", "rebuild", "publish", "create", "patch", "patch-commit", "self-update"]),
  yarn: new Set(["", "install", "add", "up", "upgrade", "remove", "dlx", "npm", "link", "create", "set"]),
  bun: new Set(["install", "i", "add", "update", "remove", "rm", "x", "create", "link", "upgrade", "pm"]),
  npx: EVERY, pnpx: EVERY, bunx: EVERY, pipx: EVERY,
  pip: new Set(["install", "uninstall", "download"]), pip3: new Set(["install", "uninstall", "download"]),
  poetry: new Set(["add", "install", "update", "remove", "lock", "self"]),
  uv: new Set(["add", "sync", "pip", "remove", "lock", "tool", "venv", "self"]),
  cargo: new Set(["add", "install", "update", "fetch", "remove", "publish", "login"]),
  go: new Set(["get", "install", "mod"]),
  gem: new Set(["install", "update", "uninstall", "push"]),
  bundle: new Set(["install", "update", "add", "remove"]), bundler: new Set(["install", "update", "add", "remove"]),
  composer: new Set(["install", "update", "require", "remove"]),
  apt: EVERY, "apt-get": EVERY, brew: EVERY, choco: EVERY, winget: EVERY, scoop: EVERY, dnf: EVERY, yum: EVERY, pacman: EVERY, apk: EVERY,
};

/**
 * What the rules know about a command that runs without asking. Every word that may name a file is checked. The
 * options listed here are the ones whose value is text (a count, a separator, what to search for), so that
 * `grep -A 5 'error: '` is not read as two files. A value taken for text is still looked at: if it is a file that
 * exists and is outside the worktree or a secret, the command does not run. So a mistake in these lists cannot
 * let a command read a file. What a command searches for is never opened, so it is not looked at.
 */
type CommandSpec = {
  /** Whether the files it names are read, or changed by name (created, deleted, moved). */
  use: "read" | "remove";
  /** What the words that are not options are: files, a search text followed by files, or nothing the rules look at. */
  operands: "files" | "pattern" | "ignored";
  /** Short options whose value is text. */
  text?: string;
  /** Long options that need a value, and whose value is text. */
  longText?: string[];
  /** Options that say what to search for, so that no operand is the search text. Their values are never opened either. */
  patternOptions?: { short: string; long: string[] };
  /** Options that make the command write a file, run a program or follow links out of the folder. With one it asks. */
  unsafe?: string;
  longUnsafe?: string[];
  /** Of those, the ones whose value is a file the command writes. It is checked first: what may never be written is refused. */
  output?: { short: string; long: string[] };
  /** Short options whose value is a file it reads: grep -f patterns. */
  fileValue?: string;
  /**
   * For a command that changes files: every option it is known to take, and which short ones take a value. Any other
   * option asks, because what it does to files (a backup suffix, a hard link) is not checked.
   */
  known?: { short: string; values: string; long: string[] };
};
const reads = (spec: Partial<CommandSpec> = {}): CommandSpec => ({ use: "read", operands: "files", ...spec });
const changes = (spec: Partial<CommandSpec> = {}): CommandSpec => ({ use: "remove", operands: "files", ...spec });
const TEXT_ONLY = reads({ operands: "ignored" });
/**
 * Beside the project's commands and local git, these run without asking: an agent that must ask before every
 * `ls` is asked so often that the asking means nothing, and one that cannot delete its own scratch file cannot
 * finish.
 */
const COMMANDS = new Map<string, CommandSpec>([
  ["ls", reads({ text: "Iw", longText: ["ignore", "hide", "width", "tabsize", "sort", "time", "time-style", "format", "indicator-style", "quoting-style", "block-size"], unsafe: "L", longUnsafe: ["dereference"] })],
  ["cat", reads()],
  ["head", reads({ text: "nc", longText: ["lines", "bytes"] })],
  ["tail", reads({ text: "ncs", longText: ["lines", "bytes", "sleep-interval", "pid"] })],
  ["wc", reads({ longUnsafe: ["files0-from"] })],
  ["stat", reads({ text: "c", longText: ["format", "printf"] })],
  ["diff", reads({
    text: "UCIFLxW",
    longText: [
      "ignore-matching-lines", "show-function-line", "label", "exclude", "width", "tabsize", "horizon-lines", "line-format", "old-line-format", "new-line-format", "unchanged-line-format",
      "old-group-format", "new-group-format", "unchanged-group-format", "changed-group-format", "palette", "color",
    ],
  })],
  ["cut", reads({ text: "dfcb", longText: ["delimiter", "fields", "characters", "bytes", "output-delimiter"] })],
  ["uniq", reads({ text: "fsw", longText: ["skip-fields", "skip-chars", "check-chars"] })],
  ["sort", reads({
    text: "tkS", longText: ["field-separator", "key", "buffer-size", "parallel", "batch-size"],
    unsafe: "oT", longUnsafe: ["output", "compress-program", "temporary-directory", "files0-from"], output: { short: "oT", long: ["output", "temporary-directory"] },
  })],
  ["grep", reads({
    operands: "pattern", text: "eABCmdD", patternOptions: { short: "ef", long: ["regexp", "file"] }, fileValue: "f",
    longText: ["regexp", "after-context", "before-context", "context", "max-count", "include", "exclude", "exclude-dir", "label", "binary-files", "devices", "directories"],
    unsafe: "R", longUnsafe: ["dereference-recursive"],
  })],
  ["rg", reads({
    operands: "pattern", text: "eABCmgtTjMdEr", patternOptions: { short: "ef", long: ["regexp", "file", "files", "type-list"] }, fileValue: "f",
    longText: [
      "regexp", "after-context", "before-context", "context", "max-count", "glob", "iglob", "type", "type-not", "type-add", "type-clear", "threads", "max-columns", "max-depth", "encoding",
      "replace", "sort", "sortr", "color", "colors", "path-separator", "context-separator", "field-context-separator", "field-match-separator",
    ],
    unsafe: "L", longUnsafe: ["pre", "pre-glob", "hostname-bin", "follow"],
  })],
  ["echo", TEXT_ONLY], ["pwd", TEXT_ONLY], ["which", TEXT_ONLY], ["tr", TEXT_ONLY], ["true", TEXT_ONLY], ["false", TEXT_ONLY], ["sleep", TEXT_ONLY],
  ["basename", TEXT_ONLY], ["dirname", TEXT_ONLY], ["printf", TEXT_ONLY],
  ["rm", changes({ known: { short: "rRfivdI", values: "", long: ["recursive", "force", "interactive", "verbose", "dir", "one-file-system", "preserve-root"] } })],
  ["mkdir", changes({ text: "m", longText: ["mode"], known: { short: "pvm", values: "m", long: ["parents", "verbose", "mode"] } })],
  ["touch", changes({ text: "dt", longText: ["date", "time"], known: { short: "acmdtfh", values: "dt", long: ["no-create", "date", "time", "no-dereference"] } })],
  ["mv", changes({ known: { short: "finvuTt", values: "t", long: ["force", "interactive", "no-clobber", "verbose", "update", "target-directory", "no-target-directory", "strip-trailing-slashes"] } })],
  // --parents joins the destination and the source as text, so cp --parents ../a sub puts a file wherever sub/../a is.
  // Not -l or -s (links instead of copies), -L or -H (copying what links outside point at), -b or -S (backups under other names).
  ["cp", changes({
    longUnsafe: ["parents"],
    known: {
      short: "arRfinpvuTtPdx", values: "t",
      long: ["archive", "recursive", "force", "interactive", "no-clobber", "preserve", "no-preserve", "verbose", "update", "target-directory", "no-target-directory", "no-dereference", "one-file-system", "strip-trailing-slashes", "parents"],
    },
  })],
]);
const FIND_UNSAFE = /^-(exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls|follow|files0-from)$/;
const FIND_OUTPUT = /^-(fprint|fprint0|fprintf|fls)$/;
const FIND_FILE_TESTS = /^-(newer|anewer|cnewer|samefile|newer[aBcm][aBcmt])$/;
/** Where a redirection may always go: nowhere, or the command's own streams. */
const DEVICES = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/stdin"]);
/** Variables that change where git reads its settings or how it works. Setting one is changing git's configuration. */
const GIT_ENVIRONMENT = /^(GIT_.*|HOME|USERPROFILE|XDG_CONFIG_HOME)$/i;
/** Variables that change which program a name runs, what a program loads, or what a pattern matches. */
const RISKY_ENVIRONMENT = new RegExp(
  "^(PATH|PATHEXT|COMSPEC|SHELL|CDPATH|GLOBIGNORE|IFS|PS4|PROMPT_COMMAND|ENV|SHELLOPTS|BASHOPTS|BASH_.*|ZDOTDIR|INPUTRC|TERMINFO|LD_.*|DYLD_.*|XDG_.*|APPDATA|LOCALAPPDATA|TMPDIR|"
  + "NODE_OPTIONS|NODE_PATH|NPM_.*|PNPM_.*|YARN_.*|COREPACK_.*|BUN_.*|DENO_.*|PYTHON.*|PIP_.*|PERL.*|RUBY.*|GEM_.*|BUNDLE_.*|CARGO_.*|RUST.*|GO[A-Z]+|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|MAVEN_.*|GRADLE_.*|"
  + "CC|CXX|MAKEFLAGS|RIPGREP_CONFIG_PATH|GREP_OPTIONS|LESS.*|PAGER|EDITOR|VISUAL|BROWSER|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|SSH_.*|DOCKER_.*|KUBECONFIG|ANTHROPIC_.*|OPENAI_.*|CLAUDE_.*|CODEX_.*|AWS_.*|CONDUCTOR_.*)$",
  "i",
);

/**
 * Commands that run the command written after them. What is wrapped is judged as if it were written alone, so a
 * wrapper hides nothing; options the reader does not know make it ask. `transparent` ones change nothing else, so
 * what the wrapped command may do without asking it may do wrapped. With the others it asks at least.
 */
type Wrapper = { transparent: boolean; flags: string; takesValue: string; longTakesValue?: string[]; longFlags?: string[]; firstOperandIsValue?: boolean; lookup?: string };
const WRAPPERS: Record<string, Wrapper> = {
  time: { transparent: true, flags: "p", takesValue: "" },
  command: { transparent: true, flags: "p", takesValue: "", lookup: "vV" },
  builtin: { transparent: true, flags: "", takesValue: "" },
  exec: { transparent: false, flags: "cl", takesValue: "a" },
  nohup: { transparent: false, flags: "", takesValue: "" },
  nice: { transparent: false, flags: "", takesValue: "n", longTakesValue: ["adjustment"] },
  env: { transparent: false, flags: "i0v", takesValue: "u", longTakesValue: ["unset"], longFlags: ["ignore-environment", "null"] },
  timeout: { transparent: false, flags: "v", takesValue: "sk", longTakesValue: ["signal", "kill-after"], longFlags: ["foreground", "preserve-status", "verbose"], firstOperandIsValue: true },
  stdbuf: { transparent: false, flags: "", takesValue: "ioe", longTakesValue: ["input", "output", "error"] },
  xargs: {
    transparent: false, flags: "0prtxeil", takesValue: "IdELnPsa",
    longTakesValue: ["delimiter", "max-args", "max-procs", "max-chars", "process-slot-var", "arg-file"],
    longFlags: ["eof", "replace", "max-lines", "null", "no-run-if-empty", "interactive", "verbose", "exit", "show-limits", "open-tty"],
  },
};

/**
 * What is never allowed stays refused when it is wrapped in something the rules cannot read into: a substitution,
 * a script given to another shell as text. This looks for the words in a command that would otherwise ask, so it
 * can refuse one that only mentions them. That is the safe direction, and the reason says what was seen. It looks
 * only at the commands that asked, so a commit message that mentions git fetch is not taken for one.
 */
const COMMAND_START = "(?:^|[;&|(`\"'])\\s*";
const NEVER_IN_TEXT: [RegExp, string, string][] = [
  [
    /(?:^|[\s;&|("'`])git(?:\.exe)?\s+(?:-\S+(?:\s+[^-\s]\S*)?\s+)*(?:push|fetch|pull|clone|ls-remote)\b/i,
    "git.remote", "its text holds a git command that contacts a remote, and agents never do. Leave the branch where it is; getting it to a remote is the operator's step.",
  ],
  [new RegExp(`${COMMAND_START}(?:gh|glab|hub)\\s`, "i"), "hosting.cli", "its text holds a code host's command-line tool, and agents never use one."],
  [new RegExp(`${COMMAND_START}(?:sudo|doas|runas|pkexec|gsudo)\\s`, "i"), "privilege.raise", "its text holds a command that raises privileges, and agents never do."],
  // Git for Windows reads git_dir as it reads GIT_DIR.
  [/(?:^|[\s;&|("'`])(?:GIT_[A-Z_]+|HOME|USERPROFILE|XDG_CONFIG_HOME)\+?=/i, "git.environment", "its text sets a variable that changes how git itself works, and agents never do that."],
];

/**
 * Programs that can run text that comes from elsewhere in the command: a shell or interpreter reading a pipe or a file
 * the command wrote, xargs turning its input into a command. Named anywhere in a command, as xargs sh or env bash.
 * What a program runs from its own words (awk's system, find -exec) is in its own words, which are searched anyway.
 */
const TEXT_RUNNERS = new Set([
  "sh", "bash", "zsh", "dash", "ksh", "mksh", "fish", "csh", "tcsh", "busybox", "xargs", "parallel",
  "node", "nodejs", "deno", "bun", "tsx", "ts-node", "python", "python3", "py", "pypy", "perl", "ruby", "php", "lua", "powershell", "pwsh", "cmd",
]);
/** Builtins that run text from a variable or a file, as the program of a command. */
const TEXT_BUILTINS = new Set(["eval", "source", "."]);
const baseName = (text: string) => (text.split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(/\.exe$/, "");
/** Whether any part of a command may run text as code: a runner named anywhere in it, env -S, or npm exec -c. */
function runsText(simple: SimpleCommand): boolean {
  const names = simple.words.map((word) => baseName(word.text));
  if (names.some((name) => TEXT_RUNNERS.has(name)) || TEXT_BUILTINS.has(names[0] ?? "")) return true;
  if (names.includes("env") && simple.words.some((word) => /^(-[A-Za-z]*S|--sp|--split-string)/.test(word.text))) return true;
  return names.some((name) => ["npm", "npx", "pnpm", "pnpx", "yarn", "bunx"].includes(name)) && simple.words.some((word) => /^(-c|--call)(=|$)/.test(word.text));
}

const SEVERITY = { allow: 0, ask: 1, deny: 2 } as const;
const worst = (verdicts: Verdict[]): Verdict => verdicts.reduce((most, verdict) => (SEVERITY[verdict.decision] > SEVERITY[most.decision] ? verdict : most));

function decideShell(command: string, cwd: string, context: PolicyContext): Verdict {
  if (command.trim() === "") return deny("shell.malformed", "Bash was refused: the command is empty.");
  const parsed = parseShell(command);
  const made = new Set<string>();
  let places: Place[] = [{ cwd, status: "ok", lost: false }];
  let changed = false;
  const verdicts: Verdict[] = [];
  const asked: SimpleCommand[] = [];
  const lostAsk = ask("shell.unreadable", "other_command", "An earlier cd in the command moves the shell in a way that cannot be followed (in a loop, through a link, with pushd or too often), so where this runs is not known. Use one plain cd per command.");
  for (const simple of parsed.commands) {
    // Too many places to follow: keep the folders, forget how the commands there ended, and ask for what comes next.
    if (places.length > MOST_PLACES) places = unique(places.map((place) => ({ cwd: place.cwd, status: "unknown", lost: true })));
    const ran: Verdict[] = [];
    const next: Place[] = [];
    for (const place of places) {
      const runs = simple.conditional ? "maybe" : whetherRuns(simple.after, place.status);
      const state: ShellState = { cwd: place.cwd, made, maybe: false, lost: place.lost, changed, ended: "unknown" };
      let verdict = decideSimple(simple, state, context);
      if (runs === "skip") {
        // It does not run here as far as the rules can tell. That rests on the rules' reading, so a refusal still counts.
        if (verdict.decision === "deny") ran.push(verdict);
        next.push(place);
        continue;
      }
      if (place.lost || state.lost) verdict = worst([verdict, lostAsk]);
      ran.push(verdict);
      if (state.maybe) next.push({ cwd: state.cwd, status: "ok", lost: state.lost }, { cwd: place.cwd, status: "failed", lost: place.lost });
      else next.push({ cwd: state.cwd, status: state.ended, lost: state.lost });
      // It may not run at all: then the place stays, with what that says about the command before it.
      if (runs === "maybe") next.push({ ...place, status: simple.conditional ? place.status : simple.after === "&&" ? "failed" : "ok" });
    }
    places = unique(next);
    if (ran.length === 0) continue;
    const verdict = worst(ran);
    verdicts.push(verdict);
    if (verdict.decision === "ask") asked.push(simple);
    if (verdict.rule.split("+").some((rule) => !READ_ONLY_RULES.test(rule))) changed = true;
  }
  const refused = verdicts.find((verdict) => verdict.decision === "deny");
  if (refused) return refused;
  // The operator's own commands run as written, whatever the rules would say about their parts.
  const flat = (text: string) => text.trim().replace(/\s+/g, " ");
  if (isInside(cwd, context.worktree) && context.allowedCommands.some((entry) => flat(entry) === flat(command))) return allow("shell.project");
  // Strict: what the rules would allow still asks unless every part has a shape on the short list.
  let unrecognised: Verdict | undefined;
  if ((context.shell ?? "strict") === "strict" && parsed.unchecked === null && verdicts.every((verdict) => verdict.decision === "allow")) {
    const isPath = (word: Word) => {
      const file = shellPath(word);
      return file !== null && file !== "" && !samePath(path.resolve(cwd, file), context.worktree) && fs.existsSync(path.resolve(cwd, file));
    };
    for (const simple of parsed.commands) {
      const recognition = recognise(simple, projectCommand(simple, context), isPath);
      if (recognition.recognised) continue;
      // Not searched for forbidden words like a command that asks on its own: the rules above read this one and
      // found nothing to refuse or ask about; it asks only because its form is not on the short list.
      unrecognised ??= ask("shell.unrecognised", "other_command", `${recognition.part} is not one of the command shapes that run without asking. ${recognition.instead}`);
    }
  }
  const asking = parsed.unchecked
    ? ask("shell.unreadable", "other_command", `The command uses ${parsed.unchecked}, so what it will run cannot be checked. Write it with plain words, quotes, pipes, && and simple redirections.`)
    : verdicts.find((verdict) => verdict.decision === "ask") ?? unrecognised;
  if (asking) {
    // Where something in the command runs text as code (echo git push | sh, bash -c, eval "$X"), all of the text may
    // end up run, so all of it is searched. Otherwise a mention in a commit message or a test filter is only a mention,
    // and only the commands that asked are searched.
    const whole = parsed.unchecked !== null || parsed.commands.some(runsText);
    const searched = whole ? parsed.commands : asked;
    const texts = [
      ...(whole ? [command] : []),
      ...searched.flatMap((simple) => [
        simple.words.map((word) => word.text).join(" "), ...simple.words.map((word) => word.text),
        ...simple.assignments.map(({ name, value }) => `${name}=${value}`), ...simple.redirects.map((redirect) => redirect.target.text),
      ]),
    ];
    for (const [pattern, rule, why] of NEVER_IN_TEXT) {
      if (texts.some((text) => pattern.test(text))) return deny(rule, `Bash was refused: ${why}`);
    }
    // A forbidden program named as a word anywhere in what is searched: find -exec sudo, /usr/bin/env gh.
    for (const simple of searched) {
      for (const word of simple.words) {
        const name = baseName(word.text);
        if (PRIVILEGE.has(name)) return deny("privilege.raise", `Bash was refused: the command names ${name}, which raises privileges, and agents never do.`);
        if (HOSTING.has(name)) return deny("hosting.cli", `Bash was refused: the command names ${name}, a code host's command-line tool, and agents never use one.`);
      }
    }
    return asking;
  }
  if (verdicts.length === 0) return deny("shell.malformed", "Bash was refused: the command holds nothing to run.");
  return allow([...new Set(verdicts.flatMap((verdict) => verdict.rule.split("+")))].join("+"));
}

/** Whether a command joined by `after` runs, given how the command before it ended. */
function whetherRuns(after: Connector, status: Status): "sure" | "maybe" | "skip" {
  if (after === "&&") return status === "failed" ? "skip" : status === "ok" ? "sure" : "maybe";
  if (after === "||") return status === "ok" ? "skip" : status === "failed" ? "sure" : "maybe";
  return "sure";
}

function unique(places: Place[]): Place[] {
  const seen = new Map<string, Place>();
  for (const place of places) seen.set(`${place.cwd}\0${place.status}\0${place.lost}`, place);
  return [...seen.values()];
}

function decideSimple(simple: SimpleCommand, state: ShellState, context: PolicyContext): Verdict {
  const verdict = judgeSimple(simple, state, context);
  return verdict.decision === "ask" ? namedFiles(simple, state, context) ?? verdict : verdict;
}

/**
 * A command that asks may do anything with the files it names, so a secret or protected file named in it makes it a
 * refusal: reading those and changing these is never allowed, whoever would approve it (SAFETY.md limit 6). A word
 * counts as a file when it is one, or is written as a path; option values after = and attached to a short option count.
 */
function namedFiles(simple: SimpleCommand, state: ShellState, context: PolicyContext): Verdict | null {
  for (const word of simple.words.slice(1)) {
    const candidates = word.text.startsWith("-") && word.text !== "-" ? optionValues(word) : [word];
    for (const candidate of candidates) {
      if (candidate.glob || candidate.text === "" || DEVICES.has(candidate.text)) continue;
      const file = shellPath(candidate);
      if (file === null) continue;
      if (!/[\\/]/.test(file) && !fs.existsSync(path.resolve(state.cwd, file))) continue;
      const finding = inspectPath(file, state.cwd, context.worktree, "remove");
      if (finding.kind === "secret") return deny("file.secret", `Bash was refused: it names ${candidate.text}, which is ${finding.what}, and agents never read or write those. If the work needs what is in it, say so in your report.`);
      if (finding.kind === "protected") return deny("file.protected", `Bash was refused: it names ${candidate.text}, which belongs to ${finding.what}, and a command not on the list may change it. To read it, use the Read tool.`);
    }
  }
  return null;
}

function judgeSimple(simple: SimpleCommand, state: ShellState, context: PolicyContext): Verdict {
  const gitSetting = simple.assignments.find(({ name }) => GIT_ENVIRONMENT.test(name));
  if (gitSetting) return deny("git.environment", `Bash was refused: setting ${gitSetting.name} changes where git reads its settings or how it works, and agents never do that.`);
  let writesFile = false;
  for (const redirect of simple.redirects) {
    const refused = redirected(redirect, state, context);
    if (refused) return refused;
    if ((redirect.op === ">" || redirect.op === ">>") && !DEVICES.has(redirect.target.text)) writesFile = true;
  }
  const risky = simple.assignments.find(({ name }) => RISKY_ENVIRONMENT.test(name));
  const environment = risky ? ask("shell.environment", "other_command", `Setting ${risky.name} changes which programs run, what they load or what they can reach.`) : null;
  if (simple.words.length === 0) return environment ?? allow(writesFile ? "file.write" : "shell.assignment");

  const program = simple.words[0].text;
  const file = program.split(/[\\/]/).at(-1)!.toLowerCase();
  const name = file.replace(/\.(exe|cmd|bat|ps1|sh)$/, "");
  // A program named by a path, or a script, is a file the agent may have written: ./git is not git.
  const byPath = /[\\/]/.test(program) || (file !== name && !file.endsWith(".exe"));
  const args = simple.words.slice(1);

  if (HOSTING.has(name)) return deny("hosting.cli", `Bash was refused: ${name} talks to a code host, and agents never do. Leave the branch where it is; the operator handles remotes and pull requests.`);
  if (PRIVILEGE.has(name)) return deny("privilege.raise", `Bash was refused: ${name} raises privileges, and agents never do. If the work needs it, say so in your report.`);
  if (OTHER_AGENTS.has(name)) return deny("agent.other", `Bash was refused: ${name} starts another agent, and agents do not start agents that way.`);

  if (Object.hasOwn(WRAPPERS, name) && !byPath) return decideWrapped(name, simple, state, context);
  // printf -v, read, export and declare set variables, as an assignment does.
  for (const variable of variablesSet(name, args)) {
    if (GIT_ENVIRONMENT.test(variable)) return deny("git.environment", `Bash was refused: setting ${variable} changes where git reads its settings or how it works, and agents never do that.`);
    if (variable === "" || RISKY_ENVIRONMENT.test(variable)) return ask("shell.environment", "other_command", `Setting ${variable || "a variable"} with ${name} changes which programs run, what they load or what they can reach.`);
  }

  const first = args.find((word) => !word.text.startsWith("-"))?.text.toLowerCase() ?? "";
  const spec = COMMANDS.get(name);
  let verdict: Verdict;
  if (name === "git") verdict = decideGit(args, state, context);
  else if (name === "cd") verdict = program === "cd" ? changeFolder(simple, args, state, context) : unlisted(program, context);
  else if (name === "pushd" || name === "popd") {
    // They move the shell by a stack the rules do not keep.
    state.lost = true;
    verdict = ask("shell.unreadable", "other_command", `${name} moves the shell by a stack of folders the rules do not follow. Use a plain cd.`);
  }
  else if (name === "find") verdict = decideFind(args, state, context);
  else if (spec) verdict = decideListed(name, spec, args, state, context);
  else if (NETWORK.has(name)) verdict = ask("network.command", "network", `${name} reaches the network.`);
  else if (Object.hasOwn(DEPENDENCIES, name) && (DEPENDENCIES[name] === EVERY || DEPENDENCIES[name].has(first))) verdict = ask("dependencies.command", "dependencies", `${[name, first].filter(Boolean).join(" ")} installs, changes or downloads dependencies.`);
  else verdict = unlisted(name, context);
  if (verdict.decision === "deny") return verdict;
  if (byPath && verdict.decision === "allow") verdict = unlisted(program, context);
  const outside = !isInside(state.cwd, context.worktree);
  // A shell that an earlier command took outside the worktree runs nothing there without asking.
  if (name !== "cd" && verdict.decision === "allow" && outside) verdict = elsewhere(state, context);

  // The project's own commands, with whatever arguments the agent adds, as long as those stay inside the worktree.
  const listed = projectCommand(simple, context);
  if (listed !== null) {
    const problem = outside ? elsewhere(state, context) : projectArguments(simple.words.slice(listed), state, context);
    if (problem?.decision === "deny") return problem;
    verdict = problem ?? allow("shell.project");
  }
  if (verdict.decision === "allow" && environment) return environment;
  return verdict.decision === "allow" && writesFile ? allow(`${verdict.rule}+file.write`) : verdict;
}

function elsewhere(state: ShellState, context: PolicyContext): Verdict {
  return ask("shell.outside", "outside", `The shell is in ${state.cwd}, outside your worktree. Go back first: cd ${context.worktree}`);
}

/** The variables a builtin sets: printf -v, read, export, declare and the like. "" stands for one that cannot be read. */
function variablesSet(name: string, args: Word[]): string[] {
  if (name === "printf") {
    const variable = printfVariable(args);
    return variable === null ? [] : [variable];
  }
  // read takes the names after its options; -a takes one as a value, the others take text.
  if (name === "read") {
    const names: string[] = [];
    for (let i = 0; i < args.length; i += 1) {
      const written = args[i].text;
      if (written.startsWith("-") && written !== "--") {
        const valued = /[adinNptu]$/.exec(written);
        if (valued && written.length === 2) {
          if (valued[0] === "a") names.push(args[i + 1]?.text ?? "");
          i += 1;
        }
        continue;
      }
      if (written !== "--") names.push(written);
    }
    return names;
  }
  if (["export", "declare", "typeset", "local", "readonly", "unset"].includes(name)) {
    return args.filter((word) => !word.text.startsWith("-")).map((word) => /^[A-Za-z_][A-Za-z0-9_]*/.exec(word.text)?.[0] ?? "");
  }
  return [];
}

/** The name printf -v sets, "" when it cannot be read, or null when there is no -v. */
function printfVariable(args: Word[]): string | null {
  for (let i = 0; i < args.length; i += 1) {
    const written = args[i].text;
    if (written === "--" || !written.startsWith("-")) return null;
    if (written === "-v") return args[i + 1]?.text.replace(/\[.*$/, "") ?? "";
    if (written.startsWith("-v")) return written.slice(2).replace(/\[.*$/, "");
  }
  return null;
}

function decideWrapped(name: string, simple: SimpleCommand, state: ShellState, context: PolicyContext): Verdict {
  const wrapper = WRAPPERS[name];
  const words = simple.words.slice(1);
  const assignments = [...simple.assignments];
  const unknown = (what: string) => ask("shell.unlisted", "other_command", `${name} ${what} is not an option the rules know, so the command it runs cannot be told apart from its options.`);
  let at = 0;
  for (; at < words.length; at += 1) {
    const written = words[at].text;
    if (written === "--") {
      at += 1;
      break;
    }
    if (name === "env" && !written.startsWith("-")) {
      const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(written);
      if (!assignment) break;
      assignments.push({ name: assignment[1], value: assignment[2] });
      continue;
    }
    // env - is env -i.
    if (name === "env" && written === "-") continue;
    if (!written.startsWith("-") || written === "-") break;
    if (written.startsWith("--")) {
      const option = written.slice(2).split("=")[0];
      if (couldBe(option, wrapper.longTakesValue)) {
        if (!written.includes("=")) at += 1;
        continue;
      }
      if (couldBe(option, wrapper.longFlags)) continue;
      return unknown(written);
    }
    if (wrapper.lookup && [...written.slice(1)].some((letter) => wrapper.lookup!.includes(letter))) return allow("shell.read");
    // nice -5 and the like.
    if (name === "nice" && /^-\d+$/.test(written)) continue;
    let known = true;
    for (let letter = 1; letter < written.length; letter += 1) {
      if (wrapper.takesValue.includes(written[letter])) {
        if (letter === written.length - 1) at += 1;
        break;
      }
      if (!wrapper.flags.includes(written[letter])) known = false;
    }
    if (!known) return unknown(written);
  }
  if (wrapper.firstOperandIsValue) at += 1;
  const rest = words.slice(at);
  // env alone prints every variable, tokens included.
  if (rest.length === 0) return wrapper.transparent ? allow("shell.read") : unlisted(name, context);
  const inner = decideSimple({ ...simple, assignments, words: rest }, wrapper.transparent ? state : { ...state, made: new Set(state.made) }, context);
  if (inner.decision !== "allow" || wrapper.transparent) return inner;
  return ask("shell.unlisted", "other_command", `${name} is not on the list of commands that run without asking, though what it runs is.`);
}

function unlisted(name: string, context: PolicyContext): Verdict {
  const own = context.allowedCommands.length > 0 ? ` The project's own commands are: ${context.allowedCommands.join(", ")}.` : "";
  return ask(
    "shell.unlisted", "other_command",
    `${name} is not on the list of commands that run without asking: the project's own check, test and build commands, local git, and a few commands that read, create, move or delete files.${own} To read or change a file, use the Read, Grep, Write and Edit tools.`,
  );
}

/** How many leading words of the command are one of the operator's listed commands, or null. */
function projectCommand(simple: SimpleCommand, context: PolicyContext): number | null {
  for (const entry of context.allowedCommands) {
    const parsed = parseShell(entry);
    if (parsed.unchecked || parsed.commands.length !== 1) continue;
    const [listed] = parsed.commands;
    if (listed.assignments.length > 0 || listed.redirects.length > 0 || listed.words.length === 0 || listed.words.length > simple.words.length) continue;
    if (listed.words.every((word, index) => word.text === simple.words[index].text)) return listed.words.length;
  }
  return null;
}

/** What the arguments added to a project command point at: nothing outside the worktree, secret or protected. */
function projectArguments(words: Word[], state: ShellState, context: PolicyContext): Verdict | null {
  for (const word of words) {
    const candidates = word.text.startsWith("-") && word.text !== "-" ? optionValues(word) : [word];
    for (const candidate of candidates) {
      if (candidate.text === "" || DEVICES.has(candidate.text)) continue;
      const file = shellPath(candidate);
      const resolved = file === null ? null : path.resolve(state.cwd, file);
      if (resolved === null || !isInside(resolved, context.worktree) || !isInside(canonicalThrough(resolved), canonicalThrough(context.worktree))) {
        return ask("shell.outside", "outside", `${JSON.stringify(word.text)} points outside your worktree (${context.worktree}).`);
      }
      // A test name or filter (head, 'reads .env') is text. A word is taken for a file when it is one, or is written as a path.
      if (!/[\\/]/.test(file!) && !fs.existsSync(resolved)) continue;
      // A project command may write any file it is given (a test report), so an existing one is judged as a write.
      const finding = inspectPath(file!, state.cwd, context.worktree, fs.existsSync(resolved) ? "write" : "remove");
      if (finding.kind === "linked") return deny("file.linked", `Bash was refused: ${candidate.text} is the same file as another one by a hard link, and the command may write to it. Give a file of its own.`);
      if (finding.kind === "secret") return deny("file.secret", `Bash was refused: ${candidate.text} is ${finding.what}, and agents never read or write those.`);
      if (finding.kind === "protected") return deny("file.protected", `Bash was refused: ${candidate.text} belongs to ${finding.what}, which agents do not change.`);
    }
  }
  return null;
}

/** The part of a word from `offset` on, as a word of its own. */
function tail(word: Word, offset: number): Word {
  return { ...word, text: word.text.slice(offset), plainUntil: word.plainUntil === null ? null : Math.max(0, word.plainUntil - offset) };
}

/**
 * A word of a shell command as the path the shell would open, or null when its form alone puts it outside: the
 * home folder (an unquoted ~ at the start, or after = or :), or a Windows drive without a folder (C:name).
 */
function shellPath(word: Word): string | null {
  const { text } = word;
  const plain = word.plainUntil ?? text.length;
  if (plain >= 1 && (text.startsWith("~") || [...text.matchAll(/[=:]~/g)].some((match) => match.index + 1 < plain))) return null;
  if (/^[A-Za-z]:(?![\\/])/.test(text)) return null;
  if (process.platform !== "win32") return text;
  // Git Bash on Windows writes drive C as /c, and keeps /tmp in the user's temporary folder.
  const drive = /^\/([A-Za-z])(?:\/|$)/.exec(text);
  if (drive) return `${drive[1]}:\\${text.slice(3)}`;
  return /^\/tmp(\/|$)/.test(text) ? path.join(os.tmpdir(), text.slice(4)) : text;
}

/** What is wrong with a file a shell command names, or null. */
function shellFile(word: Word, cwd: string, context: PolicyContext, use: Use): Verdict | null {
  if (DEVICES.has(word.text)) return null;
  const file = shellPath(word);
  if (file !== null) return pathProblem("Bash", file, cwd, context, use);
  // Outside by its form. A secret stays a secret wherever it is: that is refused, not asked.
  const secret = secretKind(word.text);
  if (secret) return deny("file.secret", `Bash was refused: ${word.text} is ${secret}, and agents never read or write those.`);
  return ask("file.outside", "outside", `${JSON.stringify(word.text)} is outside your worktree (${context.worktree}).`);
}

/** The same for a word that is probably text. Only a file that exists can be read, so only then is it a problem. */
function existingProblem(word: Word, cwd: string, context: PolicyContext): Verdict | null {
  // A separator such as / or : is a folder by accident; a value meant as a file has a name in it.
  if (word.glob || !/[\p{L}\p{N}]/u.test(word.text)) return null;
  const file = shellPath(word);
  if (file === null) {
    // Outside by its form: ~ is the home folder, and "a:b" is text far more often than a drive.
    const secret = secretKind(word.text);
    if (secret) return deny("file.secret", `Bash was refused: ${word.text} is ${secret}, and agents never read or write those.`);
    const home = /^~([\\/]|$)/.exec(word.text) ? path.join(os.homedir(), word.text.slice(1)) : null;
    return home !== null && fs.existsSync(home) ? ask("file.outside", "outside", `${JSON.stringify(word.text)} is outside your worktree (${context.worktree}).`) : null;
  }
  if (!fs.existsSync(path.resolve(cwd, file))) return null;
  const problem = shellFile(word, cwd, context, "read");
  return problem && problem.rule !== "file.malformed" ? problem : null;
}

/** The parts of an option that may be a file: the value after =, or whatever follows each letter of -abc. */
function optionValues(word: Word): Word[] {
  const { text } = word;
  if (text.startsWith("--")) return text.includes("=") ? [tail(word, text.indexOf("=") + 1)] : [];
  return Array.from({ length: Math.max(0, text.length - 2) }, (_, at) => tail(word, at + 2));
}

/**
 * A pattern cannot be resolved here; the shell does that. The folder it starts from is checked like any path. It
 * may not climb out, it may not be aimed at secret files (*.pem), and a part of it that matches hidden names
 * (.*, .e*) could match .git, an env file or a settings folder: reading through one asks, changing through one is
 * refused.
 */
function patternProblem(word: Word, cwd: string, context: PolicyContext, use: Use): Verdict | null {
  const shown = JSON.stringify(word.text);
  if (patternLeaves(word.text) || shellPath(word) === null || !isInside(path.resolve(cwd, shellPath(word)!), context.worktree)) {
    return ask("shell.outside", "outside", `${shown} points outside your worktree (${context.worktree}).`);
  }
  const segments = word.text.split(/[\\/]/);
  const first = segments.findIndex((segment) => /[*?[]/.test(segment));
  const base = segments.slice(0, Math.max(0, first)).join("/");
  // The folder it starts from, which is the shell's own folder for a bare *: run in .github, rm -rf * is in .github.
  const problem = shellFile({ ...word, text: base === "" ? "." : base, glob: false }, cwd, context, use === "read" ? "read" : "remove");
  if (problem && problem.rule !== "file.malformed") return problem;
  const secret = secretPattern(word.text);
  if (secret) return deny("file.secret", `Bash was refused: the pattern ${shown} picks out ${secret}, and agents never read or write those.`);
  if (segments.slice(Math.max(0, first)).some((segment) => segment !== "." && segment !== ".." && segment.startsWith("."))) {
    return use !== "read"
      ? deny("file.protected", `Bash was refused: the pattern ${shown} matches hidden names, such as .git or an env file, which agents do not change. Name the files instead.`)
      : ask("shell.pattern", "other_command", `The pattern ${shown} matches hidden files, such as .git or an env file. Name the files instead.`);
  }
  return null;
}

function redirected(redirect: Redirect, state: ShellState, context: PolicyContext): Verdict | null {
  const { op, target } = redirect;
  // A here-string is the command's input, not a file.
  if (op === "<<<") return null;
  const use = op === "<" ? "read" : "write";
  if (target.glob) {
    // Bash opens the one file a pattern matches. What it could match is judged; that it is a pattern asks.
    const problem = patternProblem(target, state.cwd, context, use);
    if (problem) return use === "write" ? never("Bash", problem) : problem;
    return ask("shell.pattern", "other_command", `The redirection to ${shown(target)} names a pattern, not a file. Name the file.`);
  }
  const problem = shellFile(target, state.cwd, context, use);
  // Reading from outside asks, like any reach outside. Writing outside is never allowed.
  return problem && use === "write" ? never("Bash", problem) : problem;
}

const shown = (word: Word) => JSON.stringify(word.text);

function changeFolder(simple: SimpleCommand, args: Word[], state: ShellState, context: PolicyContext): Verdict {
  // A cd that fails leaves the shell where it was, and && after it does not run.
  const unknown = (why: string) => {
    state.ended = "failed";
    return ask("shell.unlisted", "other_command", `${why}, so where the commands after it run cannot be known.`);
  };
  if (simple.piped) return unknown("A cd in a pipe changes nothing for the commands after it");
  // cd takes -L, -P and -e, and -- ends its options. Any other option makes it fail, and the shell stays where it was.
  const end = args.findIndex((word) => word.text === "--" || !word.text.startsWith("-") || word.text === "-");
  const options = (end < 0 ? args : args.slice(0, end)).filter((word) => word.text !== "--");
  const odd = options.find((word) => !/^-[LPe]+$/.test(word.text));
  if (odd) return unknown(`cd ${odd.text} is not an option cd has, and the cd would fail`);
  const operands = end < 0 ? [] : args.slice(args[end].text === "--" ? end + 1 : end);
  const [target] = operands;
  const folder = operands.length === 1 && target.text !== "-" && !target.glob ? shellPath(target) : null;
  const resolved = folder === null ? null : path.resolve(state.cwd, folder);
  if (simple.inLoop) {
    state.lost = true;
    return ask("shell.unreadable", "other_command", "A cd inside a loop moves again on every round, so where the commands after it run cannot be known. Write the loop without cd, or run each folder's command in ( ).");
  }
  // With -P the shell goes through links before it goes up, so a .. can land anywhere.
  const physical = options.some((word) => word.text.includes("P"));
  if (physical && /(^|[\\/])\.\.([\\/]|$)/.test(folder ?? "")) {
    state.lost = true;
    return ask("shell.unreadable", "other_command", `cd -P ${target.text} goes up from where a link leads, which cannot be followed. Use a plain cd.`);
  }
  if (resolved === null || !isInside(resolved, context.worktree)) {
    // If it is let through, the commands after it run there, so they are judged from there.
    if (resolved !== null) state.cwd = resolved;
    else state.cwd = path.parse(context.worktree).root;
    return ask("shell.outside", "outside", `${["cd", target?.text].filter(Boolean).join(" ")} leaves your worktree (${context.worktree}).`);
  }
  let exists = false;
  try {
    exists = fs.statSync(resolved).isDirectory();
  } catch {
    // Not there.
  }
  // A folder an earlier command of this list creates may be there by now, or not: then the cd fails and the shell stays.
  if (!exists && !state.made.has(resolved)) return unknown(`cd ${target.text} names a folder that does not exist, and the cd would fail`);
  // It may also fail when an earlier command removed or moved the folder, or when its own redirection cannot be opened.
  const redirected = simple.redirects.some((redirect) => !DEVICES.has(redirect.target.text));
  state.maybe = !exists || state.changed || redirected;
  state.ended = "ok";
  state.cwd = resolved;
  return allow("shell.cd");
}

/** Whether what is written after -- could be this long option. GNU tools and git accept any beginning that fits only one. */
function couldBe(written: string, names: string[] | undefined): boolean {
  return written !== "" && (names ?? []).some((name) => name.startsWith(written));
}

type NamedWords = {
  /** Words that may name a file. */
  files: Word[];
  /** Values that are text: counts, separators. */
  text: Word[];
  /** What to search for. The command never opens it. */
  patterns: Word[];
  /** Files the command writes because of an option. */
  outputs: Word[];
  unsafe: string | null;
};

/** Sorts the words of a listed command into those that may name a file and those that are text. */
function namedWords(spec: CommandSpec, args: Word[]): NamedWords {
  const operands: Word[] = [];
  const named: NamedWords = { files: [], text: [], patterns: [], outputs: [], unsafe: null };
  let patternGiven = false;
  let onlyOperands = false;
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    const written = word.text;
    if (onlyOperands || written === "-" || !written.startsWith("-")) {
      operands.push(word);
    } else if (written === "--") {
      onlyOperands = true;
    } else if (written.startsWith("--")) {
      const equals = written.indexOf("=");
      const name = equals < 0 ? written.slice(2) : written.slice(2, equals);
      if (couldBe(name, spec.longUnsafe)) named.unsafe ??= written;
      const isPattern = couldBe(name, spec.patternOptions?.long);
      if (isPattern) patternGiven = true;
      const isOutput = couldBe(name, spec.output?.long);
      const isText = couldBe(name, spec.longText);
      const value = equals >= 0 ? tail(word, equals + 1) : (isText || isOutput) && i + 1 < args.length ? args[(i += 1)] : null;
      if (value) (isOutput ? named.outputs : isPattern && isText ? named.patterns : isText ? named.text : named.files).push(value);
    } else {
      for (let at = 1; at < written.length; at += 1) {
        const letter = written[at];
        const attached = at + 1 < written.length ? tail(word, at + 1) : null;
        if (spec.unsafe?.includes(letter)) named.unsafe ??= `-${letter}`;
        const isPattern = spec.patternOptions?.short.includes(letter) ?? false;
        if (isPattern) patternGiven = true;
        const isOutput = spec.output?.short.includes(letter) ?? false;
        if (spec.fileValue?.includes(letter)) {
          const value = attached ?? (i + 1 < args.length ? args[(i += 1)] : null);
          if (value) named.files.push(value);
          break;
        }
        if (isOutput || spec.text?.includes(letter)) {
          const value = attached ?? (i + 1 < args.length ? args[(i += 1)] : null);
          if (value) (isOutput ? named.outputs : isPattern ? named.patterns : named.text).push(value);
          break;
        }
        // The rest may be the value of an option this does not know: -t../x.
        if (attached) named.files.push(attached);
      }
    }
  }
  if (spec.operands === "pattern" && !patternGiven && operands.length > 0) named.patterns.push(operands.shift()!);
  if (spec.operands !== "ignored") named.files.push(...operands);
  return named;
}

function decideListed(name: string, spec: CommandSpec, args: Word[], state: ShellState, context: PolicyContext): Verdict {
  if (spec.operands === "ignored") return allow("shell.read");
  const named = namedWords(spec, args);
  // What an option or a second operand writes is judged first: a file that may never be written is refused, not asked.
  const operands = named.files.filter((word) => args.includes(word));
  const written = [...named.outputs, ...(name === "uniq" ? operands.slice(1) : [])];
  for (const word of written) {
    const problem = word.glob ? patternProblem(word, state.cwd, context, "write") : shellFile(word, state.cwd, context, "write");
    if (problem) return never("Bash", problem);
  }
  if (named.unsafe) return ask("shell.unlisted", "other_command", `${name} ${named.unsafe} writes a file, runs another program or follows links out of the folder, so it does not run without asking.`);
  const odd = spec.known ? unknownOption(args, spec.known) : null;
  if (written.length > 0) return ask("shell.unlisted", "other_command", `${name} with that writes ${written.map(shown).join(", ")}. To write a file, use the Write tool.`);
  for (const word of named.files) {
    const problem = word.glob ? patternProblem(word, state.cwd, context, spec.use) : shellFile(word, state.cwd, context, spec.use);
    // Changing anything outside the worktree is never allowed, so there is nothing to ask.
    if (problem) return spec.use === "remove" ? never("Bash", problem) : problem;
    if (name === "rm" && !word.glob && samePath(path.resolve(state.cwd, shellPath(word) ?? word.text), context.worktree)) {
      return deny("file.protected", "Bash was refused: that would delete your worktree itself. Delete the files or folders in it that you mean.");
    }
    if ((name === "rm" || name === "mv") && !word.glob) {
      const problem = folderHolds(word, state.cwd, context);
      if (problem) return problem;
    }
  }
  if (name === "cp" || name === "mv") {
    // cp writes into the file it copies to: if that file is a hard link, the other file changes too. And neither may
    // put a file where git would take it for a repository's HEAD.
    const problem = destinationProblem(name, args, operands, state, context);
    if (problem) return problem;
  }
  for (const word of named.text) {
    const problem = existingProblem(word, state.cwd, context);
    if (problem) return problem;
  }
  if (odd) return ask("shell.unlisted", "other_command", `${name} ${odd} is an option the rules do not know for ${name}, so what it does to files is not checked.`);
  // What a pattern changes is decided when it runs, by whatever is there then, and may be a protected file under any
  // name or in any folder it matches. That cannot be read here with certainty, so it asks.
  if (spec.use === "remove" && operands.some((word) => word.glob)) {
    return ask("shell.pattern", "other_command", `${name} with a pattern changes whatever it matches when it runs, which cannot be checked here. Name the files or folders.`);
  }
  if (name === "mkdir") {
    for (const word of operands) {
      const file = shellPath(word);
      if (file !== null) state.made.add(path.resolve(state.cwd, file));
    }
  }
  return allow(spec.use === "remove" ? "shell.files" : "shell.read");
}

/** The first option of a command that changes files that is not on its known list, or null. */
function unknownOption(args: Word[], known: { short: string; values: string; long: string[] }): string | null {
  for (let i = 0; i < args.length; i += 1) {
    const written = args[i].text;
    if (written === "--") return null;
    if (!written.startsWith("-") || written === "-") continue;
    if (written.startsWith("--")) {
      const option = written.slice(2).split("=")[0];
      if (!couldBe(option, known.long)) return written;
      if (option.length > 0 && couldBe(option, ["target-directory"]) && !written.includes("=")) i += 1;
      continue;
    }
    for (let at = 1; at < written.length; at += 1) {
      if (!known.short.includes(written[at])) return written;
      if (known.values.includes(written[at])) {
        if (at === written.length - 1) i += 1;
        break;
      }
    }
  }
  return null;
}

function destinationProblem(name: string, args: Word[], operands: Word[], state: ShellState, context: PolicyContext): Verdict | null {
  let folder: Word | null = null;
  let intoFolder = true;
  for (let i = 0; i < args.length; i += 1) {
    const written = args[i].text;
    if (written === "--") break;
    if (!written.startsWith("-")) continue;
    if (written.startsWith("--")) {
      const [option, value] = written.slice(2).split(/=(.*)/s);
      if (couldBe(option, ["target-directory"])) folder = value !== undefined ? tail(args[i], written.indexOf("=") + 1) : (args[(i += 1)] ?? null);
      if (couldBe(option, ["no-target-directory"])) intoFolder = false;
      continue;
    }
    const at = written.indexOf("t");
    if (at > 0) folder = at === written.length - 1 ? (args[(i += 1)] ?? null) : tail(args[i], at + 1);
    if (written.includes("T")) intoFolder = false;
  }
  const sources = folder ? operands : operands.slice(0, -1);
  const target = folder ?? operands.at(-1);
  if (!target || target.glob) return null;
  const file = shellPath(target);
  if (file === null) return null;
  const resolved = path.resolve(state.cwd, file);
  let isFolder = false;
  try {
    isFolder = fs.statSync(resolved).isDirectory();
  } catch {
    // Not there: a new file.
  }
  const into = isFolder && intoFolder;
  const destinations = into ? sources.map((source) => path.join(resolved, path.basename(shellPath(source) ?? source.text))) : [resolved];
  for (const destination of destinations) {
    const problem = pathProblem("Bash", destination, state.cwd, context, name === "cp" ? "write" : "remove");
    if (problem) return never("Bash", problem);
    if (/^head$/i.test(path.basename(destination))) {
      return deny("file.protected", "Bash was refused: a file named HEAD would make its folder a git repository, which git would run hooks from. Name the file differently.");
    }
  }
  // A folder copied or moved lands file by file: each file is judged where it lands, and where it overwrites one.
  for (const source of sources) {
    const from = shellPath(source);
    if (from === null || source.glob) continue;
    const folder = path.resolve(state.cwd, from);
    try {
      if (!fs.lstatSync(folder).isDirectory()) continue;
    } catch {
      continue;
    }
    // cp -r a/. b and cp -rT a b put what is in a into b itself; otherwise into b/a.
    const contentsOnly = /(^|[\\/])\.[\\/]*$/.test(from);
    const landing = into && !contentsOnly ? path.join(resolved, path.basename(folder)) : resolved;
    const problem = landingProblem(name, source, folder, landing, context);
    if (problem) return problem;
  }
  return null;
}

/** How many folders a look through a tree goes into before it gives up and asks. */
const MOST_FOLDERS = 2000;

/**
 * Walks a folder, calling visit with each entry's full path and its path from the folder. Stops at the first verdict.
 * Past MOST_FOLDERS it gives up and asks, naming the folder.
 */
function walk(start: string, shownAs: string, skip: (name: string) => boolean, visit: (full: string, relative: string, entry: fs.Dirent) => Verdict | null): Verdict | null {
  const queue = [start];
  let folders = 0;
  while (queue.length > 0) {
    const folder = queue.shift()!;
    folders += 1;
    if (folders > MOST_FOLDERS) return ask("shell.unlisted", "other_command", `${shownAs} holds too many folders to check them all. Name the files, or a smaller folder.`);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      const verdict = visit(full, path.relative(start, full), entry);
      if (verdict) return verdict;
      if (entry.isDirectory() && !skip(entry.name)) queue.push(full);
    }
  }
  return null;
}

const slashed = (relative: string) => relative.split(path.sep).join("/");

/**
 * Whether deleting or moving a folder would take a protected file with it. A package's own .github or hooks inside
 * node_modules are not this repository's, so node_modules is not looked into.
 */
function folderHolds(word: Word, cwd: string, context: PolicyContext): Verdict | null {
  const file = shellPath(word);
  if (file === null) return null;
  const start = path.resolve(cwd, file);
  try {
    if (!fs.lstatSync(start).isDirectory()) return null;
  } catch {
    return null;
  }
  if (path.relative(context.worktree, start).split(path.sep).includes("node_modules")) return null;
  return walk(start, word.text, (name) => name === "node_modules", (full) => {
    const kind = protectedKind(path.relative(context.worktree, full));
    return kind ? deny("file.protected", `Bash was refused: ${word.text} holds ${slashed(path.relative(context.worktree, full))}, which belongs to ${kind}, and agents do not change those. Name the files you mean.`) : null;
  });
}

/** What a folder copied or moved to `landing` would write: a protected or secret name there, or over a hard link. */
function landingProblem(name: string, source: Word, folder: string, landing: string, context: PolicyContext): Verdict | null {
  return walk(folder, source.text, () => false, (full, relative, entry) => {
    const target = path.join(landing, relative);
    const there = path.relative(context.worktree, target);
    const secret = secretKind(path.relative(context.worktree, full)) ?? secretKind(there);
    if (secret) return deny("file.secret", `Bash was refused: ${name} ${source.text} would carry ${slashed(relative)}, which is ${secret}, and agents never read or write those.`);
    const kind = protectedKind(there);
    if (kind) return deny("file.protected", `Bash was refused: ${name} ${source.text} would put ${slashed(there)} in place, which belongs to ${kind}, and agents do not change those.`);
    if (entry.isFile()) {
      try {
        if (fs.statSync(target).nlink > 1) {
          return deny("file.linked", `Bash was refused: ${name} ${source.text} would overwrite ${slashed(there)}, which is the same file as another one by a hard link, so that file would change too. Delete it first, or copy somewhere else.`);
        }
      } catch {
        // Not there: a new file.
      }
    }
    return null;
  });
}

function decideFind(args: Word[], state: ShellState, context: PolicyContext): Verdict {
  let at = 0;
  for (; at < args.length && /^-([HP]|O\d?|D)$/.test(args[at].text); at += 1) {
    if (args[at].text === "-D") at += 1;
  }
  // Where to look comes first; then the tests, whose values are names and patterns, not files to open.
  for (; at < args.length && !/^[-(!,)]/.test(args[at].text); at += 1) {
    const problem = args[at].glob ? patternProblem(args[at], state.cwd, context, "read") : shellFile(args[at], state.cwd, context, "read");
    if (problem) return problem;
  }
  for (; at < args.length; at += 1) {
    const written = args[at].text;
    if (FIND_OUTPUT.test(written) && at + 1 < args.length) {
      const problem = shellFile(args[at + 1], state.cwd, context, "write");
      if (problem) return never("Bash", problem);
    }
    if (FIND_UNSAFE.test(written) || written === "-L") {
      return ask("shell.unlisted", "other_command", `find ${written} runs another program, changes files, reads a list of folders or follows links out of the folder, so it does not run without asking.`);
    }
    if (FIND_FILE_TESTS.test(written) && at + 1 < args.length) {
      const problem = shellFile(args[(at += 1)], state.cwd, context, "read");
      if (problem) return problem;
    }
  }
  return allow("shell.read");
}

// ---------------------------------------------------------------------------------------------------------------
// git

const GIT_REMOTE = new Set([
  "push", "fetch", "pull", "clone", "ls-remote", "send-email", "request-pull", "svn", "p4", "cvsimport", "cvsexportcommit", "archimport", "daemon", "instaweb", "imap-send",
  "http-fetch", "http-push", "fetch-pack", "send-pack", "upload-pack", "receive-pack", "upload-archive",
]);
const GIT_READS = new Set([
  "status", "diff", "log", "show", "blame", "annotate", "rev-parse", "rev-list", "ls-files", "ls-tree", "cat-file", "describe", "shortlog", "merge-base", "diff-tree", "diff-index",
  "diff-files", "name-rev", "show-ref", "show-branch", "for-each-ref", "count-objects", "fsck", "version", "whatchanged", "range-diff", "cherry", "check-ignore", "check-attr",
  "merge-tree", "stripspace",
]);
const GIT_LOCAL_WRITES = new Set(["add", "merge", "cherry-pick", "revert", "format-patch"]);
const GIT_SETTINGS = new Set(["init", "maintenance", "hook", "update-index", "sparse-checkout"]);
const GIT_HISTORY = new Set(["rebase", "clean", "checkout", "switch", "filter-branch", "filter-repo", "update-ref", "replace", "gc", "prune", "bisect", "notes"]);
const GIT_PASSING_OPTIONS = new Set(["--no-pager", "--no-optional-locks", "--literal-pathspecs", "--no-replace-objects"]);
const GIT_CONFIG_READS = ["--get", "--get-all", "--get-regexp", "--list", "-l", "--show-origin", "--show-scope", "--local", "--name-only", "-z", "--null", "--includes", "--type", "--default"];
const GIT_CONFIG_VERBS = new Set(["set", "unset", "edit", "rename-section", "remove-section", "list", "get"]);
/** Settings whose value can hold a credential: a remote's address may carry a token. */
const GIT_CONFIG_PRIVATE = /url|credential|token|password|passwd|extraheader|proxy|sshcommand|askpass/i;
/** Long options whose value is text: what to search for, a date, a format. */
const GIT_TEXT_LONG = [
  "reuse-message", "reedit-message", "author", "committer", "date", "fixup", "squash", "cleanup", "trailer", "grep", "format", "pretty", "since", "until", "after", "before", "sort",
  "diff-filter", "strategy", "strategy-option", "max-count", "skip", "word-diff-regex", "points-at", "contains", "no-contains", "merged", "no-merged", "exclude", "glob", "into-name",
];
/** Short options whose value is text, by subcommand. Elsewhere the same letter may take a file, so the lists are kept apart. */
// -U takes its number only when it is attached (-U3), so it is not here: in git diff -U .env, .env is a file.
const GIT_SEARCH_TEXT = "SGnL";
const GIT_TEXT_SHORT: Record<string, string> = {
  commit: "Cc", merge: "sX", "cherry-pick": "mX", revert: "mX", grep: "eABCm", clean: "e",
  log: GIT_SEARCH_TEXT, show: GIT_SEARCH_TEXT, diff: GIT_SEARCH_TEXT, whatchanged: GIT_SEARCH_TEXT, shortlog: GIT_SEARCH_TEXT, "rev-list": GIT_SEARCH_TEXT,
  "diff-tree": GIT_SEARCH_TEXT, "range-diff": GIT_SEARCH_TEXT, reflog: GIT_SEARCH_TEXT, stash: GIT_SEARCH_TEXT,
  // In blame, -S names a file of revisions; in format-patch, -n is a flag.
  blame: "L", "format-patch": "SG",
};
/** Options whose value is what to search for. It is never opened, so it is not checked as a file. */
const GIT_SEARCH_SHORT = "SGe";
const GIT_SEARCH_LONG = ["grep", "author", "committer"];
/** Subcommands in which -m and --message are followed by a message. */
const GIT_MESSAGE = new Set(["commit", "merge", "tag", "stash", "notes"]);
const GIT_BRANCH_LISTS = ["-a", "-r", "-l", "--all", "--remotes", "--list", "--show-current", "--merged", "--no-merged", "--contains", "--no-contains", "--points-at"];
const GIT_BRANCH_SHOWS = [...GIT_BRANCH_LISTS, "-v", "-vv", "--verbose", "--column", "--no-column", "--color", "--no-color", "--sort", "--format", "-i", "--ignore-case", "--abbrev", "--no-abbrev"];
const GIT_TAG_SHOWS = ["-l", "--list", "-n", "--sort", "--format", "--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--column", "--no-column", "-i", "--ignore-case"];

type GitWords = {
  /** Options as written, without the values they take. */
  options: string[];
  /** The letters of short options that take no value. */
  letters: Set<string>;
  /** What is not an option: before --, and after it. */
  operands: Word[];
  paths: Word[];
  /** Values of options that may name a file. */
  values: Word[];
  /** Values of options that are text. */
  text: Word[];
  /** Values that are what to search for. */
  search: Word[];
  /** The letters of short options that took a value. */
  valueLetters: Set<string>;
  /** Where an option writes: --output, and -o of format-patch. */
  outputs: Word[];
};

function gitWords(sub: string, rest: Word[]): GitWords {
  const words: GitWords = { options: [], letters: new Set(), operands: [], paths: [], values: [], text: [], search: [], valueLetters: new Set(), outputs: [] };
  const shortText = GIT_TEXT_SHORT[sub] ?? "";
  const message = GIT_MESSAGE.has(sub);
  let afterDashes = false;
  // The value of an option written as the next word. Git takes the next word for an option that needs a value, whatever
  // it looks like: in git clean -f -e -n, -n is what -e leaves out, not a dry run.
  const nextValue = (at: number): Word | null => (at + 1 < rest.length ? rest[at + 1] : null);
  for (let i = 0; i < rest.length; i += 1) {
    const word = rest[i];
    const written = word.text;
    if (afterDashes) {
      words.paths.push(word);
    } else if (written === "--") {
      afterDashes = true;
    } else if (written === "-" || !written.startsWith("-")) {
      words.operands.push(word);
    } else if (written.startsWith("--")) {
      const equals = written.indexOf("=");
      const name = equals < 0 ? written.slice(2) : written.slice(2, equals);
      words.options.push(equals < 0 ? written : written.slice(0, equals));
      const isOutput = couldBe(name, ["output", "output-directory"]);
      // A message is skipped entirely, so the beginning must be long enough to be nothing else.
      const isMessage = message && name.length >= 3 && couldBe(name, ["message"]);
      // --pretty and --format take a value only after =: in git show --pretty HEAD:.env, HEAD:.env is what is shown.
      const isText = couldBe(name, GIT_TEXT_LONG) && !(equals < 0 && couldBe(name, ["pretty", "format"]));
      const value = equals >= 0 ? tail(word, equals + 1) : isOutput || isMessage || isText ? nextValue(i) : null;
      if (value && equals < 0) i += 1;
      if (!value || isMessage) continue;
      (isOutput ? words.outputs : couldBe(name, GIT_SEARCH_LONG) ? words.search : isText ? words.text : words.values).push(value);
    } else {
      words.options.push(written);
      for (let at = 1; at < written.length; at += 1) {
        const letter = written[at];
        const attached = at + 1 < written.length ? tail(word, at + 1) : null;
        const isMessage = letter === "m" && message;
        const isOutput = letter === "o" && sub === "format-patch";
        if (isMessage || isOutput || shortText.includes(letter)) {
          const value = attached ?? nextValue(i);
          if (value && !attached) i += 1;
          words.valueLetters.add(letter);
          if (value && !isMessage) (isOutput ? words.outputs : GIT_SEARCH_SHORT.includes(letter) ? words.search : words.text).push(value);
          break;
        }
        words.letters.add(letter);
        // The rest may be the value of an option this does not know: -O../order.
        if (attached) words.values.push(attached);
      }
    }
  }
  return words;
}

function decideGit(args: Word[], state: ShellState, context: PolicyContext): Verdict {
  const remote = (what: string) => deny("git.remote", `Bash was refused: git ${what} contacts a remote or handles its credentials, and agents never do. Leave the branch where it is; getting it to a remote is the operator's step.`);
  const settings = (what: string) => deny("git.settings", `Bash was refused: git ${what} changes git's configuration, hooks or worktrees, and agents never do. Conductor manages those.`);
  const history = (what: string) => ask("git.history", "history", `git ${what} rewrites history, discards work or leaves your branch.`);
  const outside = (what: string) => ask("shell.outside", "outside", `git ${what} points git at another folder or repository.`);
  const notListed = (what: string) => ask("shell.unlisted", "other_command", `git ${what} is not on the list of commands that run without asking.`);
  const addresses = (what: string) => ask("git.addresses", "other_command", `git ${what} shows the addresses of remotes, and an address can hold a credential.`);

  let cwd = state.cwd;
  let index = 0;
  for (; index < args.length; index += 1) {
    const option = args[index].text;
    if (!option.startsWith("-")) break;
    if (option === "-c" || /^-c./.test(option) || option.startsWith("--config-env") || option.startsWith("--exec-path=")) {
      return deny("git.override", "Bash was refused: git -c, --config-env and --exec-path change git's settings for one command, which is how its safety settings would be undone. Run the command without them.");
    }
    if (option === "-C") {
      const folder = index + 1 < args.length ? shellPath(args[index + 1]) : null;
      if (folder === null || folder === "" || !isInside(path.resolve(cwd, folder), context.worktree)) return outside(`-C ${args[index + 1]?.text ?? ""}`.trim());
      cwd = path.resolve(cwd, folder);
      index += 1;
    } else if (/^--(git-dir|work-tree|namespace|super-prefix)(=|$)/.test(option)) {
      return outside(option);
    } else if (["--version", "--help", "-h", "-v"].includes(option)) {
      return index + 1 === args.length ? allow("git.read") : notListed(option);
    } else if (!GIT_PASSING_OPTIONS.has(option)) {
      return notListed(option);
    }
  }
  if (index >= args.length) return allow("git.read");
  const sub = args[index].text.toLowerCase();
  const rest = args.slice(index + 1);
  const texts = rest.map((word) => word.text);
  const has = (...flags: string[]) => texts.some((text) => flags.includes(text) || flags.some((flag) => flag.startsWith("--") && text.startsWith(`${flag}=`)));
  const plain = texts.filter((text) => !text.startsWith("-"));

  if (GIT_REMOTE.has(sub) || sub.startsWith("remote-") || sub.startsWith("credential")) return remote(sub);
  if (sub === "remote") {
    if (texts.length === 0) return allow("git.read");
    if (plain.length === 0 && texts.every((text) => text === "-v" || text === "--verbose")) return addresses("remote -v");
    // remote show -n shows what is in the config without contacting the remote; -n after -- would be a remote's name.
    const offline = plain[0] === "show" && !texts.includes("--") && texts.includes("-n");
    return plain[0] === "get-url" || offline ? addresses(`remote ${plain[0]}`) : remote(`remote ${plain[0] ?? texts[0]}`);
  }
  if (sub === "submodule") {
    if (plain.length === 0 || plain[0] === "status" || plain[0] === "summary") return allow("git.read");
    return plain[0] === "foreach" ? notListed("submodule foreach, which runs a command in every submodule,") : remote(`submodule ${plain[0]}`);
  }
  if (sub === "lfs") {
    if (["fetch", "pull", "push", "clone"].includes(plain[0] ?? "")) return remote(`lfs ${plain[0]}`);
    return ["install", "uninstall", "update"].includes(plain[0] ?? "") ? settings(`lfs ${plain[0]}`) : notListed(`lfs ${plain[0] ?? ""}`.trim());
  }
  if (sub === "archive" && texts.some((text) => text.startsWith("--") && couldBe(text.slice(2).split("=")[0], ["remote", "exec"]))) return remote("archive --remote");
  if (sub === "config") {
    // Reading one setting by name is fine. Every form that could write is refused, including forms this does not know.
    const readsOnly = texts.every((text) => !text.startsWith("-") || GIT_CONFIG_READS.some((flag) => text === flag || text.startsWith(`${flag}=`)));
    if (!readsOnly) return settings("config");
    // --type bool and --default x take the next word.
    const named = texts.filter((text, at) => !text.startsWith("-") && texts[at - 1] !== "--type" && texts[at - 1] !== "--default");
    if (has("--list", "-l", "--get-regexp") || (named.length === 1 && named[0] === "list")) return addresses("config --list");
    const key = named.length === 1 && !GIT_CONFIG_VERBS.has(named[0]) ? named[0] : named.length === 2 && named[0] === "get" ? named[1] : null;
    if (key === null) return settings("config");
    return GIT_CONFIG_PRIVATE.test(key) ? addresses(`config ${key}`) : allow("git.read");
  }
  if (sub === "worktree") return plain[0] === "list" ? allow("git.read") : settings(`worktree ${plain[0] ?? ""}`.trim());
  if (GIT_SETTINGS.has(sub)) return settings(sub);

  const words = gitWords(sub, rest);
  const option = (...names: string[]) => words.options.some((written) => names.includes(written));
  /** Whether a long option is given, by any beginning git would accept for it. */
  const long = (...names: string[]) => words.options.some((written) => written.startsWith("--") && couldBe(written.slice(2), names));
  const onlyOptions = (allowed: string[]) => words.options.every((written) => allowed.includes(written));
  const exists = (word: Word) => {
    const file = shellPath(word);
    return file !== null && fs.existsSync(path.resolve(cwd, file));
  };

  // Where an option writes: --output=.husky/pre-commit would put any text into a protected file.
  for (const word of words.outputs) {
    const problem = shellFile(word, cwd, context, "write");
    if (problem) return never("Bash", problem);
  }
  // What a search looks for is text, not a file, and so are the values of options such as --grep and -S.
  if (sub === "grep" && !words.letters.has("f") && !words.valueLetters.has("e") && words.operands.length > 0) words.operands.shift();
  // Paths read from a file cannot be judged from the command.
  if (long("pathspec-from-file")) return ask("shell.pattern", "other_command", `git ${sub} --pathspec-from-file takes its paths from a file, so they cannot be checked. Name the paths in the command.`);
  // Format-patch writes its files into the folder it runs in, unless told where. The last of --stdout and --no-stdout counts.
  const toStdout = words.options.reduce((last, written) => (written.startsWith("--") && couldBe(written.slice(2), ["no-stdout"]) ? false : written.startsWith("--") && couldBe(written.slice(2), ["stdout"]) ? true : last), false);
  if (sub === "format-patch" && words.outputs.length === 0 && !toStdout) {
    const problem = pathProblem("Bash", cwd, cwd, context, "remove");
    if (problem) return never("Bash", problem);
  }
  // Everything else may name a file to read or a folder to work in: git diff --no-index, commit -F, log -- ../other.
  const named = [...words.operands, ...words.paths, ...words.values];
  for (const word of named) {
    if (word.text === "" || DEVICES.has(word.text)) continue;
    // A secret file named to git would be staged, committed or shown: add .env, show HEAD:./auth.json, commit -F .env.
    // So would one picked out by git's own patterns: '.env*', ':(icase).ENV'. A pathspec that leaves files out does not.
    const kind = gitSecret(word.text, cwd, context);
    if (kind) return deny("file.secret", `Bash was refused: git ${sub} names ${word.text}, which picks out ${kind}, and agents never read, stage or commit those.`);
    const file = shellPath(word);
    if (file === null || !isInside(path.resolve(cwd, file), context.worktree)) return outside(`${sub} ${word.text}`);
  }
  // A text value that is really a file outside or a secret stops the command, in case a list here is wrong. So does
  // one that names a secret as git reads names: -L1,5:auth.json, or a revision a list here took for a value.
  for (const word of words.text) {
    const problem = existingProblem(word, cwd, context);
    if (problem) return problem;
    const kind = gitSecret(word.text, cwd, context);
    if (kind) return deny("file.secret", `Bash was refused: git ${sub} names ${word.text}, which picks out ${kind}, and agents never read, stage or commit those.`);
  }

  if (sub === "grep") return long("open-files-in-pager") || words.letters.has("O") ? notListed("grep -O, which opens files in another program,") : allow("git.read");
  if (GIT_READS.has(sub)) return allow("git.read");
  if (sub === "commit" || sub === "merge") {
    if (sub === "commit" && long("amend")) return history("commit --amend");
    if (long("no-verify") || (sub === "commit" && words.letters.has("n"))) return ask("git.hooks", "other_command", `git ${sub} --no-verify skips the project's own commit checks.`);
    return allow("git.local");
  }
  if (sub === "mv" || sub === "rm") {
    for (const word of [...words.operands, ...words.paths]) {
      // Git's patterns match across folders and its magic changes how a name is read, so they could reach a protected file.
      if (/[*?[]|^:/.test(word.text)) {
        return ask("shell.pattern", "other_command", `git ${sub} ${word.text} is a pattern, and git matches patterns across folders, so it could reach a protected file. Name the files.`);
      }
      const problem = shellFile(word, cwd, context, "remove") ?? folderHolds(word, cwd, context);
      if (problem) {
        const refused = never("Bash", problem);
        return refused.decision === "deny" && refused.rule === "file.protected" ? deny("file.protected", `${refused.reason.replace("Bash was refused", `git ${sub} was refused`)}`) : refused;
      }
    }
    // Where git mv puts things is judged as for mv: no file named HEAD, nothing protected where a folder lands.
    if (sub === "mv") {
      const problem = destinationProblem("mv", rest, [...words.operands, ...words.paths], { cwd, made: new Set(), maybe: false, lost: false, changed: false, ended: "unknown" }, context);
      if (problem) return problem;
    }
    return allow("git.local");
  }
  if (sub === "add") {
    const problem = stagesUnnamed(words, long, cwd, state, context);
    if (problem) return problem;
  }
  if (GIT_LOCAL_WRITES.has(sub)) return allow("git.local");
  if (sub === "branch") {
    // A new branch where HEAD is: nothing is rewritten, and the agent stays on its own branch.
    // A name that stands for something else (HEAD, refs/..., origin/main) would make other commands pick the wrong commit.
    const shadows = (branch: string) => /^(HEAD|@)$|^(refs|origin|upstream)\/|@\{/i.test(branch) || branch.startsWith("-");
    if (words.options.length === 0 && words.operands.length === 1 && words.paths.length === 0 && !shadows(words.operands[0].text)) return allow("git.local");
    const lists = onlyOptions(GIT_BRANCH_SHOWS) && (words.operands.length === 0 || option(...GIT_BRANCH_LISTS)) && words.paths.length === 0;
    return lists ? allow("git.read") : history(`branch ${texts.join(" ")}`);
  }
  if (sub === "tag") {
    const lists = onlyOptions(GIT_TAG_SHOWS) && (words.operands.length === 0 || option("-l", "--list")) && words.paths.length === 0;
    return lists ? allow("git.read") : history(`tag ${texts.join(" ")}`);
  }
  if (sub === "reflog") return words.operands.length === 0 || words.operands[0].text === "show" ? allow("git.read") : history(`reflog ${words.operands[0].text}`);
  if (sub === "stash") {
    return ["list", "show"].includes(words.operands[0]?.text ?? "") ? allow("git.read") : ask("git.history", "history", "git stash is shared with the operator's own checkout, and stashed work is not on your branch. Commit your work instead.");
  }
  // Taking a file out of the index is local. Anything that moves the branch or changes files in the folder is not.
  if (sub === "restore") return onlyOptions(["--staged", "-S", "-q", "--quiet"]) && option("--staged", "-S") ? allow("git.local") : history("restore");
  if (sub === "reset") {
    const [first, ...others] = words.operands;
    const unstages = onlyOptions(["-q", "--quiet"]) && (first === undefined || first.text === "HEAD" || exists(first)) && others.every(exists);
    return unstages ? allow("git.local") : history(`reset ${texts.join(" ")}`);
  }
  // A dry run only lists what would be removed.
  const dryRun = (words.letters.has("n") || long("dry-run")) && !long("no-dry-run");
  if (sub === "clean" && dryRun && !words.letters.has("i") && !long("interactive")) return allow("git.read");
  if (GIT_HISTORY.has(sub)) return history(sub);
  return notListed(sub);
}

/**
 * What git add would stage beyond the files it names: with -A, ".", a folder or a pattern it picks up untracked files,
 * and a secret among them would be committed. The command alone cannot say which files those are, so git is asked:
 * it lists the untracked files the same pathspecs match (and the ignored ones too, with --force).
 */
function stagesUnnamed(words: GitWords, long: (...names: string[]) => boolean, cwd: string, state: ShellState, context: PolicyContext): Verdict | null {
  // -u stages only files git already tracks.
  if (words.letters.has("u") || long("update")) return null;
  const all = words.letters.has("A") || long("all", "no-ignore-removal");
  const named = [...words.operands, ...words.paths];
  const specs = named.map((word) => word.text);
  if (specs.length === 0 && !all) return null;
  // Files named one by one are all it stages, and each was judged by name already.
  const oneFile = (word: Word) => {
    const file = shellPath(word);
    if (word.glob || file === null || /^:|[*?[]/.test(word.text)) return false;
    const full = path.resolve(cwd, file);
    return fs.existsSync(full) && fs.statSync(full).isFile();
  };
  if (!all && named.every(oneFile)) return null;
  // What git lists now is what it would stage only if nothing before it on the line changes the files or the ignore
  // rules: rm .gitignore && git add -A would stage what the list said was ignored.
  if (state.changed) {
    return ask("git.unlisted-files", "other_command", "git add would stage files it does not name, after an earlier command on the line changed files, so what it stages cannot be listed beforehand. Run git add as a command of its own, or name the files.");
  }
  const listed = specs.length === 0 ? [":/"] : specs;
  // The agent's git reads no global or system config (environment.ts), so neither does this list: an ignore file
  // only the operator's own config names would hide a secret here that the agent's git add stages.
  const agentLike = { GIT_CONFIG_GLOBAL: emptyGitConfig(), GIT_CONFIG_NOSYSTEM: "1" };
  // Names from the repository's top, so a secret known by its folder (.docker/config.json) is known from a subfolder.
  const list = (extra: string[]) => gitSync(cwd, ["ls-files", "-z", "--full-name", "--others", "--exclude-standard", ...extra, "--", ...listed], { env: agentLike }).split("\0").filter(Boolean);
  let files: string[];
  let top: string;
  try {
    files = [...list([]), ...(words.letters.has("f") || long("force") ? list(["--ignored"]) : [])];
    top = gitSync(cwd, ["rev-parse", "--show-toplevel"], { env: agentLike });
  } catch (error) {
    const why = error instanceof GitError ? error.stderr.trim().split(/\r?\n/).pop() : String(error);
    return ask("git.unlisted-files", "other_command", `git add would stage files it does not name, and git could not list them (${why || "no message"}). Add your files by name.`);
  }
  const secrets = files.filter((file) => secretKind(file) !== null);
  if (secrets.length > 0) {
    const shown = secrets.slice(0, 5).join(", ") + (secrets.length > 5 ? ` and ${secrets.length - 5} more` : "");
    return deny("file.secret", `Bash was refused: git add would stage ${shown}, which ${secrets.length === 1 ? "is a secret file" : "are secret files"}, and agents never commit those. Add your own files by name and leave ${secrets.length === 1 ? "it" : "them"} out.`);
  }
  // A link to a folder outside (a junction on Windows) would put files from there on the branch.
  const home = canonicalThrough(context.worktree);
  const seen = new Map<string, boolean>();
  const outside = files.find((file) => {
    const folder = path.dirname(path.resolve(top, file));
    if (!seen.has(folder)) seen.set(folder, !isInside(canonicalThrough(folder), home));
    return seen.get(folder);
  });
  if (outside) return ask("shell.outside", "outside", `git add would stage ${outside}, which is reached through a link to a folder outside your worktree. Add your files by name.`);
  return null;
}

/** An empty git config file. git for Windows cannot open the null device as one. */
let emptyConfig: string | null = null;
function emptyGitConfig(): string {
  if (emptyConfig === null || !fs.existsSync(emptyConfig)) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "conductor-git-"));
    emptyConfig = path.join(folder, "empty.gitconfig");
    fs.writeFileSync(emptyConfig, "");
  }
  return emptyConfig;
}

// ---------------------------------------------------------------------------------------------------------------

export type AskRequest = { call: ToolCall; verdict: Extract<Verdict, { decision: "ask" }> };

/**
 * The rules as the gate a runner takes. Without `ask` nobody can be asked, which is also how a queue run behaves
 * while the operator is away: what would wait for a decision is refused at once, and the agent is told.
 */
export function policyGate(context: PolicyContext, options: { ask?: (request: AskRequest) => Promise<GateDecision> } = {}): (call: ToolCall) => Promise<GateDecision> {
  return async (call) => {
    const verdict = decide(call, context);
    if (verdict.decision === "allow") return { allow: true, rule: verdict.rule };
    if (verdict.decision === "deny") return { allow: false, reason: verdict.reason, rule: verdict.rule };
    if (options.ask) return { ...(await options.ask({ call, verdict })), rule: verdict.rule };
    return {
      allow: false,
      rule: verdict.rule,
      reason: `${call.name} was refused: ${verdict.reason} That needs a decision, and nobody can be asked in this run. Find another way inside your worktree, or name it under gaps in your report.`,
    };
  };
}
