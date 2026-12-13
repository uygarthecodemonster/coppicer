import type { SimpleCommand, Word } from "./shell.js";

/**
 * The strict check of shell commands (docs/command-center/SAFETY.md limit 4, "Should the shell check become
 * stricter?"). The rules in policy.ts interpret a command: they work out what git's options mean, where a cd leaves
 * the shell, what a wrapper runs. Every round of review found a new way for that reading to be wrong. This check does
 * not interpret. A command runs without asking only if each of its parts has one of a short list of exact shapes:
 * a known program, with options from its known list, and plain words where files go. Anything else asks.
 *
 * It only ever narrows: it runs after the other rules have allowed a command, and what they refuse stays refused.
 * It looks only at the form of the words; whether a named file may be touched is still the other rules' judgment.
 */

/** One program's shape: the options it may be given and what its other words may be. */
type Shape = {
  /** Short options that take no value, as letters. They may be written together: -la. */
  flags?: string;
  /** Short options that take a value, attached (-n5) or as the next word (-n 5). */
  values?: string;
  /** Long options that take no value. */
  long?: string[];
  /** Long options that take a value, after = or as the next word. */
  longValues?: string[];
  /**
   * Long options whose value is optional, so it is theirs only after =: grep --color x reads x as the pattern, and
   * git diff --stat src takes src as a path. Given alone they take nothing.
   */
  optional?: string[];
  /** Whether a number may stand for an option: head -20, git log -5. */
  numeric?: boolean;
  /** What the words that are not options may be. */
  operands: "paths" | "text" | "none" | "pattern-then-paths";
  /** How many such words there may be. */
  least?: number;
  most?: number;
};

const READERS: Record<string, Shape> = {
  cat: { flags: "nb", operands: "paths" },
  head: { flags: "q", values: "nc", numeric: true, operands: "paths" },
  tail: { flags: "q", values: "nc", numeric: true, operands: "paths" },
  wc: { flags: "lwcm", operands: "paths" },
  sort: { flags: "rnuhfVbM", values: "kt", operands: "paths" },
  // uniq writes its second operand, so it gets one at most.
  uniq: { flags: "cdui", operands: "paths", most: 1 },
  cut: { values: "dfc", operands: "paths" },
  tr: { flags: "ds", operands: "text", least: 1, most: 2 },
  // Not -r or -R: a search through folders reaches files the command does not name. The Grep tool does that instead.
  grep: { flags: "nivclLwxoEFHhsq", values: "ABCem", optional: ["--color", "--colour"], operands: "pattern-then-paths" },
  ls: { flags: "laAhtr1SFdR", operands: "paths" },
  diff: { flags: "uqw", values: "U", operands: "paths", least: 2, most: 2 },
  echo: { flags: "neE", operands: "text" },
  pwd: { operands: "none" },
  true: { operands: "none" },
  false: { operands: "none" },
  sleep: { operands: "text", least: 1, most: 1 },
  which: { operands: "text", least: 1 },
  basename: { operands: "text", least: 1, most: 2 },
  dirname: { operands: "text", least: 1 },
  date: { operands: "text", most: 1 },
};

const CHANGERS: Record<string, Shape> = {
  mkdir: { flags: "pv", operands: "paths", least: 1 },
  touch: { operands: "paths", least: 1 },
  rm: { flags: "rfRv", operands: "paths", least: 1 },
  mv: { flags: "fvn", operands: "paths", least: 2, most: 2 },
  cp: { flags: "rRfpv", operands: "paths", least: 2 },
};

