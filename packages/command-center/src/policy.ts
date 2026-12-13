import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONDUCTOR_TOOL_PREFIX, type GateDecision, type ToolCall } from "./driver.js";
import { isInside, samePath } from "./paths.js";
import { inspectPath, protectedKind, secretKind, secretPattern } from "./policy-paths.js";
import { parseShell, type SimpleCommand, type Word } from "./shell.js";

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
};

type ShellState = { cwd: string };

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
    const secret = tool === "Grep" ? secretPattern(pattern) : null;
    if (secret) return deny("file.secret", `Grep was refused: the pattern ${JSON.stringify(pattern)} picks out ${secret}, and agents never read those.`);
  }
  return allow(`file.${use}`);
}

/** What is wrong with a path, or null. Outside is "ask" here; the caller says whether that may be asked at all. */
function pathProblem(what: string, file: string, cwd: string, context: PolicyContext, use: "read" | "write"): Verdict | null {
  const finding = inspectPath(file, cwd, context.worktree, use);
  if (finding.kind === "ok") return null;
  if (finding.kind === "malformed") return deny("file.malformed", `${what} was refused: the path ${JSON.stringify(file)} is not usable, because ${finding.why}.`);
  if (finding.kind === "outside") return ask("file.outside", "outside", `${finding.resolved} is outside your worktree (${context.worktree}).`);
  const shown = isInside(finding.resolved, context.worktree) ? path.relative(context.worktree, finding.resolved).split(path.sep).join("/") : finding.resolved;
  if (finding.kind === "secret") {
    return deny("file.secret", `${what} was refused: ${shown} is ${finding.what}, and agents never read or write those. If the work needs configuration, say so in your report; the operator provides a file with test-only values.`);
  }
  return deny("file.protected", `${what} was refused: ${shown} belongs to ${finding.what}, which agents do not change. If the goal needs this change, describe it under gaps in your report so the operator can make it.`);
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
 * let a command read a file.
 */
type CommandSpec = {
  /** Whether the files it names are read or changed. */
  use: "read" | "write";
  /** What the words that are not options are: files, a search text followed by files, or nothing the rules look at. */
  operands: "files" | "pattern" | "ignored";
  /** Short options whose value is text. */
  text?: string;
  /** Long options that need a value, and whose value is text. */
  longText?: string[];
  /** Options that say what to search for, so that no operand is the search text. */
  patternOptions?: { short: string; long: string[] };
  /** Options that make the command write a file or run a program. With one of them it asks. */
  unsafe?: string;
  longUnsafe?: string[];
};
const reads = (spec: Partial<CommandSpec> = {}): CommandSpec => ({ use: "read", operands: "files", ...spec });
const writes = (spec: Partial<CommandSpec> = {}): CommandSpec => ({ use: "write", operands: "files", ...spec });
const TEXT_ONLY = reads({ operands: "ignored" });
/**
 * Beside the project's commands and local git, these run without asking: an agent that must ask before every
 * `ls` is asked so often that the asking means nothing, and one that cannot delete its own scratch file cannot
 * finish.
 */
const COMMANDS = new Map<string, CommandSpec>([
  ["ls", reads({ text: "Iw", longText: ["ignore", "hide", "width", "tabsize", "sort", "time", "time-style", "format", "indicator-style", "quoting-style", "block-size"] })],
  ["cat", reads()],
  ["head", reads({ text: "nc", longText: ["lines", "bytes"] })],
  ["tail", reads({ text: "ncs", longText: ["lines", "bytes", "sleep-interval", "pid"] })],
  ["wc", reads({ longUnsafe: ["files0-from"] })],
  ["stat", reads({ text: "c", longText: ["format", "printf"] })],
  ["diff", reads({ text: "UCIFLxW", longText: ["ignore-matching-lines", "show-function-line", "label", "exclude", "width", "tabsize", "horizon-lines"] })],
  ["cut", reads({ text: "dfcb", longText: ["delimiter", "fields", "characters", "bytes", "output-delimiter"] })],
  ["uniq", reads({ text: "fsw", longText: ["skip-fields", "skip-chars", "check-chars"] })],
  ["sort", reads({ text: "tkS", longText: ["field-separator", "key", "buffer-size", "parallel", "batch-size"], unsafe: "oT", longUnsafe: ["output", "compress-program", "temporary-directory", "files0-from"] })],
  ["grep", reads({
    operands: "pattern", text: "eABCmdD", patternOptions: { short: "ef", long: ["regexp", "file"] },
    longText: ["regexp", "after-context", "before-context", "context", "max-count", "include", "exclude", "exclude-dir", "label", "binary-files", "devices", "directories"],
  })],
  ["rg", reads({
    operands: "pattern", text: "eABCmgtTjMdEr", patternOptions: { short: "ef", long: ["regexp", "file", "files", "type-list"] },
    longText: ["regexp", "after-context", "before-context", "context", "max-count", "glob", "iglob", "type", "type-not", "threads", "max-columns", "max-depth", "encoding", "replace", "sort", "sortr", "color", "colors"],
    longUnsafe: ["pre", "pre-glob", "hostname-bin"],
  })],
  ["echo", TEXT_ONLY], ["printf", TEXT_ONLY], ["pwd", TEXT_ONLY], ["which", TEXT_ONLY], ["tr", TEXT_ONLY], ["true", TEXT_ONLY], ["false", TEXT_ONLY], ["sleep", TEXT_ONLY],
  ["basename", TEXT_ONLY], ["dirname", TEXT_ONLY],
  ["rm", writes()],
  ["mkdir", writes({ text: "m", longText: ["mode"] })],
  ["touch", writes({ text: "dt", longText: ["date", "time"] })],
  ["mv", writes()],
  ["cp", writes()],
]);
const FIND_UNSAFE = /^-(exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls|follow)$/;
const FIND_FILE_TESTS = /^-(newer|anewer|cnewer|samefile|newer[aBcm][aBcmt]|files0-from)$/;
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
 * What is never allowed stays refused when it is wrapped in something the rules cannot read into: a substitution,
 * a script given to another shell as text. This looks for the words in a command that would otherwise ask, so it
 * can refuse one that only mentions them. That is the safe direction, and the reason says what was seen.
 */
const COMMAND_START = "(?:^|[;&|(`\"'])\\s*";
const NEVER_IN_TEXT: [RegExp, string, string][] = [
  [/(?:^|[\s;&|("'`])git(?:\.exe)?\s+(?:-\S+\s+)*(?:push|fetch|pull|clone|ls-remote)\b/i, "git.remote", "its text holds a git command that contacts a remote, and agents never do. Leave the branch where it is; getting it to a remote is the operator's step."],
  [new RegExp(`${COMMAND_START}(?:gh|glab|hub)\\s`, "i"), "hosting.cli", "its text holds a code host's command-line tool, and agents never use one."],
  [new RegExp(`${COMMAND_START}(?:sudo|doas|runas|pkexec|gsudo)\\s`, "i"), "privilege.raise", "its text holds a command that raises privileges, and agents never do."],
  [/(?:^|[\s;&|("'`])GIT_[A-Z_]+=/, "git.environment", "its text sets a variable that changes how git itself works, and agents never do that."],
];

function decideShell(command: string, cwd: string, context: PolicyContext): Verdict {
  if (command.trim() === "") return deny("shell.malformed", "Bash was refused: the command is empty.");
  const parsed = parseShell(command);
  const state: ShellState = { cwd };
  const verdicts = parsed.commands.map((simple) => decideSimple(simple, state, context));
  const refused = verdicts.find((verdict) => verdict.decision === "deny");
  if (refused) return refused;
  // The operator's own commands run as written, whatever the rules would say about their parts.
  const flat = (text: string) => text.trim().replace(/\s+/g, " ");
  if (context.allowedCommands.some((entry) => flat(entry) === flat(command))) return allow("shell.project");
  const asked = parsed.unchecked
    ? ask("shell.unreadable", "other_command", `The command uses ${parsed.unchecked}, so what it will run cannot be checked. Write it with plain words, quotes, pipes, && and simple redirections.`)
    : verdicts.find((verdict) => verdict.decision === "ask");
  if (asked) {
    for (const [pattern, rule, why] of NEVER_IN_TEXT) {
      if (pattern.test(command)) return deny(rule, `Bash was refused: ${why}`);
    }
    return asked;
  }
  if (verdicts.length === 0) return deny("shell.malformed", "Bash was refused: the command holds nothing to run.");
  return allow([...new Set(verdicts.flatMap((verdict) => verdict.rule.split("+")))].join("+"));
}

function decideSimple(simple: SimpleCommand, state: ShellState, context: PolicyContext): Verdict {
  const gitSetting = simple.assignments.find(({ name }) => GIT_ENVIRONMENT.test(name));
  if (gitSetting) return deny("git.environment", `Bash was refused: setting ${gitSetting.name} changes where git reads its settings or how it works, and agents never do that.`);
  let writesFile = false;
  for (const redirect of simple.redirects) {
    const refused = redirected(redirect.op, redirect.target, state, context);
    if (refused) return refused;
    if (redirect.op !== "<" && !DEVICES.has(redirect.target.text)) writesFile = true;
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

  const first = args.find((word) => !word.text.startsWith("-"))?.text.toLowerCase() ?? "";
  const spec = COMMANDS.get(name);
  let verdict: Verdict;
  if (name === "git") verdict = decideGit(args, state, context);
  else if (name === "cd") verdict = changeFolder(simple, args, state, context);
  else if (name === "find") verdict = decideFind(args, state, context);
  else if (spec) verdict = decideListed(name, spec, args, state, context);
  else if (NETWORK.has(name)) verdict = ask("network.command", "network", `${name} reaches the network.`);
  else if (Object.hasOwn(DEPENDENCIES, name) && (DEPENDENCIES[name] === EVERY || DEPENDENCIES[name].has(first))) verdict = ask("dependencies.command", "dependencies", `${[name, first].filter(Boolean).join(" ")} installs, changes or downloads dependencies.`);
  else verdict = unlisted(name);
  if (verdict.decision === "deny") return verdict;
  if (byPath && verdict.decision === "allow") verdict = unlisted(program);
  // A shell that an earlier command took outside the worktree runs nothing there without asking.
  if (name !== "cd" && verdict.decision === "allow" && !isInside(state.cwd, context.worktree)) {
    verdict = ask("shell.outside", "outside", `The shell is in ${state.cwd}, outside your worktree. Go back first: cd ${context.worktree}`);
  }

  // The project's own commands, with whatever arguments the agent adds, as long as those stay inside the worktree.
  const listed = projectCommand(simple, context);
  if (listed !== null) {
    const beyond = simple.words.slice(listed).find((word) => leavesWorktree(word, state.cwd, context.worktree));
    verdict = beyond ? ask("shell.outside", "outside", `${JSON.stringify(beyond.text)} points outside your worktree (${context.worktree}).`) : allow("shell.project");
  }
  if (verdict.decision === "allow" && environment) return environment;
  return verdict.decision === "allow" && writesFile ? allow(`${verdict.rule}+file.write`) : verdict;
}

function unlisted(name: string): Verdict {
  return ask("shell.unlisted", "other_command", `${name} is not on the list of commands that run without asking: the project's own check, test and build commands, local git, and a few commands that read, create, move or delete files. To read or change a file, use the Read, Grep, Write and Edit tools.`);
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
  // Git Bash on Windows writes drive C as /c.
  const drive = process.platform === "win32" ? /^\/([A-Za-z])(?:\/|$)/.exec(text) : null;
  return drive ? `${drive[1]}:\\${text.slice(3)}` : text;
}

/** What is wrong with a file a shell command names, or null. */
function shellFile(word: Word, cwd: string, context: PolicyContext, use: "read" | "write"): Verdict | null {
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
  if (word.glob) return null;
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

/** Whether a word names a path that is not inside the worktree. An option is read for its value: --out=../x, -o../x. */
function leavesWorktree(word: Word, cwd: string, worktree: string): boolean {
  const candidates = word.text.startsWith("-") && word.text !== "-" ? optionValues(word) : [word];
  return candidates.some((candidate) => {
    if (candidate.text === "" || DEVICES.has(candidate.text)) return false;
    const file = shellPath(candidate);
    return file === null || !isInside(path.resolve(cwd, file), worktree);
  });
}

/**
 * A pattern cannot be resolved here; the shell does that. The folder it starts from is checked like any path. It
 * may not climb out, it may not be aimed at secret files (*.pem), and a part of it that matches hidden names
 * (.*, .e*) could match .git, an env file or a settings folder: reading through one asks, writing through one is
 * refused.
 */
function patternProblem(word: Word, cwd: string, context: PolicyContext, use: "read" | "write"): Verdict | null {
  const shown = JSON.stringify(word.text);
  if (patternLeaves(word.text) || shellPath(word) === null || !isInside(path.resolve(cwd, shellPath(word)!), context.worktree)) {
    return ask("shell.outside", "outside", `${shown} points outside your worktree (${context.worktree}).`);
  }
  const segments = word.text.split(/[\\/]/);
  const first = segments.findIndex((segment) => /[*?[]/.test(segment));
  const base = segments.slice(0, Math.max(0, first)).join("/");
  if (base !== "") {
    const problem = shellFile({ ...word, text: base, glob: false }, cwd, context, use);
    if (problem && problem.rule !== "file.malformed") return problem;
  }
  const secret = secretPattern(word.text);
  if (secret) return deny("file.secret", `Bash was refused: the pattern ${shown} picks out ${secret}, and agents never read or write those.`);
  if (segments.slice(Math.max(0, first)).some((segment) => segment !== "." && segment !== ".." && segment.startsWith("."))) {
    return use === "write"
      ? deny("file.protected", `Bash was refused: the pattern ${shown} matches hidden names, such as .git or an env file, which agents do not change. Name the files instead.`)
      : ask("shell.pattern", "other_command", `The pattern ${shown} matches hidden files, such as .git or an env file. Name the files instead.`);
  }
  return null;
}

function redirected(op: ">" | ">>" | "<", target: Word, state: ShellState, context: PolicyContext): Verdict | null {
  if (target.glob) return ask("shell.pattern", "other_command", `The redirection to ${JSON.stringify(target.text)} names a pattern, not a file.`);
  const problem = shellFile(target, state.cwd, context, op === "<" ? "read" : "write");
  // Reading from outside asks, like any reach outside. Writing outside is never allowed.
  return problem && op !== "<" ? never("Bash", problem) : problem;
}

function changeFolder(simple: SimpleCommand, args: Word[], state: ShellState, context: PolicyContext): Verdict {
  const unknown = (why: string) => ask("shell.unlisted", "other_command", `${why}, so where the commands after it would run cannot be known.`);
  if (simple.piped) return unknown("cd in a pipe changes nothing for the commands after it");
  const operands = args.filter((word) => word.text === "-" || !word.text.startsWith("-"));
  const [target] = operands;
  const folder = operands.length === 1 && target.text !== "-" && !target.glob ? shellPath(target) : null;
  const resolved = folder === null ? null : path.resolve(state.cwd, folder);
  if (resolved === null || !isInside(resolved, context.worktree)) {
    return ask("shell.outside", "outside", `${["cd", target?.text].filter(Boolean).join(" ")} leaves your worktree (${context.worktree}).`);
  }
  // A cd that fails leaves the shell where it was, and the next command runs there.
  let exists = false;
  try {
    exists = fs.statSync(resolved).isDirectory();
  } catch {
    // Not there.
  }
  if (!exists) return unknown(`cd ${target.text} names a folder that does not exist yet. Create it in a command of its own first`);
  state.cwd = resolved;
  return allow("shell.cd");
}

/** Whether what is written after -- could be this long option. GNU tools and git accept any beginning that fits only one. */
function couldBe(written: string, names: string[] | undefined): boolean {
  return written !== "" && (names ?? []).some((name) => name.startsWith(written));
}

type NamedWords = { files: Word[]; text: Word[]; unsafe: string | null };

/** Sorts the words of a listed command into those that may name a file and those that are text. */
function namedWords(spec: CommandSpec, args: Word[]): NamedWords {
  const operands: Word[] = [];
  const files: Word[] = [];
  const text: Word[] = [];
  let unsafe: string | null = null;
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
      if (couldBe(name, spec.longUnsafe)) unsafe ??= written;
      if (couldBe(name, spec.patternOptions?.long)) patternGiven = true;
      const isText = couldBe(name, spec.longText);
      if (equals >= 0) (isText ? text : files).push(tail(word, equals + 1));
      else if (isText && i + 1 < args.length) text.push(args[(i += 1)]);
    } else {
      for (let at = 1; at < written.length; at += 1) {
        const letter = written[at];
        if (spec.unsafe?.includes(letter)) unsafe ??= `-${letter}`;
        if (spec.patternOptions?.short.includes(letter)) patternGiven = true;
        if (spec.text?.includes(letter)) {
          if (at + 1 < written.length) text.push(tail(word, at + 1));
          else if (i + 1 < args.length) text.push(args[(i += 1)]);
          break;
        }
        // The rest may be the value of an option this does not know: -t../x.
        if (at + 1 < written.length) files.push(tail(word, at + 1));
      }
    }
  }
  if (spec.operands === "pattern" && !patternGiven && operands.length > 0) text.push(operands.shift()!);
  if (spec.operands !== "ignored") files.push(...operands);
  return { files, text, unsafe };
}

function decideListed(name: string, spec: CommandSpec, args: Word[], state: ShellState, context: PolicyContext): Verdict {
  if (spec.operands === "ignored") return allow("shell.read");
  const named = namedWords(spec, args);
  if (named.unsafe) return ask("shell.unlisted", "other_command", `${name} ${named.unsafe} writes a file or runs another program, so it does not run without asking.`);
  if (name === "uniq" && named.files.filter((word) => args.includes(word)).length > 1) return ask("shell.unlisted", "other_command", "uniq with two files writes the second one.");
  for (const word of named.files) {
    const problem = word.glob ? patternProblem(word, state.cwd, context, spec.use) : shellFile(word, state.cwd, context, spec.use);
    // Writing outside the worktree is never allowed, so there is nothing to ask.
    if (problem) return spec.use === "write" ? never("Bash", problem) : problem;
    if (name === "rm" && !word.glob && samePath(path.resolve(state.cwd, shellPath(word) ?? word.text), context.worktree)) {
      return deny("file.protected", "Bash was refused: that would delete your worktree itself. Delete the files or folders in it that you mean.");
    }
  }
  for (const word of named.text) {
    const problem = existingProblem(word, state.cwd, context);
    if (problem) return problem;
  }
  return allow(spec.use === "write" ? "shell.files" : "shell.read");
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
    if (FIND_UNSAFE.test(written) || written === "-L") {
      return ask("shell.unlisted", "other_command", `find ${written} runs another program, changes files or follows links out of the folder, so it does not run without asking.`);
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
const GIT_SEARCH_TEXT = "SGnUL";
const GIT_TEXT_SHORT: Record<string, string> = {
  commit: "Cc", merge: "sX", "cherry-pick": "mX", revert: "mX", grep: "eABCm",
  log: GIT_SEARCH_TEXT, show: GIT_SEARCH_TEXT, diff: GIT_SEARCH_TEXT, whatchanged: GIT_SEARCH_TEXT, shortlog: GIT_SEARCH_TEXT, "rev-list": GIT_SEARCH_TEXT, blame: GIT_SEARCH_TEXT,
  "format-patch": GIT_SEARCH_TEXT, "diff-tree": GIT_SEARCH_TEXT, "range-diff": GIT_SEARCH_TEXT, reflog: GIT_SEARCH_TEXT, stash: GIT_SEARCH_TEXT,
};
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
  /** Where an option writes: --output, and -o of format-patch. */
  outputs: Word[];
};

function gitWords(sub: string, rest: Word[]): GitWords {
  const words: GitWords = { options: [], letters: new Set(), operands: [], paths: [], values: [], text: [], outputs: [] };
  const shortText = GIT_TEXT_SHORT[sub] ?? "";
  const message = GIT_MESSAGE.has(sub);
  let afterDashes = false;
  // The value of an option written as the next word. An option or -- is never a value.
  const nextValue = (at: number): Word | null => (at + 1 < rest.length && !rest[at + 1].text.startsWith("-") ? rest[at + 1] : null);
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
      const isText = couldBe(name, GIT_TEXT_LONG);
      const value = equals >= 0 ? tail(word, equals + 1) : isOutput || isMessage || isText ? nextValue(i) : null;
      if (value && equals < 0) i += 1;
      if (!value || isMessage) continue;
      (isOutput ? words.outputs : isText ? words.text : words.values).push(value);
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
          if (value && !isMessage) (isOutput ? words.outputs : words.text).push(value);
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
    return plain.length === 0 && texts.every((text) => text === "-v" || text === "--verbose") ? addresses("remote -v") : remote(`remote ${plain[0] ?? texts[0]}`);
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
    if (has("--list", "-l", "--get-regexp") || (plain.length === 1 && plain[0] === "list")) return addresses("config --list");
    const key = plain.length === 1 && !GIT_CONFIG_VERBS.has(plain[0]) ? plain[0] : plain.length === 2 && plain[0] === "get" ? plain[1] : null;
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
  // What a search looks for is text, not a file.
  if (sub === "grep" && !words.letters.has("f") && !option("-e") && words.operands.length > 0) words.text.push(words.operands.shift()!);
  // Everything else may name a file to read or a folder to work in: git diff --no-index, commit -F, log -- ../other.
  for (const word of [...words.operands, ...words.paths, ...words.values]) {
    if (word.text === "" || DEVICES.has(word.text)) continue;
    // A secret file named to git would be staged, committed or shown: add .env, show HEAD:.env, commit -F .env.
    const kind = secretKind(word.text) ?? secretKind(word.text.slice(word.text.lastIndexOf(":") + 1));
    if (kind) return deny("file.secret", `Bash was refused: git ${sub} names ${word.text}, which is ${kind}, and agents never read, stage or commit those.`);
    const file = shellPath(word);
    if (file === null || !isInside(path.resolve(cwd, file), context.worktree)) return outside(`${sub} ${word.text}`);
  }
  for (const word of words.text) {
    const problem = existingProblem(word, cwd, context);
    if (problem) return problem;
  }

  if (sub === "grep") return long("open-files-in-pager") || words.letters.has("O") ? notListed("grep -O, which opens files in another program,") : allow("git.read");
  if (GIT_READS.has(sub)) return allow("git.read");
  if (sub === "commit" || sub === "merge") {
    if (sub === "commit" && long("amend")) return history("commit --amend");
    if (long("no-verify") || (sub === "commit" && words.letters.has("n"))) return ask("git.hooks", "other_command", `git ${sub} --no-verify skips the project's own commit checks.`);
    return allow("git.local");
  }
  if (sub === "mv" || sub === "rm") {
    const guarded = [...words.operands, ...words.paths].map((word) => protectedKind(path.relative(context.worktree, path.resolve(cwd, shellPath(word) ?? word.text)))).find((kind) => kind !== null);
    return guarded ? deny("file.protected", `Bash was refused: git ${sub} would change ${guarded}, which agents do not change. If the goal needs this change, describe it under gaps in your report.`) : allow("git.local");
  }
  if (GIT_LOCAL_WRITES.has(sub)) return allow("git.local");
  if (sub === "branch") {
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
  if (GIT_HISTORY.has(sub)) return history(sub);
  return notListed(sub);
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
