// Some work doesn't wait for a time of day: the operator moved a post by hand, somebody opened an issue. A workflow may
// name a small program that only looks, and says whether there is something to do now. Then a run begins, so that everything
// that is done can be seen like all other work.
import { ask, cut } from "./ask.js";
import { withChanges } from "./changes.js";
import { EngineError, type Engine } from "./engine.js";
import { isOver } from "./events.js";
import { HOLD, isHidden } from "./schedule.js";
import type { Store } from "./store.js";
import type { Workflow } from "./workflow.js";

const EVERY_MS = 5 * 60_000;

export class Lookout {
  private readonly looked = new Map<string, number>();
  /** Why the last run of a workflow began here. When it couldn't settle that, another one wouldn't either. */
  private readonly tried = new Map<string, string>();
  private looking: Promise<void> | null = null;

  constructor(private readonly store: Store, private readonly engine: Engine, private readonly everyMs = EVERY_MS) {}

  /** Asks the programs whose time has come, one after the other, to leave the computer its air. */
  look(workflows: Workflow[]): Promise<void> {
    this.looking ??= this.askAll(workflows).finally(() => {
      this.looking = null;
    });
    return this.looking;
  }

  private mayStart({ id }: Workflow): boolean {
    return !this.store.note(HOLD) && !isHidden(this.store, id) && this.store.runs(id).every(isOver);
  }

  private async askAll(workflows: Workflow[]): Promise<void> {
    for (const file of workflows) {
      const workflow = withChanges(file, this.store.changes());
      const { id, lookout, on } = workflow;
      if (lookout.length === 0 || !on || !this.mayStart(workflow) || Date.now() - (this.looked.get(id) ?? 0) < this.everyMs) continue;
      this.looked.set(id, Date.now());
      const said = (await ask(workflow, lookout).catch(() => null)) as { start?: unknown } | null;
      // It couldn't look, for example without internet. The next look tells more.
      if (!said) continue;
      const why = cut(said.start, 200);
      if (!why) this.tried.delete(id);
      if (!why || this.tried.get(id) === why || !this.mayStart(workflow)) continue;
      try {
        this.engine.start(id, { trigger: "lookout", why });
        this.tried.set(id, why);
      } catch (error) {
        if (!(error instanceof EngineError)) throw error;
      }
    }
  }
}
