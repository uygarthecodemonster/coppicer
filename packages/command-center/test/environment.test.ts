import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EnvironmentError, agentEnvironment, agentGitConfig } from "../src/environment.js";
import { scratchRepositories } from "./scratch.js";

const scratch = scratchRepositories("environment");

const operator: NodeJS.ProcessEnv = {
  Path: "C:\\Windows\\system32;C:\\Program Files\\nodejs",
  SystemRoot: "C:\\Windows",
  TEMP: "C:\\Temp",
  HOME: "/home/operator",
  ANTHROPIC_API_KEY: "sk-ant-api-not-real",
  ANTHROPIC_AUTH_TOKEN: "not-real",
  CLAUDE_CODE_USE_BEDROCK: "1",
  AWS_SECRET_ACCESS_KEY: "not-real",
  GH_TOKEN: "ghp_not_real",
  GITHUB_TOKEN: "not-real",
  NPM_TOKEN: "not-real",
  SSH_AUTH_SOCK: "/tmp/agent.sock",
  GIT_ASKPASS: "/usr/bin/askpass",
  GIT_DIR: "/elsewhere",
  NODE_OPTIONS: "--require ./steal.js",
  DATABASE_URL: "file:./prod.db",
  CONDUCTOR_SESSION: "not-real",
  SOMETHING_NOBODY_THOUGHT_OF: "a credential under an odd name",
};

describe("the agent environment", () => {
  it("keeps only what programs need to start, whatever else the operator's environment holds", () => {
    const env = agentEnvironment(operator, { gitConfig: "/conductor/agent.gitconfig" });
    const ours = Object.keys(env).filter((name) => !name.startsWith("GIT_") && name !== "GCM_INTERACTIVE");
    expect(ours.sort()).toEqual(["HOME", "Path", "SystemRoot", "TEMP"]);
    expect(env.Path).toBe(operator.Path);
    for (const value of Object.values(env)) expect(value).not.toMatch(/not-real|not_real|sock|askpass|steal|prod\.db|odd name/);
  });

  it("points git at Conductor's own config, with no prompts, no credential helper and no transport", () => {
    const env = agentEnvironment(operator, { gitConfig: "/conductor/agent.gitconfig" });
    expect(env).toMatchObject({
      GIT_CONFIG_GLOBAL: "/conductor/agent.gitconfig", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: "",
      GIT_CONFIG_KEY_0: "protocol.allow", GIT_CONFIG_VALUE_0: "never", GIT_CONFIG_KEY_1: "credential.helper", GIT_CONFIG_VALUE_1: "",
    });
    expect(env.GIT_DIR).toBeUndefined();
    expect(env.GIT_ASKPASS).toBeUndefined();
  });

  it("refuses extra values under names that carry credentials", () => {
    expect(agentEnvironment({}, { gitConfig: "x", extra: { CONDUCTOR_AGENT_PORT: "4101" } }).CONDUCTOR_AGENT_PORT).toBe("4101");
    for (const name of ["ANTHROPIC_API_KEY", "GH_TOKEN", "AWS_PROFILE", "SSH_AUTH_SOCK", "GIT_DIR", "NODE_OPTIONS", "MY_SECRET", "DB_PASSWORD", "STRIPE_KEY"]) {
      expect(() => agentEnvironment({}, { gitConfig: "x", extra: { [name]: "v" } }), name).toThrow(EnvironmentError);
    }
  });

  it("writes a config with an identity and no credential helper, and refuses an identity that would break out of it", () => {
    expect(agentGitConfig({ name: "Conductor agent", email: "agent@conductor.local" })).toBe('[user]\n\tname = "Conductor agent"\n\temail = "agent@conductor.local"\n[credential]\n\thelper =\n');
    for (const identity of [{ name: "", email: "a@b" }, { name: "x\n[core]\n\thooksPath = /evil", email: "a@b" }, { name: 'x"', email: "a@b" }]) {
      expect(() => agentGitConfig(identity)).toThrow(EnvironmentError);
    }
  });

  it("stops real git from reaching a remote, even one on the same disk, while local work goes on", () => {
    const { repoPath } = scratch.fresh();
    const remote = path.join(path.dirname(repoPath), `${path.basename(repoPath)}-remote.git`);
    execFileSync("git", ["clone", "--quiet", "--bare", repoPath, remote]);
    execFileSync("git", ["remote", "add", "origin", remote], { cwd: repoPath });
    // The repository's own config allows the transports; the environment must still win.
    execFileSync("git", ["config", "protocol.file.allow", "always"], { cwd: repoPath });
    execFileSync("git", ["config", "protocol.ext.allow", "always"], { cwd: repoPath });
    const config = path.join(path.dirname(repoPath), "agent.gitconfig");
    fs.writeFileSync(config, agentGitConfig({ name: "Conductor agent", email: "agent@conductor.local" }));
    const env = agentEnvironment(process.env, { gitConfig: config });
    const run = (...args: string[]) => spawnSync("git", args, { cwd: repoPath, env, encoding: "utf8" });

    for (const args of [["push", "origin", "main"], ["fetch", "origin"], ["ls-remote", "origin"], ["ls-remote", `ext::git %s ${remote}`], ["clone", remote, path.join(path.dirname(repoPath), "copy")]]) {
      const result = run(...args);
      expect(result.status, args.join(" ")).not.toBe(0);
      expect(result.stderr, args.join(" ")).toMatch(/transport '?(file|ext)'? not allowed/i);
    }
    fs.writeFileSync(path.join(repoPath, "note.txt"), "local work\n");
    expect(run("add", "note.txt").status).toBe(0);
    expect(run("commit", "--quiet", "-m", "local work").status).toBe(0);
    expect(run("log", "-1", "--format=%an").stdout.trim()).toBe("Conductor agent");
  });
});
