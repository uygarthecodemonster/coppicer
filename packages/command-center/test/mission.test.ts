import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mockDriver, type MockStep } from "../src/mock-driver.js";
import { agentEnvironment } from "../src/environment.js";
import { runMission, type MissionRequest } from "../src/mission.js";
import { memoryTrace } from "../src/trace.js";
import { WorktreeError, listMissionWorktrees, type MissionPlace } from "../src/worktrees.js";
import { scratchRepositories } from "./scratch.js";

const { run, fresh } = scratchRepositories("mission");

const BRANCH = "conductor/m-7f3a/team";
const VERIFIED = "Conductor checked that the work is committed on the branch; it has not run the project's checks itself.";
let place: MissionPlace;

const mission = (steps: MockStep[] | null, overrides: Partial<MissionRequest> = {}) => runMission({
  place, baseRef: "main", goal: "Move refunds to the new adapter.",
  driver: steps ? mockDriver({ script: () => steps }) : mockDriver(), gate: async () => ({ allow: true }),
  limits: { turns: 40, tokens: 1_000_000, usd: 5, runningMs: 60_000 }, trace: memoryTrace().sink, ...overrides,
});
const work: MockStep[] = [
  { do: "write", file: "src/refunds.ts", content: "export const refund = () => 1;\n" },
  { do: "write", file: "src/refunds.test.ts", content: "test('refund', () => {});\n" },
  { do: "commit", message: "refunds: add the adapter" },
];

beforeEach(() => {
  const made = fresh();
  place = { repoPath: made.repoPath, home: made.home, projectSlug: "ledger-api", missionRef: "m-7f3a" };
});

