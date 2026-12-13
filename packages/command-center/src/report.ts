/**
 * An agent's final report (docs/command-center/ARCHITECTURE.md section 6). A parent, and in the end the operator,
 * sees only this, so its shape is fixed. A model writes it, so it is read generously where the meaning is plain
 * (letter case, a few spellings of the same field, a check written as one line) and refused where it is not, with
 * everything to fix named at once so the next attempt can succeed.
 *
 * Nothing is dropped in silence. A field this does not know is ignored only when it cannot be a check or a piece
 * left undone; one that reads like either is refused, because leaving it out would turn "done, except..." into
 * "done".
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

export type ReportResult =
  | { ok: true; report: Report }
  /** `failedChecks`: checks the report itself called failed while claiming "done". A later report has to answer for them. */
  | { ok: false; problems: string[]; failedChecks: string[] };

const MAX_SUMMARY = 4000;
const MAX_TEXT = 2000;
const MAX_ITEMS = 50;

const STATUSES = new Map<string, ReportStatus>([
  ["done", "done"], ["complete", "done"], ["completed", "done"],
  ["blocked", "blocked"], ["stuck", "blocked"],
  ["failed", "failed"], ["fail", "failed"], ["failure", "failed"],
]);
const OUTCOMES = new Map<string, CheckOutcome>([
  ["passed", "passed"], ["pass", "passed"], ["passes", "passed"], ["passing", "passed"], ["ok", "passed"], ["green", "passed"], ["success", "passed"], ["successful", "passed"], ["succeeded", "passed"],
  ["failed", "failed"], ["fail", "failed"], ["fails", "failed"], ["failing", "failed"], ["red", "failed"], ["error", "failed"], ["errored", "failed"],
  ["not_run", "not_run"], ["not run", "not_run"], ["notrun", "not_run"], ["skipped", "not_run"], ["n/a", "not_run"], ["not applicable", "not_run"],
]);
const OUTCOME_WORDS = [...OUTCOMES.keys()].sort((a, b) => b.length - a.length).map((word) => word.replace("/", "\\/")).join("|");
/** "pnpm test: passed", "pnpm test - failed", "pnpm lint (ok)", "tsc => passed". */
const CHECK_LINE = new RegExp(`^(.+?)\\s*(?::|=>|->|\\s-|\\s\\u2013|\\s\\u2014|\\()\\s*(${OUTCOME_WORDS})\\)?$`, "i");
/** "pnpm test passed": only the plain verbs, because a looser word ("ok", "error") can be the end of a command. */
const CHECK_PLAIN = /^(.+?)\s+(passed|passes|failed|fails)$/i;
/** A second verdict inside what would be the command: "3 failed, 10 passed" is not one check with one outcome. */
const VERDICT = /(?<![\w-])(pass|passed|passes|passing|fail|failed|fails|failing)(?![\w-])/i;
/** "not passed", "no tests failed", "0 failed": the last word alone would say the opposite. */
const NEGATION_OR_COUNT = /(?<![\w-])(not|no|never|none|without|zero|\d+)(?![\w-])|n't/i;

const CHECK_SHAPE = `Write it as { command, outcome, note }, with outcome "passed", "failed" or "not_run"; counts and other detail go in note.`;
const GAP_SHAPE = "Write it as { piece, why, tried }: what was left undone, why, and what you tried.";

const TOP_FIELDS = {
  status: ["status"],
  summary: ["summary"],
  checks: ["checks", "checksrun"],
  gaps: ["gaps"],
  followUps: ["followups", "followup", "suggestedfollowups"],
  questions: ["questions", "openquestions"],
};
const KNOWN_TOP = new Set(Object.values(TOP_FIELDS).flat());
/** Names models give to work left undone or to problems, when they do not call them gaps. */
const READS_LIKE_GAP = /gap|issue|todo|remain|undone|notdone|incomplete|unfinished|missing|limitation|caveat|leftout|blocker|fail|problem|broken/;
const READS_LIKE_CHECK = /check|test|verif|validat/;

