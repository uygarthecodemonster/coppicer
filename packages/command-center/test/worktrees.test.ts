import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WorktreeError, archiveAgentWorktree, createChildWorktree, createLeadWorktree, listMissionWorktrees, type MissionPlace } from "../src/worktrees.js";

// Real git in throwaway folders. The operator's own git configuration (signing, hooks, identity) is kept out, so the
// tests behave the same on every machine and never touch it.
const scratch = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "conductor-worktrees-")));
const saved: Record<string, string | undefined> = {};
const isolated: Record<string, string> = {
  GIT_CONFIG_GLOBAL: path.join(scratch, "empty-gitconfig"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test Operator", GIT_AUTHOR_EMAIL: "operator@example.test",
  GIT_COMMITTER_NAME: "Test Operator", GIT_COMMITTER_EMAIL: "operator@example.test",
};

let counter = 0;
let place: MissionPlace;

const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const write = (folder: string, name: string, text: string) => fs.writeFileSync(path.join(folder, name), text);
const commit = (folder: string, name: string, text: string, message: string) => {
  write(folder, name, text);
  run(folder, "add", "--all");
  run(folder, "commit", "--quiet", "-m", message);
  return run(folder, "rev-parse", "HEAD");
};
const missionBranches = (repo: string) => run(repo, "for-each-ref", "--format=%(refname:short)", "refs/heads/conductor").split(/\r?\n/).filter(Boolean);
const folder = (slug: string) => path.join(place.home, "worktrees", "ledger-api", "m-7f3a", slug);
const refusal = async (attempt: Promise<unknown>): Promise<WorktreeError> => {
  const error = await attempt.then(() => null, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(WorktreeError);
  return error as WorktreeError;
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

beforeEach(() => {
  counter += 1;
  const repoPath = path.join(scratch, `repo-${counter}`);
  fs.mkdirSync(repoPath);
  run(repoPath, "init", "--quiet", "-b", "main");
  commit(repoPath, "README.md", "ledger\n", "first commit");
  place = { repoPath, home: path.join(scratch, `home-${counter}`), projectSlug: "ledger-api", missionRef: "m-7f3a" };
});

describe("a mission's worktrees", () => {
  it("gives the lead a worktree outside the repository, on the team branch, from the base the operator chose", async () => {
    const base = run(place.repoPath, "rev-parse", "main");
    const lead = await createLeadWorktree(place, "main");

    expect(lead).toEqual({ slug: "lead", branch: "conductor/m-7f3a/team", path: folder("lead"), baseCommit: base, parentDirty: false });
    expect(fs.readFileSync(path.join(lead.path, "README.md"), "utf8")).toBe("ledger\n");
    expect(run(lead.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("conductor/m-7f3a/team");
    // The operator's checkout is where it was, on its own branch, with nothing new in it.
    expect(run(place.repoPath, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(run(place.repoPath, "status", "--porcelain")).toBe("");
  });

  it("branches a worker from its parent's branch as it is at that moment", async () => {
    const lead = await createLeadWorktree(place, "main");
    const planned = commit(lead.path, "PLAN.md", "split into adapter and tests\n", "lead: plan");
    write(lead.path, "notes.txt", "not committed\n");

    const adapter = await createChildWorktree(place, "lead", "adapter");
    expect(adapter).toMatchObject({ slug: "adapter", branch: "conductor/m-7f3a/adapter", baseCommit: planned, parentDirty: true });
    expect(fs.existsSync(path.join(adapter.path, "PLAN.md"))).toBe(true);
    // The parent's uncommitted file is not in the child, which is why the result reports parentDirty.
    expect(fs.existsSync(path.join(adapter.path, "notes.txt"))).toBe(false);

    const adapted = commit(adapter.path, "adapter.ts", "export {};\n", "adapter: start");
    const refunds = await createChildWorktree(place, "adapter", "refunds");
    expect(refunds).toMatchObject({ slug: "adapter-refunds", branch: "conductor/m-7f3a/adapter-refunds", baseCommit: adapted, parentDirty: false });
    expect(refunds.path).toBe(folder("adapter-refunds"));
    expect(fs.existsSync(path.join(refunds.path, "adapter.ts"))).toBe(true);

    // Work that lands in a parent after the spawn does not appear in the child.
    commit(adapter.path, "later.ts", "export {};\n", "adapter: later");
    expect(fs.existsSync(path.join(refunds.path, "later.ts"))).toBe(false);
  });

  it("lists the mission's worktrees, lead first, and ignores everything else", async () => {
    await createLeadWorktree(place, "main");
    await createChildWorktree(place, "lead", "tests");
    await createChildWorktree(place, "lead", "adapter");
    await createChildWorktree(place, "adapter", "refunds");
    await createLeadWorktree({ ...place, missionRef: "m-0e47" }, "main");

    const listed = await listMissionWorktrees(place);
    expect(listed.map((w) => w.slug)).toEqual(["lead", "adapter", "adapter-refunds", "tests"]);
    expect(listed.map((w) => w.branch)).toEqual(["conductor/m-7f3a/team", "conductor/m-7f3a/adapter", "conductor/m-7f3a/adapter-refunds", "conductor/m-7f3a/tests"]);
    expect(listed.map((w) => w.path)).toEqual(["lead", "adapter", "adapter-refunds", "tests"].map(folder));
    for (const w of listed) {
      expect(w.head).toMatch(/^[0-9a-f]{40}$/);
      expect(w.onOwnBranch).toBe(true);
    }
    expect((await listMissionWorktrees({ ...place, missionRef: "m-0e47" })).map((w) => w.slug)).toEqual(["lead"]);
    expect(await listMissionWorktrees({ ...place, missionRef: "m-ffff" })).toEqual([]);
  });

  it("finds an agent by its folder, whatever it or the operator has checked out", async () => {
    await createLeadWorktree(place, "main");
    const adapter = await createChildWorktree(place, "lead", "adapter");
    run(adapter.path, "switch", "--quiet", "-c", "experiment");
    const tests = await createChildWorktree(place, "lead", "tests");
    run(tests.path, "checkout", "--quiet", "--detach");
    // A folder removed by hand is no longer a place an agent works in.
    const docs = await createChildWorktree(place, "lead", "docs");
    fs.rmSync(docs.path, { recursive: true, force: true });
    // The lead is archived, and the operator looks at the team's result in their own checkout.
    await archiveAgentWorktree(place, "lead");
    run(place.repoPath, "switch", "--quiet", "conductor/m-7f3a/team");

    expect(await listMissionWorktrees(place)).toEqual([
      { slug: "adapter", path: folder("adapter"), branch: "experiment", head: adapter.baseCommit, onOwnBranch: false },
      { slug: "tests", path: folder("tests"), branch: null, head: tests.baseCommit, onOwnBranch: false },
    ]);
  });

  it("runs none of the repository's hooks, which would run with the worker's environment", async () => {
    const marker = path.join(scratch, `hook-ran-${counter}`);
    const hooks = path.join(place.repoPath, ".git", "hooks");
    fs.mkdirSync(hooks, { recursive: true });
    for (const hook of ["post-checkout", "reference-transaction"]) {
      fs.writeFileSync(path.join(hooks, hook), `#!/bin/sh\necho ran >> "${marker.replace(/\\/g, "/")}"\n`, { mode: 0o755 });
    }
    // The hook is real: an ordinary checkout by the operator runs it.
    run(place.repoPath, "switch", "--quiet", "-c", "scratch-branch");
    expect(fs.existsSync(marker)).toBe(true);
    run(place.repoPath, "switch", "--quiet", "main");
    fs.rmSync(marker);

    const lead = await createLeadWorktree(place, "main");
    write(lead.path, "unsaved.txt", "x\n");
    await createChildWorktree(place, "lead", "adapter");
    await archiveAgentWorktree(place, "lead");
    expect(fs.existsSync(marker)).toBe(false);
  });
});

describe("what is refused, and why", () => {
  it("refuses a worker name that is not safe, and says what a valid one looks like", async () => {
    await createLeadWorktree(place, "main");
    for (const name of ["Refunds", "refund-worker", "../x", "team", "con", ""]) {
      const error = await refusal(createChildWorktree(place, "lead", name));
      expect(error.code, JSON.stringify(name)).toBe("invalid_name");
    }
    expect((await refusal(createChildWorktree(place, "lead", "Refunds"))).message).toContain("lower-case letters and digits only");
    expect(missionBranches(place.repoPath)).toEqual(["conductor/m-7f3a/team"]);
  });

  it("refuses a second agent with the same name, and a second lead", async () => {
    await createLeadWorktree(place, "main");
    await createChildWorktree(place, "lead", "adapter");
    const again = await refusal(createChildWorktree(place, "lead", "adapter"));
    expect(again.code).toBe("name_taken");
    expect(again.message).toBe(`An agent named "adapter" already exists in this mission. Choose another worker name.`);
    const secondLead = await refusal(createLeadWorktree(place, "main"));
    expect(secondLead.code).toBe("name_taken");
    expect(secondLead.message).toContain("Start the new mission under another id");
  });

  it("gives one of two spawns with the same name a refusal it can act on, not git's own error", async () => {
    await createLeadWorktree(place, "main");
    const results = await Promise.allSettled([createChildWorktree(place, "lead", "adapter"), createChildWorktree(place, "lead", "adapter")]);
    const made = results.filter((r) => r.status === "fulfilled");
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(made).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toBeInstanceOf(WorktreeError);
    expect((refused[0].reason as WorktreeError).code).toBe("name_taken");
    expect(missionBranches(place.repoPath)).toEqual(["conductor/m-7f3a/adapter", "conductor/m-7f3a/team"]);
    expect(fs.existsSync(path.join(folder("adapter"), "README.md"))).toBe(true);
  });

  it("refuses a parent that does not exist in this mission", async () => {
    await createLeadWorktree(place, "main");
    const missing = await refusal(createChildWorktree(place, "ghost", "refunds"));
    expect(missing.code).toBe("unknown_parent");
    expect(missing.message).toContain(`"ghost" has no branch in mission m-7f3a`);
    expect((await refusal(createChildWorktree(place, "../lead", "refunds"))).code).toBe("unknown_parent");
  });

  it("tells a parent that has left its branch to go back before it spawns", async () => {
    const lead = await createLeadWorktree(place, "main");
    run(lead.path, "switch", "--quiet", "-c", "side-quest");
    commit(lead.path, "side.txt", "x\n", "lead: on the wrong branch");
    const offBranch = await refusal(createChildWorktree(place, "lead", "adapter"));
    expect(offBranch.code).toBe("parent_off_branch");
    expect(offBranch.message).toBe(`"lead" is on the branch side-quest, and a worker starts from conductor/m-7f3a/team. Switch back (git switch conductor/m-7f3a/team), commit what the worker needs there, then spawn it.`);

    run(lead.path, "checkout", "--quiet", "--detach");
    expect((await refusal(createChildWorktree(place, "lead", "adapter"))).message).toContain(`"lead" is not on any branch`);
    expect(missionBranches(place.repoPath)).toEqual(["conductor/m-7f3a/team"]);

    run(lead.path, "switch", "--quiet", "conductor/m-7f3a/team");
    expect((await createChildWorktree(place, "lead", "adapter")).slug).toBe("adapter");
  });

  it("refuses a base that is not in the repository, including one written to look like an option", async () => {
    for (const base of ["no-such-branch", "", "--upload-pack=x", "-h"]) {
      const error = await refusal(createLeadWorktree(place, base));
      expect(error.code, JSON.stringify(base)).toBe("unknown_base");
    }
    expect(fs.existsSync(path.join(place.home, "worktrees"))).toBe(false);
  });

  it("refuses to put worktrees inside the repository, also in a folder whose name starts with two dots", async () => {
    for (const home of [path.join(place.repoPath, ".conductor"), path.join(place.repoPath, "..conductor"), place.repoPath]) {
      const inside = await refusal(createLeadWorktree({ ...place, home }, "main"));
      expect(inside.code, home).toBe("inside_repository");
      expect(inside.message).toContain("Set CONDUCTOR_HOME to a folder outside it");
    }
    expect(run(place.repoPath, "status", "--porcelain")).toBe("");
    expect(missionBranches(place.repoPath)).toEqual([]);
    // A sibling folder that merely shares the repository's name as a prefix is outside it.
    expect((await createLeadWorktree({ ...place, home: `${place.repoPath}-home` }, "main")).slug).toBe("lead");
  });

  it("refuses a folder that is not the top of a repository", async () => {
    const plain = path.join(scratch, `plain-${counter}`);
    fs.mkdirSync(plain);
    expect((await refusal(createLeadWorktree({ ...place, repoPath: plain }, "main"))).code).toBe("not_a_repository");
    expect((await refusal(createLeadWorktree({ ...place, repoPath: path.join(scratch, "nowhere") }, "main"))).code).toBe("not_a_repository");
    const sub = path.join(place.repoPath, "src");
    fs.mkdirSync(sub);
    const nested = await refusal(createLeadWorktree({ ...place, repoPath: sub }, "main"));
    expect(nested.code).toBe("not_a_repository");
    expect(nested.message).toContain("Register the repository's top folder");
  });

  it("refuses a folder that is already there, and leaves it alone", async () => {
    fs.mkdirSync(folder("lead"), { recursive: true });
    write(folder("lead"), "keep.txt", "someone else's file\n");
    expect((await refusal(createLeadWorktree(place, "main"))).code).toBe("path_exists");
    expect((await refusal(archiveAgentWorktree(place, "lead"))).code).toBe("not_found");
    expect(fs.readFileSync(path.join(folder("lead"), "keep.txt"), "utf8")).toBe("someone else's file\n");
  });

  it("says so when the repository's own branch names leave no room for a mission's", async () => {
    run(place.repoPath, "branch", "conductor");
    const blocked = await refusal(createLeadWorktree(place, "main"));
    expect(blocked.code).toBe("branch_conflict");
    expect(blocked.message).toBe(`This repository has a branch named "conductor", which blocks every branch under conductor/. Rename it (git branch -m conductor <new name>).`);
  });

  it("refuses a mission id, project or agent it did not make, as a refusal and not a crash", async () => {
    expect((await refusal(createLeadWorktree({ ...place, missionRef: "M1" }, "main"))).code).toBe("invalid_place");
    expect((await refusal(createLeadWorktree({ ...place, projectSlug: "../x" }, "main"))).code).toBe("invalid_place");
    expect((await refusal(listMissionWorktrees({ ...place, missionRef: "m-7f3a/.." }))).code).toBe("invalid_place");
    await createLeadWorktree(place, "main");
    const outside = await refusal(archiveAgentWorktree(place, "../x"));
    expect(outside.code).toBe("not_found");
    expect(outside.message).toBe(`"../x" is not an agent of mission m-7f3a.`);
  });

  it("says that git is missing when it cannot be run, instead of blaming the repository or the base", async () => {
    const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
    const before = process.env[key];
    process.env[key] = path.join(scratch, "no-programs-here");
    try {
      const missing = await refusal(createLeadWorktree(place, "main"));
      expect(missing.code).toBe("git_unavailable");
      expect(missing.message).toContain("Install git and make sure it is on the PATH");
    } finally {
      process.env[key] = before;
    }
    expect((await createLeadWorktree(place, "main")).slug).toBe("lead");
  });

  it("leaves nothing behind when git cannot fill the worktree, so the same name works on the next try", async () => {
    // A checkout that fails after git has created the branch: a required content filter that always fails.
    write(place.repoPath, ".gitattributes", "*.bin filter=broken\n");
    write(place.repoPath, "data.bin", "payload\n");
    run(place.repoPath, "add", "--all");
    run(place.repoPath, "commit", "--quiet", "-m", "a file behind a filter");
    run(place.repoPath, "config", "filter.broken.smudge", "exit 1");
    run(place.repoPath, "config", "filter.broken.required", "true");

    const failed = await refusal(createLeadWorktree(place, "main"));
    expect(failed.code).toBe("create_failed");
    expect(failed.message).toContain("git could not create the worktree");
    expect(missionBranches(place.repoPath)).toEqual([]);
    expect(fs.existsSync(folder("lead"))).toBe(false);

    run(place.repoPath, "config", "filter.broken.smudge", "cat");
    expect((await createLeadWorktree(place, "main")).slug).toBe("lead");
  });
});

describe("archiving a worktree", () => {
  it("removes a clean worktree and keeps its branch", async () => {
    const lead = await createLeadWorktree(place, "main");
    const tip = commit(lead.path, "done.txt", "done\n", "lead: done");

    expect(await archiveAgentWorktree(place, "lead")).toEqual({ slug: "lead", branch: "conductor/m-7f3a/team", snapshotRef: null, snapshotCommit: null });
    expect(fs.existsSync(lead.path)).toBe(false);
    expect(run(place.repoPath, "rev-parse", "conductor/m-7f3a/team")).toBe(tip);
    expect(await listMissionWorktrees(place)).toEqual([]);
    // Archiving again is not an error: there is simply nothing left to do.
    expect(await archiveAgentWorktree(place, "lead")).toEqual({ slug: "lead", branch: "conductor/m-7f3a/team", snapshotRef: null, snapshotCommit: null });
  });

  it("saves changed, deleted and untracked files as a snapshot commit first, without moving the branch", async () => {
    await createLeadWorktree(place, "main");
    const worker = await createChildWorktree(place, "lead", "refunds");
    commit(worker.path, "old.ts", "export const old = 1;\n", "refunds: old");
    const tip = commit(worker.path, "refund.ts", "export const a = 1;\n", "refunds: start");
    write(worker.path, "refund.ts", "export const a = 2;\n");
    write(worker.path, "scratch.md", "half an idea\n");
    fs.rmSync(path.join(worker.path, "old.ts"));

    const archived = await archiveAgentWorktree(place, "refunds");
    expect(archived.snapshotRef).toBe("refs/conductor/snapshots/m-7f3a/refunds");
    expect(archived.snapshotCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(fs.existsSync(worker.path)).toBe(false);
    // The branch is where the agent left it; the snapshot sits on top of it and holds every kind of unsaved work.
    expect(run(place.repoPath, "rev-parse", "conductor/m-7f3a/refunds")).toBe(tip);
    expect(run(place.repoPath, "rev-parse", `${archived.snapshotRef}^`)).toBe(tip);
    expect(run(place.repoPath, "ls-tree", "--name-only", archived.snapshotRef!).split(/\r?\n/).sort()).toEqual(["README.md", "refund.ts", "scratch.md"]);
    expect(run(place.repoPath, "show", `${archived.snapshotRef}:refund.ts`)).toBe("export const a = 2;");
    expect(run(place.repoPath, "show", `${archived.snapshotRef}:scratch.md`)).toBe("half an idea");
    expect(run(place.repoPath, "log", "-1", "--format=%an <%ae>", archived.snapshotRef!)).toBe("Conductor <conductor@localhost>");
  });

  it("keeps commits an agent made off its branch, which nothing else would point to", async () => {
    await createLeadWorktree(place, "main");
    const worker = await createChildWorktree(place, "lead", "refunds");
    run(worker.path, "checkout", "--quiet", "--detach");
    const stray = commit(worker.path, "stray.ts", "export {};\n", "refunds: committed with no branch");

    const archived = await archiveAgentWorktree(place, "refunds");
    expect(archived).toEqual({ slug: "refunds", branch: "conductor/m-7f3a/refunds", snapshotRef: "refs/conductor/snapshots/m-7f3a/refunds", snapshotCommit: stray });
    expect(run(place.repoPath, "rev-parse", "conductor/m-7f3a/refunds")).toBe(worker.baseCommit);
    expect(run(place.repoPath, "show", `${archived.snapshotRef}:stray.ts`)).toBe("export {};");

    // An agent that merely looked at an older commit of its own branch has lost nothing, and gets no snapshot.
    const tests = await createChildWorktree(place, "lead", "tests");
    commit(tests.path, "a.ts", "export {};\n", "tests: a");
    run(tests.path, "checkout", "--quiet", "--detach", "HEAD~1");
    expect((await archiveAgentWorktree(place, "tests")).snapshotRef).toBeNull();
  });

  it("refuses, and removes nothing, when the agent made a repository inside its worktree", async () => {
    await createLeadWorktree(place, "main");
    const worker = await createChildWorktree(place, "lead", "refunds");
    const vendor = path.join(worker.path, "vendor");
    fs.mkdirSync(vendor);
    run(vendor, "init", "--quiet", "-b", "main");
    commit(vendor, "lib.js", "module.exports = 1;\n", "vendored");

    const nested = await refusal(archiveAgentWorktree(place, "refunds"));
    expect(nested.code).toBe("nested_repository");
    expect(nested.message).toBe(`The worktree of "refunds" holds a git repository of its own at vendor. A snapshot cannot save its contents, so nothing was removed. Move or delete that folder, then archive again.`);
    expect(fs.existsSync(path.join(vendor, "lib.js"))).toBe(true);
    expect(run(place.repoPath, "for-each-ref", "refs/conductor/snapshots")).toBe("");

    fs.rmSync(vendor, { recursive: true, force: true });
    expect((await archiveAgentWorktree(place, "refunds")).snapshotRef).toBeNull();
  });

  it("finishes when the folder was already removed by hand", async () => {
    await createLeadWorktree(place, "main");
    const worker = await createChildWorktree(place, "lead", "refunds");
    const tip = commit(worker.path, "refund.ts", "export {};\n", "refunds: start");
    fs.rmSync(worker.path, { recursive: true, force: true });

    expect(await archiveAgentWorktree(place, "refunds")).toEqual({ slug: "refunds", branch: "conductor/m-7f3a/refunds", snapshotRef: null, snapshotCommit: null });
    expect(run(place.repoPath, "rev-parse", "conductor/m-7f3a/refunds")).toBe(tip);
    expect(run(place.repoPath, "worktree", "list", "--porcelain")).not.toContain("refunds");
  });

  it.runIf(process.platform === "win32")("can be finished later when a running program still holds the folder", async () => {
    await createLeadWorktree(place, "main");
    const worker = await createChildWorktree(place, "lead", "refunds");
    write(worker.path, "unsaved.txt", "work in progress\n");
    // What an agent leaves behind when it starts a server and never stops it: a process whose working folder is the worktree.
    const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { cwd: worker.path, stdio: "ignore", windowsHide: true });
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const busy = await refusal(archiveAgentWorktree(place, "refunds"));
      expect(busy.code).toBe("in_use");
      expect(busy.message).toContain("Its unsaved work is kept at refs/conductor/snapshots/m-7f3a/refunds");
      expect(run(place.repoPath, "show", "refs/conductor/snapshots/m-7f3a/refunds:unsaved.txt")).toBe("work in progress");
    } finally {
      const gone = new Promise((resolve) => holder.once("exit", resolve));
      holder.kill();
      await gone;
    }
    const finished = await archiveAgentWorktree(place, "refunds");
    expect(finished.snapshotRef).toBe("refs/conductor/snapshots/m-7f3a/refunds");
    expect(fs.existsSync(worker.path)).toBe(false);
  });

  it("refuses an agent that has no worktree", async () => {
    await createLeadWorktree(place, "main");
    expect((await refusal(archiveAgentWorktree(place, "refunds"))).code).toBe("not_found");
  });
});
