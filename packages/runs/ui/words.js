// Everything the pages say about a state, in one place and in plain words.

export const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

export function lasted(from, to) {
  const seconds = Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000));
  if (seconds < 90) return count(seconds, "second");
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return count(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 48 ? count(hours, "hour") : count(Math.round(hours / 24), "day");
}

export const ago = (from, now = new Date()) => (now - new Date(from) < 20_000 ? "just now" : `${lasted(from, now)} ago`);

const two = (number) => String(number).padStart(2, "0");

/** A running clock, such as 04:09 or 1:04:09. */
export function counter(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  return `${hours > 0 ? `${hours}:` : ""}${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`;
}
export const between = (from, to) => counter((new Date(to ?? Date.now()) - new Date(from)) / 1000);

export const clock = (value, seconds = false) => {
  const date = new Date(value);
  return `${two(date.getHours())}:${two(date.getMinutes())}${seconds ? `:${two(date.getSeconds())}` : ""}`;
};
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const shifted = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export function when(value, now = new Date()) {
  const date = new Date(value);
  if (sameDay(date, now)) return `today at ${clock(date)}`;
  if (sameDay(date, shifted(now, 1))) return `tomorrow at ${clock(date)}`;
  if (sameDay(date, shifted(now, -1))) return `yesterday at ${clock(date)}`;
  return `${date.getDate()} ${date.toLocaleString("en-GB", { month: "long" })} at ${clock(date)}`;
}

export const size = (characters) => (characters < 1000 ? `${characters} B` : `${(characters / 1000).toFixed(characters < 10_000 ? 1 : 0)} kB`);
export const short = (number) => (number < 1000 ? String(number) : number < 1_000_000 ? `${(number / 1000).toFixed(number < 10_000 ? 1 : 0)}k` : `${(number / 1_000_000).toFixed(1)}M`);

const RUN_STATES = { working: "Working", pausing: "Pausing", paused: "Paused", asking: "Asks you", stuck: "Stuck", done: "Done", failed: "Went wrong", stopped: "Stopped", rest: "Your turn", closed: "Closed", archived: "Archived" };
export const runState = (state) => RUN_STATES[state] ?? "Never ran";

/** The state of a step as the operator should see it: a question is more than just work. */
export function unitState(step, run) {
  if (step.ask || step.asking) return { kind: "asking", label: "Asks you" };
  if (run?.state === "paused" && step.state === "working") return { kind: "paused", label: "Paused" };
  if (step.opens) return { kind: step.state, label: step.state === "todo" ? "Waiting" : "Passed on" };
  // Nobody tries again in Claude Code: there it was simply stopped.
  if (run?.watched && step.state === "skipped") return { kind: "skipped", label: "Stopped" };
  const label = { todo: "Waiting", working: "Working", ok: "Done", failed: "Trying again", consulting: "Lead decides", stuck: "Stuck", skipped: "Skipped" }[step.state];
  return { kind: step.state, label };
}

/** What a step is busy with, or what came of it. */
export function unitLine(step, run) {
  if (step.ask) return step.ask.question;
  if (step.line) return step.line;
  switch (step.state) {
    case "working":
      return step.now ?? "Getting ready";
    case "ok":
      return step.output?.title ?? "Finished, with nothing to pass on";
    case "todo": {
      const waits = run.steps.filter(({ id, state }) => step.needs.includes(id) && state !== "ok" && state !== "skipped");
      return waits.length > 0 ? `Waits for ${waits.map(({ title }) => title).join(" and ")}` : "Next in line";
    }
    default:
      return step.reason ?? "";
  }
}

/** When a workflow starts next, in a few words. */
export function nextLine({ on, next, after }, name = (id) => id, now = new Date()) {
  if (!on) return "Switched off";
  if (next) return `Starts ${when(next, now)}`;
  return after ? `Starts after ${name(after)}` : "Starts by hand";
}

/** The page of a run, or of one agent in it. */
export const addressOf = (run, step) => `${run.path ?? `/r/${run.id}`}${step ? `/${step}` : ""}`;
/** A list to pick from is in the room of its workflow. Everything else is answered at the one who asks. */
export const needPath = (need) => need.path ?? (need.kind === "question" && need.ask?.pick ? `/w/${need.workflow}/now` : null) ?? (need.run ? `/r/${need.run}/${need.step ?? ""}` : null);

