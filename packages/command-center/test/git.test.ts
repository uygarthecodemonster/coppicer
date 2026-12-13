import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git } from "../src/git.js";
import { scratchRepositories } from "./scratch.js";

const { run, write, commit, fresh } = scratchRepositories("git");

afterEach(() => {
  delete process.env.CONDUCTOR_TEST_KEY;
});

describe("Conductor's own git", () => {
  it("runs no file-system monitor a repository names, and hides the worker's keys from anything git starts", async () => {
    const { repoPath } = fresh();
    commit(repoPath, "a.txt", "one\n", "add a");
    const marker = path.join(repoPath, "..", "monitor-ran.txt");
    // A monitor and a diff filter both name programs git would start, with the environment git was given.
    write(repoPath, "monitor.sh", `#!/bin/sh\necho "monitor \${CONDUCTOR_TEST_KEY:-none}" >> '${marker.replace(/\\/g, "/")}'\n`);
    run(repoPath, "config", "core.fsmonitor", "sh monitor.sh");
    run(repoPath, "config", "diff.leak.textconv", `sh -c 'echo "filter \${CONDUCTOR_TEST_KEY:-none}" >> "${marker.replace(/\\/g, "/")}"; cat "$1"' -`);
    write(repoPath, ".git/info/attributes", "*.txt diff=leak\n");
    write(repoPath, "a.txt", "two\n");
    process.env.CONDUCTOR_TEST_KEY = "sk-not-for-agents";

    await git(repoPath, ["status", "--porcelain"]);
    await git(repoPath, ["diff", "--textconv", "HEAD"]);

    const seen = fs.existsSync(marker) ? fs.readFileSync(marker, "utf8") : "";
    expect(seen).not.toMatch(/monitor/);
    expect(seen).not.toMatch(/sk-not-for-agents/);
  });

  it("still commits as the operator's configured identity, from the operator's git settings", async () => {
    const { repoPath } = fresh();
    write(repoPath, "b.txt", "b\n");
    await git(repoPath, ["add", "b.txt"]);
    await git(repoPath, ["commit", "--quiet", "--no-gpg-sign", "-m", "add b"]);
    expect(run(repoPath, "log", "-1", "--format=%an %s")).toBe("Test Operator add b");
  });
});
