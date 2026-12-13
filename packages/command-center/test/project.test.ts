import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkProjectSettings, type ProjectSettings } from "../src/project.js";
import { scratchRepositories } from "./scratch.js";

const { run, fresh } = scratchRepositories("project");

const settings = (repoPath: string, overrides: Partial<ProjectSettings> = {}): ProjectSettings => ({
  repo: "acme/ledger-api", path: repoPath, defaultBranch: "main", setupCommand: "pnpm install --offline", checkCommand: "pnpm test",
  checkTimeoutMs: 10 * 60_000, include: ["config/settings.test.json"], ports: { from: 4100, to: 4199 }, enabled: true, ...overrides,
});
const fields = async (value: ProjectSettings) => (await checkProjectSettings(value)).map((problem) => problem.field);

describe("project settings", () => {
  it("accepts a repository's top folder with its branch and commands", async () => {
    const { repoPath } = fresh();
    expect(await checkProjectSettings(settings(repoPath))).toEqual([]);
    expect(await checkProjectSettings(settings(repoPath, { setupCommand: null, include: [] }))).toEqual([]);
  });

  it("refuses a folder that is not a repository's top, or a branch it does not have", async () => {
    const { repoPath } = fresh();
    fs.mkdirSync(path.join(repoPath, "src"));
    const plain = path.join(path.dirname(repoPath), "plain-folder");
    fs.mkdirSync(plain, { recursive: true });
    expect(await fields(settings("relative/ledger"))).toEqual(["path"]);
    expect(await fields(settings(path.join(repoPath, "missing")))).toEqual(["path"]);
    expect(await fields(settings(path.join(repoPath, "src")))).toEqual(["path"]);
    expect((await checkProjectSettings(settings(path.join(repoPath, "src"))))[0].problem).toContain("Give the top folder");
    expect(await fields(settings(repoPath, { defaultBranch: "develop" }))).toEqual(["defaultBranch"]);
    expect(await fields(settings(repoPath, { defaultBranch: "bad..name" }))).toEqual(["defaultBranch"]);
    run(repoPath, "branch", "develop");
    expect(await fields(settings(repoPath, { defaultBranch: "develop" }))).toEqual([]);
    // A plain folder may sit inside some other repository on a real machine; either way it is not this project.
    expect(await fields(settings(plain))).toEqual(["path"]);
  });

  it("needs a one-line check command, a sensible time and a port range", async () => {
    const { repoPath } = fresh();
    expect(await fields(settings(repoPath, { checkCommand: "  " }))).toEqual(["checkCommand"]);
    expect(await fields(settings(repoPath, { checkCommand: "pnpm lint\npnpm test" }))).toEqual(["checkCommand"]);
    expect(await fields(settings(repoPath, { setupCommand: "pnpm i\r\nrm -rf /" }))).toEqual(["setupCommand"]);
    expect(await fields(settings(repoPath, { checkTimeoutMs: 500 }))).toEqual(["checkTimeoutMs"]);
    expect(await fields(settings(repoPath, { ports: { from: 80, to: 90 } }))).toEqual(["ports"]);
    expect(await fields(settings(repoPath, { ports: { from: 4200, to: 4100 } }))).toEqual(["ports"]);
    expect(await fields(settings(repoPath, { repo: "ledger-api" }))).toEqual(["repo"]);
  });

  it("never copies secrets or protected files into worktrees, and says what to give instead", async () => {
    const { repoPath } = fresh();
    for (const entry of [".env", "config/.env.local", "certs/server.key", ".npmrc", "auth.json", ".github/workflows/ci.yml", ".husky/pre-commit", "../outside.json", "C:\\secrets\\x.json", "/etc/passwd"]) {
      expect(await fields(settings(repoPath, { include: [entry] })), entry).toEqual(["include"]);
    }
    const [problem] = await checkProjectSettings(settings(repoPath, { include: [".env"] }));
    expect(problem.problem).toBe('".env" is an env file, and those are never copied into a worktree. If the tests need settings, give them a file with test-only values under a name that is not an env file or a key, such as config/settings.test.json.');
    expect(await fields(settings(repoPath, { include: [".env.example", "fixtures/seed.sql", "config/app.local.yaml"] }))).toEqual([]);
  });

  it("refuses what the review found getting through: a worktree, a branch in another case, odd characters, folders and hidden names", async () => {
    const { repoPath } = fresh();
    run(repoPath, "branch", "dev");
    const linked = path.join(path.dirname(repoPath), "linked-worktree");
    run(repoPath, "worktree", "add", "--quiet", linked, "dev");
    const [worktree] = await checkProjectSettings(settings(linked, { defaultBranch: "dev", include: [] }));
    expect(worktree.field).toBe("path");
    expect(worktree.problem).toContain("is a worktree of the repository at");

    const [upper] = await checkProjectSettings(settings(repoPath, { defaultBranch: "MAIN", include: [] }));
    expect(upper).toEqual({ field: "defaultBranch", problem: 'The repository has no local branch "MAIN". Did you mean main? Branch names are exact.' });

    for (const checkCommand of ["pnpm test\u0000rm -rf .", "pnpm test\u001b[2J", "pnpm test\u2028rm"]) {
      expect(await fields(settings(repoPath, { checkCommand, include: [] })), JSON.stringify(checkCommand)).toEqual(["checkCommand"]);
    }
    expect(await fields(settings(repoPath, { checkCommand: "pnpm test\t--run", include: [] }))).toEqual([]);

    fs.mkdirSync(path.join(repoPath, "config"));
    for (const entry of [".", "./", "config", "config/", "*", "config/*.json", "config/.env::$DATA", "config/ENV~1"]) {
      expect(await fields(settings(repoPath, { include: [entry] })), entry).toEqual(["include"]);
    }
    for (const repo of ["acme/..", "acme/.", "acme-/ledger", "a--b/ledger", "-acme/ledger"]) {
      expect(await fields(settings(repoPath, { repo, include: [] })), repo).toEqual(["repo"]);
    }
    expect(await fields(settings(repoPath, { repo: "acme-labs/ledger.api", include: [] }))).toEqual([]);
  });

  it("lists every problem at once", async () => {
    expect(await fields(settings("nowhere", { repo: "x", checkCommand: "", ports: { from: 1, to: 2 }, include: [".env"] }))).toEqual(["repo", "path", "checkCommand", "include", "ports"]);
  });
});
