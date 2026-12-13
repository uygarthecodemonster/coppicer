import { describe, expect, it } from "vitest";
import { parseShell } from "../src/shell.js";

/** The words of each command, as plain text. */
const words = (source: string) => parseShell(source).commands.map((command) => command.words.map((word) => word.text));
const unchecked = (source: string) => parseShell(source).unchecked;

describe("reading a shell command", () => {
  it("splits words, quotes and escapes the way the shell does", () => {
    expect(words(`git commit -m "refunds: add the adapter"`)).toEqual([["git", "commit", "-m", "refunds: add the adapter"]]);
    expect(words(`git commit -m 'it''s "quoted"'`)).toEqual([["git", "commit", "-m", `its "quoted"`]]);
    expect(words(`g\\it 'pu'sh "or""igin"`)).toEqual([["git", "push", "origin"]]);
    expect(words(`ls My\\ Folder`)).toEqual([["ls", "My Folder"]]);
    expect(words(`echo "a \\"b\\" \\\\ c"`)).toEqual([["echo", `a "b" \\ c`]]);
    expect(words(`echo ""`)).toEqual([["echo", ""]]);
  });

  it("splits commands at pipes, &&, || and ;", () => {
    expect(words("git add -A && git commit -m x; git status || echo no | wc -l")).toEqual([
      ["git", "add", "-A"], ["git", "commit", "-m", "x"], ["git", "status"], ["echo", "no"], ["wc", "-l"],
    ]);
    expect(words("pnpm test |& tail -5\npnpm build")).toEqual([["pnpm", "test"], ["tail", "-5"], ["pnpm", "build"]]);
    expect(unchecked("git add -A && git commit -m x; git status || echo no | wc -l")).toBeNull();
  });

  it("reads redirections apart from the words", () => {
    const [command] = parseShell("pnpm test > out.txt 2>&1 < in.txt >> log.txt 2>/dev/null").commands;
    expect(command.words.map((word) => word.text)).toEqual(["pnpm", "test"]);
    expect(command.redirects.map((redirect) => [redirect.op, redirect.target.text])).toEqual([[">", "out.txt"], ["<", "in.txt"], [">>", "log.txt"], [">", "/dev/null"]]);
    expect(parseShell("echo x &> all.txt").commands[0].redirects.map((redirect) => redirect.target.text)).toEqual(["all.txt"]);
    expect(unchecked("echo x >")).toBe("a redirection without a target");
  });

  it("reads a variable set before a command, also when its value is quoted", () => {
    const [command] = parseShell(`NODE_ENV=test GIT_SSH_COMMAND="ssh -i key" pnpm test`).commands;
    expect(command.assignments).toEqual([{ name: "NODE_ENV", value: "test" }, { name: "GIT_SSH_COMMAND", value: "ssh -i key" }]);
    expect(command.words.map((word) => word.text)).toEqual(["pnpm", "test"]);
    // Quoted as a whole it is a command name, as it is to the shell; after the command it is an argument.
    expect(parseShell(`"FOO=x" git status`).commands[0].assignments).toEqual([]);
    expect(parseShell(`git commit -m x FOO=bar`).commands[0].assignments).toEqual([]);
  });

  it("keeps a comment out and a # inside a word in", () => {
    expect(words("git status # then git push")).toEqual([["git", "status"]]);
    expect(words(`git commit -m "fix #12" issue#12`)).toEqual([["git", "commit", "-m", "fix #12", "issue#12"]]);
  });

  it("marks patterns, but not quoted ones", () => {
    const [command] = parseShell(`ls src/*.ts "*.md" file?.txt [ab].ts`).commands;
    expect(command.words.map((word) => word.glob)).toEqual([false, true, false, true, true]);
  });

  it.each([
    ["echo $(git push)", "command substitution ($( ))"],
    ["echo `git push`", "command substitution (backticks)"],
    [`echo "$(date)"`, "command substitution ($( ))"],
    [`echo "\`id\`"`, "command substitution (backticks)"],
    ["cat $HOME/.ssh/id_rsa", "a variable ($), which a single-quoted text would keep as written"],
    [`echo "cost is $5"`, "a variable ($), which a single-quoted text would keep as written"],
    ["echo ${HOME}", "a variable ($), which a single-quoted text would keep as written"],
    ["(cd /tmp && ls)", "a group or subshell ( )"],
    ["{ git push; }", "braces { }"],
    ["find . -exec rm {} +", "braces { }"],
    ["sleep 100 &", "a command left running in the background (&)"],
    ["cat <<EOF\nhello\nEOF", "a here-document (<<)"],
    ["diff <(ls a) <(ls b)", "process substitution"],
    ["! git diff --quiet", "a negated command (!)"],
    [`echo "never closed`, "a quote that is never closed"],
    ["echo 'never closed", "a quote that is never closed"],
    ["echo trailing \\", "a line that ends in a backslash"],
  ])("says what keeps %j from being checked", (source, why) => {
    expect(unchecked(source)).toBe(why);
  });

  it("takes a dollar sign that stands for nothing as a dollar sign", () => {
    expect(unchecked(`git commit -m "costs 5 $ each" -m "ends with $"`)).toBeNull();
    expect(unchecked("pnpm test; echo $?")).toBeNull();
    expect(unchecked(`git commit -m 'cost is $5, see $(HOME) and \`id\`'`)).toBeNull();
    expect(unchecked(`echo "escaped \\$HOME"`)).toBeNull();
  });

  describe("a message written the way Claude Code writes one", () => {
    const message = (body: string, opener = "<<'EOF'") => `git commit -m "$(cat ${opener}\n${body}\nEOF\n)"`;

    it("is read as plain text", () => {
      const source = message("refunds: move to the adapter\n\nKeeps $HOME, $(whoami) and `id` as written.");
      expect(unchecked(source)).toBeNull();
      expect(words(source)).toEqual([["git", "commit", "-m", "refunds: move to the adapter\n\nKeeps $HOME, $(whoami) and `id` as written."]]);
      expect(unchecked(message("x", `<<"EOF"`))).toBeNull();
      expect(unchecked(message("x", "<<\\EOF"))).toBeNull();
      expect(unchecked(`git commit -m "$(cat <<-'EOF'\n\tx\n\tEOF\n\t)"`)).toBeNull();
      expect(words(`git commit -m "$(cat <<'EOF'\r\nx\r\nEOF\r\n)" && git status`)).toEqual([["git", "commit", "-m", "x"], ["git", "status"]]);
    });

    it("is not, when the shell would change the lines or run something after them", () => {
      // Without quotes round the end word the shell expands the lines.
      expect(unchecked(message("$(git push)", "<<EOF"))).toBe("command substitution ($( ))");
      // The text ends at the first line that is the end word; what follows is a command.
      expect(unchecked(message("first\nEOF\ngit push"))).toBe("command substitution ($( ))");
      // An end word that is indented does not end the text.
      expect(unchecked(`git commit -m "$(cat <<'EOF'\n  x\n  EOF\n  )"`)).toBe("command substitution ($( ))");
      // Anything else on the opening line is another command.
      expect(unchecked(`git commit -m "$(cat <<'EOF' | sh\nx\nEOF\n)"`)).toBe("command substitution ($( ))");
      expect(unchecked(`git commit -m "$(tee <<'EOF'\nx\nEOF\n)"`)).toBe("command substitution ($( ))");
    });
  });
});