/** git's commands, each with its own shape. The other rules still decide what they may name and do. */
const GIT: Record<string, Shape> = {
  status: { flags: "sbvz", values: "u", long: ["--short", "--branch", "--long", "--no-renames", "--ignored", "--show-stash", "--ahead-behind", "--no-ahead-behind"], optional: ["--porcelain", "--untracked-files"], operands: "paths" },
  diff: {
    flags: "wbRzM", values: "U",
    long: ["--shortstat", "--numstat", "--name-only", "--name-status", "--cached", "--staged", "--no-color", "--check", "--no-renames", "--minimal", "--patience", "--histogram", "--ignore-all-space", "--ignore-space-change", "--ignore-cr-at-eol", "--ignore-blank-lines", "--no-ext-diff", "--summary", "--raw", "--exit-code", "--quiet", "--compact-summary"],
    optional: ["--stat", "--dirstat", "--color", "--word-diff", "--diff-filter", "--unified", "--stat-width", "--find-renames"],
    operands: "paths",
  },
  log: {
    flags: "piEM", values: "nSG", numeric: true,
    long: ["--oneline", "--graph", "--all", "--reverse", "--no-merges", "--merges", "--first-parent", "--name-only", "--name-status", "--shortstat", "--abbrev-commit", "--no-color", "--patch", "--follow", "--no-decorate", "--pickaxe-regex", "--regexp-ignore-case", "--extended-regexp"],
    longValues: ["--max-count", "--since", "--until", "--after", "--before", "--author", "--committer", "--grep", "--skip"],
    optional: ["--format", "--pretty", "--date", "--stat", "--decorate"],
    operands: "paths",
  },
  show: { flags: "swM", long: ["--name-only", "--name-status", "--oneline", "--no-patch", "--shortstat", "--no-color"], optional: ["--format", "--pretty", "--stat"], operands: "paths" },
  blame: { flags: "w", values: "L", operands: "paths", least: 1, most: 2 },
  add: { flags: "uvnA", long: ["--update", "--verbose", "--dry-run", "--all"], operands: "paths" },
  commit: { flags: "aqvs", values: "m", long: ["--all", "--quiet", "--verbose", "--signoff"], longValues: ["--message"], operands: "none" },
  branch: { flags: "arvl", long: ["--show-current", "--list", "--all", "--remotes", "--merged", "--no-merged", "--verbose"], longValues: ["--contains"], operands: "text", most: 1 },
  "rev-parse": { flags: "q", long: ["--show-toplevel", "--abbrev-ref", "--verify", "--is-inside-work-tree", "--show-prefix", "--show-cdup", "--symbolic-full-name"], optional: ["--short"], operands: "text" },
  "rev-list": { long: ["--count"], operands: "text", least: 1 },
  "merge-base": { operands: "text", least: 2, most: 2 },
  describe: { long: ["--tags", "--always"], optional: ["--abbrev"], operands: "text", most: 1 },
  "ls-tree": { flags: "r", long: ["--name-only"], operands: "text", least: 1 },
  shortlog: { flags: "sne", operands: "text" },
  "ls-files": { flags: "comdz", long: ["--others", "--cached", "--modified", "--deleted", "--exclude-standard", "--full-name"], operands: "paths" },
  mv: { flags: "vn", operands: "paths", least: 2, most: 2 },
  rm: { flags: "rq", long: ["--cached", "--quiet"], operands: "paths", least: 1 },
  restore: { flags: "Sq", long: ["--staged", "--quiet"], operands: "paths", least: 1 },
  reset: { flags: "q", long: ["--quiet"], operands: "paths" },
  stash: { operands: "text", least: 1, most: 1 },
  config: { long: ["--get"], operands: "text", least: 1, most: 2 },
  worktree: { operands: "text", least: 1, most: 1 },
  tag: { flags: "l", long: ["--list"], operands: "text", most: 1 },
  remote: { operands: "none" },
  reflog: { operands: "none" },
};

/** git's options before the command that change nothing about what it does. */
const GIT_FRONT = new Set(["--no-pager", "--no-optional-locks"]);
/** Variables a project command may be given before it: they change output, not what runs. */
const SETTINGS = new Set(["CI", "NODE_ENV", "FORCE_COLOR", "NO_COLOR", "TZ", "DEBUG", "LOG_LEVEL", "VITEST_SEGFAULT_RETRY"]);
const DEVICES = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/stdin"]);

export type Recognition = { recognised: true } | { recognised: false; part: string; instead: string };

const yes: Recognition = { recognised: true };
const no = (part: string, instead: string): Recognition => ({ recognised: false, part, instead });

