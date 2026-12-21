import { request as httpRequest } from "node:http";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startApp, type App } from "../src/app.js";
import { makeCode } from "../src/door.js";
import type { OutputView, RunView } from "../src/events.js";
import { removeFolder } from "../src/folder.js";
import type { Numbers } from "../src/numbers.js";

import { FakeFolder, minute, says, user, uses } from "./fake-folder.js";

vi.setConfig({ testTimeout: 30_000 });

let home = "";
let app: App;
let cookie = "";

type Headers = Record<string, string>;
interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** node:http instead of fetch, because fetch won't send a wrong Host. */
function call(method: string, path: string, headers: Headers = {}, body?: unknown): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ host: "127.0.0.1", port: app.port, method, path, headers: { host: `127.0.0.1:${app.port}`, ...headers } }, (response) => {
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(part));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(parts).toString("utf8") }));
    });
    request.on("error", reject);
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const own = () => ({ origin: `http://127.0.0.1:${app.port}`, "content-type": "application/json", cookie });
const get = async <T>(path: string): Promise<T> => JSON.parse((await call("GET", path, { cookie })).body) as T;
const post = (path: string, body: unknown, headers: Headers = {}) => call("POST", path, { ...own(), ...headers }, body);
const enter = async (code: string) => {
  const answer = await post("/api/session", { code });
  return { ...answer, cookie: String(answer.headers["set-cookie"]?.[0] ?? "").split(";")[0] ?? "" };
};

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "coppicer-server-"));
  app = await startApp(home, 0);
  cookie = "";
  cookie = (await enter(makeCode(home))).cookie;
});
afterEach(async () => {
  await app.close();
  removeFolder(home, 10_000);
});

