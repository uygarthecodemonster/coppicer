import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rulesFor, withChanges } from "./changes.js";
import { downstream, isOver, isReady, type FileKind, type RunView, type Source, type StepView, type Trigger } from "./events.js";
import { save } from "./saves.js";
import { StepProcess, type FromStep, type Input, type StepStart } from "./step-process.js";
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
/** The program behind a step that is a Claude Code session. */
const CLAUDE_STEP = fileURLToPath(new URL("../agents/claude.mjs", import.meta.url));
const TICK_MS = 200;
const MAX_SAID = 1000;
const MAX_OUTPUT = 200_000;

interface Worker {
  process: StepProcess | null;
  /** The program confirmed the pause, so its clocks stand still. */
  resting: boolean;
  /** Its work is no longer wanted. Whatever it still says is ignored. */
  dropped: boolean;
}

interface Active {
  workers: Map<string, Worker>;
  stopping: boolean;
}

/** How one program ended, apart from what it already told the store. */
interface Ending {
  problem: string | null;
  back: { to: string; note: string } | null;
  decision: { redo: boolean; note: string | null } | null;
}

export interface EngineOptions {
  store: Store;
  /** Where runs keep their files. */
  folder: string;
  workflows: () => Workflow[];
  now?: () => Date;
  claude?: string[];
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

