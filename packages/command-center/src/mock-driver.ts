import fs from "node:fs";
import path from "node:path";
import { GitError, git } from "./git.js";
import { isInside } from "./paths.js";
import { CONDUCTOR_TOOL_PREFIX, type AgentDriver, type AgentStart, type DriverEvent, type ToolCall } from "./driver.js";

/**
 * A scripted agent engine. It uses no model and no usage, so MOCK_MODE and the tests run with zero keys. It is not a
 * pretend engine in what matters: every action goes through the gate as the tool call a real agent would make, files
 * are really written and really committed in the agent's worktree, and Conductor's own tools are really called.
 */

export type TurnUsage = { inputTokens: number; outputTokens: number; costUsd: number };

type Scripted = { usage?: Partial<TurnUsage> };
export type MockStep =
  | (Scripted & { do: "say"; text: string })
  /** The Write tool. `otherwise` runs when the gate refuses it or it fails. */
  | (Scripted & { do: "write"; file: string; content: string; otherwise?: MockStep[] })
  /** Bash: stage everything and commit. */
  | (Scripted & { do: "commit"; message: string; otherwise?: MockStep[] })
  /** Any other tool call. It is put to the gate and has no effect when allowed. */
  | (Scripted & { do: "call"; tool: string; input: Record<string, unknown>; otherwise?: MockStep[] })
  /** Conductor's report_result. `otherwise` runs when the report is not accepted. */
  | (Scripted & { do: "report"; input: unknown; otherwise?: MockStep[] })
  /** The engine is busy for a while without a response. Costs nothing. */
  | { do: "pause"; ms: number }
  /** The engine fails. */
  | { do: "crash"; message: string }
  /** The agent stops and waits for a message. The script goes on when the session is resumed. */
  | { do: "end_turn" };

export type MockOptions = {
  /** What the agent does, given where it runs and what it was asked. Defaults to a short demonstration. */
  script?: (request: { cwd: string; prompt: string }) => MockStep[];
  /** What one response uses unless the step says otherwise. */
  perTurn?: TurnUsage;
};

const DEFAULT_TURN: TurnUsage = { inputTokens: 1500, outputTokens: 400, costUsd: 0.02 };
const MOCK_IDENTITY = { GIT_AUTHOR_NAME: "Mock agent", GIT_AUTHOR_EMAIL: "mock-agent@localhost", GIT_COMMITTER_NAME: "Mock agent", GIT_COMMITTER_EMAIL: "mock-agent@localhost" };

/** What the mock does when nobody scripted it: leave a note in its worktree, commit it, and say plainly what it was. */
export function demonstrationScript(request: { prompt: string }): MockStep[] {
  return [
    { do: "say", text: "Mock mode: no model is running. I will record the goal in a note and report." },
    { do: "write", file: "conductor-mock-note.md", content: `# Mock agent note\n\nNo model ran and no code was changed. The goal was:\n\n${request.prompt.trim()}\n` },
    { do: "commit", message: "mock: record the goal" },
    {
      do: "report",
      input: {
        status: "done",
        summary: "Mock mode: no model ran. The goal is recorded in conductor-mock-note.md on this branch; nothing else was changed.",
        checks: [],
        gaps: [{ piece: "The goal itself", why: "Mock mode runs no model, so no real work was done.", tried: "Nothing; this is what the mock engine does." }],
      },
    },
  ];
}

