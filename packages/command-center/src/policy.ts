import path from "node:path";
import { CONDUCTOR_TOOL_PREFIX, type GateDecision, type ToolCall } from "./driver.js";
import { isInside, samePath } from "./paths.js";
import { inspectPath, protectedKind, secretKind } from "./policy-paths.js";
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
  /** The agent's worktree. Relative paths in a call are taken from here. */
  worktree: string;
  /** The project's own check, test and build commands, as the operator registered them. */
  allowedCommands: string[];
};

type ShellState = { cwd: string };

const allow = (rule: string): Verdict => ({ decision: "allow", rule });
const ask = (rule: string, riskClass: RiskClass, reason: string): Verdict => ({ decision: "ask", rule, riskClass, reason });
const deny = (rule: string, reason: string): Verdict => ({ decision: "deny", rule, reason });
/** For what may not even be asked: a reach outside the worktree by a tool that has no business there. */
const never = (what: string, verdict: Verdict): Verdict => (verdict.decision === "ask" && verdict.riskClass === "outside" ? deny(verdict.rule, `${what} was refused: ${verdict.reason} Work only on files inside it.`) : verdict);

const READ_TOOLS = new Set(["Read", "Glob", "Grep"]);
const WRITE_TOOLS = new Set(["Write", "Edit", "NotebookEdit"]);
/** Tools that touch nothing outside the session: the agent's own task list and tool loading. */
const HARMLESS_TOOLS = new Set(["TodoWrite", "TaskCreate", "TaskGet", "TaskList", "TaskUpdate", "TaskStop", "ToolSearch"]);
const NETWORK_TOOLS = new Set(["WebFetch", "WebSearch"]);
const AGENT_TOOLS = new Set(["Agent", "Task", "Workflow", "SendMessage", "CronCreate", "RemoteTrigger"]);
const PATH_FIELDS = ["file_path", "notebook_path", "path"];

export function decide(call: ToolCall, context: PolicyContext): Verdict {
  const { name, input } = call;
  if (name.startsWith(CONDUCTOR_TOOL_PREFIX)) return allow("conductor.tool");
  if (name.startsWith("mcp__")) return deny("mcp.other", `${name} was refused: agents use no MCP tools except Conductor's own. Do the work with the built-in tools.`);
  if (READ_TOOLS.has(name) || WRITE_TOOLS.has(name)) return decideFile(name, input, context);
  if (name === "Bash") return typeof input.command === "string" ? decideShell(input.command, context) : deny("shell.malformed", "Bash was refused: the call has no command.");
  if (name === "PowerShell") return deny("shell.powershell", "PowerShell was refused: its commands cannot be checked here. Use the Bash tool.");
  if (NETWORK_TOOLS.has(name)) return ask("network.tool", "network", `${name} reaches the network.`);
  if (AGENT_TOOLS.has(name)) return deny("agent.other", `${name} was refused: an agent does not start or message other agents with it. Do the work yourself, and name anything left over under gaps in your report.`);
  if (HARMLESS_TOOLS.has(name)) return allow("tool.harmless");
  return deny("tool.unlisted", `${name} was refused: it is not on the list of tools agents may use. The tools are Read, Glob, Grep, Write, Edit, NotebookEdit and Bash.`);
}

function decideFile(tool: string, input: Record<string, unknown>, context: PolicyContext): Verdict {
  const use = WRITE_TOOLS.has(tool) ? "write" : "read";
  const given = PATH_FIELDS.filter((field) => input[field] !== undefined && input[field] !== null);
  for (const field of given) {
    if (typeof input[field] !== "string") return deny("file.malformed", `${tool} was refused: ${field} is not a file path.`);
  }
  // Glob and Grep search the worktree when no folder is named; the others need a file.
  if (given.length === 0 && tool !== "Glob" && tool !== "Grep") return deny("file.malformed", `${tool} was refused: the call names no file.`);
  for (const field of given) {
    // A file tool never reaches outside the worktree, for reading either: there is nothing to ask about.
    const problem = pathProblem(tool, input[field] as string, context.worktree, context, use);
    if (problem) return never(tool, problem);
  }
  // A file pattern is a path too: "../**" or "/etc/*" would look outside. Grep's own pattern is text to find.
  for (const field of tool === "Grep" ? ["glob"] : ["pattern", "glob"]) {
    const pattern = input[field];
    if (typeof pattern === "string" && leavesFolder(pattern)) {
      return deny("file.outside", `${tool} was refused: the pattern ${JSON.stringify(pattern)} reaches outside your worktree (${context.worktree}). Search only inside it.`);
    }
  }
  return allow(`file.${use}`);
}

