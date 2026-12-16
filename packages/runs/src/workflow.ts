import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface StepSpec {
  id: string;
  title: string;
  /** Who does the work. Only an agent can follow rules written in plain words. */
  by: "code" | "agent";
  /** The program and its arguments, run from the workflow's own folder. */
  program: string[];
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

export interface Workflow {
  id: string;
  name: string;
  about: string;
  folder: string;
  on: boolean;
  /** Local time of day, "07:30", or null when it only starts by hand. */
  at: string | null;
  /** Local time of day by which today's run should be finished. */
  doneBy: string | null;
  steps: StepSpec[];
  /** Variants the operator can pick when starting by hand. */
  choices: Choice[];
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

function parseStep(value: unknown, index: number): StepSpec {
  const what = `step ${index + 1}`;
  const raw = object(value, what);
  only(raw, ["id", "title", "by", "program", "instructions", "tries", "quietSeconds", "limitMinutes", "once"], what);
  if (raw.by !== "code" && raw.by !== "agent") throw new WorkflowError(`"by" in ${what} must be "code" or "agent".`);
  const program = raw.program;
  if (!Array.isArray(program) || program.length === 0 || !program.every((part) => typeof part === "string" && part)) {
    throw new WorkflowError(`${what} needs a "program", a list such as ["node", "step.mjs"].`);
  }
  return {
    id: id(raw, what),
    title: text(raw, "title", what, 60),
    by: raw.by,
    program: program as string[],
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

export function parseWorkflow(value: unknown, folder: string): Workflow {
  const raw = object(value, "The workflow");
  only(raw, ["id", "name", "about", "on", "at", "doneBy", "steps", "choices"], "The workflow");
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) throw new WorkflowError("The workflow needs at least one step.");
  const steps = raw.steps.map(parseStep);
  unique(steps.map((step) => step.id), "steps");
  const choices = raw.choices ?? [];
  if (!Array.isArray(choices)) throw new WorkflowError('"choices" must be a list.');
  const parsed = choices.map((choice, index): Choice => {
    const what = `choice ${index + 1}`;
    const entry = object(choice, what);
    only(entry, ["id", "title"], what);
    return { id: id(entry, what), title: text(entry, "title", what, 60) };
  });
  unique(parsed.map((choice) => choice.id), "choices");
  return {
    id: id(raw, "The workflow"),
    name: text(raw, "name", "the workflow", 60),
    about: text(raw, "about", "the workflow", 200, ""),
    folder,
    on: flag(raw, "on", "the workflow", true),
    at: parseTime(raw.at, '"at"'),
    doneBy: parseTime(raw.doneBy, '"doneBy"'),
    steps,
    choices: parsed,
  };
}

/**
 * Reads every `<dir>/<name>/workflow.json`. A broken file never stops the
 * others: it comes back as a problem for the operator to see.
 */
export function loadWorkflows(dirs: string[]): { workflows: Workflow[]; problems: WorkflowProblem[] } {
  const workflows: Workflow[] = [];
  const problems: WorkflowProblem[] = [];
  for (const dir of dirs) {
    let names: string[];
    try {
      names = readdirSync(dir).sort();
    } catch {
      continue;
    }
    for (const name of names) {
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
  }
  return { workflows, problems };
}
