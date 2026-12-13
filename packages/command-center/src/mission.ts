import { runCheck, type CheckResult } from "./check.js";
import { GitError, git } from "./git.js";
import type { AgentDriver, GateDecision, ToolCall } from "./driver.js";
import type { ReportGap } from "./report.js";
import { runAgent, type AgentLimits, type AgentOutcome } from "./run-agent.js";
import type { TraceSink } from "./trace.js";
import { clearIgnored, prepareWorktree, type PreparationResult } from "./prepare.js";
import { createLeadWorktree, type MissionPlace } from "./worktrees.js";

/**
 * A mission of one agent: the lead, in its own worktree, on the team branch. This is phase 1 of
 * docs/command-center/ARCHITECTURE.md section 10; the tree of workers grows from here in phase 2.
 *
 * Every mission ends with an account. There are three endings and no fourth (section 4), and the account is written
 * by Conductor from what is in the repository and the trace, not copied from what the agent says about itself.
 */

export type MissionEnding = "complete" | "complete_with_gaps" | "not_completed";

export type MissionRequest = {
  place: MissionPlace;
  /** The branch, tag or commit the operator chose to start from. */
  baseRef: string;
  goal: string;
  driver: AgentDriver;
  gate: (call: ToolCall) => Promise<GateDecision>;
  limits: AgentLimits;
  trace: TraceSink;
  signal?: AbortSignal;
  /**
   * The project's check, run by Conductor in the lead's worktree when the lead reports done. Without it the account
   * says the checks are the lead's word.
   */
  check?: { command: string; env: Record<string, string>; timeoutMs: number };
  /**
   * How to prepare the lead's worktree before it starts (section 3). With it, the check also runs on a worktree
   * prepared again: ignored files cleared, the include list copied afresh and the setup command run, so that it tests
   * what the branch holds and not dependencies the agent may have changed in place.
   */
  prepare?: {
    include: string[];
    setupCommand: string | null;
    setupTimeoutMs: number;
    /** The scrubbed environment from agentEnvironment. */
    env: Record<string, string>;
    ports: { from: number; to: number };
    portsInUse: ReadonlySet<number>;
  };
};

export type MissionResult = {
  ending: MissionEnding;
  /** Conductor's own summary of how the mission ended and what is on the team branch. */
  account: string;
  /** The lead's run, or null when its worktree could not be prepared and it was not started. */
  lead: AgentOutcome | null;
  /** The team branch. It is left in place for the operator to merge; nothing is merged or pushed. */
  branch: string;
  worktree: string;
  baseCommit: string;
  headCommit: string;
  /** Commits on the team branch that the base does not have. */
  commits: number;
  filesChanged: string[];
  /** Files in the lead's worktree that are not committed, and so are not on the team branch. */
  uncommitted: string[];
  gaps: ReportGap[];
  /** What came of the project's check, or null when there was none to run or the lead did not report done. */
  check: CheckResult | null;
  /** How the lead's worktree was prepared, or null when the mission was given nothing to prepare. */
  preparation: PreparationResult | null;
};

