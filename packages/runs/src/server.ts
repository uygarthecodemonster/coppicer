import { createReadStream, readdirSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { moment } from "./ask.js";
import type { ClaudeWatch } from "./claude/watch.js";
import { checkChange, rulesFor, withChanges, type NewChange } from "./changes.js";
import { cookieFor, type Door } from "./door.js";
import { EngineError, type Engine } from "./engine.js";
import { isOver, viewOf, type FileView, type OutputView, type RunView } from "./events.js";
import { Figures } from "./figures.js";
import { historyOf } from "./history.js";
import { numbers } from "./numbers.js";
import { lineOf, overview, rules, tokensOf, withoutData } from "./overview.js";
import { refuseAtWork, removeWorkflow } from "./remove.js";
import { hide, HOLD, isHidden, nextStart } from "./schedule.js";
import { showFile } from "./desktop.js";
import { fileOf, moveItem, putAside, readShelf } from "./shelf.js";
import type { Store } from "./store.js";
import { WorkflowError, type Workflow, type WorkflowProblem } from "./workflow.js";

const UI = fileURLToPath(new URL("../ui/", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff": "font/woff", ".woff2": "font/woff2",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
};
/** The page's files as they were at the start, so that an update on disk never mixes a new page with an old server. */
const ASSETS = new Map(readdirSync(UI, { recursive: true, encoding: "utf8" }).filter((name) => extname(name) in TYPES).map((name) => [name.replaceAll("\\", "/"), readFileSync(join(UI, name))]));
const PAGE_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const MAX_BODY = 64 * 1024;

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface ServerOptions {
  store: Store;
  engine: Engine;
  door: Door;
  folder: string;
  files: () => { workflows: Workflow[]; problems: WorkflowProblem[] };
  /** What Claude Code does on this computer, if it should be shown. */
  claude?: ClaudeWatch | null;
  /** Closes the whole program. */
  quit?: () => void;
  /** Opens a file of this computer with the program that belongs to it. */
  show?: (file: string) => void;
  now?: () => Date;
}

type Body = Record<string, unknown>;
const text = (body: Body, key: string): string => {
  const value = body[key];
  if (typeof value !== "string") throw new HttpError(400, `"${key}" is missing.`);
  return value;
};
const texts = (body: Body, key: string): string[] => {
  const value = body[key] ?? [];
  if (!Array.isArray(value) || value.some((one) => typeof one !== "string")) throw new HttpError(400, `"${key}" is no list of words.`);
  return value as string[];
};
const optional = (body: Body, key: string): string | null => (typeof body[key] === "string" ? body[key] : null);

export function makeListener({ store, engine, door, folder, files, claude = null, quit, show = showFile, now = () => new Date() }: ServerOptions): RequestListener {
  const effective = (id: string): Workflow => {
    const workflow = files().workflows.find((candidate) => candidate.id === id);
    if (!workflow) throw new HttpError(404, "This workflow doesn't exist.");
    return withChanges(workflow, store.changes());
  };
  const runOf = (id: string) => {
    const run = store.run(id);
    if (!run) throw new HttpError(404, "This run doesn't exist.");
    return run;
  };

  const figures = new Figures();
  store.listen((event) => {
    if (event?.type === "run.ended") figures.forget();
  });

  /** The run as it was at a moment, or as it is now. */
  const runAt = (id: string, until: string | undefined): RunView => {
    const run = runOf(id);
    return (until && viewOf(store.events(id, until))) || run;
  };

  /** The first page: the own workflows, and what goes on in Claude Code. */
  function home(): unknown {
    const all = files();
    const own = overview(store, all, now(), (workflow) => figures.of(workflow));
    // Only what is on the page is worth a look.
    void figures.look(all.workflows.filter(({ id }) => !isHidden(store, id)));
    const watched = claude?.home(now()) ?? null;
    const asking = (watched?.sessions ?? []).filter(({ state }) => state === "asking").map(({ path, name, project, waitsFor, lastAt }) => ({ kind: "claude", path, name, title: project, question: waitsFor, since: lastAt }));
    return { ...own, needs: [...asking, ...own.needs], claude: watched };
  }

  /** `claude/<session>`, with `swarms/<swarm>` and `steps/<step>` behind it. */
  function readClaude([, id = "", ...more]: string[], query: URLSearchParams): unknown {
    const swarm = more[0] === "swarms" ? (more[1] ?? "") : null;
    const [steps, step = ""] = swarm === null ? more : more.slice(2);
    const at = query.get("at") ?? undefined;
    const answer = steps === "steps" ? claude?.step(id, swarm, step, at) : steps === undefined ? claude?.page(id, swarm, { all: query.has("all"), at }) : null;
    if (!answer) throw new HttpError(404, "Claude Code doesn't have this anymore.");
    return answer;
  }

  function read(path: string[], query: URLSearchParams): unknown {
    const [what, id = "", more, step = ""] = path;
    const until = query.get("at") ?? undefined;
    if (what === "home" && path.length === 1) return home();
    if (what === "claude") return readClaude(path, query);
    if (what === "numbers" && path.length === 1) return numbers(store, files().workflows.filter(({ id: key }) => !isHidden(store, key)), now());
    if (what === "rules" && path.length === 1) return { rules: rules(store, files().workflows), workflows: files().workflows.map(({ id: key, name }) => ({ id: key, name })) };
    if (what === "workflows" && path.length === 2) {
      const workflow = effective(id);
      return {
        workflow: { ...workflow, folder: undefined },
        hidden: isHidden(store, id),
        next: nextStart(store, workflow, now())?.toISOString() ?? null,
        runs: store.runs(id).slice(0, 40).map(lineOf),
        changes: store.changes().filter((change) => change.workflow === id || change.workflow === null).reverse(),
      };
    }
    if (what === "runs" && path.length === 2) {
      const run = runAt(id, until);
      return {
        run: { ...run, steps: run.steps.map((item) => ({ ...item, output: item.output && { ...item.output, data: null } })) },
        tokens: tokensOf(run),
        endedAt: runOf(id).endedAt,
        history: historyOf(store.events(id)),
        feed: store.events(id, until).filter(({ type, step: by }) => by !== null && type !== "usage").slice(-60).reverse().map(withoutData),
      };
    }
    if (what === "runs" && more === "steps" && path.length === 4) {
      const run = runAt(id, until);
      const shown = run.steps.find((candidate) => candidate.id === step);
      if (!shown) throw new HttpError(404, "This step doesn't exist.");
      const spec = files().workflows.some((workflow) => workflow.id === run.workflow) ? effective(run.workflow).steps.find((candidate) => candidate.id === step) : undefined;
      return {
        events: store.stepEvents(id, step, 500, until).map(withoutData),
        instructions: spec?.instructions ?? null,
        rules: rulesFor(run.workflow, step, store.changes()),
        inputs: passedTo(run, shown.needs),
        output: shown.output,
      };
    }
    throw new HttpError(404, "This doesn't exist.");
  }

  /** What a step was given, with the name of who made it. */
  function passedTo(run: RunView, needs: string[]): { run: string; step: string; from: string; output: OutputView | null; files: FileView[] }[] {
    const source = needs.length === 0 && run.source ? store.run(run.source.run) : null;
    const from = source ?? run;
    const makers = source ? source.steps.filter((step) => !source.steps.some((other) => other.needs.includes(step.id))) : run.steps.filter((step) => needs.includes(step.id));
    return makers
      .filter((step) => step.output || step.files.length > 0)
      .map((step) => ({ run: from.id, step: step.id, from: source ? `${source.name}, ${step.title}` : step.title, output: step.output, files: step.files }));
  }

  function write(path: string[], body: Body): unknown {
    const [what, id = "", more] = path;
    if (what === "runs" && path.length === 1 && store.note(HOLD)) throw new HttpError(409, 'Everything is paused. Press "Continue all" first.');
    if (what === "runs" && path.length === 1) {
      const workflow = text(body, "workflow");
      const run = engine.start(workflow, { trigger: "hand", choice: optional(body, "choice") });
      // Whoever starts it wants to see it.
      if (isHidden(store, workflow)) hide(store, workflow, false);
      return { run };
    }
    if (what === "workflows" && path.length === 3 && more === "hide") {
      const on = body.on === true;
      if (on) refuseAtWork(store, effective(id).id);
      hide(store, id, on);
      return {};
    }
    if (what === "workflows" && path.length === 3 && more === "delete") {
      const own = files().workflows.find((workflow) => workflow.id === id);
      if (!own && store.runs(id).length === 0) throw new HttpError(404, "This workflow doesn't exist.");
      removeWorkflow(store, folder, id, own?.folder ?? null);
      return {};
    }
    if (what === "runs" && path.length === 3 && more === "control") {
      runOf(id);
      const action = text(body, "action");
      if (action === "pause") engine.pause(id);
      else if (action === "resume") engine.resume(id);
      else if (action === "stop") engine.stop(id);
      else if (action === "skip") engine.skip(id, text(body, "step"));
      else if (action === "redo") engine.redo(id, text(body, "step"), optional(body, "note"));
      else if (action === "message") engine.message(id, text(body, "step"), text(body, "text"));
      else if (action === "answer") engine.answer(id, text(body, "step"), text(body, "key"), text(body, "choice"), texts(body, "picked"));
      else throw new HttpError(400, "Unknown action.");
      return {};
    }
    if (what === "changes" && path.length === 1) {
      const change = checkChange(
        { workflow: optional(body, "workflow"), step: optional(body, "step"), field: text(body, "field") as NewChange["field"], value: body.value as NewChange["value"], because: optional(body, "because") },
        files().workflows,
      );
      return { id: store.addChange(change) };
    }
    if (what === "changes" && path.length === 3 && more === "undo") {
      if (!store.undoChange(Number(id))) throw new HttpError(409, "This was already undone.");
      return {};
    }
    if (what === "claude" && claude && path.length === 3 && more === "remove") {
      claude.remove(id, optional(body, "swarm"));
      return {};
    }
    if (what === "claude" && claude && path.length === 2 && id === "restore") {
      claude.restore();
      return {};
    }
    if (what === "quit" && path.length === 1 && quit) {
      // A moment later, so that the answer still gets out.
      setTimeout(quit, 100);
      return {};
    }
    if (what === "hold" && path.length === 1) {
      const on = body.on === true;
      store.setNote(HOLD, on ? "yes" : null);
      for (const run of store.openRuns()) {
        if (run.state === "stuck") continue;
        if (on) engine.pause(run.id);
        else engine.resume(run.id);
      }
      return {};
    }
    throw new HttpError(404, "This doesn't exist.");
  }

  function sendFile(response: ServerResponse, path: string[]): void {
    const [, id = "", , step = "", attempt = "", name = ""] = path;
    const file = runOf(id).steps.find((candidate) => candidate.id === step)?.files.find((candidate) => candidate.name === name && String(candidate.attempt) === attempt);
    if (!file) throw new HttpError(404, "This file doesn't exist.");
    const stream = createReadStream(join(folder, id, `${step}-${attempt}`, name));
    stream.on("error", () => response.headersSent ? response.destroy() : send(response, 404, { message: "This file is gone." }));
    stream.on("open", () => {
      // An agent made this file. The sandbox keeps a script inside an SVG from running when it is opened directly.
      response.writeHead(200, { "content-type": TYPES[extname(name).toLowerCase()] ?? "text/plain; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "cache-control": "private, max-age=3600" });
      stream.pipe(response);
    });
  }

  /** A picture or a film from a workflow's shelf. A film is sent in parts, so that the player can jump in it. */
  async function sendKept(request: IncomingMessage, response: ServerResponse, [, id = "", , item = "", kind = ""]: string[]): Promise<void> {
    const file = kind === "picture" || kind === "film" ? await fileOf(effective(id), item, kind) : null;
    if (!file) throw new HttpError(404, "This file doesn't exist.");
    const { size } = statSync(file);
    const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
    const part = Boolean(asked && (asked[1] || asked[2]));
    let [from, to] = [0, size - 1];
    if (part && asked?.[1]) [from, to] = [Number(asked[1]), asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1];
    else if (part) from = Math.max(0, size - Number(asked?.[2]));
    if (from > to) {
      response.writeHead(416, { "content-range": `bytes */${size}` });
      response.end();
      return;
    }
    response.writeHead(part ? 206 : 200, {
      "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream", "content-length": to - from + 1, "accept-ranges": "bytes",
      "content-security-policy": "default-src 'none'; sandbox", "cache-control": "private, max-age=60", ...(part && { "content-range": `bytes ${from}-${to}/${size}` }),
    });
    createReadStream(file, { start: from, end: to }).on("error", () => response.destroy()).pipe(response);
  }

  /** Gives a thing on a shelf another time. Not while its workflow works, because that may be about the same thing. */
  async function moveKept([, id = "", , item = ""]: string[], body: Body): Promise<unknown> {
    const workflow = effective(id);
    const at = moment(body.at);
    if (!at) throw new HttpError(400, "This isn't a time.");
    if (store.runs(id).some((run) => !isOver(run))) throw new HttpError(409, `${workflow.name} is at work just now. Try it again in a few minutes.`);
    const said = await moveItem(workflow, item, at);
    figures.forget();
    return { said };
  }

  /** Puts a thing on a shelf aside for good. Not while its workflow works, for the same reason. */
  async function putKeptAside([, id = "", , item = ""]: string[]): Promise<unknown> {
    const workflow = effective(id);
    if (store.runs(id).some((run) => !isOver(run))) throw new HttpError(409, `${workflow.name} is at work just now. Try it again in a few minutes.`);
    const said = await putAside(workflow, item);
    figures.forget();
    return { said };
  }

  /** Opens the page of a thing on a shelf in the browser of this computer, straight from its file, where it can keep what is written in it. */
  async function showKept([, id = "", , item = ""]: string[]): Promise<unknown> {
    const file = await fileOf(effective(id), item, "page");
    if (!file) throw new HttpError(404, "This page doesn't exist.");
    show(file);
    return { said: "It opens in your browser." };
  }

  function live(request: IncomingMessage, response: ServerResponse): void {
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    response.write("retry: 1000\n\ndata: changed\n\n");
    let waiting: NodeJS.Timeout | null = null;
    const tell = () => {
      waiting ??= setTimeout(() => {
        waiting = null;
        response.write("data: changed\n\n");
      }, 120);
    };
    const leave = [store.listen(tell), figures.listen(tell), claude?.listen(tell)];
    const beat = setInterval(() => response.write(": alive\n\n"), 20_000);
    request.on("close", () => {
      for (const stop of leave) stop?.();
      clearInterval(beat);
      if (waiting) clearTimeout(waiting);
    });
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (door.refuse(request)) throw new HttpError(403, "This request isn't allowed.");
    const url = new URL(request.url ?? "/", "http://localhost");
    const [area, ...path] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (area !== "api") {
      const asset = [area, ...path].join("/");
      const name = ASSETS.has(asset) ? asset : "index.html";
      response.writeHead(200, { "content-type": TYPES[extname(name)] ?? "text/plain", "content-security-policy": PAGE_POLICY, "cache-control": "no-cache" });
      response.end(ASSETS.get(name));
      return;
    }
    if (request.method === "GET" && path[0] === "hello") return send(response, 200, { name: "coppicer" });
    const body = request.method === "POST" ? await readBody(request) : {};
    if (request.method === "POST" && path[0] === "session") {
      const secret = door.enter(text(body, "code"), now());
      if (!secret) throw new HttpError(401, "This link was already used or is too old.");
      response.setHeader("set-cookie", cookieFor(secret));
      return send(response, 200, {});
    }
    if (!door.knows(request, now())) throw new HttpError(401, "This browser isn't connected to Coppicer yet.");
    if (request.method === "POST" && path[0] === "workflows" && path[2] === "shelf" && path[4] === "move" && path.length === 5) return send(response, 200, await moveKept(path, body));
    if (request.method === "POST" && path[0] === "workflows" && path[2] === "shelf" && path[4] === "aside" && path.length === 5) return send(response, 200, await putKeptAside(path));
    if (request.method === "POST" && path[0] === "workflows" && path[2] === "shelf" && path[4] === "open" && path.length === 5) return send(response, 200, await showKept(path));
    if (request.method === "POST") return send(response, 200, write(path, body));
    if (path[0] === "live") return live(request, response);
    if (path[0] === "runs" && path[2] === "files" && path.length === 6) return sendFile(response, path);
    if (path[0] === "workflows" && path[2] === "shelf" && path.length === 3) return send(response, 200, await readShelf(effective(path[1] ?? "")));
    if (path[0] === "workflows" && path[2] === "shelf" && path.length === 5) return await sendKept(request, response, path);
    send(response, 200, read(path, url.searchParams));
  }

  return (request, response) => {
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("referrer-policy", "no-referrer");
    response.setHeader("cross-origin-resource-policy", "same-origin");
    handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return response.destroy();
      const status = error instanceof HttpError ? error.status : error instanceof EngineError ? 409 : error instanceof WorkflowError ? 400 : error instanceof URIError ? 400 : 500;
      if (status === 500) console.error(error);
      send(response, status, { message: status === 500 ? "Something went wrong inside Coppicer." : (error as Error).message });
    });
  };
}

function send(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(value));
}

async function readBody(request: IncomingMessage): Promise<Body> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_BODY) throw new HttpError(413, "This is too long.");
    parts.push(part);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return body as Body;
  } catch {
    // Answered below, like any other body that isn't an object.
  }
  throw new HttpError(400, "The request isn't a JSON object.");
}