export function parseReport(input: unknown): ReportResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, problems: ["Send the report as separate fields (status, summary, checks, gaps, follow_ups, questions), not as one piece of text."], failedChecks: [] };
  }
  const fields = named(input as Record<string, unknown>);
  const problems: string[] = [];

  let status: ReportStatus | null = null;
  const sentStatus = text(fields, TOP_FIELDS.status);
  if (!sentStatus) {
    problems.push(`status is missing. Set it to "done", "blocked" or "failed".`);
  } else {
    status = STATUSES.get(sentStatus.value.toLowerCase()) ?? null;
    if (!status) problems.push(`status must be "done", "blocked" or "failed" (you sent ${JSON.stringify(shorten(sentStatus.value))}). If only part of the work is finished, use "done" and list the rest under gaps.`);
  }

  const sentSummary = text(fields, TOP_FIELDS.summary);
  const summary = sentSummary?.value ?? "";
  if (!sentSummary) problems.push("summary is missing. Say in a few sentences what you did, or why you could not.");
  else if (summary.length > MAX_SUMMARY) problems.push(`summary has ${summary.length} characters; the most is ${MAX_SUMMARY}. Shorten it.`);

  const checks: ReportCheck[] = [];
  for (const [index, item] of list(fields, TOP_FIELDS.checks, "checks", problems)) {
    const check = readCheck(item, `checks[${index}]`, problems);
    if (check) checks.push(check);
  }

  const gaps: ReportGap[] = [];
  for (const [index, item] of list(fields, TOP_FIELDS.gaps, "gaps", problems)) {
    const gap = readGap(item, `gaps[${index}]`, problems);
    if (gap) gaps.push(gap);
  }

  const followUps = texts(fields, TOP_FIELDS.followUps, "follow_ups", problems);
  const questions = texts(fields, TOP_FIELDS.questions, "questions", problems);

  for (const [name, entry] of fields) {
    if (KNOWN_TOP.has(name) || isNothing(entry.value)) continue;
    if (READS_LIKE_GAP.test(name)) {
      problems.push(`${JSON.stringify(entry.sent)} is not a field of the report, and it reads like work left undone or a problem. Put each one under gaps as { piece, why, tried }, or in the summary if it is neither, and leave this field out.`);
    } else if (READS_LIKE_CHECK.test(name)) {
      problems.push(`${JSON.stringify(entry.sent)} is not a field of the report. Put each check you ran under checks as { command, outcome, note }, and leave this field out.`);
    }
  }

  const failedChecks = status === "done" ? checks.filter((entry) => entry.outcome === "failed").map((entry) => entry.command) : [];
  for (const command of failedChecks) {
    problems.push(`You reported "done", but the check ${JSON.stringify(shorten(command))} failed. Fix it and report it as passed, or report "failed", or describe what does not work under gaps and leave this check out.`);
  }

  if (problems.length > 0 || !status) return { ok: false, problems, failedChecks };
  return { ok: true, report: { status, summary, checks, gaps, followUps, questions } };
}

