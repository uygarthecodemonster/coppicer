import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { decide, type PolicyContext, type Verdict } from "../src/policy.js";
import { scratchRepositories } from "./scratch.js";

/**
 * The strict check, which is the default: a shell command runs without asking only if every part of it has a shape
 * on the short list (src/policy-shapes.ts). Both ways of being wrong are pinned, as in policy.test.ts: ordinary work
 * that asks is an outage, and a form that runs without asking is what every review found ways through.
 */

const { commit, fresh } = scratchRepositories("strict");

let worktree: string;
let context: PolicyContext;

beforeAll(() => {
  worktree = fresh().repoPath;
  commit(worktree, ".gitignore", ".env\nnode_modules/\n", "ignore secrets and installs");
  commit(worktree, "src/refunds.ts", "export const refund = () => 1;\n", "refunds");
  commit(worktree, "src/refunds.test.ts", "test\n", "refunds test");
  commit(worktree, "docs/notes.md", "# notes\n", "notes");
  fs.writeFileSync(path.join(worktree, ".env"), "TOKEN=not-a-real-one\n");
  // No shell setting: strict is what a context gets unless it says otherwise.
  context = { worktree, allowedCommands: ["pnpm test", "pnpm build", "pnpm lint", "pnpm --filter @ledger/api test"] };
});

const bash = (command: string, cwd?: string) => decide({ id: "t", name: "Bash", input: { command }, ...(cwd ? { cwd } : {}) }, context);
const shown = (verdict: Verdict) => (verdict.decision === "ask" ? `ask ${verdict.rule}` : `${verdict.decision} ${verdict.rule}`);
const decisions = (rows: [string, string][]) =>
  rows.map(([call, expected]) => ({ call, expected, got: shown(bash(call)) })).filter((row) => !row.got.startsWith(row.expected));
const heredoc = (body: string) => `git commit -m "$(cat <<'EOF'\n${body}\nEOF\n)"`;

