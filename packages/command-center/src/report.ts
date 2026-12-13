/**
 * An agent's final report (docs/command-center/ARCHITECTURE.md section 6). A parent, and in the end the operator,
 * sees only this, so its shape is fixed. A model writes it, so it is read generously where the meaning is plain
 * (letter case, a few spellings of the same field, a check written as one line) and refused where it is not, with
 * everything to fix named at once so the next attempt can succeed.
 */

export type ReportStatus = "done" | "blocked" | "failed";
export type CheckOutcome = "passed" | "failed" | "not_run";

export type ReportCheck = { command: string; outcome: CheckOutcome; note: string | null };
/** A piece of the goal left undone: what it was, why, and what was tried. A gap cannot be dropped on the way up. */
export type ReportGap = { piece: string; why: string; tried: string | null };

export type Report = {
  status: ReportStatus;
  summary: string;
  checks: ReportCheck[];
  gaps: ReportGap[];
  /** Work the agent suggests for later. Only the operator turns one into a goal. */
  followUps: string[];
  questions: string[];
};

export type ReportResult = { ok: true; report: Report } | { ok: false; problems: string[] };

const MAX_SUMMARY = 4000;
const MAX_TEXT = 2000;
const MAX_ITEMS = 50;

const STATUSES: Record<string, ReportStatus> = { done: "done", complete: "done", completed: "done", blocked: "blocked", stuck: "blocked", failed: "failed", fail: "failed", failure: "failed" };
const OUTCOMES: Record<string, CheckOutcome> = {
  passed: "passed", pass: "passed", passes: "passed", ok: "passed", green: "passed", success: "passed", succeeded: "passed",
  failed: "failed", fail: "failed", fails: "failed", failing: "failed", red: "failed", error: "failed", errored: "failed",
  not_run: "not_run", "not run": "not_run", notrun: "not_run", skipped: "not_run", "n/a": "not_run", "not applicable": "not_run",
};
const OUTCOME_WORDS = Object.keys(OUTCOMES).sort((a, b) => b.length - a.length).map((word) => word.replace("/", "\\/")).join("|");
/** "pnpm test: passed", "pnpm test - failed", "pnpm lint (ok)", "tsc => passed". */
const CHECK_LINE = new RegExp(`^(.+?)\\s*(?::|=>|->|\\s-|\\s\\u2013|\\s\\u2014|\\()\\s*(${OUTCOME_WORDS})\\)?\\.?$`, "i");
/** "pnpm test passed": only the two plain verbs, because a looser word ("ok", "error") can be the end of a command. */
const CHECK_PLAIN = /^(.+?)\s+(passed|passes|failed|fails)\.?$/i;

export function parseReport(input: unknown): ReportResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, problems: ["Send the report as separate fields (status, summary, checks, gaps, follow_ups, questions), not as one piece of text."] };
  }
  const fields = input as Record<string, unknown>;
  const problems: string[] = [];

  let status: ReportStatus | null = null;
  const sentStatus = fields.status;
  if (typeof sentStatus !== "string" || sentStatus.trim() === "") {
    problems.push(`status is missing. Set it to "done", "blocked" or "failed".`);
  } else {
    status = STATUSES[sentStatus.trim().toLowerCase()] ?? null;
    if (!status) problems.push(`status must be "done", "blocked" or "failed" (you sent ${JSON.stringify(shorten(sentStatus))}). If only part of the work is finished, use "done" and list the rest under gaps.`);
  }

  let summary = "";
  if (typeof fields.summary !== "string" || fields.summary.trim() === "") {
    problems.push("summary is missing. Say in a few sentences what you did, or why you could not.");
  } else {
    summary = fields.summary.trim();
    if (summary.length > MAX_SUMMARY) problems.push(`summary has ${summary.length} characters; the most is ${MAX_SUMMARY}. Shorten it.`);
  }

  const checks: ReportCheck[] = [];
  for (const [index, item] of list(fields, ["checks", "checks_run", "checksRun"], problems)) {
    const check = readCheck(item, `checks[${index}]`, problems);
    if (check) checks.push(check);
  }

  const gaps: ReportGap[] = [];
  for (const [index, item] of list(fields, ["gaps"], problems)) {
    const gap = readGap(item, `gaps[${index}]`, problems);
    if (gap) gaps.push(gap);
  }

  const followUps = texts(fields, ["follow_ups", "followUps", "suggested_follow_ups", "suggestedFollowUps", "followups"], problems);
  const questions = texts(fields, ["questions", "open_questions", "openQuestions"], problems);

  if (status === "done") {
    for (const check of checks.filter((entry) => entry.outcome === "failed")) {
      problems.push(`You reported "done", but the check ${JSON.stringify(shorten(check.command))} failed. Fix it and report again, or name the piece it belongs to under gaps and take the check out, or report "failed".`);
    }
  }

  if (problems.length > 0 || !status) return { ok: false, problems };
  return { ok: true, report: { status, summary, checks, gaps, followUps, questions } };
}