function readCheck(item: unknown, where: string, problems: string[]): ReportCheck | null {
  if (typeof item === "string") {
    const check = readCheckLine(item);
    if (!check) {
      problems.push(`${where} (${JSON.stringify(shorten(item))}) does not say plainly how the check ended. ${CHECK_SHAPE}`);
      return null;
    }
    return bounded(check, { command: "command", note: "note" }, where, problems);
  }
  if (typeof item !== "object" || item === null || Array.isArray(item)) {
    problems.push(`${where} is not a check. ${CHECK_SHAPE}`);
    return null;
  }
  const fields = named(item as Record<string, unknown>);
  const command = text(fields, ["command", "name", "check", "cmd"]);
  // A model may put the verdict in one of these and a sentence in another: the one that is a verdict counts.
  const verdicts = ["outcome", "result", "status"].map((name) => text(fields, [name])).filter((entry) => entry !== null);
  const verdict = verdicts.find((entry) => OUTCOMES.has(entry.value.toLowerCase()));
  if (!command) problems.push(`${where} has no command. ${CHECK_SHAPE}`);
  if (verdicts.length === 0) problems.push(`${where} has no outcome. ${CHECK_SHAPE}`);
  else if (!verdict) problems.push(`${where} has the outcome ${JSON.stringify(shorten(verdicts[0].value))}. Use "passed", "failed" or "not_run", and put anything else in note.`);
  if (!command || !verdict) return null;
  const detail = [...verdicts.filter((entry) => entry !== verdict), text(fields, ["note", "notes", "output", "detail", "details"], true)].filter((entry) => entry !== null);
  return bounded(
    { command: command.value, outcome: OUTCOMES.get(verdict.value.toLowerCase())!, note: detail.length > 0 ? detail.map((entry) => entry.value).join(" ") : null },
    { command: command.sent, note: detail[0]?.sent ?? "note" }, where, problems,
  );
}

/** One check written as a line of text, or null when the line cannot be read as one check with one outcome. */
function readCheckLine(sent: string): ReportCheck | null {
  // Marks and full stops after the verdict add nothing: "passed.", "passed ✅".
  const line = sent.trim().replace(/(?:[\s.!✅✔✓❌✖✗]|\uFE0F)+$/u, "");
  const withNote = /^(.*\S)\s*\(([^()]+)\)$/.exec(line);
  const candidates: [string, string | null][] = [[line, null]];
  // "pnpm test: passed (42 tests)": the brackets hold detail. "pnpm lint (ok)": they hold the verdict, read above.
  if (withNote) candidates.push([withNote[1], withNote[2].trim()]);
  for (const [body, note] of candidates) {
    const separated = CHECK_LINE.exec(body);
    if (separated && !VERDICT.test(separated[1])) return { command: separated[1].trim(), outcome: OUTCOMES.get(separated[2].toLowerCase())!, note };
    const plain = CHECK_PLAIN.exec(body);
    if (plain && !VERDICT.test(plain[1]) && !NEGATION_OR_COUNT.test(plain[1])) return { command: plain[1].trim(), outcome: OUTCOMES.get(plain[2].toLowerCase())!, note };
  }
  return null;
}

function readGap(item: unknown, where: string, problems: string[]): ReportGap | null {
  if (typeof item !== "object" || item === null || Array.isArray(item)) {
    problems.push(`${where}${typeof item === "string" ? ` (${JSON.stringify(shorten(item))})` : ""} does not say why the piece was left undone. ${GAP_SHAPE}`);
    return null;
  }
  const fields = named(item as Record<string, unknown>);
  const piece = text(fields, ["piece", "what", "item", "title"]);
  const why = text(fields, ["why", "reason", "because"]);
  const tried = text(fields, ["tried", "attempted", "whatwastried"], true);
  if (!piece) problems.push(`${where} does not name the piece that was left undone. ${GAP_SHAPE}`);
  if (!why) problems.push(`${where} does not say why. ${GAP_SHAPE}`);
  if (!piece || !why) return null;
  return bounded({ piece: piece.value, why: why.value, tried: tried?.value ?? null }, { piece: piece.sent, why: why.sent, tried: tried?.sent ?? "tried" }, where, problems);
}

type Sent = { sent: string; value: unknown };

/**
 * The fields of an object by a plain form of their name: lower case, letters and digits only, so follow_ups,
 * followUps and "Follow-ups" are one field. Only the object's own fields count.
 */
