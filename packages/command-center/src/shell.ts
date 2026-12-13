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
export type Redirect = { op: ">" | ">>" | "<"; target: Word };
export type SimpleCommand = { assignments: { name: string; value: string }[]; words: Word[]; redirects: Redirect[] };
export type ParsedCommand = {
  commands: SimpleCommand[];
  /** The first shell feature that keeps the command from being checked, in words, or null. */
  unchecked: string | null;
};

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/;
/** What may follow a dollar sign for the shell to put something else in its place. */
const EXPANDS = /[A-Za-z0-9_({@*#$!-]/;
const HEREDOC_MESSAGE = /"\$\(cat <<(-?)[ \t]*(?:'(\w+)'|"(\w+)"|\\(\w+))[ \t]*\r?\n/y;

/**
 * A message written as "$(cat <<'EOF' ... EOF)", which is how Claude Code writes a commit message of several
 * lines. With the end word quoted the shell changes nothing in the lines, so they are plain text. Returns the text
 * and where the construct ends, or null when it is anything else.
 */
function heredocMessage(source: string, at: number): { text: string; end: number } | null {
  HEREDOC_MESSAGE.lastIndex = at;
  const head = HEREDOC_MESSAGE.exec(source);
  if (!head) return null;
  const tabs = head[1] === "-";
  const word = head[2] ?? head[3] ?? head[4];
  const lines: string[] = [];
  let position = HEREDOC_MESSAGE.lastIndex;
  while (position <= source.length) {
    const lineEnd = source.indexOf("\n", position);
    if (lineEnd < 0) return null;
    const line = source.slice(position, lineEnd).replace(/\r$/, "");
    position = lineEnd + 1;
    // The shell ends the text at the first line that is exactly the end word.
    if ((tabs ? line.replace(/^\t+/, "") : line) === word) {
      const close = /[ \t\r\n]*\)"/y;
      close.lastIndex = position;
      return close.test(source) ? { text: lines.join("\n"), end: close.lastIndex - 1 } : null;
    }
    lines.push(line);
  }
  return null;
}

export function parseShell(source: string): ParsedCommand {
  const commands: SimpleCommand[] = [];
  let unchecked: string | null = null;
  let current: SimpleCommand = { assignments: [], words: [], redirects: [] };
  let word: Word | null = null;
  let pending: ">" | ">>" | "<" | null = null;
  const flag = (why: string) => {
    unchecked ??= why;
  };
  const open = (): Word => (word ??= { text: "", glob: false, quoted: false, plainUntil: null });
  const quote = (): Word => {
    const target = open();
    target.plainUntil ??= target.text.length;
    target.quoted = true;
    return target;
  };
  /** The word being read, through a function: it is set in the helpers above, where the compiler cannot follow it. */
  const unfinished = (): Word | null => word;
  const endWord = () => {
    if (!word) return;
    const finished = word;
    word = null;
    if (pending) {
      current.redirects.push({ op: pending, target: finished });
      pending = null;
      return;
    }
    // NAME=value sets a variable only when the name and the sign are written plainly: FOO="a b" does, "FOO=a" does not.
    const assignment = current.words.length === 0 ? ASSIGNMENT.exec(finished.text) : null;
    if (assignment && (finished.plainUntil === null || finished.plainUntil > assignment[1].length)) current.assignments.push({ name: assignment[1], value: assignment[2] });
    else current.words.push(finished);
  };
  const endCommand = () => {
    endWord();
    if (pending) flag("a redirection without a target");
    pending = null;
    if (current.assignments.length > 0 || current.words.length > 0 || current.redirects.length > 0) commands.push(current);
    current = { assignments: [], words: [], redirects: [] };
  };
  /** Reads a dollar sign: true when it stands for the last exit code, which is only a number. */
  const dollar = (next: string | undefined): boolean => {
    if (next === "?") return true;
    // Before a space, a quote or the end, a dollar sign is just a dollar sign.
    if (next !== undefined && EXPANDS.test(next)) flag(next === "(" ? "command substitution ($( ))" : "a variable ($), which a single-quoted text would keep as written");
    return false;
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (char === " " || char === "\t" || char === "\r") {
      endWord();
    } else if (char === "\n" || char === ";") {
      endCommand();
    } else if (char === "&") {
      if (next === "&") {
        endCommand();
        i += 1;
      } else if (next === ">") {
        endWord();
        pending = source[i + 2] === ">" ? ">>" : ">";
        i += pending === ">>" ? 2 : 1;
      } else {
        flag("a command left running in the background (&)");
        endCommand();
      }
    } else if (char === "|") {
      endCommand();
      if (next === "|" || next === "&") i += 1;
    } else if (char === ">" || char === "<") {
      // A number written against the operator is the stream it applies to, not an argument: 2>file.
      const before = unfinished();
      if (before && !before.quoted && /^\d+$/.test(before.text)) word = null;
      endWord();
      if (next === "(") {
        flag("process substitution");
      } else if (char === "<" && next === "<") {
        // The lines that follow are text for the command, not commands. Nothing after this point can be read.
        flag("a here-document (<<)");
        break;
      } else if (next === "&") {
        // 2>&1, >&2, <&0: one stream joined to another. A file name here is a redirection to that file.
        i += 1;
        const stream = /^(\d+|-)/.exec(source.slice(i + 1));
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
    } else if (char === '"' && heredocMessage(source, i)) {
      const message = heredocMessage(source, i)!;
      quote().text += message.text;
      i = message.end;
    } else if (char === '"') {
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
          if (dollar(source[i + 1])) {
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
      if (dollar(next)) {
        open().text += "$?";
        i += 1;
      } else {
        open().text += char;
      }
    } else if (char === "`") {
      flag("command substitution (backticks)");
      open().text += char;
    } else if (char === "(" || char === ")") {
      flag("a group or subshell ( )");
      endWord();
    } else if (char === "{" || char === "}") {
      flag("braces { }");
      open().text += char;
    } else if (char === "#" && !unfinished()) {
      const lineEnd = source.indexOf("\n", i);
      i = lineEnd < 0 ? source.length : lineEnd - 1;
    } else if (char === "!" && !unfinished() && (next === " " || next === undefined)) {
      flag("a negated command (!)");
    } else {
      const target = open();
      if (char === "*" || char === "?" || char === "[") target.glob = true;
      target.text += char;
    }
  }
  endCommand();
  return { commands, unchecked };
}