/** What is wrong with a path, or null. Outside is "ask" here; the caller says whether that may be asked at all. */
function pathProblem(what: string, file: string, cwd: string, context: PolicyContext, use: "read" | "write"): Verdict | null {
  const finding = inspectPath(file, cwd, context.worktree, use);
  if (finding.kind === "ok") return null;
  if (finding.kind === "malformed") return deny("file.malformed", `${what} was refused: the path ${JSON.stringify(file)} is not usable, because ${finding.why}.`);
  if (finding.kind === "outside") return ask("file.outside", "outside", `${finding.resolved} is outside your worktree (${context.worktree}).`);
  const shown = path.relative(context.worktree, finding.resolved).split(path.sep).join("/");
  if (finding.kind === "secret") {
    return deny("file.secret", `${what} was refused: ${shown} is ${finding.what}, and agents never read or write those. If the work needs configuration, say so in your report; the operator provides a file with test-only values.`);
  }
  return deny("file.protected", `${what} was refused: ${shown} belongs to ${finding.what}, which agents do not change. If the goal needs this change, describe it under gaps in your report so the operator can make it.`);
}

/** Whether a word, read as a path, starts outside or climbs out of the folder it is used in. */
function leavesFolder(text: string): boolean {
  return text.startsWith("~") || path.isAbsolute(text) || /^[A-Za-z]:/.test(text) || text.startsWith("\\\\") || text.split(/[\\/]/).includes("..");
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
 * Commands that only read, with the options that would make one write or run something else. Their file arguments
 * are checked like a Read. They are on the list, beside the project's commands and local git, because an agent
 * that must ask before every `ls` is asked so often that the asking means nothing.
 */
const READ_ONLY = new Map<string, RegExp | null>([
  ["ls", null], ["cat", null], ["head", null], ["tail", null], ["wc", null], ["stat", null], ["diff", null], ["cut", null], ["tr", null],
  ["pwd", null], ["which", null], ["echo", null], ["grep", null], ["uniq", null],
  ["rg", /^--(pre|pre-glob|hostname-bin)(=|$)/],
  ["find", /^-(exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls)$/],
  ["sort", /^(--output|--compress-program|--temporary-directory|--files0-from)(=|$)|^-[a-zA-Z]*[oT]/],
]);
/** Commands that create, move or delete files: editing files in the worktree. Every file they name is checked like a Write. */
const FILE_COMMANDS = new Set(["rm", "mkdir", "mv", "cp", "touch"]);
/** Where a redirection may always go: nowhere, or the command's own streams. */
const DEVICES = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/stdin"]);
/** Environment variables that change what a command is, not just how it runs. */
const GIT_ENVIRONMENT = /^GIT_/i;
const RISKY_ENVIRONMENT = /^(PATH|HOME|LD_.*|DYLD_.*|NODE_OPTIONS|BASH_ENV|ENV|SHELLOPTS|PYTHONPATH|PYTHONSTARTUP|PERL5OPT|RUBYOPT|NPM_CONFIG_.*|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|SSH_.*|ANTHROPIC_.*|OPENAI_.*|CLAUDE_.*|CODEX_.*|AWS_.*|CONDUCTOR_.*)$/i;

/**
 * What is never allowed stays refused when it is wrapped in something the rules cannot read into: a substitution,
 * a script given to another shell as text. This looks for the words, so it can refuse a command that only
 * mentions them. That is the safe direction, and the reason says what was seen.
 */
const NEVER_IN_TEXT: [RegExp, string, string][] = [
  [/(?:^|[\s;&|("'`])git(?:\.exe)?\s+(?:-\S+\s+)*(?:push|fetch|pull|clone|ls-remote)\b/i, "git.remote", "its text holds a git command that contacts a remote, and agents never do. Leave the branch where it is; getting it to a remote is the operator's step."],
  [/(?:^|[\s;&|("'`])(?:gh|glab|hub)\s/i, "hosting.cli", "its text holds a code host's command-line tool, and agents never use one."],
  [/(?:^|[\s;&|("'`])(?:sudo|doas|runas|pkexec|gsudo)\s/i, "privilege.raise", "its text holds a command that raises privileges, and agents never do."],
  [/(?:^|[\s;&|("'`])GIT_[A-Z_]+=/, "git.environment", "its text sets a variable that changes how git itself works, and agents never do that."],
];

function decideShell(command: string, context: PolicyContext): Verdict {
  if (command.trim() === "") return deny("shell.malformed", "Bash was refused: the command is empty.");
  const parsed = parseShell(command);
  const state: ShellState = { cwd: context.worktree };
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
  return allow([...new Set(verdicts.map((verdict) => verdict.rule))].join("+"));
}

function decideSimple(simple: SimpleCommand, state: ShellState, context: PolicyContext): Verdict {
  const gitSetting = simple.assignments.find(({ name }) => GIT_ENVIRONMENT.test(name));
  if (gitSetting) return deny("git.environment", `Bash was refused: setting ${gitSetting.name} changes how git itself works, and agents never do that.`);
  for (const redirect of simple.redirects) {
    const refused = redirected(redirect.op, redirect.target, state, context);
    if (refused) return refused;
  }
  const risky = simple.assignments.find(({ name }) => RISKY_ENVIRONMENT.test(name));
  const environment = risky ? ask("shell.environment", "other_command", `Setting ${risky.name} changes which programs run or what they can reach.`) : null;
  if (simple.words.length === 0) return environment ?? allow("shell.assignment");

  const name = simple.words[0].text.split(/[\\/]/).at(-1)!.toLowerCase().replace(/\.(exe|cmd|bat|ps1|sh)$/, "");
  const args = simple.words.slice(1);

  if (HOSTING.has(name)) return deny("hosting.cli", `Bash was refused: ${name} talks to a code host, and agents never do. Leave the branch where it is; the operator handles remotes and pull requests.`);
  if (PRIVILEGE.has(name)) return deny("privilege.raise", `Bash was refused: ${name} raises privileges, and agents never do. If the work needs it, say so in your report.`);
  if (OTHER_AGENTS.has(name)) return deny("agent.other", `Bash was refused: ${name} starts another agent, and agents do not start agents that way.`);

  const first = args.find((word) => !word.text.startsWith("-"))?.text.toLowerCase() ?? "";
  let verdict: Verdict;
  if (name === "git") verdict = decideGit(args, state, context);
  else if (name === "cd") verdict = changeFolder(args, state, context);
  else if (READ_ONLY.has(name)) verdict = decideReadOnly(name, args, state, context);
  else if (FILE_COMMANDS.has(name)) verdict = decideFileCommand(name, args, state, context);
  else if (NETWORK.has(name)) verdict = ask("network.command", "network", `${name} reaches the network.`);
  else if (Object.hasOwn(DEPENDENCIES, name) && (DEPENDENCIES[name] === EVERY || DEPENDENCIES[name].has(first))) verdict = ask("dependencies.command", "dependencies", `${[name, first].filter(Boolean).join(" ")} installs, changes or downloads dependencies.`);
  else verdict = ask("shell.unlisted", "other_command", `${name} is not on the list of commands that run without asking: the project's own check, test and build commands, local git, and a few commands that read, create, move or delete files. To read or change a file, use the Read, Grep, Write and Edit tools.`);
  if (verdict.decision === "deny") return verdict;

  // The project's own commands, with whatever arguments the agent adds, as long as those stay inside the worktree.
  const listed = projectCommand(simple, context);
  if (listed !== null) {
    const beyond = simple.words.slice(listed).find((word) => leavesWorktree(word.text, state.cwd, context.worktree));
    verdict = beyond ? ask("shell.outside", "outside", `${JSON.stringify(beyond.text)} points outside your worktree (${context.worktree}).`) : allow("shell.project");
  }
  return verdict.decision === "allow" && environment ? environment : verdict;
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

/**
 * A word of a shell command as the path the shell would open, or null when its form alone puts it outside: the
 * home folder (~), or a Windows drive without a folder (C:name).
 */
function shellPath(text: string): string | null {
  if (text.startsWith("~") || /^[A-Za-z]:(?![\\/])/.test(text)) return null;
  // Git Bash on Windows writes drive C as /c.
  const drive = process.platform === "win32" ? /^\/([A-Za-z])(?:\/|$)/.exec(text) : null;
  return drive ? `${drive[1]}:\\${text.slice(3)}` : text;
}

/** What is wrong with a file a shell command names, or null. */
function shellFile(text: string, cwd: string, context: PolicyContext, use: "read" | "write"): Verdict | null {
  if (DEVICES.has(text)) return null;
  const file = shellPath(text);
  if (file !== null) return pathProblem("Bash", file, cwd, context, use);
  // Outside by its form. A secret stays a secret wherever it is: that is refused, not asked.
  const secret = secretKind(text);
  if (secret) return deny("file.secret", `Bash was refused: ${text} is ${secret}, and agents never read or write those.`);
  return ask("file.outside", "outside", `${JSON.stringify(text)} is outside your worktree (${context.worktree}).`);
}

/** Whether a word names a path that is not inside the worktree. An option is read for its value: --out=../x. */
function leavesWorktree(text: string, cwd: string, worktree: string): boolean {
  const value = text.startsWith("-") ? (text.includes("=") ? text.slice(text.indexOf("=") + 1) : "") : text;
  if (value === "" || DEVICES.has(value) || !leavesFolder(value)) return false;
  const file = shellPath(value);
  return file === null || !isInside(path.resolve(cwd, file), worktree);
}

/** The words of a command that may name files: what is not an option, and the value of an option written with =. */
function fileWords(args: Word[]): Word[] {
  const values = args.filter((word) => word.text.startsWith("-") && word.text.includes("=")).map((word) => ({ ...word, text: word.text.slice(word.text.indexOf("=") + 1) }));
  return [...args.filter((word) => !word.text.startsWith("-")), ...values];
}

/**
 * A pattern cannot be resolved here; the shell does that. It may not climb out of its folder, and it may not be
 * one that matches hidden names, which is where .git, .env and the settings folders are.
 */
function patternProblem(word: Word, context: PolicyContext): Verdict | null {
  if (leavesFolder(word.text)) return ask("shell.outside", "outside", `${JSON.stringify(word.text)} points outside your worktree (${context.worktree}).`);
  if (word.text.split(/[\\/]/).some((segment) => segment !== "." && segment.startsWith("."))) {
    return ask("shell.pattern", "other_command", `The pattern ${JSON.stringify(word.text)} matches hidden files, such as .git or an env file. Name the files instead.`);
  }
  return null;
}

function redirected(op: ">" | ">>" | "<", target: Word, state: ShellState, context: PolicyContext): Verdict | null {
  if (target.glob) return ask("shell.pattern", "other_command", `The redirection to ${JSON.stringify(target.text)} names a pattern, not a file.`);
  const problem = shellFile(target.text, state.cwd, context, op === "<" ? "read" : "write");
  // Reading from outside asks, like any reach outside. Writing outside is never allowed.
  return problem && op !== "<" ? never("Bash", problem) : problem;
}

function changeFolder(args: Word[], state: ShellState, context: PolicyContext): Verdict {
  const target = args.find((word) => word.text === "-" || !word.text.startsWith("-"));
  const folder = target && target.text !== "-" && !target.glob ? shellPath(target.text) : null;
  if (folder === null || !isInside(path.resolve(state.cwd, folder), context.worktree)) {
    return ask("shell.outside", "outside", `${["cd", target?.text].filter(Boolean).join(" ")} leaves your worktree (${context.worktree}).`);
  }
  state.cwd = path.resolve(state.cwd, folder);
  return allow("shell.cd");
}

function decideReadOnly(name: string, args: Word[], state: ShellState, context: PolicyContext): Verdict {
  const forbidden = READ_ONLY.get(name);
  const bad = forbidden ? args.find((word) => forbidden.test(word.text)) : undefined;
  if (bad) return ask("shell.unlisted", "other_command", `${name} ${bad.text} runs another program or writes a file, so it is not a command that only reads.`);
  if (name === "echo" || name === "pwd" || name === "which" || name === "tr") return allow("shell.read");
  const files = fileWords(args);
  if (name === "uniq" && files.length > 1) return ask("shell.unlisted", "other_command", "uniq with two files writes the second one.");
  // The first word of a search is what to look for, not where.
  if ((name === "grep" || name === "rg") && files.length > 0 && args.includes(files[0])) files.shift();
  for (const word of files) {
    const problem = word.glob ? patternProblem(word, context) : shellFile(word.text, state.cwd, context, "read");
    if (problem) return problem;
  }
  return allow("shell.read");
}

function decideFileCommand(name: string, args: Word[], state: ShellState, context: PolicyContext): Verdict {
  for (const word of fileWords(args)) {
    const problem = word.glob ? patternProblem(word, context) : shellFile(word.text, state.cwd, context, "write");
    // Writing outside the worktree is never allowed, so there is nothing to ask.
    if (problem) return never("Bash", problem);
    if (name === "rm" && !word.glob && samePath(path.resolve(state.cwd, shellPath(word.text) ?? word.text), context.worktree)) {
      return deny("file.protected", "Bash was refused: that would delete your worktree itself. Delete the files or folders in it that you mean.");
    }
  }
  return allow("shell.files");
}

// ---------------------------------------------------------------------------------------------------------------
// git

const GIT_REMOTE = new Set([
  "push", "fetch", "pull", "clone", "ls-remote", "send-email", "request-pull", "svn", "p4", "cvsimport", "cvsexportcommit", "archimport", "daemon", "instaweb", "imap-send",
  "http-fetch", "http-push", "fetch-pack", "send-pack", "upload-pack", "receive-pack", "upload-archive",
]);
const GIT_READS = new Set([
  "status", "diff", "log", "show", "blame", "annotate", "rev-parse", "rev-list", "ls-files", "ls-tree", "cat-file", "describe", "shortlog", "merge-base", "diff-tree", "diff-index",
  "diff-files", "name-rev", "show-ref", "show-branch", "for-each-ref", "count-objects", "fsck", "version", "help", "whatchanged", "range-diff", "cherry", "check-ignore", "check-attr",
  "var", "merge-tree", "stripspace",
]);
const GIT_LOCAL_WRITES = new Set(["add", "merge", "cherry-pick", "revert", "format-patch"]);
const GIT_SETTINGS = new Set(["init", "maintenance", "hook", "update-index", "sparse-checkout"]);
const GIT_HISTORY = new Set(["rebase", "clean", "checkout", "switch", "filter-branch", "filter-repo", "update-ref", "replace", "gc", "prune", "bisect", "notes"]);
const GIT_PASSING_OPTIONS = new Set(["--no-pager", "--paginate", "-p", "-P", "--no-optional-locks", "--literal-pathspecs", "--no-replace-objects"]);
const GIT_CONFIG_READS = ["--get", "--get-all", "--get-regexp", "--list", "-l", "--show-origin", "--show-scope", "--local", "--name-only", "-z", "--null", "--includes", "--type", "--default"];
const GIT_CONFIG_VERBS = new Set(["set", "unset", "edit", "rename-section", "remove-section", "list", "get"]);
/** Settings whose value can hold a credential: a remote's address may carry a token. */
const GIT_CONFIG_PRIVATE = /url|credential|token|password|passwd|extraheader|proxy|sshcommand|askpass/i;
/** Options of `git commit` whose next word is text, not a file. */
const COMMIT_TEXT = new Set(["-m", "--message", "-C", "--reuse-message", "-c", "--reedit-message", "--author", "--date", "--fixup", "--squash", "--cleanup", "--trailer"]);

function decideGit(args: Word[], state: ShellState, context: PolicyContext): Verdict {
  const remote = (what: string) => deny("git.remote", `Bash was refused: git ${what} contacts a remote or handles its credentials, and agents never do. Leave the branch where it is; getting it to a remote is the operator's step.`);
  const settings = (what: string) => deny("git.settings", `Bash was refused: git ${what} changes git's configuration, hooks or worktrees, and agents never do. Conductor manages those.`);
  const history = (what: string) => ask("git.history", "history", `git ${what} rewrites history, discards work or leaves your branch.`);
  const outside = (what: string) => ask("shell.outside", "outside", `git ${what} points git at another folder or repository.`);
  const unlisted = (what: string) => ask("shell.unlisted", "other_command", `git ${what} is not on the list of commands that run without asking.`);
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
      const folder = shellPath(args[index + 1]?.text ?? "~");
      if (folder === null || folder === "" || !isInside(path.resolve(cwd, folder), context.worktree)) return outside(`-C ${args[index + 1]?.text ?? ""}`.trim());
      cwd = path.resolve(cwd, folder);
      index += 1;
    } else if (/^--(git-dir|work-tree|namespace|super-prefix)(=|$)/.test(option)) {
      return outside(option);
    } else if (["--version", "--help", "-h", "-v"].includes(option)) {
      return allow("git.read");
    } else if (!GIT_PASSING_OPTIONS.has(option)) {
      return unlisted(option);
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
  if (sub === "submodule") return plain.length === 0 || plain[0] === "status" ? allow("git.read") : remote(`submodule ${plain[0]}`);
  if (sub === "lfs") {
    if (["fetch", "pull", "push", "clone"].includes(plain[0] ?? "")) return remote(`lfs ${plain[0]}`);
    return ["install", "uninstall", "update"].includes(plain[0] ?? "") ? settings(`lfs ${plain[0]}`) : unlisted(`lfs ${plain[0] ?? ""}`.trim());
  }
  if (sub === "archive" && has("--remote", "--exec")) return remote("archive --remote");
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

  // Anything left may name a file to write or a folder to read: git diff --output=../x, git log -- ../other.
  // A commit message and the text a grep looks for are not paths.
  const notPaths = new Set<number>();
  if (sub === "commit") rest.forEach((word, at) => { if (COMMIT_TEXT.has(word.text) || /^-[a-zA-Z]*m$/.test(word.text)) notPaths.add(at + 1); });
  if (sub === "grep") notPaths.add(rest.findIndex((word) => !word.text.startsWith("-")));
  const named = rest.filter((_, at) => !notPaths.has(at));
  const beyond = named.find((word) => leavesWorktree(word.text, cwd, context.worktree));
  if (beyond) return outside(`${sub} ${beyond.text}`);
  // A secret file named to git would be staged, committed or shown: HEAD:.env, add .env, commit -F .env.
  for (const word of fileWords(named)) {
    const kind = secretKind(word.text.slice(word.text.lastIndexOf(":") + 1));
    if (kind) return deny("file.secret", `Bash was refused: git ${sub} names ${word.text}, which is ${kind}, and agents never read, stage or commit those.`);
  }

  if (sub === "grep") return texts.some((text) => /^-[a-zA-Z]*O/.test(text) || text.startsWith("--open-files-in-pager")) ? unlisted("grep -O, which opens files in another program,") : allow("git.read");
  if (GIT_READS.has(sub)) return allow("git.read");
  if (sub === "commit") {
    const flags = named.map((word) => word.text);
    if (flags.includes("--amend")) return history("commit --amend");
    if (flags.some((flag) => flag === "--no-verify" || /^-[a-zA-Z]*n[a-zA-Z]*$/.test(flag))) return ask("git.hooks", "other_command", "git commit --no-verify skips the project's own commit checks.");
    return allow("git.local");
  }
  if (sub === "mv" || sub === "rm") {
    const guarded = plain.map((file) => protectedKind(path.relative(context.worktree, path.resolve(cwd, file)))).find((kind) => kind !== null);
    return guarded ? deny("file.protected", `Bash was refused: git ${sub} would change ${guarded}, which agents do not change. If the goal needs this change, describe it under gaps in your report.`) : allow("git.local");
  }
  if (GIT_LOCAL_WRITES.has(sub)) return allow("git.local");
  if (sub === "branch") {
    const changes = plain.length > 0 || texts.some((text) => /^(-[a-zA-Z]*[dDmMcCfu]|--delete|--move|--copy|--force|--edit-description|--set-upstream-to|--unset-upstream)/.test(text));
    return changes ? history(`branch ${texts.join(" ")}`) : allow("git.read");
  }
  if (sub === "tag") return plain.length === 0 || has("-l", "--list") ? allow("git.read") : history(`tag ${texts.join(" ")}`);
  if (sub === "reflog") return plain.length === 0 || plain[0] === "show" ? allow("git.read") : history(`reflog ${plain[0]}`);
  if (sub === "stash") {
    return plain[0] === "list" || plain[0] === "show" ? allow("git.read") : ask("git.history", "history", "git stash is shared with the operator's own checkout, and stashed work is not on your branch. Commit your work instead.");
  }
  if (sub === "restore") return has("--staged", "-S") && !has("--worktree", "-W") ? allow("git.local") : history("restore");
  if (sub === "reset") {
    const moves = has("--hard", "--merge", "--keep", "--soft", "--mixed") || (plain.length > 0 && plain[0] !== "HEAD" && !texts.includes("--"));
    return moves ? history(`reset ${texts.join(" ")}`) : allow("git.local");
  }
  if (GIT_HISTORY.has(sub)) return history(sub);
  return unlisted(sub);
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