it("has every file the page asks for, in both of its looks", async () => {
  const ui = fileURLToPath(new URL("../ui/", import.meta.url));
  const asked = new Set<string>();
  const follow = async (path: string): Promise<void> => {
    if (asked.has(path)) return;
    asked.add(path);
    const answer = await call("GET", path);
    expect(answer.headers["content-type"], path).toMatch(path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "font/woff");
    if (path.endsWith(".min.js") || path.endsWith(".woff")) return;
    const names = [...answer.body.matchAll(/(?:from |import\(|import |url\()"(\.{0,2}\/?[\w./-]+\.(?:js|woff2?))"/g)].map(([, name]) => name!);
    for (const name of names) await follow(new URL(name, `http://page${path}`).pathname);
  };
  for (const [, path] of readFileSync(join(ui, "index.html"), "utf8").matchAll(/(?:src|href)="(\/?[\w./-]+\.(?:js|css))"/g)) await follow(new URL(path!, "http://page/").pathname);
  expect([...asked]).toEqual(expect.arrayContaining(["/app.js", "/moon.js", "/moon/world.js", "/moon/three.module.min.js", "/fonts/coppicer-pixel.woff"]));
});

it("can be closed from its page, but not by a stranger", async () => {
  expect((await post("/api/quit", {})).status).toBe(404);
  await app.close();
  let closed = 0;
  app = await startApp(home, 0, null, { quit: () => (closed += 1) });
  expect((await post("/api/quit", {}, { cookie: "" })).status).toBe(401);
  expect((await post("/api/quit", {}, { origin: "http://elsewhere.example" })).status).toBe(403);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(closed).toBe(0);
  expect((await post("/api/quit", {})).status).toBe(200);
  await expect.poll(() => closed).toBe(1);
});

describe("what Claude Code does", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  let fake: FakeFolder;

  beforeEach(async () => {
    fake = new FakeFolder();
    fake.log(ID, [user(minute(0), "Plant the roses"), says(minute(1), "Done")]);
    fake.inApp(ID, "Roses");
    await app.close();
    app = await startApp(home, 0, { root: fake.root, app: [fake.app] });
  });
  afterEach(() => fake.clean());

  it("is on the first page, with the question that it asks", async () => {
    expect(await get("/api/home")).toMatchObject({ needs: [], claude: { sessions: [{ name: "Roses", state: "closed" }] } });
    fake.add(ID, user(minute(2), "More"), uses(minute(3), "AskUserQuestion", { questions: [{ question: "Red or white?" }] }));
    fake.open(ID, "busy");
    expect(await get("/api/home")).toMatchObject({ needs: [{ kind: "claude", path: `/c/${ID}`, name: "Roses", title: "garden", question: "Red or white?" }] });
  });

  it("has a page for each session, and none for what is gone", async () => {
    expect(await get(`/api/claude/${ID}`)).toMatchObject({ run: { name: "Roses", watched: "session", steps: [{ id: "lead" }] } });
    expect(await get(`/api/claude/${ID}/steps/lead`)).toMatchObject({ events: [{ text: "Plant the roses" }, { text: "Done" }] });
    for (const path of [ID.replaceAll("1", "2"), `${ID}/swarms/wf_none`, `${ID}/steps/nobody`, `${ID}/more`, "..%2F..%2Fsessions", ""]) {
      expect((await call("GET", `/api/claude/${path}`, { cookie })).status, path).toBe(404);
    }
    expect((await call("GET", `/api/claude/${ID}`)).status).toBe(401);
  });

  it("is removed and brought back only with the cookie, and the log stays", async () => {
    expect((await post(`/api/claude/${ID}/remove`, {}, { cookie: "" })).status).toBe(401);
    expect((await post(`/api/claude/${ID}/remove`, {})).status).toBe(200);
    expect(await get("/api/home")).toMatchObject({ claude: { sessions: [], removed: 1 } });
    expect((await call("GET", `/api/claude/${ID}`, { cookie })).status).toBe(200);
    await post("/api/claude/restore", {});
    expect(await get("/api/home")).toMatchObject({ claude: { sessions: [{ name: "Roses" }], removed: 0 } });
  });
});

it("doesn't look at Claude Code when it wasn't told where it is", async () => {
  expect(await get("/api/home")).toMatchObject({ claude: null });
  expect((await call("GET", "/api/claude/x", { cookie })).status).toBe(404);
});

describe("who may come in", () => {
  it("takes a code once, and only while it is fresh", async () => {
    const code = makeCode(home);
    expect((await enter(code)).headers["set-cookie"]?.[0]).toMatch(/HttpOnly; SameSite=Strict/);
    expect((await enter(code)).status).toBe(401);
    const old = makeCode(home);
    for (const name of readdirSync(join(home, "codes"))) utimesSync(join(home, "codes", name), new Date(0), new Date(0));
    expect((await enter(old)).status).toBe(401);
    expect((await enter("guess")).status).toBe(401);
  });

  it("shows nothing without the cookie", async () => {
    for (const path of ["/api/home", "/api/rules", "/api/live", "/api/workflows/practice"]) {
      expect((await call("GET", path)).status, path).toBe(401);
      expect((await call("GET", path, { cookie: "coppicer=guess" })).status, path).toBe(401);
    }
    expect((await post("/api/hold", { on: true }, { cookie: "" })).status).toBe(401);
    expect((await get<{ hold: boolean }>("/api/home")).hold).toBe(false);
  });

  it.each<[string, string, Headers]>([
    ["another name for this computer", "GET", { host: "evil.example:4310" }],
    ["a page of another site", "GET", { origin: "https://evil.example" }],
    ["a request the browser marks as foreign", "GET", { "sec-fetch-site": "cross-site" }],
    ["a page on another local port", "POST", { origin: "http://127.0.0.1:1" }],
    ["a form, which needs no permission to be sent", "POST", { "content-type": "text/plain" }],
  ])("refuses %s, even with the cookie", async (_name, method, headers) => {
    const answer = await call(method, method === "GET" ? "/api/home" : "/api/hold", { ...(method === "POST" ? own() : { cookie }), ...headers }, method === "POST" ? { on: true } : undefined);
    expect(answer.status).toBe(403);
  });

  it("serves only its own page files", async () => {
    const page = await call("GET", "/w/practice");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    for (const path of ["/../package.json", "/%2e%2e/package.json", "/..%5cpackage.json", "/src/main.ts"]) {
      expect((await call("GET", path)).body, path).toBe(page.body);
    }
  });
});

/** The practice studio with impatient actors. */
function quickPractice(): void {
  const folder = join(home, "workflows", "quick");
  const root = fileURLToPath(new URL("..", import.meta.url));
  cpSync(join(root, "test", "practice"), folder, { recursive: true });
  cpSync(join(root, "agents"), join(home, "agents"), { recursive: true });
  const change = (name: string, from: string, to: string) => {
    const text = readFileSync(join(folder, name), "utf8");
    if (!text.includes(from)) throw new Error(`${name} no longer says ${from}`);
    writeFileSync(join(folder, name), text.replace(from, to));
  };
  change("step.mjs", "const SECOND = 1000;", "const SECOND = 20;");
  change("workflow.json", '"id": "practice"', '"id": "quick"');
}

interface RunPage {
  run: RunView;
  history: { spans: unknown[]; marks: { at: string; kind: string }[] };
}

describe("the practice studio, through the page's own requests", () => {
  beforeEach(quickPractice);

  const begin = async (choice: string) => (JSON.parse((await post("/api/runs", { workflow: "quick", choice })).body) as { run: string }).run;
  const until = (run: string, state: RunView["state"]) =>
    vi.waitFor(async () => {
      const page = await get<RunPage>(`/api/runs/${run}`);
      expect(page.run.state).toBe(state);
      return page;
    }, { timeout: 25_000, interval: 100 });

  it("asks, draws what it was told and shows the picture safely", async () => {
    const run = await begin("ask");
    expect((await post("/api/runs", { workflow: "quick" })).status).toBe(409);
    await until(run, "asking");
    const { needs } = await get<{ needs: { kind: string; step: string }[] }>("/api/home");
    expect(needs).toMatchObject([{ kind: "question", step: "art" }]);
    expect((await post(`/api/runs/${run}/control`, { action: "message", step: "art", text: "Make it blue, please" })).status).toBe(200);
    expect((await post(`/api/runs/${run}/control`, { action: "answer", step: "art", key: "size", choice: "Small" })).status).toBe(200);
    const view = (await until(run, "done")).run;
    const art = view.steps.find((step) => step.id === "art");
    expect(art?.files[0]?.title).toBe("Scene 1, with blue leaves");
    const picture = await call("GET", `/api/runs/${run}/files/art/${art?.attempt}/${art?.files[0]?.name}`, { cookie });
    expect(picture.headers).toMatchObject({ "content-type": "image/svg+xml", "content-security-policy": expect.stringContaining("sandbox") });
    expect(picture.body).toContain("<svg");
    expect((await call("GET", `/api/runs/${run}/files/art/1/..%2f..%2fruns.db`, { cookie })).status).toBe(404);
  });

  it("shows what was passed on, and the run as it was before", async () => {
    const run = await begin("lead");
    const { run: view, history } = await until(run, "done");
    expect(view.backs).toMatchObject([{ from: "critic", to: "writer" }]);
    expect(view.steps.find((step) => step.id === "sound")).toMatchObject({ repaired: true, state: "ok" });
    const critic = await get<{ inputs: { step: string; output: OutputView }[]; output: OutputView }>(`/api/runs/${run}/steps/critic`);
    expect(critic.inputs.map((input) => [input.step, input.output.title])).toEqual([["facts", "4 checked facts"], ["writer", "Script with a new first line"]]);
    const back = history.marks.find((mark) => mark.kind === "back");
    const before = (await get<RunPage>(`/api/runs/${run}?at=${encodeURIComponent(back?.at ?? "")}`)).run;
    expect(before.steps.find((step) => step.id === "writer")).toMatchObject({ state: "todo", attempt: 1 });
    expect(before.endedAt).toBeNull();
  });

  it("counts how its runs went, for the numbers of the base", async () => {
    const run = await begin("lead");
    await until(run, "done");
    const { workflows, days, runs, troubles } = await get<Numbers>("/api/numbers");
    expect(workflows).toMatchObject([{ id: "quick", runs: 1, over: 1, good: 1 }]);
    expect(workflows[0]?.seconds).toBeGreaterThan(0);
    expect(days).toHaveLength(14);
    expect(days.at(-1)).toMatchObject({ runs: 1, good: 1 });
    expect(workflows[0]?.days.at(-1)?.tokens).toBe(days.at(-1)?.tokens);
    expect(runs).toMatchObject([{ id: run, workflow: "quick", state: "done" }]);
    expect(troubles).toMatchObject([{ run, step: "sound", fixed: true }]);
  });

  it("can't go on until the operator helps", async () => {
    const run = await begin("stuck");
    await until(run, "stuck");
    expect((await post("/api/changes", { workflow: "quick", step: "writer", field: "rule", value: "Start with a surprise." })).status).toBe(200);
    expect((await post(`/api/runs/${run}/control`, { action: "redo", step: "writer" })).status).toBe(200);
    await until(run, "done");
  });

  it("gives a thing on the shelf another time, but not while the workflow works", async () => {
    const folder = join(home, "workflows", "quick");
    const file = join(folder, "workflow.json");
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), shelf: ["node", "list.mjs"], move: ["node", "move.mjs"] }));
    writeFileSync(join(folder, "list.mjs"), 'console.log(JSON.stringify({ items: [{ id: "one", state: "next", due: "2026-12-20T20:00:00Z", moves: true }] }));');
    writeFileSync(join(folder, "move.mjs"), 'const [, , id, at] = process.argv; console.log(JSON.stringify(id === "one" ? { said: `${id} to ${at}` } : { problem: "It is out already." }));');
    expect(await get("/api/workflows/quick/shelf")).toMatchObject({ items: [{ id: "one", moves: true }] });
    const move = (id: string, body: unknown, headers: Headers = {}) => post(`/api/workflows/quick/shelf/${id}/move`, body, headers);
    const at = "2026-12-21T10:30:00Z";
    expect(JSON.parse((await move("one", { at })).body)).toEqual({ said: "one to 2026-12-21T10:30:00.000Z" });
    expect(await move("two", { at })).toMatchObject({ status: 400, body: JSON.stringify({ message: "It is out already." }) });
    expect((await move("one", { at: "soon" })).status).toBe(400);
    expect((await move("one", { at }, { cookie: "" })).status).toBe(401);
    expect((await move("one", { at }, { origin: "https://example.org" })).status).toBe(403);
    const run = await begin("ask");
    expect(await move("one", { at })).toMatchObject({ status: 409, body: expect.stringContaining("is at work just now") });
    await until(run, "asking");
    expect((await post(`/api/runs/${run}/control`, { action: "stop" })).status).toBe(200);
    await until(run, "stopped");
  });

  it("opens the page of a thing on the shelf on this computer, and puts a thing aside, but not while the workflow works", async () => {
    await app.close();
    const shown: string[] = [];
    app = await startApp(home, 0, null, { show: (file) => shown.push(file) });
    cookie = (await enter(makeCode(home))).cookie;
    const folder = join(home, "workflows", "quick");
    const file = join(folder, "workflow.json");
    mkdirSync(join(home, "desk", "one"), { recursive: true });
    writeFileSync(join(home, "desk", "one", "report.html"), "<p>The report</p>");
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), saves: ["../../desk"], shelf: ["node", "list.mjs"], aside: ["node", "aside.mjs"], keeps: "papers" }));
    writeFileSync(join(folder, "list.mjs"), 'console.log(JSON.stringify({ items: [{ id: "one", page: "../../desk/one/report.html", aside: true }, { id: "two", page: "list.mjs" }] }));');
    writeFileSync(join(folder, "aside.mjs"), 'const [, , id] = process.argv; console.log(JSON.stringify(id === "one" ? { said: `${id} is off the desk` } : { problem: "It was sent already." }));');
    expect(await get("/api/workflows/quick/shelf")).toMatchObject({ items: [{ id: "one", page: true, aside: true }, { id: "two", page: false, aside: false }] });
    expect(await get("/api/home")).toMatchObject({ workflows: [{ id: "quick", shelf: true, keeps: "papers" }] });
    const open = (id: string, headers: Headers = {}) => post(`/api/workflows/quick/shelf/${id}/open`, {}, headers);
    expect((await open("two")).status).toBe(404);
    expect((await open("one", { cookie: "" })).status).toBe(401);
    expect((await open("one", { origin: "https://example.org" })).status).toBe(403);
    expect(shown).toEqual([]);
    expect(JSON.parse((await open("one")).body)).toEqual({ said: "It opens in your browser." });
    expect(shown).toEqual([join(home, "desk", "one", "report.html")]);
    const aside = (id: string, headers: Headers = {}) => post(`/api/workflows/quick/shelf/${id}/aside`, {}, headers);
    expect((await aside("one", { cookie: "" })).status).toBe(401);
    expect(await aside("two")).toMatchObject({ status: 400, body: JSON.stringify({ message: "It was sent already." }) });
    const run = await begin("ask");
    expect(await aside("one")).toMatchObject({ status: 409, body: expect.stringContaining("is at work just now") });
    await until(run, "asking");
    expect((await post(`/api/runs/${run}/control`, { action: "stop" })).status).toBe(200);
    await until(run, "stopped");
    expect(JSON.parse((await aside("one")).body)).toEqual({ said: "one is off the desk" });
  });

  it("is hidden, comes back when somebody starts it, and is deleted with everything it made", async () => {
    const away = async () => (await get<{ away: { id: string; runs: number; gone: boolean }[] }>("/api/home")).away;
    expect((await post("/api/workflows/quick/hide", { on: true })).status).toBe(200);
    expect(await away()).toMatchObject([{ id: "quick", runs: 0, gone: false }]);
    const run = await begin("stuck");
    expect(await away()).toEqual([]);
    await until(run, "stuck");
    for (const what of ["hide", "delete"]) expect((await post(`/api/workflows/quick/${what}`, { on: true })).status, what).toBe(409);
    await post("/api/changes", { workflow: "quick", step: "writer", field: "rule", value: "Start with a surprise." });
    await post(`/api/runs/${run}/control`, { action: "stop" });
    await until(run, "stopped");
    // Whoever stopped it knows, so it is no trouble to look at.
    expect((await get<Numbers>("/api/numbers")).troubles).toEqual([]);
    expect((await post("/api/workflows/quick/delete", {}, { cookie: "" })).status).toBe(401);
    expect(existsSync(join(home, "runs", run))).toBe(true);
    expect((await post("/api/workflows/quick/delete", {})).status).toBe(200);
    for (const path of [join("workflows", "quick"), join("runs", run)]) expect(existsSync(join(home, path)), path).toBe(false);
    expect((await call("GET", `/api/runs/${run}`, { cookie })).status).toBe(404);
    expect(await get("/api/rules")).toMatchObject({ rules: [] });
    expect((await post("/api/workflows/quick/delete", {})).status).toBe(404);
  });

  it("deletes the runs that are left of a workflow whose folder is gone", async () => {
    const run = await begin("lead");
    await until(run, "done");
    rmSync(join(home, "workflows", "quick"), { recursive: true });
    expect(await get("/api/home")).toMatchObject({ away: [{ id: "quick", runs: 1, gone: true }] });
    expect((await post("/api/workflows/quick/hide", { on: true })).status).toBe(404);
    expect((await post("/api/workflows/quick/delete", {})).status).toBe(200);
    expect(await get("/api/home")).toMatchObject({ away: [] });
    expect(existsSync(join(home, "runs", run))).toBe(false);
  });

  it("learns a rule, shows it and forgets it again", async () => {
    const answer = await post("/api/changes", { workflow: "quick", step: "art", field: "rule", value: "The leaves are red." });
    const { id } = JSON.parse(answer.body) as { id: number };
    const { rules } = await get<{ rules: { text: string }[] }>("/api/rules");
    expect(rules).toMatchObject([{ text: "The leaves are red.", undoneAt: null, stepTitle: "Art director" }]);
    expect((await post(`/api/changes/${id}/undo`, {})).status).toBe(200);
    expect((await post(`/api/changes/${id}/undo`, {})).status).toBe(409);
    expect((await post("/api/changes", { workflow: "quick", field: "tries", value: 99 })).status).toBe(400);
  });
});