/** The headline of the first page. */
export function headline({ needs, workflows, hold, claude }) {
  if (needs.length > 0) return `${count(needs.length, "thing needs", "things need")} you`;
  if (hold) return "Everything is paused";
  const working = workflows.filter(({ run }) => run && ["working", "pausing"].includes(run.state)).length + (claude?.sessions ?? []).filter(({ state }) => state === "working").length;
  return working > 0 ? `All is well, ${count(working, "team")} at work` : "All is well, and all is quiet";
}

export function ruleLine({ undoneAt, runsSince, troubleSince }, now = new Date()) {
  if (undoneAt) return `You took it back ${ago(undoneAt, now)}.`;
  if (runsSince === 0) return "No new run since then.";
  const used = `${count(runsSince, "run")} since then`;
  if (troubleSince === 0) return `${used}, and nothing went wrong here.`;
  return `${used}. It still went wrong in ${troubleSince === runsSince ? "every one" : troubleSince}.`;
}

/** What became of the finished work: in git here, and on GitHub or not. */
export function savedLine({ files, commit, pushed, problem }) {
  const made = commit ? `${count(files, "file")} saved in git as ${commit}` : "Saved in git before";
  if (problem) return `${commit ? `${made}, but` : "Not saved:"} ${problem}`;
  return pushed ? `${made}, and on GitHub` : made;
}

/** The helper that says this itself. A helper that is only sent out doesn't. */
export const speaker = (event) => (event.type === "helper.started" ? null : (event.who ?? null));

/** One event as a line of the log. `name` gives the title of a step or workflow. */
export function eventLine(event, name = (id) => id) {
  switch (event.type) {
    case "run.started":
      return `Started ${{ hand: "by you", schedule: "on schedule", workflow: `with the result of ${name(event.source?.workflow)}`, lookout: `by itself. ${event.why ?? ""}` }[event.trigger]}`;
    case "run.ended":
      return { done: "Everything is done", failed: "Ended without a result", stopped: "Stopped by you" }[event.outcome];
    case "run.saved":
      return savedLine(event);
    case "step.started":
      return event.attempt > 1 ? `Try ${event.attempt} begins` : "Begins";
    case "step.ended":
      return `${{ ok: "Done", skipped: "Skipped", failed: "Went wrong" }[event.result]}${event.reason ? `: ${event.reason}` : ""}`;
    case "step.stuck":
      return `Stuck: ${event.reason}`;
    case "lead.asked":
      return `Asks ${name(event.lead)} for help: ${event.reason}`;
    case "lead.decided":
      return event.redo ? `${name(event.lead)} says: try again. ${event.note ?? ""}` : `${name(event.lead)} can't help. ${event.note ?? ""}`;
    case "back":
      return `Sends it back to ${name(event.to)}: ${event.note}`;
    case "output":
      return `Passes on "${event.title}"`;
    case "helper.started":
      return `Sends out ${event.title}: ${event.task}`;
    case "helper.ended":
      return event.ok ? `Reports back: ${event.report ?? "done"}` : `Failed: ${event.report ?? "no report"}`;
    case "file":
      return `Made: ${event.title}`;
    case "check":
      return `${event.name}: ${{ pass: "good", warn: "doubtful", fail: "not good" }[event.result]}${event.evidence ? ` (${event.evidence})` : ""}`;
    case "ask":
      return `Asks: ${event.question}`;
    case "answer":
      return `You answered: ${event.choice}${event.picked?.length ? `, ${count(event.picked.length, "thing")} picked` : ""}`;
    case "message":
      return `You: ${event.text}`;
    case "usage":
      return `Used ${short(event.tokens)} tokens`;
    case "control":
      return event.action === "skip" ? "You skipped it" : `You sent it here again${event.note ? `: ${event.note}` : ""}`;
    default:
      return event.text;
  }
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

/** "09:00, 21:00" as people say it. */
/** `weekday`: the only day on which it starts, or nothing. */
export const daily = (at, weekday = null) => `every ${weekday ? weekday[0].toUpperCase() + weekday.slice(1) : "day"} at ${at.replace(/, (?=[^,]*$)/, " and ")}`;
