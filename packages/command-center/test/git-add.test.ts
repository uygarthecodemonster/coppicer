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

  it("reads what the agent's git would stage, as the review found it: no operator ignore file, names from the top, the line before it, links", () => {
    const { repoPath } = fresh();
    const local = { worktree: repoPath, allowedCommands: [] };
    const add = (command: string, cwd?: string) => shown(decide({ id: "t", name: "Bash", input: { command }, ...(cwd ? { cwd } : {}) }, local));
    commit(repoPath, ".gitignore", ".env\n", "ignore env");

    // An ignore file named only in the operator's own git config does not hide a secret from the agent's git add.
    const excludes = path.join(path.dirname(repoPath), "global-excludes");
    fs.writeFileSync(excludes, "*.pem\n");
    const globalConfig = process.env.GIT_CONFIG_GLOBAL!;
    const before = fs.readFileSync(globalConfig, "utf8");
    fs.writeFileSync(globalConfig, `[core]\n\texcludesFile = ${excludes.replace(/\\/g, "/")}\n`);
    fs.writeFileSync(path.join(repoPath, "deploy.pem"), "key\n");
    try {
      expect(add("git add -A")).toBe("deny file.secret");
    } finally {
      fs.writeFileSync(globalConfig, before);
      fs.rmSync(path.join(repoPath, "deploy.pem"));
    }

    // From a subfolder, a secret known by its folder is still known; an ordinary file with a secret-like name elsewhere is not one.
    fs.mkdirSync(path.join(repoPath, ".docker"));
    fs.writeFileSync(path.join(repoPath, ".docker", "config.json"), "{}\n");
    expect(add("git add .", path.join(repoPath, ".docker"))).toBe("deny file.secret");
    expect(add("cd .docker && git add .")).toBe("deny file.secret");
    fs.rmSync(path.join(repoPath, ".docker"), { recursive: true });
    fs.mkdirSync(path.join(repoPath, "src", "locales"), { recursive: true });
    fs.writeFileSync(path.join(repoPath, "src", "locales", "auth.json"), "{}\n");
    expect(add("git add .", path.join(repoPath, "src", "locales"))).toBe("allow git.local");

    // A command before it on the line may change what is ignored, so the list made now would be wrong.
    expect(add("rm .gitignore && git add -A")).toBe("ask git.unlisted-files");
    expect(add("echo '!.env' >> .gitignore && git add -A")).toBe("ask git.unlisted-files");
    expect(add("git status && git add -A")).toBe("allow git.read+git.local");

    // Files reached through a link to a folder outside the worktree.
    const elsewhere = path.join(path.dirname(repoPath), "elsewhere");
    fs.mkdirSync(elsewhere, { recursive: true });
    fs.writeFileSync(path.join(elsewhere, "notes.txt"), "x\n");
    let linked = true;
    try {
      fs.symlinkSync(elsewhere, path.join(repoPath, "escape"), "junction");
    } catch {
      linked = false;
    }
    // On Windows git reads through the junction and would stage the files behind it; elsewhere it stages the link itself.
    if (linked) expect(add("git add -A")).toBe(process.platform === "win32" ? "ask shell.outside" : "allow git.local");
  });
});