function readCheck(item: unknown, where: string, problems: string[]): ReportCheck | null {
  const shape = `Write it as { command, outcome }, with outcome "passed", "failed" or "not_run".`;
  if (typeof item === "string") {
    const line = CHECK_LINE.exec(item.trim()) ?? CHECK_PLAIN.exec(item.trim());
    if (!line) {
      problems.push(`${where} (${JSON.stringify(shorten(item))}) does not say how the check ended. ${shape}`);
      return null;
    }
    return bounded({ command: line[1].trim(), outcome: OUTCOMES[line[2].toLowerCase()], note: null }, where, problems);
  }
  if (typeof item !== "object" || item === null || Array.isArray(item)) {
    problems.push(`${where} is not a check. ${shape}`);
    return null;
  }
  const fields = item as Record<string, unknown>;
  const command = text(fields, ["command", "name", "check"]);
  const sentOutcome = text(fields, ["outcome", "result", "status"]);
  const outcome = sentOutcome === null ? undefined : OUTCOMES[sentOutcome.toLowerCase()];
  if (!command) problems.push(`${where} has no command. ${shape}`);
  if (sentOutcome === null) problems.push(`${where} has no outcome. ${shape}`);
  else if (!outcome) problems.push(`${where} has the outcome ${JSON.stringify(shorten(sentOutcome))}. Use "passed", "failed" or "not_run", and put anything else in note.`);
  if (!command || !outcome) return null;
  return bounded({ command, outcome, note: text(fields, ["note", "notes", "output", "detail"]) }, where, problems);
}

function readGap(item: unknown, where: string, problems: string[]): ReportGap | null {
  const shape = "Write it as { piece, why, tried }: what was left undone, why, and what you tried.";
  if (typeof item !== "object" || item === null || Array.isArray(item)) {
    problems.push(`${where}${typeof item === "string" ? ` (${JSON.stringify(shorten(item))})` : ""} does not say why the piece was left undone. ${shape}`);
    return null;
  }
  const fields = item as Record<string, unknown>;
  const piece = text(fields, ["piece", "what", "item", "title"]);
  const why = text(fields, ["why", "reason", "because"]);
  if (!piece) problems.push(`${where} does not name the piece that was left undone. ${shape}`);
  if (!why) problems.push(`${where} does not say why. ${shape}`);
  if (!piece || !why) return null;
  return bounded({ piece, why, tried: text(fields, ["tried", "attempted", "what_was_tried", "whatWasTried"]) }, where, problems);
}

/** The first of `names` that holds a non-empty string. */
function text(fields: Record<string, unknown>, names: string[]): string | null {
  for (const name of names) {
    const value = fields[name];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

/** The entries of an optional list field, numbered. A field that is absent, null or empty is no entries. */
function list(fields: Record<string, unknown>, names: string[], problems: string[]): [number, unknown][] {
  const name = names.find((candidate) => fields[candidate] !== undefined && fields[candidate] !== null);
  if (!name) return [];
  const value = fields[name];
  if (!Array.isArray(value)) {
    problems.push(`${names[0]} must be a list${typeof value === "string" ? ` (you sent the text ${JSON.stringify(shorten(value))})` : ""}. Send [] when there is nothing to list.`);
    return [];
  }
  if (value.length > MAX_ITEMS) {
    problems.push(`${names[0]} has ${value.length} entries; the most is ${MAX_ITEMS}. Combine related entries.`);
    return [];
  }
  return value.map((item, index) => [index, item]);
}

/** An optional list of plain texts. One text alone is read as a list of one, because the meaning is plain. */
function texts(fields: Record<string, unknown>, names: string[], problems: string[]): string[] {
  const name = names.find((candidate) => fields[candidate] !== undefined && fields[candidate] !== null);
  if (name && typeof fields[name] === "string") {
    const single = (fields[name] as string).trim();
    if (single.length > MAX_TEXT) problems.push(`${names[0]} has ${single.length} characters; the most for one entry is ${MAX_TEXT}. Shorten it.`);
    return single === "" || /^(none|n\/a|no|nothing)\.?$/i.test(single) ? [] : [single];
  }
  const found: string[] = [];
  for (const [index, item] of list(fields, names, problems)) {
    if (typeof item !== "string") problems.push(`${names[0]}[${index}] must be plain text.`);
    else if (item.trim().length > MAX_TEXT) problems.push(`${names[0]}[${index}] has ${item.trim().length} characters; the most is ${MAX_TEXT}. Shorten it.`);
    else if (item.trim() !== "") found.push(item.trim());
  }
  return found;
}

function bounded<T extends Record<string, string | null>>(entry: T, where: string, problems: string[]): T | null {
  const tooLong = Object.entries(entry).find(([, value]) => typeof value === "string" && value.length > MAX_TEXT);
  if (!tooLong) return entry;
  problems.push(`${where}.${tooLong[0]} has ${(tooLong[1] as string).length} characters; the most is ${MAX_TEXT}. Shorten it.`);
  return null;
}

function shorten(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 77)}...` : flat;
}