/** A word that names a file plainly: no pattern, not from the home folder or a drive, not an option. */
export function plainPath(word: Word): boolean {
  const text = word.text;
  return !word.glob && text !== "" && !text.startsWith("-") && !text.startsWith("~") && !text.startsWith("/") && !/^[A-Za-z]:/.test(text) && !text.includes("\\") && !text.includes("\0");
}

/**
 * Whether one command of a line has a recognised shape. `projectWords` is how many leading words are one of the
 * operator's commands, or null; `isPath` says whether a word names an existing file or folder in the worktree.
 */
export function recognise(simple: SimpleCommand, projectWords: number | null, isPath: (word: Word) => boolean): Recognition {
  const words = simple.words;
  const shown = words.map((word) => word.text).join(" ");
  if (simple.inLoop || simple.conditional) return no(shown || "a command", "Loops, conditions, groups and background commands are not followed. Write the commands one after another with && instead.");
  for (const redirect of simple.redirects) {
    const target = redirect.target;
    if (redirect.op === "<<<" || DEVICES.has(target.text)) continue;
    if (!plainPath(target)) return no(`${redirect.op}${target.text}`, "Redirect output only to a plain file name in your worktree, or to /dev/null.");
  }
  if (words.length === 0) return no(simple.assignments.map(({ name }) => name).join(" ") || "an empty command", "Set variables only in front of one of the project's commands.");

  if (projectWords !== null) {
    const setting = simple.assignments.find(({ name }) => !SETTINGS.has(name));
    if (setting) return no(`${setting.name}=`, `Only ${[...SETTINGS].join(", ")} may be set in front of a project command.`);
    const odd = words.slice(projectWords).find((word) => word.glob || word.text.startsWith("~") || /^\/(?!dev\/null$)/.test(word.text) || /^[A-Za-z]:/.test(word.text));
    return odd ? no(odd.text, "Give the project's command plain words: no patterns, and no paths from the home folder or a drive.") : yes;
  }
  if (simple.assignments.length > 0) return no(`${simple.assignments[0].name}=`, "Set variables only in front of one of the project's commands.");

  const program = words[0].text;
  const args = words.slice(1);
  if (program === "cd") {
    // One folder, written plainly. cd -P, cd - and cd with no folder move the shell in ways that are not followed.
    return args.length === 1 && plainPath(args[0]) ? yes : no(shown, "Use cd with one folder in your worktree, written plainly.");
  }
  if (program === "git") return recogniseGit(args, shown, isPath);
  const shape = READERS[program] ?? CHANGERS[program];
  if (!shape) return no(program, insteadOf(program));
  const { problem } = fits(shape, args, false);
  if (problem) return no(`${program} ${problem}`, insteadOf(program));
  // Removing the worktree's own top folder is never what an agent means.
  if (program === "rm" && args.some((word) => /^\.\/?$|^\.\.(\/|$)/.test(word.text))) return no(shown, "Name what to delete inside your worktree.");
  return yes;
}

function recogniseGit(args: Word[], shown: string, isPath: (word: Word) => boolean): Recognition {
  let index = 0;
  while (index < args.length && GIT_FRONT.has(args[index].text)) index += 1;
  const sub = args[index]?.text;
  if (sub === undefined) return no(shown, "Run git with one of its commands.");
  const shape = GIT[sub];
  if (!shape) return no(`git ${sub}`, insteadOf("git"));
  const rest = args.slice(index + 1);
  const { problem, operands } = fits(shape, rest, true);
  if (problem) return no(`git ${sub} ${problem}`, insteadOf("git"));
  // Patch output reads whole files out of history; it is shown for files the command names, not for everything.
  if (sub === "log" && rest.some((word) => word.text === "-p" || word.text === "--patch") && !operands.some(isPath)) return no(`git log -p`, "Show patches only for files you name: git log -p -- src/file.ts.");
  if (sub === "stash" && operands[0]?.text !== "list") return no(`git stash ${operands[0]?.text ?? ""}`.trim(), "Commit your work instead of stashing it.");
  if (sub === "worktree" && operands[0]?.text !== "list") return no(`git worktree ${operands[0]?.text ?? ""}`.trim(), "Conductor manages the worktrees.");
  if (sub === "config" && !(rest[0]?.text === "--get" || rest.length === 1)) return no(shown, "Read one setting by name: git config --get user.name.");
  return yes;
}