/** Throws a WorktreeError, with what to change, when the mission cannot be given a worktree. */
export async function runMission(request: MissionRequest): Promise<MissionResult> {
  const lead = await createLeadWorktree(request.place, request.baseRef);
  const prepare = request.prepare;
  const preparation = prepare
    ? await prepareWorktree({ repoPath: request.place.repoPath, worktree: lead.path, baseCommit: lead.baseCommit, ...prepare, signal: request.signal })
    : null;
  if (preparation && !preparation.ready) {
    // An agent in a worktree without its dependencies would spend the plan on errors it cannot fix.
    const account = `Not completed. ${preparation.summary} The lead was not started. Nothing was committed to ${lead.branch}.`;
    return { ending: "not_completed", account, lead: null, branch: lead.branch, worktree: lead.path, baseCommit: lead.baseCommit, headCommit: lead.baseCommit, commits: 0, filesChanged: [], uncommitted: [], gaps: [], check: null, preparation };
  }
  const outcome = await runAgent({
    slug: lead.slug, cwd: lead.path, branch: lead.branch, goal: request.goal,
    driver: request.driver, gate: request.gate, limits: request.limits, trace: request.trace, signal: request.signal,
    prepared: preparation ? { port: preparation.port, notes: preparation.notes } : undefined,
  });

  const gaps = outcome.report?.gaps ?? [];
  const lines = (output: string) => output.split(/\r?\n/).filter(Boolean);
  let headCommit: string;
  let commits: number;
  let filesChanged: string[];
  let uncommitted: string[];
  try {
    headCommit = await git(request.place.repoPath, ["rev-parse", "--verify", `refs/heads/${lead.branch}`]);
    commits = Number(await git(request.place.repoPath, ["rev-list", "--count", `${lead.baseCommit}..${headCommit}`]));
    filesChanged = lines(await git(request.place.repoPath, ["diff", "--name-only", lead.baseCommit, headCommit]));
    uncommitted = lines(await git(lead.path, ["status", "--porcelain", "--untracked-files=all"])).map((line) => line.slice(3));
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    // The branch or the worktree is gone or unreadable, so nothing the lead said about it can be checked.
    const account = `Not completed. ${outcome.report && outcome.report.status === outcome.state ? `The lead reported ${outcome.report.status}, but` : `${outcome.reason} Also,`} Conductor could not read ${lead.branch} or the lead's worktree afterwards (${error.stderr.trim().split(/\r?\n/).pop() || "git gave no message"}), so what the mission produced is unknown.`;
    return { ending: "not_completed", account, lead: outcome, branch: lead.branch, worktree: lead.path, baseCommit: lead.baseCommit, headCommit: lead.baseCommit, commits: 0, filesChanged: [], uncommitted: [], gaps, check: null, preparation };
  }

  // "Done" is accepted only if the project's check passes. "Complete" means Conductor's checks passed (section 4), so a
  // check that was held, stopped or never ran leaves the mission not completed, with the account saying why.
  const check = outcome.state === "done" && request.check
    ? await checkLead(request, lead.path, lead.baseCommit, preparation)
    : null;
  const checkFailed = check !== null && check.state !== "passed";
  const ending: MissionEnding = outcome.state !== "done" || checkFailed ? "not_completed" : gaps.length > 0 ? "complete_with_gaps" : "complete";
  const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  const onBranch = commits === 0
    ? `Nothing was committed to ${lead.branch}.`
    : `${count(commits, "commit", "commits")} on ${lead.branch} ${commits === 1 ? "changes" : "change"} ${count(filesChanged.length, "file", "files")}.`;
  const left = uncommitted.length === 0 ? "" : ` ${count(uncommitted.length, "file", "files")} in the lead's worktree ${uncommitted.length === 1 ? "is" : "are"} not committed and not on the branch.`;
  // What Conductor itself established, so "complete" is not read as more than it is.
  const verified = check === null
    ? "Conductor checked that the work is committed on the branch; it has not run the project's checks itself."
    : `Conductor checked that the work is committed on the branch. ${check.summary}`;
  // The lead's own words are used only when the run ended the way the lead said. Otherwise the reason is Conductor's.
  const how = checkFailed
    ? `The lead reported done, ${checkWords(check)} ${check.summary}`
    : outcome.report && outcome.report.status === outcome.state ? `The lead reported ${outcome.report.status}: ${outcome.report.summary}` : outcome.reason;
  const account = ending === "complete"
    ? `Complete. The lead reported done with nothing left out. ${onBranch} ${verified}`
    : ending === "complete_with_gaps"
      ? `Complete with gaps. The lead reported done and left ${count(gaps.length, "piece", "pieces")} undone: ${gaps.map((gap) => gap.piece).join("; ")}. ${onBranch} ${verified}`
      : `Not completed. ${how} ${onBranch}${left}`;

  return { ending, account, lead: outcome, branch: lead.branch, worktree: lead.path, baseCommit: lead.baseCommit, headCommit, commits, filesChanged, uncommitted, gaps, check, preparation };
}

/**
 * Runs the project's check in the lead's worktree. When the mission prepares worktrees, the check runs on one prepared
 * again from a clean state, as a new worktree would be: what the check needs comes from the branch and from the
 * operator's setup command, not from ignored files the agent left or changed.
 */
async function checkLead(request: MissionRequest, worktree: string, baseCommit: string, preparation: PreparationResult | null): Promise<CheckResult> {
  const check = request.check!;
  if (!request.prepare || !preparation) return runCheck({ worktree, baseCommit, ...check, signal: request.signal });
  const notRun = (summary: string): CheckResult => ({ state: "not_started", command: check.command, exitCode: null, output: "", durationMs: 0, changedDefinitions: [], summary });
  let cleared: Awaited<ReturnType<typeof clearIgnored>>;
  try {
    cleared = await clearIgnored(worktree, preparation.copied);
  } catch (error) {
    return notRun(`Conductor did not run ${check.command}: it could not list the worktree's ignored files to clear them (${error instanceof GitError ? error.stderr.trim().split(/\r?\n/).pop() || "git gave no message" : String(error)}).`);
  }
  if (cleared.problems.length > 0) {
    return notRun(`Conductor did not run ${check.command}: it could not clear the worktree's ignored files first, so the check would not run on what the branch holds. ${cleared.problems.join(" ")}`);
  }
  const again = await prepareWorktree({ repoPath: request.place.repoPath, worktree, baseCommit, ...request.prepare, port: preparation.port, signal: request.signal });
  if (!again.ready) {
    const setup = again.setup!;
    // A held or stopped setup is the check's state too: the same files decide both, and the same stop ends both.
    const state = setup.state === "held" || setup.state === "stopped" ? setup.state : "not_started";
    return { ...notRun(`Conductor did not run ${check.command}: the worktree could not be prepared for it first. ${setup.summary}`), state, changedDefinitions: setup.changedDefinitions };
  }
  return runCheck({
    worktree, baseCommit, ...check, env: { ...check.env, ...(again.port === null ? {} : { CONDUCTOR_AGENT_PORT: String(again.port) }) },
    signal: request.signal, ignoredByConductor: true, preparedFiles: again.copied,
  });
}

/** How the lead's "done" and the check's result relate, for a check that did not pass. */
function checkWords(check: CheckResult): string {
  switch (check.state) {
    case "failed":
      return "but the check did not agree.";
    case "held":
      return "but the work is not checked yet.";
    case "timed_out":
    case "stopped":
      return "but the check did not finish, so the work is not checked.";
    default:
      return "but the check could not run, so the work is not checked.";
  }
}
