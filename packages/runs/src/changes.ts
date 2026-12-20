import { checkSetting, parseTimes, WorkflowError, type Setting, type Workflow } from "./workflow.js";

/** "setting:<id>" is one of the settings that the workflow itself offers. */
export type Field = "rule" | "on" | "at" | "instructions" | "tries" | "limitMinutes" | `setting:${string}`;

/**
 * One decision of the operator. The workflow's file is never edited: changes
 * lie on top of it, so each one can be undone, also much later.
 */
export interface Change {
  id: number;
  at: string;
  /** null means every workflow. Only a rule can be that wide. */
  workflow: string | null;
  step: string | null;
  field: Field;
  value: string | number | boolean | null;
  /** The run in which the operator noticed the problem. */
  because: string | null;
  undoneAt: string | null;
}

export type NewChange = Pick<Change, "workflow" | "step" | "field" | "value"> & { because?: string | null };

export interface Rule {
  id: number;
  text: string;
  scope: "step" | "workflow" | "all";
}

const STEP_FIELDS: Field[] = ["instructions", "tries", "limitMinutes"];
const WORKFLOW_FIELDS: Field[] = ["on", "at"];
const SETTING = "setting:";

/** Checks a change against the workflows that exist. Throws a WorkflowError with a plain sentence. */
export function checkChange(change: NewChange, workflows: Workflow[]): NewChange {
  const workflow = workflows.find((candidate) => candidate.id === change.workflow);
  if (change.workflow !== null && !workflow) throw new WorkflowError("This workflow doesn't exist.");
  if (change.step !== null && !workflow?.steps.some((step) => step.id === change.step)) throw new WorkflowError("This step doesn't exist.");
  const { field, value } = change;
  if (field === "rule" || field === "instructions") {
    if (typeof value !== "string" || !value.trim()) throw new WorkflowError("Write what should change.");
    if (value.length > (field === "rule" ? 600 : 8000)) throw new WorkflowError("This text is too long.");
  }
  if (STEP_FIELDS.includes(field) && change.step === null) throw new WorkflowError("This setting belongs to a step.");
  if ((WORKFLOW_FIELDS.includes(field) || field.startsWith(SETTING)) && (!workflow || change.step !== null)) throw new WorkflowError("This setting belongs to a workflow.");
  if (field === "on" && typeof value !== "boolean") throw new WorkflowError("A workflow is either on or off.");
  if (field.startsWith(SETTING)) {
    const setting = workflow?.settings.find(({ id }) => id === field.slice(SETTING.length));
    if (!setting) throw new WorkflowError("This workflow has no such setting.");
    return { ...change, value: checkSetting(setting, value) };
  }
  if (field === "at") return { ...change, value: parseTimes(value, "The start time") };
  const limit = field === "tries" ? 5 : field === "limitMinutes" ? 720 : null;
  if (limit !== null && (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > limit)) {
    throw new WorkflowError(`Choose a whole number from 1 to ${limit}.`);
  }
  return { ...change, value: typeof value === "string" ? value.trim() : value };
}

const active = (changes: Change[]) => changes.filter((change) => change.undoneAt === null);

/** The file may have changed since: a value that no longer fits doesn't count. */
function turned(setting: Setting, value: Change["value"]): Setting {
  try {
    return { ...setting, value: checkSetting(setting, value) };
  } catch {
    return setting;
  }
}

/** The workflow as it runs now: its file, with the operator's latest changes on top. */
export function withChanges(workflow: Workflow, changes: Change[]): Workflow {
  const result: Workflow = { ...workflow, steps: workflow.steps.map((step) => ({ ...step })) };
  for (const change of active(changes)) {
    if (change.workflow !== workflow.id || change.field === "rule") continue;
    if (change.field.startsWith(SETTING)) {
      result.settings = result.settings.map((setting) => (SETTING + setting.id === change.field ? turned(setting, change.value) : setting));
      continue;
    }
    const target = change.step === null ? result : result.steps.find((step) => step.id === change.step);
    if (target) Object.assign(target, { [change.field]: change.value });
  }
  return result;
}

export function rulesFor(workflow: string, step: string, changes: Change[]): Rule[] {
  return active(changes)
    .filter((change) => change.field === "rule")
    .filter((change) => change.workflow === null || (change.workflow === workflow && (change.step === null || change.step === step)))
    .map((change) => ({
      id: change.id,
      text: String(change.value),
      scope: change.workflow === null ? "all" : change.step === null ? "workflow" : "step",
    }));
}