/**
 * What is wrong with `args` for `shape`, in a few words, or null when they fit; and the words it read as operands,
 * not counting the values of options.
 */
function fits(shape: Shape, args: Word[], git: boolean): { problem: string | null; operands: Word[] } {
  const operands: Word[] = [];
  const fail = (problem: string) => ({ problem, operands });
  // A pattern anywhere: as an operand, as an option's value, or where grep takes what to search for.
  const pattern = args.find((word) => word.glob);
  if (pattern) return fail(`${pattern.text} (a pattern)`);
  // echo -- done and echo --- print their words; only the options echo knows are options to it.
  const textOnly = !git && shape.operands === "text";
  let afterDashes = false;
  let patternGiven = false;
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at];
    const text = word.text;
    if (afterDashes || !text.startsWith("-") || text === "-" || (textOnly && !new RegExp(`^-[${shape.flags ?? ""}]+$`).test(text))) {
      operands.push(word);
      continue;
    }
    if (text === "--") {
      afterDashes = true;
      continue;
    }
    if (text.startsWith("--")) {
      const [name, value] = [text.split("=")[0], text.includes("=") ? text.slice(text.indexOf("=") + 1) : null];
      if (shape.long?.includes(name) && value === null) continue;
      if (shape.optional?.includes(name)) continue;
      if (shape.longValues?.includes(name)) {
        if (value === null) at += 1;
        continue;
      }
      return fail(`${text} (an option not on its list)`);
    }
    if (shape.numeric && /^-\d+$/.test(text)) continue;
    // git's rename detection with a threshold: -M, -M50%.
    if (git && /^-M\d*%?$/.test(text) && shape.flags?.includes("M")) continue;
    // Short options: letters together, a value letter taking the rest of the word or the next one.
    for (let letter = 1; letter < text.length; letter += 1) {
      const char = text[letter];
      if (shape.flags?.includes(char)) continue;
      if (shape.values?.includes(char)) {
        if (char === "e" && !git) patternGiven = true;
        if (letter === text.length - 1) at += 1;
        break;
      }
      return fail(`-${char} (an option not on its list)`);
    }
  }
  if (shape.operands === "none" && operands.length > 0) return fail(`${operands[0].text} (it takes no such word here)`);
  let files = operands;
  if (shape.operands === "pattern-then-paths" && !patternGiven) {
    if (operands.length === 0) return fail("with nothing to search for");
    files = operands.slice(1);
  }
  if (shape.operands !== "text" && shape.operands !== "none") {
    for (const word of files) {
      // git reads a name starting with a colon by its own rules (:/x is from the top, :(icase) changes matching).
      if (git && word.text.startsWith(":")) return fail(`${word.text} (git's own pathspec magic)`);
      // A revision and a file in it, as git show HEAD:src/a.ts takes them.
      if (git && /^[\w.@/^~-]+:[\w./-]+$/.test(word.text) && !word.glob) continue;
      if (!plainPath(word) && word.text !== "-") return fail(`${word.text} (not a plain file name)`);
    }
  }
  const count = operands.length;
  if (shape.least !== undefined && count < shape.least) return fail(`with ${count === 0 ? "nothing" : "too little"} to work on`);
  if (shape.most !== undefined && count > shape.most) return fail(`with more than ${shape.most} ${shape.most === 1 ? "word" : "words"} to work on`);
  return { problem: null, operands };
}

/** What to do instead, for a program or form that is not recognised. */
function insteadOf(program: string): string {
  if (["grep", "rg", "ag", "ack", "find", "fd", "locate", "tree"].includes(program)) return "To search file contents use the Grep tool, and to find files by name the Glob tool; both check every file they reach.";
  if (["cat", "head", "tail", "less", "more", "sed", "awk", "jq", "xxd", "od", "strings"].includes(program)) return "To read a file use the Read tool, or name the file plainly.";
  if (program === "git") return "Use git status, diff, log, show, add, commit, branch and the like with their usual options, or ask for this one.";
  return "Use the Read, Grep, Glob, Write and Edit tools, one of the project's commands, or plain git, or ask for this one.";
}
