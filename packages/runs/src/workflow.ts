import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

export interface StepSpec {
  id: string;
  title: string;
  /** What the agent is in its team, such as "Fact checker". */
  role: string | null;
  /** Who does the work. Only an agent can follow rules written in plain words. */
  by: "code" | "agent";
  /** The program and its arguments, run from the workflow's own folder. Empty means a Claude Code session. */
  program: string[];
  /** For a Claude Code session: the model, the tools it may use and the shape of its result as a JSON schema. */
  model: string | null;
  tools: string[];
  /** Folders of the computer that its file tools may go into, besides the files it's given. */
  folders: string[];
  shape: Record<string, unknown> | null;
  /** The steps whose results it gets. It starts when they are all done. */
  needs: string[];
  /** The step that leads it: the first to be asked when it can't go on. */
  under: string | null;
  /** How often it may send work back to one step before it counts as stuck. */
  rounds: number;
  instructions: string;
  tries: number;
  /** Seconds without a sign of life before the step counts as stuck. */
  quietSeconds: number;
  limitMinutes: number;
  /** True for a step that must never run twice by itself, such as posting. */
  once: boolean;
}

export interface Choice {
  id: string;
  title: string;
}

const KINDS = ["switch", "number", "times", "choice"] as const;
/** What a shelf can hold. */
export const KEEPS = ["films", "papers"] as const;

/** Something the operator can adjust in Coppicer. Every step gets the values that count now, as `settings` in its start message. */
export interface Setting {
  id: string;
  title: string;
  about: string;
  kind: (typeof KINDS)[number];
  value: string | number | boolean;
  /** For a number. */
  min: number;
  max: number;
  unit: string;
  /** For a choice. */
  options: Choice[];
}

/** In the order in which a Date counts them. */
export const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface Workflow {
  id: string;
  name: string;
  about: string;
  /** What it belongs to, with other workflows of the same project. Null when it stands alone. */
  project: string | null;
  folder: string;
  on: boolean;
  /** Local time of day, "07:30", or several, "09:00, 21:00", the earliest first. Null when it only starts by hand. */
  at: string | null;
  /** The only day of the week on which it starts by itself: "sunday". Null when it starts every day. */
  weekday: Weekday | null;
  /** The workflow whose result starts this one and is given to its first steps. */
  after: string | null;
  /** How many steps may work at the same time. */
  slots: number;
  /** Local time of day by which today's run should be finished. */
  doneBy: string | null;
  steps: StepSpec[];
  /** Folders with finished work. What changed in them is committed after each step and pushed when the run ends. */
  saves: string[];
  /** Variants the operator can pick when starting by hand. */
  choices: Choice[];
  /** The program that lists what the workflow keeps ready, such as finished films, run from its own folder. Empty when it has no shelf. */
  shelf: string[];
  /** The program that says the numbers that matter for this kind of work, run from its own folder. Empty when it has none. */
  figures: string[];
  /** The program that gives a thing on the shelf another time. It gets the thing's id and the moment. Empty when nothing can be moved. */
  move: string[];
  /** The program that puts a thing on the shelf aside for good. It gets the thing's id. Empty when nothing can be put aside. */
  aside: string[];
  /** What the shelf holds, which decides how it looks: films, or papers that wait on a desk. */
  keeps: (typeof KEEPS)[number];
  /** The program that only looks, every few minutes, whether there is something to do before the next start. Empty when it has none. */
  lookout: string[];
  settings: Setting[];
}

export interface WorkflowProblem {
  folder: string;
  message: string;
}

export class WorkflowError extends Error {}

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

type Raw = Record<string, unknown>;

function object(value: unknown, what: string): Raw {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new WorkflowError(`${what} must be an object.`);
  return value as Raw;
}

function only(raw: Raw, allowed: string[], what: string): void {
  const unknown = Object.keys(raw).find((key) => !allowed.includes(key));
  if (unknown) throw new WorkflowError(`${what} has an unknown setting "${unknown}".`);
}

