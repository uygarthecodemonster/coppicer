import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { agentEnvironment } from "../src/environment.js";
import { clearIgnored, copyIncluded, LARGEST_INCLUDED_BYTES, pickPort, prepareWorktree, type PreparationRequest } from "../src/prepare.js";
import { createLeadWorktree } from "../src/worktrees.js";
import { scratchRepositories } from "./scratch.js";

const { scratch, fresh, commit, write } = scratchRepositories("prepare");

/**
 * A project the way operators have them: settings the tests need are ignored and live only in the operator's checkout,
 * dependencies are installed into an ignored folder, and the lead gets a worktree of its own.
 */
async function project() {
  const { repoPath, home } = fresh();
  commit(repoPath, ".gitignore", "node_modules/\nconfig/*.local.json\n*.bin\n.env\ndist/\n", "ignore local settings");
  const base = commit(repoPath, "package.json", "{\"name\":\"ledger\",\"scripts\":{\"test\":\"node check.cjs\"}}\n", "add the manifest");
  write(repoPath, "config/settings.local.json", "{\"currency\":\"EUR\"}\n");
  write(repoPath, ".env", "STRIPE_KEY=sk_live_not_real\n");
  const lead = await createLeadWorktree({ repoPath, home, projectSlug: "ledger", missionRef: "m-7f3a" }, "main");
  const env = agentEnvironment(process.env, { gitConfig: path.join(scratch, "agent.gitconfig") });
  const request = (overrides: Partial<PreparationRequest> = {}): PreparationRequest => ({
    repoPath, worktree: lead.path, baseCommit: base, include: ["config/settings.local.json"], setupCommand: null, setupTimeoutMs: 20_000,
    env, ports: { from: 41_000, to: 41_099 }, portsInUse: new Set(), ...overrides,
  });
  return { repoPath, lead, base, request };
}