describe("a mission of one agent", () => {
  it("ends complete when the lead reports done with nothing left out", async () => {
    const base = run(place.repoPath, "rev-parse", "main");
    const result = await mission([...work, { do: "report", input: { status: "done", summary: "Moved refunds.", checks: ["pnpm test: passed"] } }]);

    expect(result).toMatchObject({
      ending: "complete",
      account: `Complete. The lead reported done with nothing left out. 1 commit on ${BRANCH} changes 2 files. ${VERIFIED}`,
      branch: BRANCH, baseCommit: base, commits: 1, filesChanged: ["src/refunds.test.ts", "src/refunds.ts"], uncommitted: [], gaps: [],
      lead: { slug: "lead", state: "done" },
    });
    expect(result.headCommit).toBe(run(place.repoPath, "rev-parse", BRANCH));
    // The team branch is left for the operator: main has not moved and the checkout is as it was.
    expect(run(place.repoPath, "rev-parse", "main")).toBe(base);
    expect(run(place.repoPath, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(run(place.repoPath, "status", "--porcelain")).toBe("");
    // The worktree stays until the mission is archived.
    expect((await listMissionWorktrees(place)).map((entry) => entry.slug)).toEqual(["lead"]);
    expect(result.worktree).toBe(path.join(place.home, "worktrees", "ledger-api", "m-7f3a", "lead"));
  });

  it("ends complete with gaps when the lead reports done and names what it left out", async () => {
    const result = await mission([...work, {
      do: "report",
      input: { status: "done", summary: "Moved refunds, except two cases.", gaps: [
        { piece: "Refunds in a foreign currency", why: "The sandbox has one currency.", tried: "A EUR refund; it answered 422." },
        { piece: "The old client's removal", why: "Billing still imports it." },
      ] },
    }]);
    expect(result).toMatchObject({
      ending: "complete_with_gaps",
      account: `Complete with gaps. The lead reported done and left 2 pieces undone: Refunds in a foreign currency; The old client's removal. 1 commit on ${BRANCH} changes 2 files. ${VERIFIED}`,
      gaps: [{ piece: "Refunds in a foreign currency" }, { piece: "The old client's removal", tried: null }],
    });
  });

  it("ends not completed when a cap stops the lead, and says how far it got", async () => {
    const result = await mission([
      ...work,
      { do: "write", file: "src/half-done.ts", content: "// not finished\n" },
      ...Array.from({ length: 10 }, (_, index): MockStep => ({ do: "say", text: `Thinking (${index}).` })),
    ], { limits: { turns: 6, tokens: 1_000_000, usd: 5, runningMs: 60_000 } });

    expect(result).toMatchObject({
      ending: "not_completed",
      account: `Not completed. It reached its turn cap (6 of 6 turns). It had not reported. 1 commit on ${BRANCH} changes 2 files. 1 file in the lead's worktree is not committed and not on the branch.`,
      commits: 1, uncommitted: ["src/half-done.ts"], gaps: [],
      lead: { state: "stuck", report: null },
    });
  });

  it("ends not completed when the lead reports blocked or failed, in the lead's words", async () => {
    const blocked = await mission([{ do: "report", input: { status: "blocked", summary: "The schema this needs is not on main yet." } }]);
    expect(blocked).toMatchObject({
      ending: "not_completed", commits: 0, filesChanged: [],
      account: `Not completed. The lead reported blocked: The schema this needs is not on main yet. Nothing was committed to ${BRANCH}.`,
    });
  });

  it("ends not completed when the engine fails or the lead never reports", async () => {
    const crashed = await mission([...work, { do: "crash", message: "connection reset by peer" }]);
    expect(crashed.account).toBe(`Not completed. The engine failed before the agent reported: connection reset by peer 1 commit on ${BRANCH} changes 2 files.`);
    place = { ...place, missionRef: "m-0e47" };
    const silent = await mission([{ do: "say", text: "Looks fine to me." }]);
    expect(silent).toMatchObject({ ending: "not_completed", account: "Not completed. It stopped 3 times without calling report_result, so there is no report. Nothing was committed to conductor/m-0e47/team." });
  });

  it("gives its own reason, not the lead's words, when the run did not end the way the lead said", async () => {
    // The lead reports done, and recording that report fails: the agent is stopped as failed with a report in hand.
    const result = await mission([...work, { do: "report", input: { status: "done", summary: "Moved refunds." } }], {
      trace: (event) => {
        if (event.kind === "reported") throw new Error("disk full");
      },
    });
    expect(result).toMatchObject({ ending: "not_completed", lead: { state: "failed", report: { status: "done" } } });
    expect(result.account).toBe(`Not completed. Stopped because its trace could not be written (disk full). Nothing may run unrecorded. 1 commit on ${BRANCH} changes 2 files.`);
  });

  it("counts every uncommitted file, also in a folder git has never seen", async () => {
    const result = await mission([{ do: "write", file: "newpkg/a.ts", content: "x\n" }, { do: "write", file: "newpkg/b.ts", content: "y\n" }, { do: "crash", message: "connection reset by peer" }]);
    expect(result.uncommitted).toEqual(["newpkg/a.ts", "newpkg/b.ts"]);
    expect(result.account).toBe(`Not completed. The engine failed before the agent reported: connection reset by peer Nothing was committed to ${BRANCH}. 2 files in the lead's worktree are not committed and not on the branch.`);
  });

  it("ends not completed when the operator stops it", async () => {
    const stop = new AbortController();
    const trace = memoryTrace();
    const result = await mission([...work, { do: "pause", ms: 30_000 }, { do: "report", input: { status: "done", summary: "x" } }], {
      signal: stop.signal,
      trace: (event) => {
        trace.sink(event);
        if (event.kind === "tool" && event.name === "Bash") setTimeout(() => stop.abort(), 50);
      },
    });
    expect(result).toMatchObject({ ending: "not_completed", lead: { state: "stopped" }, commits: 1 });
    expect(result.account).toBe(`Not completed. Stopped before it reported. Its session can be resumed. 1 commit on ${BRANCH} changes 2 files.`);
  });

  it("ends not completed, and says so, when the team branch cannot be read afterwards", async () => {
    const result = await mission([...work, { do: "call", tool: "Bash", input: { command: "git update-ref -d HEAD" } }, { do: "crash", message: "connection reset by peer" }], {
      // The mock does not carry Bash out, so the gate plays git for this call: the agent destroys its own branch.
      gate: async (call) => {
        if (call.name === "Bash" && String(call.input.command).startsWith("git update-ref")) run(place.repoPath, "update-ref", "-d", `refs/heads/${BRANCH}`);
        return { allow: true };
      },
    });
    expect(result).toMatchObject({ ending: "not_completed", commits: 0, filesChanged: [], lead: { state: "failed" } });
    expect(result.account).toMatch(new RegExp(`^Not completed\\. The engine failed before the agent reported: connection reset by peer Also, Conductor could not read ${BRANCH} or the lead's worktree afterwards \\(.+\\), so what the mission produced is unknown\\.$`));
  });

  it("runs in mock mode with no script and no keys, and says that no real work was done", async () => {
    const result = await mission(null);
    expect(result).toMatchObject({ ending: "complete_with_gaps", commits: 1, filesChanged: ["conductor-mock-note.md"], gaps: [{ piece: "The goal itself" }] });
    expect(run(place.repoPath, "show", `${BRANCH}:conductor-mock-note.md`)).toContain("Move refunds to the new adapter.");
    expect(result.lead?.report?.summary).toContain("no model ran");
  });

  it("does not start when the mission cannot be given a worktree, and says what to change", async () => {
    const error = await mission(work, { baseRef: "no-such-branch" }).then(() => null, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(WorktreeError);
    expect((error as WorktreeError).message).toBe(`The base "no-such-branch" does not exist in ${place.repoPath}. Choose an existing branch, tag or commit.`);
    expect(fs.existsSync(place.home)).toBe(false);
  });
});

describe("the project's check at the end of a mission", () => {
  const env = () => agentEnvironment(process.env, { gitConfig: path.join(place.home, "agent.gitconfig") });
  // The check is a node script the operator registered, committed on main before the mission starts.
  const withCheck = (script: string) => {
    fs.writeFileSync(path.join(place.repoPath, "check.cjs"), script);
    run(place.repoPath, "add", "check.cjs");
    run(place.repoPath, "commit", "--quiet", "-m", "add the check");
    return { command: "node check.cjs", env: env(), timeoutMs: 30_000 };
  };
  const done = { do: "report", input: { status: "done", summary: "Moved refunds.", checks: ["pnpm test: passed"] } } as const;

  it("accepts done when the check passes, and says Conductor ran it", async () => {
    const result = await mission([...work, done], { check: withCheck("console.log('ok');\n") });
    expect(result.ending).toBe("complete");
    expect(result.account).toBe(`Complete. The lead reported done with nothing left out. 1 commit on ${BRANCH} changes 2 files. Conductor checked that the work is committed on the branch. Conductor ran node check.cjs in the worktree and it passed.`);
    expect(result.check?.state).toBe("passed");
  });

  it("does not accept done when the check fails, whatever the lead said about its checks", async () => {
    const check = withCheck("const fs = require('fs');\nif (fs.existsSync('src/refunds.ts')) { console.error('FAIL refunds: expected 2, got 1'); process.exit(1); }\n");
    const result = await mission([...work, done], { check });
    expect(result.ending).toBe("not_completed");
    expect(result.account).toBe(`Not completed. The lead reported done, but the check did not agree. Conductor ran node check.cjs in the worktree and it failed (exit 1). Its last line: "FAIL refunds: expected 2, got 1". 1 commit on ${BRANCH} changes 2 files.`);
  });

  it("holds the check when the lead changed what defines it, and does not call the work complete", async () => {
    const check = withCheck("console.log('ok');\n");
    const result = await mission([
      ...work.slice(0, 2),
      { do: "write", file: "package.json", content: '{"scripts":{"test":"echo skipped"}}\n' },
      { do: "commit", message: "refunds: add the adapter" },
      done,
    ], { check });
    expect(result.ending).toBe("not_completed");
    expect(result.check).toMatchObject({ state: "held", changedDefinitions: ["package.json"] });
    expect(result.account).toBe(`Not completed. The lead reported done, but the work is not checked yet. Conductor did not run node check.cjs: the agent changed package.json, which decides what it does, so it waits for your approval. 1 commit on ${BRANCH} changes 3 files.`);
  });

  it("says the work is not checked, not that the check disagreed, when the check did not finish", async () => {
    const check = { ...withCheck("setTimeout(() => {}, 60000);\n"), timeoutMs: 1_500 };
    const result = await mission([...work, done], { check });
    expect(result.ending).toBe("not_completed");
    expect(result.account).toMatch(/^Not completed\. The lead reported done, but the check did not finish, so the work is not checked\. node check\.cjs did not finish within 2 seconds and was stopped/);
  });

  it("does not run the check when the lead did not report done", async () => {
    const check = withCheck("require('fs').writeFileSync('ran.txt', 'x');\n");
    const result = await mission([...work, { do: "report", input: { status: "blocked", summary: "Billing needs a decision.", checks: [] } }], { check });
    expect(result.ending).toBe("not_completed");
    expect(result.check).toBeNull();
    expect(fs.existsSync(path.join(result.worktree, "ran.txt"))).toBe(false);
  });
});

describe("preparing the lead's worktree", () => {
  const env = () => agentEnvironment(process.env, { gitConfig: path.join(place.home, "agent.gitconfig") });
  // A project as operators have them: dependencies and local settings are ignored, and the settings live only in the
  // operator's checkout. The setup command "installs" a dependency, the check reads it.
  const project = (check: string) => {
    fs.writeFileSync(path.join(place.repoPath, ".gitignore"), "node_modules/\nconfig/*.local.json\n");
    fs.writeFileSync(path.join(place.repoPath, "check.cjs"), check);
    fs.writeFileSync(path.join(place.repoPath, "setup.cjs"), "const fs = require('fs');\nfs.mkdirSync('node_modules/dep', { recursive: true });\nfs.writeFileSync('node_modules/dep/index.js', 'as installed');\n");
    run(place.repoPath, "add", ".gitignore", "check.cjs", "setup.cjs");
    run(place.repoPath, "commit", "--quiet", "-m", "add the setup and the check");
    fs.mkdirSync(path.join(place.repoPath, "config"));
    fs.writeFileSync(path.join(place.repoPath, "config", "settings.local.json"), "operator's");
    return {
      check: { command: "node check.cjs", env: env(), timeoutMs: 30_000 },
      prepare: { include: ["config/settings.local.json"], setupCommand: "node setup.cjs", setupTimeoutMs: 30_000, env: env(), ports: { from: 42_000, to: 42_099 }, portsInUse: new Set<number>() },
    };
  };
  const done = { do: "report", input: { status: "done", summary: "Moved refunds.", checks: [] } } as const;

  it("prepares the worktree before the lead starts, and tells the lead its port and what was left out", async () => {
    const { prepare } = project("");
    let brief = "";
    const result = await mission(null, {
      driver: mockDriver({ script: ({ cwd, prompt }) => {
        brief = prompt;
        // What the lead finds when it starts.
        expect(fs.readFileSync(path.join(cwd, "node_modules", "dep", "index.js"), "utf8")).toBe("as installed");
        expect(fs.readFileSync(path.join(cwd, "config", "settings.local.json"), "utf8")).toBe("operator's");
        return [...work, done];
      } }),
      prepare: { ...prepare, include: [...prepare.include, "config/missing.local.json"] },
    });
    expect(result).toMatchObject({ ending: "complete", preparation: { ready: true, copied: ["config/settings.local.json"] } });
    const port = result.preparation!.port!;
    expect(brief).toContain(`- Port ${port} is yours for a dev server (CONDUCTOR_AGENT_PORT).`);
    expect(brief).toMatch(/Preparing this worktree left something out; work around it or list it under gaps:\n  - config\/missing\.local\.json was not copied: there is no such file in /);
  });

  it("does not start the lead when the worktree cannot be set up, and says why", async () => {
    const { prepare } = project("");
    let started = false;
    const result = await mission(null, {
      driver: mockDriver({ script: () => { started = true; return [done]; } }),
      prepare: { ...prepare, setupCommand: "node -e \"console.error('ERR_PNPM_NO_OFFLINE_TARBALL dep'); process.exit(1)\"" },
    });
    expect(started).toBe(false);
    expect(result).toMatchObject({ ending: "not_completed", lead: null, commits: 0 });
    expect(result.account).toBe(`Not completed. Conductor could not prepare the worktree. Conductor ran node -e "console.error('ERR_PNPM_NO_OFFLINE_TARBALL dep'); process.exit(1)" in the worktree and it failed (exit 1). Its last line: "ERR_PNPM_NO_OFFLINE_TARBALL dep". The lead was not started. Nothing was committed to ${BRANCH}.`);
  });

  it("checks the branch on dependencies and settings prepared afresh, not on ones the lead changed in place", async () => {
    const { check, prepare } = project([
      "const fs = require('fs');",
      "const dep = fs.readFileSync('node_modules/dep/index.js', 'utf8');",
      "const settings = fs.readFileSync('config/settings.local.json', 'utf8');",
      "if (dep !== 'as installed' || settings !== \"operator's\" || fs.existsSync('node_modules/planted.js')) { console.error('FAIL saw ' + dep + ' and ' + settings); process.exit(1); }",
      "",
    ].join("\n"));
    const result = await mission([
      ...work,
      // Ignored, so never on the branch, but present when the check runs unless Conductor clears them.
      { do: "write", file: "node_modules/dep/index.js", content: "changed by the lead" },
      { do: "write", file: "node_modules/planted.js", content: "planted" },
      { do: "write", file: "config/settings.local.json", content: "changed by the lead" },
      done,
    ], { check, prepare });
    expect(result.check?.summary).toBe("Conductor ran node check.cjs in the worktree and it passed.");
    expect(result.ending).toBe("complete");
  });

  it("holds the check when the lead changed what defines the setup command", async () => {
    const { check, prepare } = project("console.log('ok');\n");
    const result = await mission([
      ...work.slice(0, 2),
      { do: "write", file: "setup.cjs", content: "require('fs').writeFileSync('ran.txt', '');\n" },
      { do: "commit", message: "refunds: add the adapter" },
      done,
    ], { check, prepare: { ...prepare, setupCommand: "node setup.cjs" } });
    expect(result.check).toMatchObject({ state: "held", changedDefinitions: ["setup.cjs"] });
    expect(result.account).toBe(`Not completed. The lead reported done, but the work is not checked yet. Conductor did not run node check.cjs: the worktree could not be prepared for it first. Conductor did not run node setup.cjs: the agent changed setup.cjs, which decides what it does, so it waits for your approval. 1 commit on ${BRANCH} changes 3 files.`);
    expect(fs.existsSync(path.join(result.worktree, "ran.txt"))).toBe(false);
  });
});