function text(raw: Raw, key: string, what: string, max: number, fallback?: string): string {
  const value = raw[key] ?? fallback;
  if (typeof value !== "string" || (fallback === undefined && !value.trim())) throw new WorkflowError(`${what} needs a text for "${key}".`);
  if (value.length > max) throw new WorkflowError(`"${key}" in ${what} is longer than ${max} characters.`);
  return value;
}

function id(raw: Raw, what: string): string {
  const value = raw.id;
  if (typeof value !== "string" || !ID.test(value)) throw new WorkflowError(`${what} needs an "id" of small letters, digits and dashes.`);
  return value;
}

function count(raw: Raw, key: string, what: string, fallback: number, max: number): number {
  const value = raw[key] ?? fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new WorkflowError(`"${key}" in ${what} must be a whole number from 1 to ${max}.`);
  }
  return value;
}

function flag(raw: Raw, key: string, what: string, fallback: boolean): boolean {
  const value = raw[key] ?? fallback;
  if (typeof value !== "boolean") throw new WorkflowError(`"${key}" in ${what} must be true or false.`);
  return value;
}

export function parseTime(value: unknown, what: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !TIME.test(value)) throw new WorkflowError(`${what} must be a time such as "07:30".`);
  return value;
}

/** One start a day or several: "07:30", "09:00, 21:00", or a list of them. */
export function parseTimes(value: unknown, what: string): string | null {
  if (value === undefined || value === null) return null;
  const times = Array.isArray(value) ? value : typeof value === "string" ? value.split(",").map((time) => time.trim()) : [value];
  if (times.length === 0 || times.length > 6) throw new WorkflowError(`${what} takes one to six times a day.`);
  return [...new Set(times.map((time) => parseTime(time ?? "", what)))].sort().join(", ");
}

export const timesOf = (at: string | null): string[] => (at === null ? [] : at.split(", "));

function texts(raw: Raw, key: string, what: string, fallback: string[]): string[] {
  const value = raw[key] ?? fallback;
  if (!Array.isArray(value) || !value.every((part) => typeof part === "string" && part)) throw new WorkflowError(`"${key}" in ${what} must be a list of texts.`);
  return value as string[];
}

/** "~" is the home folder. */
const fromHome = (folder: string): string => folder.replace(/^~(?=$|[\\/])/, homedir());

function wholePath(folder: string, what: string): string {
  const path = fromHome(folder);
  if (!isAbsolute(path)) throw new WorkflowError(`"folders" in ${what} needs whole paths, such as "~/Documents".`);
  return resolve(path);
}

const MODEL = /^[a-z0-9][a-z0-9.-]{0,60}$/;

function parseStep(value: unknown, index: number, before: string | null): StepSpec {
  const what = `step ${index + 1}`;
  const raw = object(value, what);
  only(raw, ["id", "title", "role", "by", "program", "model", "tools", "folders", "shape", "needs", "under", "rounds", "instructions", "tries", "quietSeconds", "limitMinutes", "once"], what);
  if (raw.by !== "code" && raw.by !== "agent") throw new WorkflowError(`"by" in ${what} must be "code" or "agent".`);
  const program = texts(raw, "program", what, []);
  if (program.length === 0 && raw.by === "code") throw new WorkflowError(`${what} needs a "program", a list such as ["node", "step.mjs"].`);
  if (program.length === 0 && typeof raw.model !== "string") throw new WorkflowError(`${what} needs a "program", or a "model" for a Claude Code session.`);
  if (raw.model !== undefined && (typeof raw.model !== "string" || !MODEL.test(raw.model))) throw new WorkflowError(`"model" in ${what} must be a name such as "sonnet".`);
  if (raw.under !== undefined && typeof raw.under !== "string") throw new WorkflowError(`"under" in ${what} must be the id of a step.`);
  return {
    id: id(raw, what),
    title: text(raw, "title", what, 60),
    role: raw.role === undefined ? null : text(raw, "role", what, 40),
    by: raw.by,
    program,
    model: raw.model ?? null,
    tools: texts(raw, "tools", what, []),
    folders: texts(raw, "folders", what, []).map((folder) => wholePath(folder, what)),
    shape: raw.shape === undefined ? null : object(raw.shape, `"shape" in ${what}`),
    needs: texts(raw, "needs", what, before === null ? [] : [before]),
    under: raw.under ?? null,
    rounds: count(raw, "rounds", what, 3, 10),
    instructions: text(raw, "instructions", what, 8000, ""),
    tries: count(raw, "tries", what, 2, 5),
    quietSeconds: count(raw, "quietSeconds", what, 300, 7200),
    limitMinutes: count(raw, "limitMinutes", what, 60, 720),
    once: flag(raw, "once", what, false),
  };
}

