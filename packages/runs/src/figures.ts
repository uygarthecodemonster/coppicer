// What a workflow counts for itself: films ready, issues solved, whether a site is up. Coppicer can't know what matters for
// each kind of work, so the workflow's own program says it. The answers are kept, because the first page is asked for at
// every sign of life, and the programs run one after the other to leave the computer its air.
import { ask, cut, moment } from "./ask.js";
import type { Workflow } from "./workflow.js";

export interface Figure {
  name: string;
  /** "3", "is up". Empty when `at` says it. */
  value: string;
  /** For a moment, so that the page can say "today 21:00" and be right tomorrow as well. */
  at: string | null;
  /** It waits for the operator. */
  yours: boolean;
}

const MOST = 4;
/** So old may an answer be when somebody looks. */
const FRESH_MS = 5 * 60_000;
const UNREAD: Figure[] = [{ name: "its own numbers", value: "can't be read", at: null, yours: false }];

const valueOf = (value: unknown): string => (typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-GB", { maximumFractionDigits: 1 }) : cut(value, 24));

/** What the program said, cut to what the page shows. */
export function readFigures(said: unknown): Figure[] {
  const list = (said as { figures?: unknown } | null)?.figures;
  if (!Array.isArray(list)) return UNREAD;
  return list
    .map((raw: unknown): Figure => {
      const one = (raw ?? {}) as Record<string, unknown>;
      return { name: cut(one.name, 30), value: valueOf(one.value), at: moment(one.at), yours: one.yours === true };
    })
    .filter(({ name, value, at }) => name && (value || at))
    .slice(0, MOST);
}

export class Figures {
  private readonly kept = new Map<string, { program: string; at: number; age: number; figures: Figure[] }>();
  private readonly listeners = new Set<() => void>();
  private wanted: Workflow[] = [];
  private asking: Promise<void> | null = null;
  private age = 0;

  /** Calls back when a number changed. */
  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Work was done, so every number may be another one now. */
  forget(): void {
    this.age += 1;
  }

  /** The numbers as they were read last. */
  of(workflow: Workflow): Figure[] {
    return workflow.figures.length > 0 ? (this.kept.get(workflow.id)?.figures ?? []) : [];
  }

  /** Reads those that are old. Nobody has to wait for it: whoever listens hears when a number changed. */
  look(workflows: Workflow[]): Promise<void> {
    this.wanted = workflows;
    this.asking ??= this.read().finally(() => {
      this.asking = null;
    });
    return this.asking;
  }

  private isOld(workflow: Workflow): boolean {
    const kept = this.kept.get(workflow.id);
    return workflow.figures.length > 0 && (!kept || kept.age !== this.age || kept.program !== workflow.figures.join(" ") || Date.now() - kept.at > FRESH_MS);
  }

  private async read(): Promise<void> {
    for (let workflow = this.next(); workflow; workflow = this.next()) {
      const { age } = this;
      const before = JSON.stringify(this.of(workflow));
      const figures = await ask(workflow, workflow.figures).then(readFigures, () => UNREAD);
      this.kept.set(workflow.id, { program: workflow.figures.join(" "), at: Date.now(), age, figures });
      if (JSON.stringify(figures) !== before) for (const tell of this.listeners) tell();
    }
  }

  private next(): Workflow | undefined {
    return this.wanted.find((workflow) => this.isOld(workflow));
  }
}
