import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine } from "../src/engine.js";
import type { RunView } from "../src/events.js";
import { Store } from "../src/store.js";
import { loadWorkflows, type Workflow } from "../src/workflow.js";

/** The shared start of every test program: `say`, `hear` and the start message. */
const PRELUDE = `
import { createInterface } from "node:readline";
import { writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
const say = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const hear = async () => JSON.parse((await lines.next()).value);
const start = await hear();
const forever = () => new Promise(() => setInterval(() => {}, 1000));
`;

export interface TestStep {
  id: string;
  code: string;
  [setting: string]: unknown;
}

export class Bench {
  readonly dir = mkdtempSync(join(tmpdir(), "coppicer-runs-"));
  store: Store;
  engine: Engine;
  private workflows: Workflow[] = [];

  constructor(private readonly claude?: string[]) {
    this.store = new Store(join(this.dir, "runs.db"));
    this.engine = this.newEngine();
  }

  private newEngine(): Engine {
    return new Engine({ store: this.store, folder: join(this.dir, "runs"), workflows: () => this.workflows, ...(this.claude ? { claude: this.claude } : {}) });
  }

  workflow(id: string, steps: TestStep[], settings: Record<string, unknown> = {}): void {
    const folder = join(this.dir, "workflows", id);
    mkdirSync(folder, { recursive: true });
    for (const step of steps) writeFileSync(join(folder, `${step.id}.mjs`), `${PRELUDE}\n${step.code}\nprocess.exit(0);\n`);
    const specs = steps.map((step) => ({ title: step.id[0]?.toUpperCase() + step.id.slice(1), by: "agent", program: ["node", `${step.id}.mjs`], ...step, code: undefined }));
    writeFileSync(join(folder, "workflow.json"), JSON.stringify({ id, name: id, steps: specs, ...settings }));
    const loaded = loadWorkflows([join(this.dir, "workflows")]);
    if (loaded.problems.length > 0) throw new Error(JSON.stringify(loaded.problems));
    this.workflows = loaded.workflows;
  }

  /** The workflows as they are on disk. */
  get all(): Workflow[] {
    return this.workflows;
  }

  /** Closes everything as a crash would, and opens it again on the same files. */
  restart(): void {
    this.engine.close();
    this.store.close();
    this.store = new Store(join(this.dir, "runs.db"));
    this.engine = this.newEngine();
  }

  async until(run: string, wanted: (run: RunView) => boolean, what: string): Promise<RunView> {
    const limit = Date.now() + 15_000;
    for (;;) {
      const view = this.store.run(run);
      if (view && wanted(view)) return view;
      if (Date.now() > limit) throw new Error(`Never came: ${what}. The run is ${JSON.stringify(view, null, 2)}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  state(run: string, state: RunView["state"]): Promise<RunView> {
    return this.until(run, (view) => view.state === state, `the state ${state}`);
  }

  async clean(): Promise<void> {
    this.engine.close();
    this.store.close();
    // Windows keeps a folder busy until the last program in it is gone.
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}
