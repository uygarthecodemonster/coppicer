// What a step's program needs to talk to Coppicer. Nothing here is required:
// any program can do it, with one JSON object per line in both directions.
import { createInterface } from "node:readline";

export const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

/** Waits for the start message and gives what the step needs to work, to ask and to rest. */
export async function connect({ onMessage = () => undefined } = {}) {
  const answers = new Map();
  let resting = null;
  let wake = () => undefined;
  let begin;
  const started = new Promise((resolve) => (begin = resolve));
  createInterface({ input: process.stdin })
    .on("line", (line) => {
      const message = JSON.parse(line);
      if (message.type === "start") begin(message);
      else if (message.type === "pause") resting ??= new Promise((resolve) => (wake = resolve));
      else if (message.type === "resume") {
        resting = null;
        wake();
      } else if (message.type === "message") onMessage(message.text);
      else if (message.type === "answer") answers.get(message.key)?.(message);
    })
    .on("close", () => process.exit(0));

  return {
    start: await started,
    /** Call it between two pieces of work. It only takes time while the operator has paused the run. */
    async rest() {
      if (!resting) return;
      say({ type: "paused" });
      await resting;
    },
    ask: (key, question, options) =>
      new Promise((resolve) => {
        answers.set(key, ({ choice }) => resolve(choice));
        say({ type: "ask", key, question, options });
      }),
    /** Asks with a list to pick from. Gives the answer and the ids of what was picked: { choice, picked }. */
    askList: (key, question, options, pick, { danger = false } = {}) =>
      new Promise((resolve) => {
        answers.set(key, ({ choice, picked = [] }) => resolve({ choice, picked }));
        say({ type: "ask", key, question, options, pick, danger });
      }),
  };
}
