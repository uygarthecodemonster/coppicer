import { rmSync } from "node:fs";
import { join } from "node:path";
import { EngineError } from "./engine.js";
import { isOver } from "./events.js";
import { hide } from "./schedule.js";
import type { Store } from "./store.js";

export function refuseAtWork(store: Store, workflow: string): void {
  if (store.runs(workflow).some((run) => !isOver(run))) throw new EngineError("It's still at work. Stop it first.");
}

/**
 * Deletes a workflow for good: what its runs made, its own folder, and then
 * everything that is written about it. `own` is null if that folder is gone.
 */
export function removeWorkflow(store: Store, runsFolder: string, workflow: string, own: string | null): void {
  refuseAtWork(store, workflow);
  try {
    for (const path of [...store.runs(workflow).map((run) => join(runsFolder, run.id)), ...(own ? [own] : [])]) {
      rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  } catch (error) {
    console.error(error);
    // Nothing was forgotten yet, so the workflow is still in the list and can be deleted again.
    throw new EngineError("Another program still has one of its files open. Close that program, then delete it again.");
  }
  hide(store, workflow, false);
  store.forget(workflow);
}