describe("the strict shell check", () => {
  it("lets the ordinary work of an agent run without asking", () => {
    expect(decisions([
      ["git status", "allow"],
      ["git status --short", "allow"],
      ["git diff", "allow"],
      ["git diff --stat HEAD~1", "allow"],
      ["git diff main...HEAD -- src/", "allow"],
      ["git diff --cached --name-only", "allow"],
      ["git log --oneline -5", "allow"],
      ["git log --format=%H -1", "allow"],
      ["git log -p src/refunds.ts", "allow"],
      ["git show HEAD", "allow"],
      ["git show HEAD:src/refunds.ts", "allow"],
      ["git show --stat HEAD~2", "allow"],
      ["git blame src/refunds.ts", "allow"],
      ["git add src/refunds.ts", "allow"],
      ["git add -A", "allow"],
      ["git add .", "allow"],
      ["git add src", "allow"],
      ['git commit -m "refunds: add the adapter"', "allow"],
      ['git commit -am "wip"', "allow"],
      [heredoc("refunds: move to the adapter\n\nThe old path stays until the callers move."), "allow"],
      ['git add -A && git commit -m "done" && git log --oneline -3', "allow"],
      ["git branch", "allow"],
      ["git branch --show-current", "allow"],
      ["git branch refunds-adapter", "allow"],
      ["git rev-parse HEAD", "allow"],
      ["git rev-parse --abbrev-ref HEAD", "allow"],
      ["git ls-files src", "allow"],
      ["git mv src/refunds.ts src/refund.ts", "allow"],
      ["git rm --cached src/refunds.test.ts", "allow"],
      ["git restore --staged src/refunds.ts", "allow"],
      ["git reset HEAD src/refunds.ts", "allow"],
      ["git stash list", "allow"],
      ["git tag", "allow"],
      ["git --no-pager log -3", "allow"],
      ["git config --get user.name", "allow"],
      ["pnpm test", "allow"],
      ["pnpm test -- src/refunds.test.ts", "allow"],
      ["pnpm test --run refunds", "allow"],
      ["pnpm test 2>&1 | tail -40", "allow"],
      ["CI=1 pnpm test", "allow"],
      ["pnpm --filter @ledger/api test -- --reporter=dot", "allow"],
      ["pnpm build && pnpm test", "allow"],
      ["ls", "allow"],
      ["ls -la src", "allow"],
      ["cat src/refunds.ts", "allow"],
      ["cat src/refunds.ts | head -20", "allow"],
      ["head -50 src/refunds.ts", "allow"],
      ["tail -n 20 src/refunds.ts", "allow"],
      ["wc -l src/refunds.ts src/refunds.test.ts", "allow"],
      ['grep -n "refund" src/refunds.ts', "allow"],
      ["git log --oneline | wc -l", "allow"],
      ["git diff | grep -c refund", "allow"],
      ["pwd", "allow"],
      ["echo hello", "allow"],
      ["echo done > /dev/null", "allow"],
      ["cd src && ls", "allow"],
      ["cd src && cd .. && git status", "allow"],
      ["mkdir -p src/adapters", "allow"],
      ["touch src/new.ts", "allow"],
      ["rm src/refunds.test.ts", "allow"],
      ["rm -rf node_modules", "allow"],
      ["mv src/a.ts src/b.ts", "allow"],
      ["cp src/refunds.ts src/refunds.copy.ts", "allow"],
      ["pnpm test > test-output.txt", "allow"],
    ])).toEqual([]);
  });

  it("asks for every form not on the list, and says what to use instead", () => {
    expect(decisions([
      ["grep -rn refund src", "ask shell.unrecognised"],
      ["rg refund", "ask shell.unrecognised"],
      ['find . -name "*.ts"', "ask shell.unrecognised"],
      ["cat *", "ask shell.unrecognised"],
      ["ls src/*.ts", "ask shell.unrecognised"],
      ["rm src/*.ts", "ask"],
      ["git grep refund", "ask shell.unrecognised"],
      ["git log -p", "ask shell.unrecognised"],
      ["git -C src status", "ask shell.unrecognised"],
      ["git.exe status", "ask shell.unrecognised"],
      ["git commit -F msg.txt", "ask shell.unrecognised"],
      ["git diff --no-index src/a.ts src/b.ts", "ask shell.unrecognised"],
      ["git add ':/src'", "ask shell.unrecognised"],
      ["git merge conductor/m-7f3a/api", "ask shell.unrecognised"],
      ["git cherry-pick abc123", "ask shell.unrecognised"],
      ["git revert HEAD", "ask shell.unrecognised"],
      ["git config get user.name", "ask shell.unrecognised"],
      ["FOO=bar pnpm test", "ask shell.unrecognised"],
      ["cd -", "ask"],
      ["cut -d: -f1 src/list.txt | sort | uniq -c | sort -rn | head", "allow"],
      ["sort -o out.txt src/list.txt", "ask"],
      ["uniq src/list.txt out.txt", "ask"],
      ["diff -r src docs", "ask shell.unrecognised"],
      ["tail -f log.txt", "ask shell.unrecognised"],
      ["ls ~", "ask"],
      ["rm -rf .", "deny"],
      ["cat /etc/hosts", "ask"],
    ])).toEqual([]);
    const search = bash("grep -rn refund src") as Extract<Verdict, { decision: "ask" }>;
    expect(search.reason).toBe("grep -r (an option not on its list) is not one of the command shapes that run without asking. To search file contents use the Grep tool, and to find files by name the Glob tool; both check every file they reach.");
    expect((bash("git log -p") as Extract<Verdict, { decision: "ask" }>).reason).toContain("git log -p -- src/file.ts");
  });

  it("keeps every refusal of the other rules, and does not refuse a mention just because the form asks", () => {
    expect(decisions([
      ["git push", "deny git.remote"],
      ["cat .env", "deny file.secret"],
      ["cat .github/workflows/ci.yml > /dev/null; rm -rf .github", "deny"],
      ["sudo ls", "deny privilege.raise"],
      ["bash -c 'git push'", "deny"],
      // A search for the words is not the command, and the other rules found nothing in it to refuse.
      ['grep -rn "git push" docs', "ask shell.unrecognised"],
    ])).toEqual([]);
  });

  it("reads patterns and option values the way the programs do, as the review found them", () => {
    fs.writeFileSync(path.join(worktree, "auth.json"), "{}\n");
    expect(decisions([
      // A pattern where a value or grep's search text goes is still a pattern the shell expands.
      ["grep --color x ?uth.json docs/notes.md", "ask shell.unrecognised"],
      ["grep --color '' *", "ask shell.unrecognised"],
      ["grep -A * -e ''", "ask shell.unrecognised"],
      ["git status --porcelain *", "ask shell.unrecognised"],
      // --color takes its value only after =, so the next word is what grep searches for.
      ["grep --color TODO src/refunds.ts", "allow"],
      ["grep --color=auto TODO src/refunds.ts", "allow"],
      // The file -p shows patches for must be one the command names, not the value of an option.
      ["git log -p --grep src/refunds.ts", "ask shell.unrecognised"],
      ["git log -p --author src/refunds.ts", "ask shell.unrecognised"],
      ["git log -p -- src/refunds.ts", "allow"],
      ["git diff --stat src", "allow"],
    ])).toEqual([]);
    fs.rmSync(path.join(worktree, "auth.json"));
  });

  it("lets the read-only git and the separators the review found asking run", () => {
    expect(decisions([
      ["echo \"---\"", "allow"],
      ["head -20 src/refunds.ts; echo ---; head -20 src/refunds.test.ts", "allow"],
      ["git log -S \"roundHalf\" --oneline", "allow"],
      ["git log -i --grep refund --oneline", "allow"],
      ["git diff -M50% --stat", "allow"],
      ["git diff --stat=200", "allow"],
      ["git diff --ignore-cr-at-eol", "allow"],
      ["git blame -w src/refunds.ts", "allow"],
      ["git commit -s -m \"fix: x\"", "allow"],
      ["git rev-list --count HEAD", "allow"],
      ["git merge-base main HEAD", "allow"],
      ["git ls-tree -r HEAD --name-only", "allow"],
      ["git shortlog -sn", "allow"],
    ])).toEqual([]);
  });

  it("can be turned off, for the rules' own reading", () => {
    const interpreted = { ...context, shell: "interpreted" as const };
    expect(shown(decide({ id: "t", name: "Bash", input: { command: "grep -rn refund src" } }, interpreted))).toBe("allow shell.read");
    expect(shown(bash("grep -rn refund src"))).toBe("ask shell.unrecognised");
  });
});
