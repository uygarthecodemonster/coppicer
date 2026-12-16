import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { rulesFor, withChanges } from "./changes.js";
import { isOver, type FileKind, type RunView, type Trigger } from "./events.js";
import { StepProcess, type FromStep } from "./step-process.js";
import type { Store } from "./store.js";
import type { StepSpec, Workflow } from "./workflow.js";

/** A request that can't be followed now. The message is shown to the operator as it is. */
export class EngineError extends Error {}

const KINDS: Record<string, FileKind> = {
  png: "picture", jpg: "picture", jpeg: "picture", webp: "picture", gif: "picture", svg: "picture",
  mp4: "video", webm: "video", mp3: "sound", wav: "sound", ogg: "sound",
  txt: "text", md: "text", json: "text", csv: "text", diff: "text",
};
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const TICK_MS = 200;
const MAX_SAID = 1000;

interface Active {
  process: StepProcess | null;
  pause: boolean;
  /** The step's own program confirmed the pause, so its clocks stand still. */
  resting: boolean;
  stop: boolean;
  jumpTo: number | null;
  /** The step the operator sent the run back to. */
  asked: string | null;
  notes: string[];
  wake: (() => void) | null;
}

export interface EngineOptions {
  store: Store;
  /** Where runs keep their files. */
  folder: string;
  workflows: () => Workflow[];
  now?: () => Date;
}

export class Engine {
  private readonly active = new Map<string, Active>();
  private readonly store: Store;
  private readonly now: () => Date;
  private closed = false;