  start(workflowId: string, request: { trigger: Trigger; choice?: string | null; due?: string | null; source?: Source | null; why?: string | null }): string {
    const workflow = this.workflow(workflowId);
    if (!workflow) throw new EngineError("This workflow doesn't exist.");
    const choice = request.choice ?? null;
    // Started by hand, it still goes on from the newest result of the workflow it belongs to.
    const newest = workflow.after === null ? undefined : this.store.runs(workflow.after).find((run) => run.state === "done");
    const source = request.source ?? (newest ? { workflow: newest.workflow, run: newest.id } : null);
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
      source,
      why: request.why ?? null,
      steps: workflow.steps.map(({ id: step, title, role, by, model, needs, under, once }) => ({ id: step, title, role, by, model, needs, under, once })),
    });
    this.go(id);
    return id;
  }

  pause(id: string): void {
    const { workers } = this.open(id);
    if (this.run(id).hold) return;
    this.store.append(id, null, { type: "control", action: "pause", note: null });
    for (const worker of workers.values()) worker.process?.send({ type: "pause" });
    this.next(id);
  }

  resume(id: string): void {
    const { workers } = this.open(id);
    if (!this.run(id).hold) return;
    this.store.append(id, null, { type: "control", action: "resume", note: null });
    for (const worker of workers.values()) {
      worker.resting = false;
      worker.process?.send({ type: "resume" });
    }
    this.next(id);
  }

  stop(id: string): void {
    const active = this.open(id);
    this.store.append(id, null, { type: "control", action: "stop", note: null });
    active.stopping = true;
    for (const worker of active.workers.values()) worker.process?.kill();
    this.next(id);
  }

  /** Does a step again, and every step that builds on it. */
  redo(id: string, step: string, note: string | null): void {
    const run = this.run(id);
    if (!run.steps.some((candidate) => candidate.id === step && (candidate.attempt > 0 || candidate.state !== "todo"))) throw new EngineError("This step hasn't run yet.");
    if (isOver(run)) this.makeRoom(run.workflow);
    this.drop(run, step);
    this.store.append(id, step, { type: "control", action: "redo", note: note?.trim() || null });
    for (const worker of this.active.get(id)?.workers.values() ?? []) {
      worker.resting = false;
      worker.process?.send({ type: "resume" });
    }
    if (this.active.has(id)) this.next(id);
    else this.go(id);
  }

  skip(id: string, step: string): void {
    this.open(id);
    if (this.step(id, step).state !== "stuck") throw new EngineError("Only a step that is stuck can be skipped.");
    this.store.append(id, step, { type: "control", action: "skip", note: null });
    this.store.append(id, step, { type: "step.ended", result: "skipped", reason: "You skipped it." });
    this.next(id);
  }

  message(id: string, step: string, text: string): void {
    const { workers } = this.open(id);
    this.step(id, step);
    if (!text.trim()) throw new EngineError("Write a message first.");
    this.store.append(id, step, { type: "message", text: text.trim() });
    workers.get(step)?.process?.send({ type: "message", text: text.trim() });
  }

  /** `picked` are the things of the list that the answer is about. Only the first answer to a question with a list is about any. */
  answer(id: string, step: string, key: string, choice: string, picked: string[] = []): void {
    const { workers } = this.open(id);
    const { ask } = this.step(id, step);
    if (!ask || ask.key !== key) throw new EngineError("This question is no longer open.");
    if (!ask.options.includes(choice)) throw new EngineError("This isn't one of the answers.");
    const chosen = ask.pick && { picked: choice === ask.options[0] ? [...new Set(picked)] : [] };
    if (chosen?.picked.some((thing) => !ask.pick?.some((one) => one.id === thing))) throw new EngineError("The list has changed. Look at it again.");
    if (chosen && choice === ask.options[0] && chosen.picked.length === 0) throw new EngineError("Pick something first.");
    this.store.append(id, step, { type: "answer", key, choice, ...chosen });
    workers.get(step)?.process?.send({ type: "answer", key, choice, ...chosen });
  }

  /** Picks up the runs that were open when Coppicer closed. */
  resumeUnfinished(): void {
    for (const run of this.store.openRuns().reverse()) {
      if (this.active.has(run.id)) continue;
      for (const step of run.steps.filter((candidate) => candidate.state === "working")) {
        this.store.append(run.id, step.id, { type: "step.ended", result: "failed", reason: "Coppicer closed during this step.", interrupted: true });
        if (step.once) {
          this.store.append(run.id, step.id, { type: "step.stuck", reason: "Coppicer closed during this step, so nobody knows if it finished. Look before you do it again." });
        }
      }
      this.go(run.id);
    }
  }

  /** Stops every program without ending the runs, so the next start can go on with them. */
  close(): void {
    this.closed = true;
    for (const { workers } of this.active.values()) for (const worker of workers.values()) worker.process?.kill();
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

  private step(id: string, step: string): StepView {
    const found = this.run(id).steps.find((candidate) => candidate.id === step);
    if (!found) throw new EngineError("This step doesn't exist.");
    return found;
  }

  private open(id: string): Active {
    const active = this.active.get(id);
    if (!active) throw new EngineError("This run is already over.");
    return active;
  }

  /** One run at a time for each workflow. One that only waits for the operator makes room for the next. */
  private makeRoom(workflow: string): void {
    for (const run of this.store.openRuns()) {
      if (run.workflow !== workflow) continue;
      if (run.state !== "stuck") throw new EngineError("This workflow is already working.");
      const reason = run.steps.find((step) => step.state === "stuck")?.reason ?? null;
      this.active.delete(run.id);
      this.store.append(run.id, null, { type: "run.ended", outcome: "failed", reason });
    }
  }

  /** Ends the work on a step and on everything that builds on it. */
  private drop(run: RunView, step: string): void {
    const workers = this.active.get(run.id)?.workers;
    for (const id of downstream(run.steps, step)) {
      const worker = workers?.get(id);
      if (!worker) continue;
      worker.dropped = true;
      worker.process?.kill();
      workers?.delete(id);
    }
  }

  private go(id: string): void {
    this.active.set(id, { workers: new Map(), stopping: false });
    this.next(id);
  }

  /** Starts whatever can start now. Called after everything that happens to a run. */
  private next(id: string): void {
    const active = this.active.get(id);
    if (this.closed || !active) return;
    const run = this.run(id);
    const { workers } = active;
    if (active.stopping) {
      if (workers.size === 0) this.finish(id, "stopped");
      return;
    }
    if (run.hold) {
      if (run.hold === "pausing" && [...workers.values()].every((worker) => worker.resting)) this.store.append(id, null, { type: "run.paused" });
      return;
    }
    const workflow = this.workflow(run.workflow);
    for (const { id: stepId } of run.steps) {
      // Read again each time, because starting one step can change the others.
      const step = this.step(id, stepId);
      if (workers.has(stepId) || !["todo", "failed", "consulting"].includes(step.state)) continue;
      if (!step.needs.every((need) => isReady(this.step(id, need)))) continue;
      if (step.once && step.worked && !step.again) {
        this.store.append(id, stepId, { type: "step.ended", result: "skipped", reason: "It was already done in this run, so it wasn't done twice." });
        return this.next(id);
      }
      if (workers.size >= (workflow?.slots ?? 1)) break;
      const spec = workflow?.steps.find((candidate) => candidate.id === stepId);
      if (!workflow || !spec) this.store.append(id, stepId, { type: "step.stuck", reason: "This step is no longer in the workflow's file." });
      else if (step.state === "consulting") this.repair(id, workflow, spec, step.reason ?? "");
      else this.work(id, workflow, spec);
    }
    if (workers.size === 0 && this.run(id).steps.every(isReady)) this.finish(id, "done");
  }

  private finish(id: string, outcome: "done" | "stopped"): void {
    this.active.delete(id);
    this.store.append(id, null, { type: "run.ended", outcome, reason: null });
    this.save(id, outcome === "done" ? "finished" : "stopped", true);
  }

  /** Puts finished work into git: a commit after each step, and a push when the run is over. */
  private save(id: string, what: string, over: boolean): void {
    const run = this.run(id);
    for (const folder of this.workflow(run.workflow)?.saves ?? []) {
      void save(folder, `${run.name}: ${what}\n\nRun ${id}`, over).then((saved) => {
        if (saved && !this.closed) this.store.append(id, null, { type: "run.saved", ...saved });
      });
    }
  }

  private work(id: string, workflow: Workflow, spec: StepSpec): void {
    const before = this.step(id, spec.id);
    const attempt = before.attempt + 1;
    const notes = [...before.notes, ...(before.state === "failed" ? [`The last try failed: ${before.reason}`] : [])];
    this.store.append(id, spec.id, { type: "step.started", attempt });
    this.launch(id, workflow, spec, spec.id, { mode: "work", attempt, notes, about: null }, (ending) => {
      const step = this.step(id, spec.id);
      if (this.active.get(id)?.stopping) {
        this.store.append(id, spec.id, { type: "step.ended", result: "failed", reason: "You stopped it." });
        return;
      }
      const { problem, back } = ending;
      if (problem === null && back && back.to !== spec.id && downstream(this.run(id).steps, back.to).has(spec.id)) {
        if ((this.run(id).rounds[`${spec.id}>${back.to}`] ?? 0) < spec.rounds) {
          this.drop(this.run(id), back.to);
          this.store.append(id, spec.id, { type: "back", ...back });
          return;
        }
        this.store.append(id, spec.id, { type: "step.ended", result: "failed", reason: back.note });
        this.store.append(id, spec.id, { type: "step.stuck", reason: `It sent the work back ${spec.rounds} times and it still isn't good: ${back.note}` });
        return;
      }
      const reason = problem ?? (back ? `It tried to send work back to "${back.to}", which doesn't come before it.` : null);
      this.store.append(id, spec.id, { type: "step.ended", result: reason === null ? "ok" : "failed", reason });
      if (reason === null) this.save(id, this.step(id, spec.id).output?.title ?? spec.title, false);
      if (reason === null || (!spec.once && this.step(id, spec.id).failures < spec.tries)) return;
      // A step that must not be repeated comes straight to the operator.
      if (spec.under && !spec.once && !step.repaired) this.store.append(id, spec.id, { type: "lead.asked", lead: spec.under, reason });
      else this.store.append(id, spec.id, { type: "step.stuck", reason });
    });
  }

  /** Asks the lead of a failed step what to do, before the operator is asked. */
  private repair(id: string, workflow: Workflow, failed: StepSpec, problem: string): void {
    const lead = workflow.steps.find((step) => step.id === failed.under);
    if (!lead) {
      this.store.append(id, failed.id, { type: "step.stuck", reason: problem });
      return;
    }
    const about = { step: failed.id, title: failed.title, problem, instructions: failed.instructions };
    this.launch(id, workflow, lead, failed.id, { mode: "repair", attempt: this.step(id, failed.id).attempt, notes: [], about }, ({ decision, problem: trouble }) => {
      const redo = trouble === null && decision?.redo === true;
      this.store.append(id, failed.id, { type: "lead.decided", lead: lead.id, redo, note: decision?.note ?? null });
      if (!redo) this.store.append(id, failed.id, { type: "step.stuck", reason: decision?.note ? `${problem} ${lead.title} says: ${decision.note}` : problem });
    });
  }

  /** Runs one program and listens to it. `key` is the step it works for. */
  private launch(id: string, workflow: Workflow, spec: StepSpec, key: string, how: Pick<StepStart, "mode" | "attempt" | "notes" | "about">, onEnd: (ending: Ending) => void): void {
    const run = this.run(id);
    const folder = join(this.options.folder, id, how.mode === "work" ? `${spec.id}-${how.attempt}` : `${spec.id}-repairs-${key}-${how.attempt}`);
    mkdirSync(folder, { recursive: true });
    const worker: Worker = { process: null, resting: false, dropped: false };
    this.active.get(id)?.workers.set(key, worker);
    const ending: Ending = { problem: null, back: null, decision: null };
    let failedCheck: string | null = null;
    let forced: string | null = null;
    let quiet = 0;
    let used = 0;
    let said = 0;

    const onLine = (line: FromStep) => {
      if (this.closed || worker.dropped || forced !== null) return;
      quiet = 0;
      switch (line.type) {
        case "alive":
        case "problem":
          return;
        case "paused":
          if (this.run(id).hold !== "pausing") return;
          worker.resting = true;
          this.next(id);
          return;
        case "back":
          ending.back = { to: line.to, note: line.note };
          return;
        case "decide":
          ending.decision = { redo: line.redo, note: line.note };
          return;
        case "said":
          said += 1;
          if (said <= MAX_SAID) this.store.append(id, spec.id, line);
          return;
        case "activity":
        case "usage":
        case "reply":
          this.store.append(id, spec.id, line);
          return;
      }
      // The rest is work, and a lead that repairs something doesn't do its own work again.
      if (how.mode === "repair") return;
      switch (line.type) {
        case "helper":
          this.store.append(id, spec.id, { ...line, type: "helper.started" });
          return;
        case "helper-done":
          this.store.append(id, spec.id, { ...line, type: "helper.ended" });
          return;
        case "output":
          if (JSON.stringify(line.data).length > MAX_OUTPUT) failedCheck ??= "Its result is too big to pass on. It belongs in a file.";
          else this.store.append(id, spec.id, line);
          return;
        case "file": {
          const kind = this.kindOf(folder, line.name);
          if (kind) this.store.append(id, spec.id, { ...line, kind });
          else this.store.append(id, spec.id, { type: "said", text: `The file "${line.name}" isn't in the step's folder or has an unknown kind.` });
          return;
        }
        case "check":
          if (line.result === "fail") failedCheck ??= line.evidence ?? line.name;
          this.store.append(id, spec.id, line);
          return;
        case "ask": {
          const { answers, picked } = this.run(id);
          const known = answers[line.key];
          // A list that is asked again may have lost some of what was picked, and what is new on it was never agreed to.
          const still = line.pick && { picked: (picked[line.key] ?? []).filter((thing) => line.pick?.some((one) => one.id === thing)) };
          if (known !== undefined) worker.process?.send({ type: "answer", key: line.key, choice: known, ...still });
          else this.store.append(id, spec.id, line);
        }
      }
    };

    // Counted in ticks, not in wall time, so a sleeping computer doesn't make a step late.
    const clock = setInterval(() => {
      if (worker.resting || (how.mode === "work" && this.store.run(id)?.steps.find((step) => step.id === spec.id)?.ask)) return;
      quiet += TICK_MS;
      used += TICK_MS;
      if (forced !== null) return;
      if (quiet > spec.quietSeconds * 1000) forced = `No sign of life for ${duration(spec.quietSeconds)}.`;
      else if (used > spec.limitMinutes * 60_000) forced = `It took longer than ${duration(spec.limitMinutes * 60)}.`;
      if (forced !== null) worker.process?.kill();
    }, TICK_MS);

    const program = spec.program.length > 0 ? spec.program : ["node", CLAUDE_STEP];
    worker.process = new StepProcess(program, workflow.folder, onLine, (problem) => {
      clearInterval(clock);
      if (this.closed || worker.dropped) return;
      this.active.get(id)?.workers.delete(key);
      // A check that fails is the reason for sending work back, not a failure of the one who checks.
      onEnd({ ...ending, problem: forced ?? problem ?? (ending.back ? null : failedCheck) });
      this.next(id);
    });
    worker.process.send({
      type: "start",
      mode: how.mode,
      run: id,
      workflow: workflow.id,
      step: spec.id,
      title: spec.title,
      role: spec.role,
      attempt: how.attempt,
      choice: run.choice,
      trigger: run.trigger,
      folder,
      instructions: spec.instructions,
      settings: Object.fromEntries(workflow.settings.map(({ id: setting, value }) => [setting, value])),
      rules: rulesFor(workflow.id, spec.id, this.store.changes()).map((rule) => rule.text),
      notes: how.notes,
      answers: run.answers,
      inputs: this.inputs(run, spec),
      about: how.about,
      claude: spec.program.length > 0 ? null : { command: this.options.claude ?? ["claude"], model: spec.model, tools: spec.tools, folders: spec.folders, shape: spec.shape },
    });
  }

  /** The results a step needs. The first steps get the result of the workflow that started this one. */
  inputs(run: RunView, spec: Pick<StepSpec, "needs">): Record<string, Input> {
    const passed = (from: RunView, step: StepView): Input => ({
      title: step.output?.title ?? null,
      data: step.output?.data ?? null,
      files: step.files.map((file) => join(this.options.folder, from.id, `${step.id}-${file.attempt}`, file.name)),
    });
    if (spec.needs.length > 0) {
      return Object.fromEntries(run.steps.filter((step) => spec.needs.includes(step.id) && step.state === "ok").map((step) => [step.id, passed(run, step)]));
    }
    const source = run.source && this.store.run(run.source.run);
    if (!source) return {};
    const last = source.steps.filter((step) => step.state === "ok" && !source.steps.some((other) => other.needs.includes(step.id)));
    const [only] = last;
    if (!only) return {};
    return Object.fromEntries(last.map((step) => [last.length === 1 ? source.workflow : `${source.workflow}:${step.id}`, passed(source, step)]));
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
