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
const CHECK_SHAPE = `Write it as { command, outcome, note }, with outcome "passed", "failed" or "not_run"; counts and other detail go in note.`;
const GAP_SHAPE = "Write it as { piece, why, tried }: what was left undone, why, and what you tried.";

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

  it("reads a check written as one line, when it is one check with one outcome", () => {
    const lines: [string, string, string, string | null][] = [
      ["pnpm test: passed", "pnpm test", "passed", null],
      ["pnpm test - failed", "pnpm test", "failed", null],
      ["pnpm --filter @app/web build: PASSED.", "pnpm --filter @app/web build", "passed", null],
      ["npm run lint (ok)", "npm run lint", "passed", null],
      ["tsc --noEmit => pass", "tsc --noEmit", "passed", null],
      ["pytest tests/refunds -> 3 errors: failed", "pytest tests/refunds -> 3 errors", "failed", null],
      ["e2e suite: skipped", "e2e suite", "not_run", null],
      ["cargo test: not run", "cargo test", "not_run", null],
      ["go vet ./... – green", "go vet ./...", "passed", null],
      ["integration tests: n/a", "integration tests", "not_run", null],
      ["pnpm test passed", "pnpm test", "passed", null],
      ["pnpm build fails.", "pnpm build", "failed", null],
      ["pnpm test --no-cache passed", "pnpm test --no-cache", "passed", null],
      ["node18 build passed", "node18 build", "passed", null],
      ["pnpm test: passed (42 tests)", "pnpm test", "passed", "42 tests"],
      ["pnpm test: failed (3 of 42, all in refunds.test.ts)", "pnpm test", "failed", "3 of 42, all in refunds.test.ts"],
      ["pnpm test: passed ✅", "pnpm test", "passed", null],
      ["pnpm lint: passing", "pnpm lint", "passed", null],
      ["pnpm build: successful", "pnpm build", "passed", null],
      ["pnpm typecheck passed (0 errors)", "pnpm typecheck", "passed", "0 errors"],
      ["curl /health returns ok: passed", "curl /health returns ok", "passed", null],
      ["pnpm test:unit: passed", "pnpm test:unit", "passed", null],
    ];
    // Under "blocked", so a failed check is not a reason for refusal by itself.
    for (const [sent, command, outcome, note] of lines) {
      expect(accepted({ status: "blocked", summary: "x", checks: [sent] }).checks, sent).toEqual([{ command, outcome, note }]);
    }
  });

  it("reads the other names models give the same fields", () => {
    const report = accepted({
      Status: "done",
      summary: "  Added the endpoint.  ",
      checks_run: [{ name: "pnpm test", result: "Pass", output: "12 passed" }, { check: "manual: opened /refunds in the browser", status: "OK" }],
      Gaps: [{ what: "Rate limiting", reason: "Out of the time I was given", attempted: ["A token bucket in the gateway", "A fixed window in the handler"] }],
      suggestedFollowUps: "Add rate limiting to the endpoint.",
      open_questions: ["  Which team owns the gateway config?  ", ""],
      confidence: 0.8,
      files_changed: ["src/refunds.ts"],
      known_issues: [],
      tests: "none",
    });
    expect(report).toEqual({
      status: "done",
      summary: "Added the endpoint.",
      checks: [{ command: "pnpm test", outcome: "passed", note: "12 passed" }, { command: "manual: opened /refunds in the browser", outcome: "passed", note: null }],
      gaps: [{ piece: "Rate limiting", why: "Out of the time I was given", tried: "A token bucket in the gateway; A fixed window in the handler" }],
      followUps: ["Add rate limiting to the endpoint."],
      questions: ["Which team owns the gateway config?"],
    });
  });

  it("takes the verdict from whichever field holds one, and keeps the sentence beside it as the note", () => {
    expect(accepted({ status: "done", summary: "x", checks: [{ command: "pnpm test", result: "42 tests passed", status: "passed" }] }).checks).toEqual([{ command: "pnpm test", outcome: "passed", note: "42 tests passed" }]);
  });

  it("puts the entries of every spelling of a list together, so none is lost", () => {
    const report = accepted({ status: "blocked", summary: "x", checks: [], checks_run: ["pnpm test: failed"], follow_ups: ["a"], followUps: ["b"], suggested_follow_ups: "c" });
    expect(report.checks).toEqual([{ command: "pnpm test", outcome: "failed", note: null }]);
    expect(report.followUps.sort()).toEqual(["a", "b", "c"]);
  });

  it("reads 'none' in a list of texts as nothing", () => {
    for (const none of ["none", "None.", "N/A", "", "nothing"]) {
      expect(accepted({ status: "done", summary: "x", follow_ups: none, questions: [none] }), none).toMatchObject({ followUps: [], questions: [] });
    }
  });

  it("lets a failed check stand when the agent does not claim to be done", () => {
    expect(accepted({ status: "failed", summary: "Two tests still fail.", checks: ["pnpm test: failed"] }).checks[0].outcome).toBe("failed");
    expect(accepted({ status: "blocked", summary: "Waiting for the schema.", checks: [{ command: "pnpm test", outcome: "failed" }] }).status).toBe("blocked");
  });
});