function unique(ids: string[], what: string): void {
  const twice = ids.find((value, index) => ids.indexOf(value) !== index);
  if (twice) throw new WorkflowError(`Two ${what} have the id "${twice}".`);
}

/** Follows a link between steps and says whether it comes back to where it began. */
function circular(steps: StepSpec[], next: (step: StepSpec) => string[]): StepSpec | undefined {
  const reach = (from: StepSpec): Set<string> => {
    const seen = new Set<string>();
    const open = next(from);
    for (let id = open.pop(); id !== undefined; id = open.pop()) {
      if (seen.has(id)) continue;
      seen.add(id);
      const step = steps.find((candidate) => candidate.id === id);
      if (step) open.push(...next(step));
    }
    return seen;
  };
  return steps.find((step) => reach(step).has(step.id));
}

function checkLinks(steps: StepSpec[]): void {
  for (const step of steps) {
    const unknown = [...step.needs, ...(step.under ? [step.under] : [])].find((id) => !steps.some((other) => other.id === id));
    if (unknown) throw new WorkflowError(`The step "${step.id}" names a step "${unknown}" that doesn't exist.`);
  }
  const waiting = circular(steps, (step) => [...step.needs]);
  if (waiting) throw new WorkflowError(`The step "${waiting.id}" waits for itself, through "needs".`);
  const own = circular(steps, (step) => (step.under ? [step.under] : []));
  if (own) throw new WorkflowError(`The step "${own.id}" is its own lead, through "under".`);
}

function parseChoices(value: unknown, what: string): Choice[] {
  if (!Array.isArray(value)) throw new WorkflowError(`"${what}s" must be a list.`);
  const choices = value.map((choice, index): Choice => {
    const entry = object(choice, `${what} ${index + 1}`);
    only(entry, ["id", "title"], `${what} ${index + 1}`);
    return { id: id(entry, `${what} ${index + 1}`), title: text(entry, "title", `${what} ${index + 1}`, 60) };
  });
  unique(choices.map((choice) => choice.id), `${what}s`);
  return choices;
}

/** The value as it counts, or a WorkflowError with a plain sentence. */
export function checkSetting({ title, kind, min, max, options }: Omit<Setting, "value">, value: unknown): Setting["value"] {
  if (kind === "switch" && typeof value === "boolean") return value;
  if (kind === "number" && typeof value === "number" && Number.isFinite(value) && value >= min && value <= max) return value;
  if (kind === "choice" && options.some((option) => option.id === value)) return value as string;
  if (kind === "times") return parseTimes(value ?? "", `"${title}"`) ?? "";
  throw new WorkflowError(`"${title}" ${{ switch: "is either on or off", number: `takes a number from ${min} to ${max}`, choice: `is one of: ${options.map((option) => option.title).join(", ")}` }[kind]}.`);
}

function parseSetting(value: unknown, index: number): Setting {
  const what = `setting ${index + 1}`;
  const raw = object(value, what);
  only(raw, ["id", "title", "about", "kind", "value", "min", "max", "unit", "options"], what);
  const kind = KINDS.find((one) => one === raw.kind);
  if (!kind) throw new WorkflowError(`"kind" in ${what} must be one of: ${KINDS.join(", ")}.`);
  const [min, max] = [raw.min ?? 0, raw.max ?? 100];
  if (typeof min !== "number" || typeof max !== "number" || min > max) throw new WorkflowError(`"min" and "max" in ${what} must be numbers.`);
  const setting = { id: id(raw, what), title: text(raw, "title", what, 60), about: text(raw, "about", what, 300, ""), kind, min, max, unit: text(raw, "unit", what, 20, ""), options: parseChoices(raw.options ?? [], "option") };
  return { ...setting, value: checkSetting(setting, raw.value) };
}

