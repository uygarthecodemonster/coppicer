// Everything the pages say about a state, in one place and in plain words.

export const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;

export function lasted(from, to) {
  const seconds = Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000));
  if (seconds < 90) return count(seconds, "second", "seconds");
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return count(minutes, "minute", "minutes");
  const hours = Math.round(minutes / 60);
  return hours < 48 ? count(hours, "hour", "hours") : count(Math.round(hours / 24), "day", "days");
}

export const ago = (from, now = new Date()) => (now - new Date(from) < 20_000 ? "just now" : `${lasted(from, now)} ago`);

const clock = (date) => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const shifted = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export function when(value, now = new Date()) {
  const date = new Date(value);
  if (sameDay(date, now)) return `today at ${clock(date)}`;
  if (sameDay(date, shifted(now, 1))) return `tomorrow at ${clock(date)}`;
  if (sameDay(date, shifted(now, -1))) return `yesterday at ${clock(date)}`;
  return `${date.getDate()} ${date.toLocaleString("en-GB", { month: "long" })} at ${clock(date)}`;
}

/** The one line under a workflow's name. */
export function workflowLine({ run, next, on }, now = new Date()) {
  const later = !on ? "It's switched off." : next ? `Starts ${when(next, now)}.` : "Starts when you press the button.";
  if (!run) return later;
  switch (run.state) {
    case "working":
      return run.now ?? "Getting ready";
    case "pausing":
      return "Pausing after what it's doing now";
    case "paused":
      return "Paused";
    case "asking":
      return "Waiting for your answer";
    case "stuck":
      return run.reason ?? "It's stuck";
    case "done":
      return `Finished ${ago(run.endedAt, now)}. ${later}`;
    case "stopped":
      return `You stopped it ${ago(run.endedAt, now)}. ${later}`;
    default:
      return `Went wrong ${ago(run.endedAt, now)}. ${later}`;
  }
}

export function stepLine(step, run) {
  switch (step.state) {
    case "todo":
      return "Not yet";
    case "working":
      if (run.ask?.step === step.id) return "Has a question for you";
      return run.state === "paused" ? "Paused" : (step.now ?? "Getting ready");
    case "ok": {
      const tries = step.attempt > 1 ? `, try ${step.attempt}` : "";
      return `Done in ${lasted(step.startedAt, step.endedAt)}${tries}`;
    }
    case "skipped":
      return step.reason ?? "Skipped";
    default:
      return step.reason ?? "Went wrong";
  }
}

/** The headline of the first page. */
export function headline({ needs, workflows, hold }) {
  if (needs.length > 0) return `${count(needs.length, "thing needs", "things need")} you`;
  if (hold) return "Everything is paused";
  const working = workflows.some(({ run }) => run && ["working", "pausing"].includes(run.state));
  return working ? "All is well, and work is going on" : "All is well, and all is quiet";
}

export function ruleLine({ undoneAt, runsSince, troubleSince }, now = new Date()) {
  if (undoneAt) return `You took it back ${ago(undoneAt, now)}.`;
  if (runsSince === 0) return "No run has used it yet.";
  const used = `${count(runsSince, "run", "runs")} since then`;
  if (troubleSince === 0) return `${used}, and nothing went wrong here.`;
  return `${used}. It still went wrong in ${troubleSince === runsSince ? "every one" : troubleSince}.`;
}

/** What to paste into Claude Code when a rule can't help, because the step is ordinary code. */
export function repairNote(run, step) {
  return [
    `A step of the Coppicer workflow "${run.name}" needs a repair.`,
    `Step: ${step.title} (${step.id}), try ${step.attempt}`,
    `What went wrong: ${step.reason ?? "I will tell you"}`,
    `Its files are in runs/${run.id}/${step.id}-${step.attempt} in Coppicer's home folder.`,
  ].join("\n");
}