export function mockDriver(options: MockOptions = {}): AgentDriver {
  const perTurn = options.perTurn ?? DEFAULT_TURN;
  const script = options.script ?? demonstrationScript;
  /** What is left of each session's script. A resumed session carries on from here. */
  const sessions = new Map<string, MockStep[]>();
  let started = 0;
  let calls = 0;

  return {
    name: "mock",
    start(request: AgentStart) {
      let interrupted = false;
      let wake: (() => void) | null = null;
      const interrupt = () => {
        interrupted = true;
        wake?.();
      };
      const pause = (ms: number) => new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });

      async function* events(): AsyncGenerator<DriverEvent> {
        let sessionId = request.resumeSessionId;
        let queue = sessionId === undefined ? undefined : sessions.get(sessionId);
        if (sessionId !== undefined && !queue) {
          yield { type: "end", reason: "error", error: `There is no session ${sessionId} to resume. Mock sessions are kept in memory and are gone after a restart.` };
          return;
        }
        if (!queue || sessionId === undefined) {
          started += 1;
          sessionId = `mock-${started}`;
          queue = [...script({ cwd: request.cwd, prompt: request.prompt })];
          sessions.set(sessionId, queue);
        }
        yield { type: "session", sessionId, credential: "none" };

        let turns = 0;
        let usd = 0;
        const turn = (step: { usage?: Partial<TurnUsage> }): DriverEvent => {
          const used = { ...perTurn, ...step.usage };
          turns += 1;
          usd += used.costUsd;
          return { type: "turn", ...used };
        };
        /** Puts a call to the gate, then does it. Returns the event, and whether the step's `otherwise` applies. */
        const attempt = async (name: string, input: Record<string, unknown>, act: () => Promise<{ ok: boolean; detail: string }>): Promise<{ event: DriverEvent; went: boolean }> => {
          calls += 1;
          const call: ToolCall = { id: `call-${calls}`, name, input };
          const decision = await request.gate(call);
          if (!decision.allow) return { event: { type: "tool", call, outcome: "denied", detail: decision.reason }, went: false };
          const result = await act();
          return { event: { type: "tool", call, outcome: result.ok ? "ran" : "failed", detail: result.detail }, went: result.ok };
        };

        if (queue.length === 0) {
          // Resumed with nothing left to do: a model would still answer the message.
          yield { type: "text", text: "I have nothing more to do." };
          yield turn({});
          yield { type: "end", reason: "turn_ended" };
          return;
        }

        while (true) {
          if (interrupted) return yield { type: "end", reason: "interrupted" };
          if (turns >= request.limits.turns) return yield { type: "end", reason: "turn_limit" };
          if (usd >= request.limits.usd) return yield { type: "end", reason: "spend_limit" };
          const step = queue.shift();
          if (!step || step.do === "end_turn") return yield { type: "end", reason: "turn_ended" };
          if (step.do === "crash") return yield { type: "end", reason: "error", error: step.message };
          if (step.do === "pause") {
            await pause(step.ms);
            continue;
          }
          if (step.do === "say") {
            yield { type: "text", text: step.text };
            yield turn(step);
            continue;
          }

          let done: { event: DriverEvent; went: boolean };
          if (step.do === "write") {
            const target = path.resolve(request.cwd, step.file);
            done = await attempt("Write", { file_path: target, content: step.content }, async () => {
              // A real agent can write anywhere the gate lets it. The mock never does, whatever the gate says, and a
              // link inside its folder that leads out of it does not count as inside.
              if (!isInside(target, request.cwd)) {
                return { ok: false, detail: `The mock engine writes only inside its own folder, and ${target} is outside it.` };
              }
              const relative = path.relative(request.cwd, target).split(path.sep).join("/");
              try {
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, step.content);
              } catch (error) {
                return { ok: false, detail: `Could not write ${relative || "."}: ${error instanceof Error ? error.message : String(error)}` };
              }
              return { ok: true, detail: `Wrote ${relative}` };
            });
          } else if (step.do === "commit") {
            done = await attempt("Bash", { command: `git add --all && git commit -m ${JSON.stringify(step.message)}` }, async () => {
              try {
                await git(request.cwd, ["add", "--all"]);
                // The mock is not the operator and has no key of theirs, so its commits are never signed.
                await git(request.cwd, ["commit", "--quiet", "--no-gpg-sign", "-m", step.message], { env: MOCK_IDENTITY });
                return { ok: true, detail: `Committed ${await git(request.cwd, ["rev-parse", "--short", "HEAD"])}` };
              } catch (error) {
                if (!(error instanceof GitError)) throw error;
                return { ok: false, detail: error.stderr.trim() || "Nothing to commit." };
              }
            });
          } else if (step.do === "call") {
            done = await attempt(step.tool, step.input, async () => ({ ok: true, detail: "Allowed. The mock engine does not carry this tool out." }));
          } else {
            const input = typeof step.input === "object" && step.input !== null && !Array.isArray(step.input) ? step.input as Record<string, unknown> : { value: step.input };
            done = await attempt(`${CONDUCTOR_TOOL_PREFIX}report_result`, input, async () => {
              const tool = request.tools.report_result;
              if (!tool) return { ok: false, detail: "This session was not given the tool report_result." };
              const answer = await tool(step.input);
              return { ok: answer.ok, detail: answer.text };
            });
          }
          yield done.event;
          yield turn(step);
          if (!done.went && step.otherwise) queue.unshift(...step.otherwise);
        }
      }

      return { events: events(), interrupt };
    },
  };
}
