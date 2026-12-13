import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decide, type Verdict } from "../src/policy.js";
import { scratchRepositories } from "./scratch.js";

/**
 * git add with -A, ".", a folder or a pattern stages files it does not name. The rules ask git which untracked files
 * those would be, and refuse when one is a secret: reading the real state, not interpreting the command.
 */

const { commit, fresh } = scratchRepositories("git-add");
const shown = (verdict: Verdict) => (verdict.decision === "ask" ? `ask ${verdict.rule}` : `${verdict.decision} ${verdict.rule}`);

describe("git add, by what git would really stage", () => {
  it("refuses when a pathspec would pick up an untracked secret, and says which", () => {
    const { repoPath } = fresh();
    const local = { worktree: repoPath, allowedCommands: [] };
    const add = (command: string) => decide({ id: "t", name: "Bash", input: { command } }, local);
    fs.mkdirSync(path.join(repoPath, "config"));
    fs.writeFileSync(path.join(repoPath, "config", "credentials.json"), "{}\n");
    fs.writeFileSync(path.join(repoPath, "config", "app.json"), "{}\n");
    fs.writeFileSync(path.join(repoPath, "notes.md"), "x\n");

    const all = add("git add -A");
    expect(all).toEqual({ decision: "deny", rule: "file.secret", reason: "Bash was refused: git add would stage config/credentials.json, which is a secret file, and agents never commit those. Add your own files by name and leave it out." });
    expect(shown(add("git add ."))).toBe("deny file.secret");
    expect(shown(add("git add config"))).toBe("deny file.secret");
    expect(shown(add("git add notes.md config/app.json"))).toBe("allow git.local");
    expect(shown(add("git add -u"))).toBe("allow git.local");
    expect(shown(add("git add -A && git commit -m wip"))).toBe("deny file.secret");

    // Once the project ignores it, git add does not stage it, unless forced.
    commit(repoPath, ".gitignore", "credentials.json\n", "ignore credentials");
    expect(shown(add("git add -A"))).toBe("allow git.local");
    expect(shown(add("git add -f config"))).toBe("deny file.secret");
  });

  it("asks when git cannot say what it would stage", () => {
    const folder = path.join(path.dirname(fresh().repoPath), "not-a-repository");
    fs.mkdirSync(folder, { recursive: true });
    const verdict = decide({ id: "t", name: "Bash", input: { command: "git add -A" } }, { worktree: folder, allowedCommands: [] });
    expect(shown(verdict)).toBe("ask git.unlisted-files");
  });
});