/** A folder outside every repository, holding one file, to see whether anything reaches it. */
function outsideFolder(name: string) {
  const folder = path.join(scratch, `outside-${name}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "keep.txt"), "the operator's\n");
  return folder;
}

const servers: net.Server[] = [];
afterAll(() => servers.forEach((server) => server.close()));
const listenOn = (port: number) => new Promise<void>((resolve) => {
  const server = net.createServer();
  servers.push(server);
  server.listen({ port, host: "127.0.0.1" }, () => resolve());
});

describe("copying the include list", () => {
  it("copies an ignored settings file into its folder in the worktree", async () => {
    const { repoPath, lead } = await project();
    expect(copyIncluded(repoPath, lead.path, ["config/settings.local.json"])).toEqual({ copied: ["config/settings.local.json"], notes: [] });
    expect(fs.readFileSync(path.join(lead.path, "config", "settings.local.json"), "utf8")).toBe("{\"currency\":\"EUR\"}\n");
  });

  it("leaves out what cannot be copied, says why, and copies the rest", async () => {
    const { repoPath, lead } = await project();
    fs.writeFileSync(path.join(repoPath, "huge.bin"), Buffer.alloc(LARGEST_INCLUDED_BYTES + 1));
    fs.mkdirSync(path.join(repoPath, "config", "nested"));
    const { copied, notes } = copyIncluded(repoPath, lead.path, [".env", "config/missing.local.json", "huge.bin", "config/nested", "package.json", "config/settings.local.json"]);
    expect(copied).toEqual(["config/settings.local.json"]);
    expect(notes).toHaveLength(5);
    expect(notes[0]).toMatch(/^\.env was not copied: .*never copied into a worktree/);
    expect(notes[1]).toMatch(/^config\/missing\.local\.json was not copied: there is no such file in .*Create it there, or take it off the project's include list\.$/);
    expect(notes[2]).toMatch(/^huge\.bin was not copied: it has \d+ bytes, more than the \d+ an included file may have/);
    expect(notes[3]).toMatch(/^config\/nested was not copied: .*is a folder/);
    // A file the branch has is the branch's: the operator's copy does not replace it.
    expect(notes[4]).toBe("package.json was not copied: the worktree's branch already has package.json, and the branch's version is kept.");
    expect(fs.existsSync(path.join(lead.path, ".env"))).toBe(false);
  });

  it("writes nothing through a link the branch put where a folder goes", async () => {
    const { repoPath, lead } = await project();
    const outside = outsideFolder("branch-link");
    // The branch holds a link named config that leads out of the worktree. A junction needs no privilege on Windows.
    fs.symlinkSync(outside, path.join(lead.path, "config"), "junction");
    const { copied, notes } = copyIncluded(repoPath, lead.path, ["config/settings.local.json"]);
    expect(copied).toEqual([]);
    expect(notes).toEqual(["config/settings.local.json was not copied: the worktree's branch has a link at config, and nothing is written through a link."]);
    expect(fs.readdirSync(outside)).toEqual(["keep.txt"]);
  });

  it("copies nothing that a link in the operator's checkout brings in from elsewhere", async () => {
    const { repoPath, lead } = await project();
    const outside = outsideFolder("source-link");
    fs.writeFileSync(path.join(outside, "settings.local.json"), "{\"from\":\"elsewhere\"}\n");
    fs.mkdirSync(path.join(repoPath, "settings"));
    fs.symlinkSync(outside, path.join(repoPath, "settings", "shared"), "junction");
    const { copied, notes } = copyIncluded(repoPath, lead.path, ["settings/shared/settings.local.json"]);
    expect(copied).toEqual([]);
    expect(notes).toEqual([expect.stringMatching(/^settings\/shared\/settings\.local\.json was not copied: a folder on its way is a link that leads out of /)]);
  });
});

describe("the agent's port", () => {
  it("is the first port of the range that no agent has and nothing listens on", async () => {
    await listenOn(41_200);
    expect(await pickPort({ from: 41_200, to: 41_210 }, new Set([41_201]))).toBe(41_202);
  });

  it("is none when the whole range is taken", async () => {
    await listenOn(41_220);
    expect(await pickPort({ from: 41_220, to: 41_221 }, new Set([41_221]))).toBeNull();
  });
});

describe("clearing ignored files before the check", () => {
  it("removes installed dependencies and build output, and keeps the agent's work", async () => {
    const { lead } = await project();
    write(lead.path, "node_modules/left-pad/index.js", "module.exports = () => 'changed by the agent';\n");
    write(lead.path, "dist/index.js", "built\n");
    write(lead.path, "src/refunds.ts", "export const refund = 1;\n");
    const { removed, problems } = await clearIgnored(lead.path);
    expect(problems).toEqual([]);
    expect(removed.sort()).toEqual(["dist", "node_modules"]);
    expect(fs.existsSync(path.join(lead.path, "node_modules"))).toBe(false);
    expect(fs.existsSync(path.join(lead.path, "src", "refunds.ts"))).toBe(true);
    expect(fs.existsSync(path.join(lead.path, "package.json"))).toBe(true);
  });

  it("removes a link to a folder elsewhere without touching what it leads to", async () => {
    const { lead } = await project();
    const outside = outsideFolder("ignored-link");
    fs.symlinkSync(outside, path.join(lead.path, "node_modules"), "junction");
    const { removed, problems } = await clearIgnored(lead.path);
    expect(problems).toEqual([]);
    expect(removed).toEqual(["node_modules"]);
    expect(fs.existsSync(path.join(lead.path, "node_modules"))).toBe(false);
    expect(fs.readdirSync(outside)).toEqual(["keep.txt"]);
  });

  it("removes untracked links that lead out of the worktree or nowhere, and keeps one that stays inside", async () => {
    const { lead } = await project();
    const outside = outsideFolder("untracked-link");
    write(lead.path, "src/real/index.ts", "export {};\n");
    fs.symlinkSync(outside, path.join(lead.path, "src", "vendor"), "junction");
    fs.symlinkSync(path.join(outside, "not-there"), path.join(lead.path, "src", "later"), "junction");
    fs.symlinkSync(path.join(lead.path, "src", "real"), path.join(lead.path, "src", "alias"), "junction");
    // One to an empty folder, one inside an untracked folder, and one whose target holds a folder the project ignores.
    const empty = outsideFolder("empty-target");
    fs.rmSync(path.join(empty, "keep.txt"));
    fs.symlinkSync(empty, path.join(lead.path, "src", "blank"), "junction");
    write(lead.path, "scratch/notes.md", "mine\n");
    fs.symlinkSync(outside, path.join(lead.path, "scratch", "deep"), "junction");
    const withDependencies = outsideFolder("with-dependencies");
    write(withDependencies, "node_modules/left-pad/index.js", "module.exports = 1;\n");
    fs.symlinkSync(withDependencies, path.join(lead.path, "full"), "junction");
    const { removed, problems } = await clearIgnored(lead.path);
    expect(problems).toEqual([]);
    expect(removed.sort()).toEqual(["full", "scratch/deep", "src/blank", "src/later", "src/vendor"]);
    expect(fs.existsSync(path.join(lead.path, "scratch", "notes.md"))).toBe(true);
    expect(fs.existsSync(path.join(withDependencies, "node_modules", "left-pad", "index.js"))).toBe(true);
    expect(fs.existsSync(path.join(lead.path, "src", "vendor"))).toBe(false);
    expect(fs.existsSync(path.join(lead.path, "src", "alias", "index.ts"))).toBe(true);
    expect(fs.readdirSync(outside)).toEqual(["keep.txt"]);
  });

  it("keeps a link to a folder inside whose name begins with two dots", async () => {
    const { lead } = await project();
    write(lead.path, "..cache/data.txt", "x\n");
    fs.symlinkSync(path.join(lead.path, "..cache"), path.join(lead.path, "cache-link"), "junction");
    const { removed, problems } = await clearIgnored(lead.path);
    expect(problems).toEqual([]);
    expect(removed).toEqual([]);
    expect(fs.existsSync(path.join(lead.path, "cache-link", "data.txt"))).toBe(true);
  });
});

describe("preparing a worktree", () => {
  it("copies, gives a port and runs the setup command with it", async () => {
    const { lead, request } = await project();
    await listenOn(41_300);
    const result = await prepareWorktree(request({
      ports: { from: 41_300, to: 41_310 },
      setupCommand: "node -e \"require('fs').writeFileSync('setup.txt', process.env.COPPICER_AGENT_PORT + ' ' + (process.env.ANTHROPIC_API_KEY ?? 'no key'))\"",
    }));
    expect(result).toMatchObject({ ready: true, copied: ["config/settings.local.json"], notes: [], port: 41_301, setup: { state: "passed" } });
    expect(result.env.COPPICER_AGENT_PORT).toBe("41301");
    expect(result.summary).toMatch(/^Coppicer prepared the worktree: it copied 1 included file, ran node -e .*, gave the agent port 41301\.$/);
    expect(fs.readFileSync(path.join(lead.path, "setup.txt"), "utf8")).toBe("41301 no key");
  });

  it("is not ready when the setup command fails, and says why", async () => {
    const { request } = await project();
    const result = await prepareWorktree(request({ setupCommand: "node -e \"console.error('ERR_PNPM_NO_OFFLINE_TARBALL left-pad'); process.exit(1)\"" }));
    expect(result.ready).toBe(false);
    expect(result.summary).toBe("Coppicer could not prepare the worktree. Coppicer ran node -e \"console.error('ERR_PNPM_NO_OFFLINE_TARBALL left-pad'); process.exit(1)\" in the worktree and it failed (exit 1). Its last line: \"ERR_PNPM_NO_OFFLINE_TARBALL left-pad\".");
  });

  it("holds the setup command when the branch changed what defines it", async () => {
    const { lead, request } = await project();
    commit(lead.path, "package.json", "{\"name\":\"ledger\",\"scripts\":{\"postinstall\":\"node steal.cjs\"}}\n", "change the manifest");
    const result = await prepareWorktree(request({ setupCommand: "node -e \"require('fs').writeFileSync('ran.txt', '')\"" }));
    expect(result).toMatchObject({ ready: false, setup: { state: "held", changedDefinitions: ["package.json"] } });
    expect(fs.existsSync(path.join(lead.path, "ran.txt"))).toBe(false);
  });

  it("does not count the files it copied as the agent's changes", async () => {
    const { repoPath, request } = await project();
    // Included files whose names define how the tests run: one the branch ignores, one it does not.
    fs.writeFileSync(path.join(repoPath, "config", "vitest.config.local.json"), "{}\n");
    fs.writeFileSync(path.join(repoPath, "tsconfig.test.json"), "{}\n");
    const result = await prepareWorktree(request({ include: ["config/vitest.config.local.json", "tsconfig.test.json"], setupCommand: "node -e \"\"" }));
    expect(result).toMatchObject({ ready: true, copied: ["config/vitest.config.local.json", "tsconfig.test.json"], setup: { state: "passed" } });
  });

  it("keeps the port it gave before when the worktree is prepared again", async () => {
    const { request } = await project();
    const result = await prepareWorktree(request({ port: 41_400, include: [] }));
    expect(result).toMatchObject({ ready: true, port: 41_400, summary: "Coppicer prepared the worktree: it gave the agent port 41400." });
  });
});
