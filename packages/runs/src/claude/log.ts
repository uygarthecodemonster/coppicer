// What a session or an agent did, from its log, in the words of Coppicer's own events.
import { withAct, type Act, type EventBody, type RunEvent } from "../events.js";
import { asList, asNumber, asObject, asText, asTime, type Json } from "./files.js";

export interface Log {
  events: RunEvent[];
  /** What it was told to do first. */
  task: string | null;
  now: string | null;
  /** The last things it did, one letter each. */
  acts: string;
  result: unknown;
  /** How much it has in its head: the size of its last request and answer. */
  tokens: number;
  model: string | null;
  folder: string | null;
  lastAt: string | null;
  /** A question to the operator that has no answer yet. */
  asks: { question: string; options: string[] } | null;
  /** From a message of the operator to the last sign of work on it. */
  turns: { from: string; to: string }[];
}

const HANDS_BACK = new Set(["SubagentHandback", "StructuredOutput"]);

export const cut = (text: string, most: number): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > most ? `${flat.slice(0, most - 1).trimEnd()}…` : flat;
};

const base = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
/** A command can have a key in it, and this page may be on a shared screen. */
const masked = (text: string): string => text.replace(/(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{24,}/gi, "…");
const host = (url: string): string => (URL.canParse(url) ? new URL(url).host : url);

const KINDS: Record<string, Act> = {
  Read: "r", Grep: "s", Glob: "s", WebSearch: "b", WebFetch: "b", Edit: "w", MultiEdit: "w", NotebookEdit: "w", Write: "w",
  Agent: "a", Task: "a", Workflow: "a", SendMessage: "a", ToolSearch: "t", TodoWrite: "t", TaskCreate: "t", TaskUpdate: "t", AskUserQuestion: "t", Skill: "r",
};
/** What kind of thing the use of a tool is. */
export function actOf(name: string): Act {
  const [, server = "", tool = ""] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [];
  if (/browser|chrome/i.test(server)) return "b";
  return KINDS[name] ?? (tool === "update_plan" ? "t" : "x");
}

/** One use of a tool, in plain words. */
export function toolLine(name: string, given: unknown): string {
  const input = asObject(given);
  const of = (key: string): string => cut(asText(input[key]) ?? "", 90);
  const file = base(asText(input.file_path) ?? asText(input.notebook_path) ?? "a file");
  switch (name) {
    case "Read":
      return `Reads ${file}`;
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return `Changes ${file}`;
    case "Write":
      return `Writes ${file}`;
    case "Bash":
    case "PowerShell":
      return of("description") || `Runs ${cut(masked((asText(input.command) ?? "a command").replace(/^\s*cd\s+("[^"]*"|\S+)\s*(&&|;)\s*/, "").split("\n")[0] ?? ""), 70)}`;
    case "Grep":
    case "Glob":
      return `Searches for ${of("pattern")}`;
    case "WebSearch":
      return `Searches the web for ${of("query")}`;
    case "WebFetch":
      return `Reads ${host(asText(input.url) ?? "a page")}`;
    case "Agent":
    case "Task":
      return `Sends out an agent: ${of("description")}`;
    case "Workflow":
      return `Starts a swarm${of("name") && `: ${of("name")}`}`;
    case "Skill":
      return `Uses the skill ${of("skill")}`;
    case "ToolSearch":
      return "Looks for a tool";
    case "AskUserQuestion":
      return "Asks you a question";
    case "SendMessage":
      return "Writes to another agent";
    case "SendUserFile":
      return "Sends you a file";
    default: {
      const [, server = "", tool = ""] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [];
      if (/browser|chrome/i.test(server)) return "Uses the browser";
      if (tool === "update_plan") return "Updates its plan";
      return tool ? `Uses ${tool.replaceAll("_", " ")}` : `Uses ${name}`;
    }
  }
}

/** The words of a person, without what the program around them added. */
export function plain(text: string): string {
  return text
    .replace(/<(system-reminder|task-notification|local-command-[a-z]+|command-[a-z]+|side-sessions-event|ci-monitor-event)\b[^>]*>[\s\S]*?<\/\1>/g, "")
    .trim();
}

/** A name for a result of any shape. */
export function titleOf(result: unknown): string | null {
  if (typeof result === "string") {
    const text = result.trim();
    if (/^[{[]/.test(text)) {
      const [, , said] = /"(title|headline|summary|message|verdict|answer|reason|name)"\s*:\s*"((?:[^"\\]|\\.){3,})/.exec(text) ?? [];
      return said ? cut(said.replace(/\\[nrt]/g, " ").replace(/\\(.)/g, "$1"), 64) : "Result";
    }
    const line = text.split("\n").map((part) => part.replace(/^[#>*\-\s]+|\*\*/g, "").trim()).find(Boolean);
    return line ? cut(line, 64) : null;
  }
  if (Array.isArray(result)) return `${result.length} result${result.length === 1 ? "" : "s"}`;
  if (typeof result !== "object" || result === null) return result === null || result === undefined ? null : String(result);
  const fields = result as Json;
  for (const key of ["title", "headline", "summary", "message", "verdict", "answer", "reason", "name"]) {
    const text = asText(fields[key]);
    if (text) return titleOf(text);
  }
  const [key, value] = Object.entries(fields).find(([, entry]) => Array.isArray(entry)) ?? [];
  return key && Array.isArray(value) ? `${value.length} ${(value.length === 1 ? key.replace(/s$/, "") : key).replaceAll("_", " ")}` : "Result";
}

const textOf = (content: unknown): string => (typeof content === "string" ? content : asList(content).map((part) => (asObject(part).type === "text" ? (asText(asObject(part).text) ?? "") : "")).filter(Boolean).join("\n"));

/** Reads a log, or the end of one. `lead` is the session itself, where every message comes from the operator. */
export function readLog(records: Json[], run: string, step: string, { lead = false } = {}): Log {
  const log: Log = { events: [], task: null, now: null, acts: "", result: null, tokens: 0, model: null, folder: null, lastAt: null, asks: null, turns: [] };
  let asked: unknown = null;
  /** The last answer was its final one, so whatever comes next begins a new turn. */
  let ended = true;
  const add = (at: string, place: number, body: EventBody) => log.events.push({ ...body, seq: Date.parse(at) * 10 + Math.min(9, place), run, step, at } as RunEvent);
  for (const record of records) {
    log.folder = asText(record.cwd) ?? log.folder;
    const at = asTime(record.timestamp);
    const message = asObject(record.message);
    if (!at || (record.type !== "user" && record.type !== "assistant")) continue;
    log.lastAt = at;
    const text = record.type === "user" ? plain(textOf(message.content)) : "";
    const said = text !== "" && record.isMeta !== true;
    const turn = log.turns.at(-1);
    if (turn && !ended && !(lead && said)) turn.to = at;
    else log.turns.push({ from: at, to: at });
    ended = message.stop_reason === "end_turn";
    if (record.type === "user") {
      if (asked && asList(message.content).some((part) => asObject(part).tool_use_id === asked)) log.asks = asked = null;
      if (!said) continue;
      if (!lead && log.task === null) log.task = text;
      else if (lead && !record.isCompactSummary) add(at, 0, { type: "message", text: cut(text, 600) });
      continue;
    }
    log.model = asText(message.model) ?? log.model;
    const usage = asObject(message.usage);
    const used = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens"].reduce((sum, key) => sum + (asNumber(usage[key]) ?? 0), 0);
    if (used > 0) log.tokens = used;
    asList(message.content).map(asObject).forEach((part, place) => {
      if (part.type === "text" && asText(part.text)) {
        add(at, place, { type: "said", text: cut(String(part.text).replace(/\*\*|`/g, ""), 900) });
        log.result = part.text;
      }
      if (part.type !== "tool_use") return;
      const name = String(part.name);
      if (HANDS_BACK.has(name)) {
        const given = asObject(part.input);
        log.result = name === "SubagentHandback" ? (given.message ?? given) : given;
        add(at, place, { type: "output", title: titleOf(log.result) ?? "Result", data: null });
        return;
      }
      if (name === "AskUserQuestion") {
        const [first] = asList(asObject(part.input).questions).map(asObject);
        asked = part.id;
        log.asks = { question: cut(asText(first?.question) ?? "It has a question for you", 300), options: asList(first?.options).map((option) => asText(asObject(option).label)).filter((label) => label !== null) };
      }
      const act = actOf(name);
      log.now = toolLine(name, part.input);
      log.acts = withAct(log.acts, act);
      add(at, place, { type: "activity", text: log.now, done: null, total: null, act });
    });
  }
  return log;
}
