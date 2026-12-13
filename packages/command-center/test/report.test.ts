import { describe, expect, it } from "vitest";
import { parseReport, type Report } from "../src/report.js";

const accepted = (input: unknown): Report => {
  const result = parseReport(input);
  expect(result, JSON.stringify(input)).toMatchObject({ ok: true });
  return (result as { ok: true; report: Report }).report;
};
const refused = (input: unknown): string[] => {
  const result = parseReport(input);
  expect(result.ok, JSON.stringify(input)).toBe(false);
  return (result as { ok: false; problems: string[] }).problems;
};

describe("reports that are accepted", () => {
  it("takes the report exactly as specified", () => {
    expect(accepted({
      status: "done",
      summary: "Moved refunds to the new adapter and covered partial refunds with tests.",
      checks: [{ command: "pnpm test --filter payments", outcome: "passed", note: "41 tests" }, { command: "pnpm lint", outcome: "not_run" }],
      gaps: [{ piece: "Refunds in a foreign currency", why: "The sandbox account has no second currency.", tried: "Asked the adapter for a EUR refund; it answered 422." }],
      follow_ups: ["Remove the old refund client once nothing imports it."],
      questions: ["Should a refund over the original amount be refused or capped?"],
    })).toEqual({
      status: "done",
      summary: "Moved refunds to the new adapter and covered partial refunds with tests.",
      checks: [{ command: "pnpm test --filter payments", outcome: "passed", note: "41 tests" }, { command: "pnpm lint", outcome: "not_run", note: null }],
      gaps: [{ piece: "Refunds in a foreign currency", why: "The sandbox account has no second currency.", tried: "Asked the adapter for a EUR refund; it answered 422." }],
      followUps: ["Remove the old refund client once nothing imports it."],
      questions: ["Should a refund over the original amount be refused or capped?"],
    });
  });

  it("needs only a status and a summary", () => {
    expect(accepted({ status: "done", summary: "Renamed the flag." })).toEqual({ status: "done", summary: "Renamed the flag.", checks: [], gaps: [], followUps: [], questions: [] });
    expect(accepted({ status: "blocked", summary: "The migration needs a database I am not allowed to reach.", checks: null, gaps: [], questions: [] }).status).toBe("blocked");
    expect(accepted({ status: "failed", summary: "The build breaks on main before my change; I could not get a green run." }).status).toBe("failed");
  });

  it("reads a status whatever its case or spelling, when the meaning is plain", () => {
    const cases: [string, string][] = [["Done", "done"], [" DONE ", "done"], ["complete", "done"], ["Completed", "done"], ["BLOCKED", "blocked"], ["stuck", "blocked"], ["Failed", "failed"], ["failure", "failed"], ["fail", "failed"]];
    for (const [sent, read] of cases) expect(accepted({ status: sent, summary: "x" }).status, sent).toBe(read);
  });

  it("reads a check written as one line", () => {
    const lines: [string, string, string][] = [
      ["pnpm test: passed", "pnpm test", "passed"],
      ["pnpm test - failed", "pnpm test", "failed"],
      ["pnpm --filter @app/web build: PASSED.", "pnpm --filter @app/web build", "passed"],
      ["npm run lint (ok)", "npm run lint", "passed"],
      ["tsc --noEmit => pass", "tsc --noEmit", "passed"],
      ["pytest tests/refunds -> 3 errors: failed", "pytest tests/refunds -> 3 errors", "failed"],
      ["e2e suite: skipped", "e2e suite", "not_run"],
      ["cargo test: not run", "cargo test", "not_run"],
      ["go vet ./... – green", "go vet ./...", "passed"],
      ["pnpm test passed", "pnpm test", "passed"],
      ["pnpm build fails.", "pnpm build", "failed"],
      ["integration tests: n/a", "integration tests", "not_run"],
    ];
    for (const [sent, command, outcome] of lines) {
      expect(accepted({ status: "blocked", summary: "x", checks: [sent] }).checks, sent).toEqual([{ command, outcome, note: null }]);
    }
  });

  it("reads the other names models give the same fields", () => {
    const report = accepted({
      status: "done",
      summary: "  Added the endpoint.  ",
      checks_run: [{ name: "pnpm test", result: "Pass", output: "12 passed" }, { check: "manual: opened /refunds in the browser", status: "OK" }],
      gaps: [{ what: "Rate limiting", reason: "Out of the time I was given", attempted: "" }],
      suggestedFollowUps: "Add rate limiting to the endpoint.",
      open_questions: ["  Which team owns the gateway config?  ", ""],
      confidence: 0.8,
      files_changed: ["src/refunds.ts"],
    });
    expect(report).toEqual({
      status: "done",
      summary: "Added the endpoint.",
      checks: [{ command: "pnpm test", outcome: "passed", note: "12 passed" }, { command: "manual: opened /refunds in the browser", outcome: "passed", note: null }],
      gaps: [{ piece: "Rate limiting", why: "Out of the time I was given", tried: null }],
      followUps: ["Add rate limiting to the endpoint."],
      questions: ["Which team owns the gateway config?"],
    });
  });

  it("reads 'none' in a list of texts as nothing", () => {
    for (const none of ["none", "None.", "N/A", "", "nothing"]) {
      expect(accepted({ status: "done", summary: "x", follow_ups: none, questions: none }), none).toMatchObject({ followUps: [], questions: [] });
    }
  });

  it("lets a failed check stand when the agent does not claim to be done", () => {
    expect(accepted({ status: "failed", summary: "Two tests still fail.", checks: ["pnpm test: failed"] }).checks[0].outcome).toBe("failed");
    expect(accepted({ status: "blocked", summary: "Waiting for the schema.", checks: [{ command: "pnpm test", outcome: "failed" }] }).status).toBe("blocked");
  });
});

