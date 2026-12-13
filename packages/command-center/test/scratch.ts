import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll } from "vitest";

/**
 * Real git in throwaway folders, for the test file that calls this. The operator's own git configuration (signing,
 * hooks, identity) is kept out, so the tests behave the same on every machine and never touch it.
 */
export function scratchRepositories(label: string) {
  const scratch = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `conductor-${label}-`)));
  const saved: Record<string, string | undefined> = {};
  const isolated: Record<string, string> = {
    GIT_CONFIG_GLOBAL: path.join(scratch, "empty-gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test Operator", GIT_AUTHOR_EMAIL: "operator@example.test",
    GIT_COMMITTER_NAME: "Test Operator", GIT_COMMITTER_EMAIL: "operator@example.test",
  };
  let counter = 0;

  const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = (folder: string, name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  };
  const commit = (folder: string, name: string, text: string, message: string) => {
    write(folder, name, text);
    run(folder, "add", "--all");
    run(folder, "commit", "--quiet", "-m", message);
    return run(folder, "rev-parse", "HEAD");
  };
  /** A new repository with one commit on main, and an empty home folder beside it. */
  const fresh = () => {
    counter += 1;
    const repoPath = path.join(scratch, `repo-${counter}`);
    fs.mkdirSync(repoPath);
    run(repoPath, "init", "--quiet", "-b", "main");
    commit(repoPath, "README.md", "ledger\n", "first commit");
    return { id: counter, repoPath, home: path.join(scratch, `home-${counter}`) };
  };

  beforeAll(() => {
    fs.writeFileSync(isolated.GIT_CONFIG_GLOBAL, "");
    for (const [name, value] of Object.entries(isolated)) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
  });

  afterAll(() => {
    for (const name of Object.keys(isolated)) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  return { scratch, run, write, commit, fresh };
}