export function parseWorkflow(value: unknown, folder: string): Workflow {
  const raw = object(value, "The workflow");
  only(raw, ["id", "name", "about", "project", "on", "at", "weekday", "after", "slots", "doneBy", "saves", "steps", "choices", "shelf", "keeps", "figures", "move", "aside", "lookout", "settings"], "The workflow");
  if (raw.keeps !== undefined && !KEEPS.includes(raw.keeps as never)) throw new WorkflowError(`"keeps" must be ${KEEPS.map((one) => `"${one}"`).join(" or ")}.`);
  if (raw.weekday !== undefined && !WEEKDAYS.includes(raw.weekday as never)) throw new WorkflowError('"weekday" must be a day such as "sunday".');
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) throw new WorkflowError("The workflow needs at least one step.");
  const steps: StepSpec[] = [];
  for (const [index, step] of raw.steps.entries()) steps.push(parseStep(step, index, steps.at(-1)?.id ?? null));
  unique(steps.map((step) => step.id), "steps");
  checkLinks(steps);
  if (raw.after !== undefined && (typeof raw.after !== "string" || raw.after === raw.id)) throw new WorkflowError('"after" must be the id of another workflow.');
  const settings = raw.settings ?? [];
  if (!Array.isArray(settings)) throw new WorkflowError('"settings" must be a list.');
  const dials = settings.map(parseSetting);
  unique(dials.map((setting) => setting.id), "settings");
  return {
    id: id(raw, "The workflow"),
    name: text(raw, "name", "the workflow", 60),
    about: text(raw, "about", "the workflow", 200, ""),
    project: text(raw, "project", "the workflow", 40, "").trim() || null,
    folder,
    on: flag(raw, "on", "the workflow", true),
    at: parseTimes(raw.at, '"at"'),
    weekday: (raw.weekday as Weekday | undefined) ?? null,
    after: raw.after ?? null,
    slots: count(raw, "slots", "the workflow", 4, 16),
    doneBy: parseTime(raw.doneBy, '"doneBy"'),
    saves: texts(raw, "saves", "the workflow", []).map((path) => resolve(folder, fromHome(path))),
    steps,
    choices: parseChoices(raw.choices ?? [], "choice"),
    shelf: texts(raw, "shelf", "the workflow", []),
    figures: texts(raw, "figures", "the workflow", []),
    move: texts(raw, "move", "the workflow", []),
    aside: texts(raw, "aside", "the workflow", []),
    keeps: (raw.keeps as Workflow["keeps"] | undefined) ?? "films",
    lookout: texts(raw, "lookout", "the workflow", []),
    settings: dials,
  };
}

/**
 * Reads every `<dir>/<name>/workflow.json`. A broken file never stops the
 * others: it comes back as a problem for the operator to see.
 */
export function loadWorkflows(dir: string): { workflows: Workflow[]; problems: WorkflowProblem[] } {
  const workflows: Workflow[] = [];
  const problems: WorkflowProblem[] = [];
  for (const name of existsSync(dir) ? readdirSync(dir).sort() : []) {
    const folder = join(dir, name);
    const file = join(folder, "workflow.json");
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    try {
      const workflow = parseWorkflow(JSON.parse(readFileSync(file, "utf8")), folder);
      if (workflows.some((other) => other.id === workflow.id)) throw new WorkflowError(`Another workflow already has the id "${workflow.id}".`);
      workflows.push(workflow);
    } catch (error) {
      problems.push({ folder: name, message: error instanceof WorkflowError ? error.message : "The file workflow.json can't be read as JSON." });
    }
  }
  return { workflows, problems };
}