function named(object: Record<string, unknown>): Map<string, Sent> {
  const fields = new Map<string, Sent>();
  for (const [sent, value] of Object.entries(object)) {
    const name = sent.toLowerCase().replace(/[^a-z0-9]/g, "");
    const earlier = fields.get(name);
    // follow_ups and followUps sent together are two halves of one list.
    if (earlier && Array.isArray(earlier.value) && Array.isArray(value)) earlier.value = [...earlier.value, ...value];
    else if (!earlier || isNothing(earlier.value)) fields.set(name, { sent, value });
  }
  return fields;
}

function isNothing(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "" || /^(none|n\/a|no|nothing|nil)\.?$/i.test(value.trim());
  if (Array.isArray(value)) return value.every(isNothing);
  return typeof value === "object" && Object.keys(value).length === 0;
}

/** The first of `names` that holds text: a non-empty string or, where `lists` allows it, a list of strings, joined. */
function text(fields: Map<string, Sent>, names: string[], lists = false): { sent: string; value: string } | null {
  for (const name of names) {
    const entry = fields.get(name);
    if (!entry) continue;
    if (typeof entry.value === "string" && entry.value.trim() !== "") return { sent: entry.sent, value: entry.value.trim() };
    if (lists && Array.isArray(entry.value) && entry.value.length > 0 && entry.value.every((part) => typeof part === "string")) {
      const joined = entry.value.map((part: string) => part.trim()).filter(Boolean).join("; ");
      if (joined !== "") return { sent: entry.sent, value: joined };
    }
  }
  return null;
}

/** The entries of an optional list field, numbered, from every spelling of it that was sent. */
function list(fields: Map<string, Sent>, names: string[], label: string, problems: string[]): [number, unknown][] {
  const entries: unknown[] = [];
  for (const name of names) {
    const value = fields.get(name)?.value;
    if (value === undefined || value === null) continue;
    if (!Array.isArray(value)) {
      problems.push(`${label} must be a list${typeof value === "string" ? ` (you sent the text ${JSON.stringify(shorten(value))})` : ""}. Send [] when there is nothing to list.`);
      return [];
    }
    entries.push(...value);
  }
  if (entries.length > MAX_ITEMS) {
    problems.push(`${label} has ${entries.length} entries; the most is ${MAX_ITEMS}. Combine related entries.`);
    return [];
  }
  return entries.map((item, index) => [index, item]);
}

/** An optional list of plain texts. One text alone is read as a list of one, because the meaning is plain. */
function texts(fields: Map<string, Sent>, names: string[], label: string, problems: string[]): string[] {
  const found: string[] = [];
  const lists = new Map(fields);
  for (const name of names) {
    const value = fields.get(name)?.value;
    if (typeof value !== "string") continue;
    lists.delete(name);
    if (isNothing(value)) continue;
    if (value.trim().length > MAX_TEXT) problems.push(`${label} has ${value.trim().length} characters; the most for one entry is ${MAX_TEXT}. Shorten it.`);
    else found.push(value.trim());
  }
  for (const [index, item] of list(lists, names, label, problems)) {
    if (typeof item !== "string") problems.push(`${label}[${index}] must be plain text.`);
    else if (item.trim().length > MAX_TEXT) problems.push(`${label}[${index}] has ${item.trim().length} characters; the most is ${MAX_TEXT}. Shorten it.`);
    else if (!isNothing(item)) found.push(item.trim());
  }
  return found;
}

/** Refuses an entry with a text that is too long, naming the field as the agent sent it. */
function bounded<T extends Record<string, string | null>>(entry: T, sentNames: Partial<Record<keyof T, string>>, where: string, problems: string[]): T | null {
  const tooLong = Object.entries(entry).find(([, value]) => typeof value === "string" && value.length > MAX_TEXT);
  if (!tooLong) return entry;
  problems.push(`${where}.${sentNames[tooLong[0] as keyof T] ?? tooLong[0]} has ${(tooLong[1] as string).length} characters; the most is ${MAX_TEXT}. Shorten it.`);
  return null;
}

function shorten(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 77)}...` : flat;
}