describe("reports that are refused, with what to fix", () => {
  it("refuses a status that could mean two things, and says what to use instead", () => {
    for (const status of ["partial", "mostly done", "in progress", "success", "ok", "done with gaps", "50%"]) {
      expect(refused({ status, summary: "x" }), status).toEqual([`status must be "done", "blocked" or "failed" (you sent ${JSON.stringify(status)}). If only part of the work is finished, use "done" and list the rest under gaps.`]);
    }
    for (const status of [undefined, null, "", "  ", true, 1, ["done"]]) {
      expect(refused({ status, summary: "x" }), String(status)).toEqual([`status is missing. Set it to "done", "blocked" or "failed".`]);
    }
  });

  it("refuses a report without a summary", () => {
    for (const summary of [undefined, "", "   ", null, 42, ["done it"]]) {
      expect(refused({ status: "done", summary })).toEqual(["summary is missing. Say in a few sentences what you did, or why you could not."]);
    }
    expect(refused({ status: "done", summary: "x".repeat(4001) })).toEqual(["summary has 4001 characters; the most is 4000. Shorten it."]);
  });

  it("refuses 'done' beside a failed check, and gives the three ways out", () => {
    expect(refused({ status: "done", summary: "All good.", checks: ["pnpm test: passed", { command: "pnpm lint", outcome: "failed", note: "2 errors" }] })).toEqual([
      `You reported "done", but the check "pnpm lint" failed. Fix it and report again, or name the piece it belongs to under gaps and take the check out, or report "failed".`,
    ]);
  });

  it("refuses a check that does not say how it ended", () => {
    const shape = `Write it as { command, outcome }, with outcome "passed", "failed" or "not_run".`;
    expect(refused({ status: "done", summary: "x", checks: ["ran the linter"] })).toEqual([`checks[0] ("ran the linter") does not say how the check ended. ${shape}`]);
    expect(refused({ status: "done", summary: "x", checks: ["handles the timeout error"] })).toEqual([`checks[0] ("handles the timeout error") does not say how the check ended. ${shape}`]);
    expect(refused({ status: "done", summary: "x", checks: [{ command: "pnpm test" }] })).toEqual([`checks[0] has no outcome. ${shape}`]);
    expect(refused({ status: "done", summary: "x", checks: [{ outcome: "passed" }] })).toEqual([`checks[0] has no command. ${shape}`]);
    expect(refused({ status: "done", summary: "x", checks: [{ command: "pnpm test", outcome: "mostly passing" }] })).toEqual([`checks[0] has the outcome "mostly passing". Use "passed", "failed" or "not_run", and put anything else in note.`]);
    expect(refused({ status: "done", summary: "x", checks: [["pnpm test", "passed"], 3] })).toEqual([`checks[0] is not a check. ${shape}`, `checks[1] is not a check. ${shape}`]);
  });

  it("refuses a gap that does not say what and why", () => {
    const shape = "Write it as { piece, why, tried }: what was left undone, why, and what you tried.";
    expect(refused({ status: "done", summary: "x", gaps: ["did not get to the docs"] })).toEqual([`gaps[0] ("did not get to the docs") does not say why the piece was left undone. ${shape}`]);
    expect(refused({ status: "done", summary: "x", gaps: [{ piece: "Docs" }] })).toEqual([`gaps[0] does not say why. ${shape}`]);
    expect(refused({ status: "done", summary: "x", gaps: [{ why: "No time" }] })).toEqual([`gaps[0] does not name the piece that was left undone. ${shape}`]);
    expect(refused({ status: "done", summary: "x", gaps: [{}] })).toEqual([`gaps[0] does not name the piece that was left undone. ${shape}`, `gaps[0] does not say why. ${shape}`]);
  });

  it("refuses a field of the wrong kind", () => {
    expect(refused("Done! Everything works.")).toEqual(["Send the report as separate fields (status, summary, checks, gaps, follow_ups, questions), not as one piece of text."]);
    expect(refused(null)).toHaveLength(1);
    expect(refused([{ status: "done", summary: "x" }])).toHaveLength(1);
    expect(refused({ status: "done", summary: "x", checks: "pnpm test passed" })).toEqual([`checks must be a list (you sent the text "pnpm test passed"). Send [] when there is nothing to list.`]);
    expect(refused({ status: "done", summary: "x", gaps: { piece: "Docs", why: "No time" } })).toEqual(["gaps must be a list. Send [] when there is nothing to list."]);
    expect(refused({ status: "done", summary: "x", questions: [{ q: "Which team?" }] })).toEqual(["questions[0] must be plain text."]);
    expect(refused({ status: "done", summary: "x", follow_ups: 3 })).toEqual(["follow_ups must be a list. Send [] when there is nothing to list."]);
  });

  it("refuses what is too long to read, with the numbers", () => {
    expect(refused({ status: "done", summary: "x", checks: [{ command: "pnpm test", outcome: "passed", note: "y".repeat(2001) }] })).toEqual(["checks[0].note has 2001 characters; the most is 2000. Shorten it."]);
    expect(refused({ status: "done", summary: "x", gaps: Array.from({ length: 51 }, () => ({ piece: "p", why: "w" })) })).toEqual(["gaps has 51 entries; the most is 50. Combine related entries."]);
    expect(refused({ status: "done", summary: "x", questions: ["z".repeat(2001)] })).toEqual(["questions[0] has 2001 characters; the most is 2000. Shorten it."]);
  });

  it("names every problem at once, so one more attempt is enough", () => {
    expect(refused({ status: "finished", checks: ["pnpm test"], gaps: [{ piece: "Docs" }] })).toEqual([
      `status must be "done", "blocked" or "failed" (you sent "finished"). If only part of the work is finished, use "done" and list the rest under gaps.`,
      "summary is missing. Say in a few sentences what you did, or why you could not.",
      `checks[0] ("pnpm test") does not say how the check ended. Write it as { command, outcome }, with outcome "passed", "failed" or "not_run".`,
      "gaps[0] does not say why. Write it as { piece, why, tried }: what was left undone, why, and what you tried.",
    ]);
  });
});