  constructor(private readonly options: EngineOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => new Date());
  }

  start(workflowId: string, request: { trigger: Trigger; choice?: string | null; due?: string | null }): string {
    const workflow = this.workflow(workflowId);
    if (!workflow) throw new EngineError("This workflow doesn't exist.");
    const choice = request.choice ?? null;
    if (choice !== null && !workflow.choices.some((candidate) => candidate.id === choice)) throw new EngineError("This choice doesn't exist.");
    this.makeRoom(workflowId);
    const id = `${stamp(this.now())}-${workflow.id}-${randomBytes(2).toString("hex")}`;
    this.store.append(id, null, {
      type: "run.started",
      workflow: workflow.id,
      name: workflow.name,
      trigger: request.trigger,
      choice,
      due: request.due ?? null,
      steps: workflow.steps.map(({ id: step, title, by, once }) => ({ id: step, title, by, once })),
    });
    this.go(id, 0);
    return id;
  }

  pause(id: string): void {
    const active = this.working(id);
    if (active.pause) return;
    active.pause = true;
    this.store.append(id, null, { type: "control", action: "pause", note: null });
    active.process?.send({ type: "pause" });
  }

  resume(id: string): void {
    const active = this.working(id);
    if (!active.pause) return;
    active.pause = false;
    active.resting = false;
    this.store.append(id, null, { type: "control", action: "resume", note: null });
    this.store.append(id, null, { type: "run.resumed" });
    active.process?.send({ type: "resume" });
    active.wake?.();
  }

  stop(id: string): void {
    const run = this.run(id);
    if (isOver(run)) throw new EngineError("This run is already over.");
    this.store.append(id, null, { type: "control", action: "stop", note: null });
    const active = this.active.get(id);
    if (!active) {
      this.store.append(id, null, { type: "run.ended", outcome: "stopped", reason: null });
      return;
    }
    active.stop = true;
    active.process?.kill();
    active.wake?.();
  }

  /** Does a step again, and every step after it. */
  redo(id: string, step: string, note: string | null): void {
    const run = this.run(id);
    const index = run.steps.findIndex((candidate) => candidate.id === step);
    if (index < 0 || run.steps[index]?.attempt === 0) throw new EngineError("This step hasn't run yet.");
    const active = this.active.get(id);
    if (!active) this.makeRoom(run.workflow, id);
    const notes = note?.trim() ? [note.trim()] : [];
    if (active) {
      active.jumpTo = index;
      active.asked = step;
      active.notes = notes;
      active.process?.kill();
      this.store.append(id, step, { type: "control", action: "redo", note });
      if (active.pause) this.resume(id);
      return;
    }
    this.store.append(id, step, { type: "control", action: "redo", note });
    this.go(id, index, { asked: step, notes });
  }

  skip(id: string): void {
    const run = this.run(id);
    const index = run.steps.findIndex((step) => step.id === run.current);
    if (run.state !== "stuck" || index < 0) throw new EngineError("Only a step that is stuck can be skipped.");
    this.store.append(id, run.current, { type: "control", action: "skip", note: null });
    this.store.append(id, run.current, { type: "step.ended", result: "skipped", reason: "You skipped it." });
    this.go(id, index + 1);
  }

  message(id: string, text: string): void {
    const active = this.working(id);
    if (!text.trim()) throw new EngineError("Write a message first.");
    this.store.append(id, this.run(id).current, { type: "message", text: text.trim() });
    if (active.process) active.process.send({ type: "message", text: text.trim() });
    else active.notes.push(text.trim());
  }

  answer(id: string, key: string, choice: string, note: string | null): void {
    const { ask } = this.run(id);
    if (!ask || ask.key !== key) throw new EngineError("This question is no longer open.");
    if (!ask.options.includes(choice)) throw new EngineError("This isn't one of the answers.");
    this.store.append(id, ask.step, { type: "answer", key, choice, note });
    this.active.get(id)?.process?.send({ type: "answer", key, choice, note });
  }

  /** Picks up the runs that were going on when Coppicer closed. */
  resumeUnfinished(): void {
    for (const run of this.store.openRuns().reverse()) {
      if (run.state === "stuck" || this.active.has(run.id)) continue;
      const paused = run.state === "paused" || run.state === "pausing";
      const working = run.steps.find((step) => step.state === "working");
      if (working) {
        const once = this.workflow(run.workflow)?.steps.find((step) => step.id === working.id)?.once ?? true;
        const reason = once
          ? "Coppicer closed during this step, so nobody knows if it finished. Look before you do it again."
          : "Coppicer closed during this step.";
        this.store.append(run.id, working.id, { type: "step.ended", result: "failed", reason, interrupted: true });
        if (once) {
          this.store.append(run.id, null, { type: "run.stuck", reason });
          continue;
        }
      }
      const index = run.steps.findIndex((step) => step.state !== "ok" && step.state !== "skipped");
      this.go(run.id, index < 0 ? run.steps.length : index, { pause: paused });
    }
  }

  /** Stops every program without ending the runs, so the next start can go on with them. */
  close(): void {
    this.closed = true;
    for (const active of this.active.values()) active.process?.kill();
    this.active.clear();
  }

  private workflow(id: string): Workflow | null {
    const workflow = this.options.workflows().find((candidate) => candidate.id === id);
    return workflow ? withChanges(workflow, this.store.changes()) : null;
  }

  private run(id: string): RunView {
    const run = this.store.run(id);
    if (!run) throw new EngineError("This run doesn't exist.");
    return run;
  }

  private working(id: string): Active {
    const active = this.active.get(id);
    if (!active) throw new EngineError("This run isn't working now.");
    return active;
  }

  /** One run at a time for each workflow. A stuck one makes room for the next. */
  private makeRoom(workflow: string, except?: string): void {
    for (const run of this.store.openRuns()) {
      if (run.workflow !== workflow || run.id === except) continue;
      if (run.state !== "stuck") throw new EngineError("This workflow is already working.");
      this.store.append(run.id, null, { type: "run.ended", outcome: "failed", reason: run.reason });
    }
  }

  private go(id: string, from: number, state: Partial<Active> = {}): void {
    const active: Active = { process: null, pause: false, resting: false, stop: false, jumpTo: null, asked: null, notes: [], wake: null, ...state };
    this.active.set(id, active);
    this.drive(id, from, active).catch((error: unknown) => {
      if (this.closed) return;
      this.active.delete(id);
      this.store.append(id, null, { type: "run.stuck", reason: `Coppicer itself had a problem: ${error instanceof Error ? error.message : "unknown"}` });
    });
  }

  private async drive(id: string, from: number, active: Active): Promise<void> {
    let index = from;
    const { length } = this.run(id).steps;
    while (index < length) {
      await this.gate(id, active);
      if (this.closed) return;
      if (active.stop) break;
      const step = this.run(id).steps[index];
      if (active.jumpTo === null && step?.once && step.worked && active.asked !== step.id) {
        this.store.append(id, step.id, { type: "step.ended", result: "skipped", reason: "It was already done in this run, so it wasn't done twice." });
        index += 1;
        continue;
      }
      const problem = active.jumpTo === null ? await this.step(id, step?.id ?? "", active) : null;
      if (this.closed) return;
      if (active.stop) break;
      if (active.jumpTo !== null) {
        index = active.jumpTo;
        active.jumpTo = null;
        continue;
      }
      if (problem !== null) {
        this.active.delete(id);
        this.store.append(id, null, { type: "run.stuck", reason: problem });
        return;
      }
      active.notes = [];
      active.asked = null;
      index += 1;
    }
    this.active.delete(id);
    this.store.append(id, null, { type: "run.ended", outcome: active.stop ? "stopped" : "done", reason: null });
  }

  private async gate(id: string, active: Active): Promise<void> {
    if (!active.pause || active.stop) return;
    if (this.run(id).state !== "paused") this.store.append(id, null, { type: "run.paused" });
    await new Promise<void>((resolve) => {
      active.wake = resolve;
    });
    active.wake = null;
  }

  /** Runs one step, again if it fails and may be tried again. Gives the last problem, or null. */
  private async step(id: string, stepId: string, active: Active): Promise<string | null> {
    const notes = [...active.notes];
    for (let tried = 1; ; tried += 1) {
      const run = this.run(id);
      const workflow = this.workflow(run.workflow);
      const spec = workflow?.steps.find((step) => step.id === stepId);
      if (!workflow || !spec) return "This step is no longer in the workflow's file.";
      const attempt = (run.steps.find((step) => step.id === stepId)?.attempt ?? 0) + 1;
      this.store.append(id, stepId, { type: "step.started", attempt });
      const problem = await this.attempt(run, workflow, spec, attempt, notes, active);
      if (this.closed) return null;
      const interrupted = active.stop || active.jumpTo !== null;
      if (!interrupted || active.stop) {
        this.store.append(id, stepId, { type: "step.ended", result: problem === null ? "ok" : "failed", reason: interrupted ? "You stopped it." : problem });
      }
      if (interrupted || problem === null) return null;
      if (spec.once || tried >= spec.tries) return problem;
      notes.push(`The last try failed: ${problem}`);
      await this.gate(id, active);
      if (active.stop || active.jumpTo !== null) return null;
    }
  }

  private attempt(run: RunView, workflow: Workflow, spec: StepSpec, attempt: number, notes: string[], active: Active): Promise<string | null> {
    const folder = join(this.options.folder, run.id, `${spec.id}-${attempt}`);
    mkdirSync(folder, { recursive: true });
    const earlier = Object.fromEntries(
      run.steps
        .filter((step) => step.state === "ok")
        .map((step) => [step.id, step.files.map((file) => join(this.options.folder, run.id, `${step.id}-${file.attempt}`, file.name))]),
    );
    return new Promise((resolve) => {
      let failedCheck: string | null = null;
      let forced: string | null = null;
      let quiet = 0;
      let used = 0;
      let said = 0;

      const onLine = (line: FromStep) => {
        if (this.closed || forced !== null) return;
        quiet = 0;
        switch (line.type) {
          case "alive":
            return;
          case "paused":
            if (active.pause && !active.resting) {
              active.resting = true;
              this.store.append(run.id, null, { type: "run.paused" });
            }
            return;
          case "said":
            said += 1;
            if (said <= MAX_SAID) this.store.append(run.id, spec.id, line);
            return;
          case "file": {
            const kind = this.kindOf(folder, line.name);
            if (kind) this.store.append(run.id, spec.id, { ...line, kind });
            else this.store.append(run.id, spec.id, { type: "said", text: `The file "${line.name}" isn't in the step's folder or has an unknown kind.` });
            return;
          }
          case "check":
            if (line.result === "fail") failedCheck ??= line.evidence ?? line.name;
            this.store.append(run.id, spec.id, line);
            return;
          case "ask": {
            const known = this.run(run.id).answers[line.key];
            if (known !== undefined) program.send({ type: "answer", key: line.key, choice: known, note: null });
            else this.store.append(run.id, spec.id, line);
            return;
          }
          case "activity":
          case "reply":
            this.store.append(run.id, spec.id, line);
        }
      };

      const program = new StepProcess(spec.program, workflow.folder, onLine, (problem) => {
        clearInterval(clock);
        active.process = null;
        active.resting = false;
        resolve(forced ?? problem ?? failedCheck);
      });
      active.process = program;

      // Counted in ticks, not in wall time, so a sleeping computer doesn't make a step late.
      const clock = setInterval(() => {
        if (active.resting || this.store.run(run.id)?.ask) return;
        quiet += TICK_MS;
        used += TICK_MS;
        if (forced !== null) return;
        if (quiet > spec.quietSeconds * 1000) forced = `No sign of life for ${duration(spec.quietSeconds)}.`;
        else if (used > spec.limitMinutes * 60_000) forced = `It took longer than ${duration(spec.limitMinutes * 60)}.`;
        if (forced !== null) program.kill();
      }, TICK_MS);

      program.send({
        type: "start",
        run: run.id,
        workflow: workflow.id,
        step: spec.id,
        attempt,
        choice: run.choice,
        folder,
        instructions: spec.instructions,
        rules: rulesFor(workflow.id, spec.id, this.store.changes()).map((rule) => rule.text),
        notes,
        answers: run.answers,
        earlier,
      });
      if (active.pause) program.send({ type: "pause" });
    });
  }

  private kindOf(folder: string, name: string): FileKind | null {
    if (!FILE_NAME.test(name) || !lstatSync(join(folder, name), { throwIfNoEntry: false })?.isFile()) return null;
    return KINDS[name.split(".").pop()?.toLowerCase() ?? ""] ?? null;
  }
}

function duration(seconds: number): string {
  if (seconds < 120) return seconds === 1 ? "1 second" : `${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

function stamp(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}