describe("reports that are refused, with what to fix", () => {
  it("refuses a status that could mean two things, and says what to use instead", () => {
    for (const status of ["partial", "mostly done", "in progress", "success", "ok", "done with gaps", "50%", "constructor", "__proto__", "toString"]) {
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

  it("refuses 'done' beside a failed check, gives the three ways out, and names the check for later", () => {
    const result = parseReport({ status: "done", summary: "All good.", checks: ["pnpm test: passed", { command: "pnpm lint", outcome: "failed", note: "2 errors" }] });
    expect(result).toEqual({
      ok: false,
      problems: [`You reported "done", but the check "pnpm lint" failed. Fix it and report it as passed, or report "failed", or describe what does not work under gaps and leave this check out.`],
      failedChecks: ["pnpm lint"],
    });
    // A failed check hidden under another spelling of the field is still found.
    expect(refused({ status: "done", summary: "x", checks: [], checks_run: ["pnpm test: failed"] })).toHaveLength(1);
    expect(parseReport({ status: "blocked", summary: "x", checks: ["pnpm lint: failed"], gaps: "none" })).toMatchObject({ ok: false, failedChecks: [] });
  });

  it("refuses a one-line check whose last word would say the opposite of the line", () => {
    const misleading = [
      "pnpm test: 3 failed, 10 passed", "pnpm test: not passed", "pnpm build has not passed", "pnpm test: 1 of 42 failed, rest passed",
      "pnpm test: 42 passed, 0 failed", "pnpm test: 0 failed", "No tests failed", "the linter hasn't passed", "tests never passed",
      "12 passed", "pnpm test: all but 2 passed", "pnpm test: passed, lint: failed", "pnpm test passed, pnpm lint failed",
    ];
    for (const line of misleading) {
      for (const status of ["done", "blocked"]) {
        expect(refused({ status, summary: "x", checks: [line] }), line).toEqual([`checks[0] (${JSON.stringify(line)}) does not say plainly how the check ended. ${CHECK_SHAPE}`]);
      }
    }
  });

  it("refuses a check that does not say how it ended", () => {
    for (const line of ["ran the linter", "handles the timeout error", "pnpm test", "pnpm test ✅", "tested manually in the browser", "looks ok"]) {
      expect(refused({ status: "done", summary: "x", checks: [line] }), line).toEqual([`checks[0] (${JSON.stringify(line)}) does not say plainly how the check ended. ${CHECK_SHAPE}`]);
    }
    expect(refused({ status: "done", summary: "x", checks: [{ command: "pnpm test" }] })).toEqual([`checks[0] has no outcome. ${CHECK_SHAPE}`]);
    expect(refused({ status: "done", summary: "x", checks: [{ outcome: "passed" }] })).toEqual([`checks[0] has no command. ${CHECK_SHAPE}`]);
    expect(refused({ status: "done", summary: "x", checks: [{ command: "pnpm test", outcome: "mostly passing" }] })).toEqual([`checks[0] has the outcome "mostly passing". Use "passed", "failed" or "not_run", and put anything else in note.`]);
    expect(refused({ status: "done", summary: "x", checks: [{ command: "pnpm test", outcome: "constructor" }] })).toEqual([`checks[0] has the outcome "constructor". Use "passed", "failed" or "not_run", and put anything else in note.`]);
    expect(refused({ status: "done", summary: "x", checks: [["pnpm test", "passed"], 3] })).toEqual([`checks[0] is not a check. ${CHECK_SHAPE}`, `checks[1] is not a check. ${CHECK_SHAPE}`]);
  });

  it("refuses a gap that does not say what and why", () => {
    expect(refused({ status: "done", summary: "x", gaps: ["did not get to the docs"] })).toEqual([`gaps[0] ("did not get to the docs") does not say why the piece was left undone. ${GAP_SHAPE}`]);
    expect(refused({ status: "done", summary: "x", gaps: [{ piece: "Docs" }] })).toEqual([`gaps[0] does not say why. ${GAP_SHAPE}`]);
    expect(refused({ status: "done", summary: "x", gaps: [{ why: "No time" }] })).toEqual([`gaps[0] does not name the piece that was left undone. ${GAP_SHAPE}`]);
    expect(refused({ status: "done", summary: "x", gaps: [{}] })).toEqual([`gaps[0] does not name the piece that was left undone. ${GAP_SHAPE}`, `gaps[0] does not say why. ${GAP_SHAPE}`]);
  });

  it("refuses work left undone under a name it does not know, instead of dropping it", () => {
    const message = (field: string) => `${JSON.stringify(field)} is not a field of the report, and it reads like work left undone or a problem. Put each one under gaps as { piece, why, tried }, or in the summary if it is neither, and leave this field out.`;
    const leftovers: [string, unknown][] = [
      ["known_issues", ["Foreign currency refunds return 422"]], ["gap", [{ piece: "Docs", why: "No time" }]], ["gaps_left", ["Docs"]],
      ["remaining_work", "The docs page"], ["TODO", ["rate limiting"]], ["limitations", ["single currency only"]], ["not_done", ["docs"]],
      ["unfinished", ["docs"]], ["failures", ["refund.test.ts"]], ["blockers", ["no staging access"]], ["caveats", "Only tested on Windows"],
    ];
    for (const [field, value] of leftovers) expect(refused({ status: "done", summary: "x", [field]: value }), field).toEqual([message(field)]);
    expect(refused({ status: "done", summary: "x", tests_run: ["pnpm test: failed"] })).toEqual([`"tests_run" is not a field of the report. Put each check you ran under checks as { command, outcome, note }, and leave this field out.`]);
    expect(refused({ status: "done", summary: "x", verification: "Ran the suite twice" })).toHaveLength(1);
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

  it("refuses what is too long to read, with the numbers and the field as it was sent", () => {
    expect(refused({ status: "done", summary: "x", checks: [{ command: "pnpm test", outcome: "passed", output: "y".repeat(2001) }] })).toEqual(["checks[0].output has 2001 characters; the most is 2000. Shorten it."]);
    expect(refused({ status: "done", summary: "x", gaps: Array.from({ length: 51 }, () => ({ piece: "p", why: "w" })) })).toEqual(["gaps has 51 entries; the most is 50. Combine related entries."]);
    expect(refused({ status: "done", summary: "x", questions: ["z".repeat(2001)] })).toEqual(["questions[0] has 2001 characters; the most is 2000. Shorten it."]);
  });

  it("names every problem at once, so one more attempt is enough", () => {
    expect(refused({ status: "finished", checks: ["pnpm test"], gaps: [{ piece: "Docs" }], known_issues: ["flaky on CI"] })).toEqual([
      `status must be "done", "blocked" or "failed" (you sent "finished"). If only part of the work is finished, use "done" and list the rest under gaps.`,
      "summary is missing. Say in a few sentences what you did, or why you could not.",
      `checks[0] ("pnpm test") does not say plainly how the check ended. ${CHECK_SHAPE}`,
      `gaps[0] does not say why. ${GAP_SHAPE}`,
      `"known_issues" is not a field of the report, and it reads like work left undone or a problem. Put each one under gaps as { piece, why, tried }, or in the summary if it is neither, and leave this field out.`,
    ]);
  });
});
