/**
 * Reads a shell command far enough to judge it (docs/command-center/SAFETY.md limit 4, layer 4). It is not a
 * shell: it understands words, quotes, pipes, `&&`, `||`, `;` and plain redirections, and it says so when a command
 * uses anything else (substitution, variables, groups, here-documents), because then what will run cannot be known
 * from the text. A command it cannot read is never allowed on the strength of the part it could read.
 */

export type Word = {
  text: string;
  glob: boolean;
  quoted: boolean;
  /** How much of the text was written before the first quote or escape, or null when none of it is quoted. */
  plainUntil: number | null;
};
/** `<<<` gives the command one word on its input; it opens no file. */
export type Redirect = { op: ">" | ">>" | "<" | "<<<"; target: Word };
/** What joins a command to the one before it. After && or || a command may not run at all. */
export type Connector = "start" | ";" | "&&" | "||" | "|";
export type SimpleCommand = {
  assignments: { name: string; value: string }[];
  words: Word[];
  redirects: Redirect[];
  /** Joined to a neighbour by a pipe. The shell runs such a command in a shell of its own, so a `cd` in it changes nothing. */
  piped: boolean;
  after: Connector;
  /** Written inside a loop, so it may run many times or never. */
  inLoop: boolean;
  /** After a keyword, inside a group or after a command sent to the background: whether it runs depends on others. */
  conditional: boolean;
};
export type ParsedCommand = {
  commands: SimpleCommand[];
  /** The first shell feature that keeps the command from being checked, in words, or null. */
  unchecked: string | null;
};

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)(\+?=)([\s\S]*)$/;
/** Words that only shape when and how often the commands between them run. They are dropped so that those commands are judged. */
const CONTROL_WORDS = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "esac", "{", "}"]);
const LOOP_WORDS = new Set(["while", "until", "for", "select"]);
/** Words that start a construct the reader does not follow. They stay, so the command asks. */
const CONSTRUCT_WORDS = new Set(["for", "case", "select", "function", "coproc", "[[", "]]", "((", "))", "in"]);
/** What may follow a dollar sign for the shell to put something else in its place: a name, $( ), ${ }, $[ ], $@ and the like. */
const EXPANDS = /[A-Za-z0-9_({\[@*#$!-]/;
/** Outside double quotes a quote may follow too: $'...' reads escapes such as \x65, and $"..." is translated. */
const EXPANDS_UNQUOTED = /[A-Za-z0-9_({\[@*#$!'"-]/;
const HEREDOC_MESSAGE = /"\$\(cat <<(-?)[ \t]*(?:'(\w+)'|"(\w+)"|\\(\w+))[ \t]*\n/y;
const HEREDOC_CLOSE = /[ \t\n]*\)"/y;

/**
 * A message written as "$(cat <<'EOF' ... EOF)", which is how Claude Code writes a commit message of several
 * lines. With the end word quoted the shell changes nothing in the lines, so they are plain text. Returns the text
 * as the shell would pass it on, and where the construct ends, or null when it is anything else.
 */
function heredocMessage(source: string, at: number): { text: string; end: number } | null {
  HEREDOC_MESSAGE.lastIndex = at;
  const head = HEREDOC_MESSAGE.exec(source);
  if (!head) return null;
  // With <<- the shell drops the tabs at the start of every line, the end word's line included.
  const line = (text: string) => (head[1] === "-" ? text.replace(/^\t+/, "") : text);
  const word = head[2] ?? head[3] ?? head[4];
  const lines: string[] = [];
  let position = HEREDOC_MESSAGE.lastIndex;
  while (position <= source.length) {
    const lineEnd = source.indexOf("\n", position);
    if (lineEnd < 0) return null;
    const text = line(source.slice(position, lineEnd));
    position = lineEnd + 1;
    // Inside $( ) bash also ends the text at a line that only starts with the end word (EOF), EOF git push), and
    // runs the rest. Such a message is not read as text.
    if (text !== word && text.startsWith(word)) return null;
    // The shell ends the text at the first line that is exactly the end word.
    if (text === word) {
      HEREDOC_CLOSE.lastIndex = position;
      // A substitution loses the line ends at its end.
      return HEREDOC_CLOSE.test(source) ? { text: lines.join("\n").replace(/\n+$/, ""), end: HEREDOC_CLOSE.lastIndex - 1 } : null;
    }
    lines.push(text);
  }
  return null;
}

export function parseShell(source: string): ParsedCommand {
  const commands: SimpleCommand[] = [];
  let unchecked: string | null = null;
  let current: SimpleCommand = { assignments: [], words: [], redirects: [], piped: false, after: "start", inLoop: false, conditional: false };
  /**
   * After a keyword, a group or a command sent to the background, whether a command runs, and in which shell, depends
   * on others. Every command from there on is marked conditional.
   */
  let conditional = false;
  /** How many loops the current command is inside: while, until, for and select open one, done closes it. */
  let loops = 0;
  let word: Word | null = null;
  /** The word as written outside quotes, with one placeholder for each quoted part: braces count only here. */
  let shadow = "";
  let pending: Redirect["op"] | null = null;
  const flag = (why: string) => {
    unchecked ??= why;
  };
  const open = (): Word => {
    if (!word) shadow = "";
    return (word ??= { text: "", glob: false, quoted: false, plainUntil: null });
  };
  const plain = (char: string) => {
    open().text += char;
    shadow += char;
  };
  const quote = (): Word => {
    const target = open();
    target.plainUntil ??= target.text.length;
    target.quoted = true;
    shadow += "\0";
    return target;
  };
  /** The word being read, through a function: it is set in the helpers above, where the compiler cannot follow it. */
  const unfinished = (): Word | null => word;
  const endWord = () => {
    if (!word) return;
    const finished = word;
    word = null;
    if (shadow === "{" || shadow === "}") flag("a group in braces { }");
    else if (/\{[^{}]*(,|\.\.)[^{}]*\}/.test(shadow)) flag("a list in braces { , }, which the shell turns into several words");
    if (pending) {
      current.redirects.push({ op: pending, target: finished });
      pending = null;
      return;
    }
    const first = current.words.length === 0 && current.assignments.length === 0 && !finished.quoted;
    if (first && LOOP_WORDS.has(finished.text)) loops += 1;
    if (first && finished.text === "done") loops = Math.max(0, loops - 1);
    if (first && CONTROL_WORDS.has(finished.text)) {
      flag("a shell keyword (if, then, while, do and the like), so whether a command runs depends on the others");
      conditional = true;
      current.inLoop = loops > 0;
      return;
    }
    if (first && CONSTRUCT_WORDS.has(finished.text)) {
      flag("a shell construct (for, case, [[ ]] and the like)");
      conditional = true;
    }
    current.inLoop = loops > 0;
    // NAME=value and NAME+=value set a variable only when the name and the sign are written plainly: FOO="a b"
    // does, "FOO=a" does not.
    const assignment = current.words.length === 0 ? ASSIGNMENT.exec(finished.text) : null;
    if (assignment && (finished.plainUntil === null || finished.plainUntil >= assignment[1].length + assignment[2].length)) {
      current.assignments.push({ name: assignment[1], value: assignment[3] });
    } else {
      current.words.push(finished);
    }
  };
  const endCommand = (next: Connector) => {
    endWord();
    if (pending) flag("a redirection without a target");
    pending = null;
    if (current.assignments.length === 0 && current.words.length === 0 && current.redirects.length === 0) {
      // Nothing to end. A line break or a comment after |, && or || carries the list on to the next line.
      if (next !== ";") {
        current.after = next;
        current.piped = next === "|";
      }
      return;
    }
    if (next === "|") current.piped = true;
    current.conditional = conditional;
    commands.push(current);
    current = { assignments: [], words: [], redirects: [], piped: next === "|", after: next, inLoop: loops > 0, conditional };
  };
  /** Reads a dollar sign: true when it stands for the last exit code, which is only a number. */
  const dollar = (next: string | undefined, inQuotes: boolean): boolean => {
    if (next === "?") return true;
    // Before a space or at the end, a dollar sign is just a dollar sign.
    if (next !== undefined && (inQuotes ? EXPANDS : EXPANDS_UNQUOTED).test(next)) {
      flag(next === "(" ? "command substitution ($( ))" : "a dollar sign the shell replaces ($name, ${ }, $[ ], $'...'), which a single-quoted text would keep as written");
    }
    return false;
  };

  /** The character at `at`, after the backslash-newlines the shell removes before it reads anything else: $\<newline>HOME is $HOME. */
  const afterBreaks = (at: number): string | undefined => {
    let position = at;
    while (source[position] === "\\" && source[position + 1] === "\n") position += 2;
    return source[position];
  };

  // Linux and macOS read a carriage return as part of a word, Git Bash as a space. What runs depends on which.
  if (source.includes("\r")) flag("a carriage return");

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (char === " " || char === "\t" || char === "\r") {
      endWord();
    } else if (char === "\n" || char === ";") {
      endCommand(";");
    } else if (char === "&") {
      if (next === "&") {
        endCommand("&&");
        i += 1;
      } else if (next === ">") {
        endWord();
        pending = source[i + 2] === ">" ? ">>" : ">";
        i += pending === ">>" ? 2 : 1;
      } else {
        flag("a command left running in the background (&)");
        // It runs in a shell of its own, as in a pipe, and what follows does not wait for it.
        current.piped = true;
        conditional = true;
        endCommand(";");
      }
    } else if (char === "|") {
      if (next === "|") {
        endCommand("||");
        i += 1;
      } else {
        endCommand("|");
        if (next === "&") i += 1;
      }
    } else if (char === ">" || char === "<") {
      // A number written against the operator is the stream it applies to, not an argument: 2>file.
      const before = unfinished();
      if (before && !before.quoted && /^\d+$/.test(before.text)) word = null;
      endWord();
      if (next === "(") {
        flag("process substitution");
      } else if (char === "<" && next === "<" && source[i + 2] === "<") {
        // A here-string: the next word is the command's input. It opens no file.
        pending = "<<<";
        i += 2;
      } else if (char === "<" && next === "<") {
        // The lines that follow are text for the command, not commands. Nothing after this point can be read.
        flag("a here-document (<<); to write a file, use the Write tool");
        break;
      } else if (next === "&") {
        // 2>&1, >&2, <&0: one stream joined to another. Anything else after the sign is a file: >&2/x writes a file.
        i += 1;
        const stream = /^(\d+|-)(?=[\s;&|<>()]|$)/.exec(source.slice(i + 1));
        if (stream) i += stream[0].length;
        else pending = char;
      } else if (char === ">" && next === ">") {
        pending = ">>";
        i += 1;
      } else {
        pending = char;
        if (char === ">" && next === "|") i += 1;
      }
    } else if (char === "'") {
      const close = source.indexOf("'", i + 1);
      if (close < 0) {
        flag("a quote that is never closed");
        break;
      }
      quote().text += source.slice(i + 1, close);
      i = close;
    } else if (char === '"') {
      const message = heredocMessage(source, i);
      if (message) {
        quote().text += message.text;
        i = message.end;
        continue;
      }
      const target = quote();
      let closed = false;
      for (i += 1; i < source.length; i += 1) {
        const inner = source[i];
        if (inner === '"') {
          closed = true;
          break;
        }
        if (inner === "\\" && ['"', "\\", "$", "`", "\n"].includes(source[i + 1] ?? "")) {
          i += 1;
          if (source[i] !== "\n") target.text += source[i];
        } else if (inner === "`") {
          flag("command substitution (backticks)");
          target.text += inner;
        } else if (inner === "$") {
          const after = afterBreaks(i + 1);
          if (dollar(after === '"' ? undefined : after, true)) {
            target.text += "$?";
            i += 1;
          } else {
            target.text += inner;
          }
        } else {
          target.text += inner;
        }
      }
      if (!closed) {
        flag("a quote that is never closed");
        break;
      }
    } else if (char === "\\") {
      if (next === undefined) flag("a line that ends in a backslash");
      else if (next !== "\n") quote().text += next;
      i += 1;
    } else if (char === "$") {
      if (dollar(afterBreaks(i + 1), false)) {
        plain("$?");
        i += 1;
      } else {
        plain(char);
      }
    } else if (char === "`") {
      flag("command substitution (backticks)");
      plain(char);
    } else if (char === "(" || char === ")") {
      conditional = true;
      flag("a group or subshell ( )");
      endWord();
    } else if (char === "#" && !unfinished()) {
      const lineEnd = source.indexOf("\n", i);
      i = lineEnd < 0 ? source.length : lineEnd - 1;
    } else if (char === "!" && !unfinished() && current.words.length === 0 && current.assignments.length === 0 && (next === " " || next === "\t" || next === undefined)) {
      // Only where a command starts does ! turn its exit code around: find . ! -name x is an argument.
      flag("a negated command (!)");
    } else {
      if (char === "*" || char === "?" || char === "[") open().glob = true;
      plain(char);
    }
  }
  endCommand(";");
  return { commands, unchecked };
}
