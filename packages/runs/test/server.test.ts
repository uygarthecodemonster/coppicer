import { request as httpRequest } from "node:http";
import { mkdtempSync, rmSync, utimesSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startApp, type App } from "../src/app.js";
import { makeCode } from "../src/door.js";
import type { RunView } from "../src/events.js";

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
  rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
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

describe("the practice workflow, through the page's own requests", () => {
  const until = (run: string, state: RunView["state"]) =>
    vi.waitFor(async () => {
      const view = await get<RunView>(`/api/runs/${run}`);
      expect(view.state).toBe(state);
      return view;
    }, { timeout: 25_000, interval: 100 });

  it("asks, draws what it was told and shows the picture safely", async () => {
    const { run } = JSON.parse((await post("/api/runs", { workflow: "practice", choice: "ask" })).body) as { run: string };
    expect((await post("/api/runs", { workflow: "practice" })).status).toBe(409);
    await until(run, "asking");
    const home = await get<{ needs: { kind: string }[] }>("/api/home");
    expect(home.needs.map((need) => need.kind)).toEqual(["question"]);
    expect((await post(`/api/runs/${run}/control`, { action: "answer", key: "shoots", choice: "Small" })).status).toBe(200);
    expect((await post(`/api/runs/${run}/control`, { action: "message", text: "Make it blue, please" })).status).toBe(200);
    // Only the step that hears the message follows it. A rule would reach the others too.
    const view = await until(run, "done");
    const file = view.steps.find((step) => step.id === "draw")?.files[0];
    const picture = await call("GET", `/api/runs/${run}/files/draw/${file?.attempt}/${file?.name}`, { cookie });
    expect(picture.headers).toMatchObject({ "content-type": "image/svg+xml", "content-security-policy": expect.stringContaining("sandbox") });
    expect(picture.body).toContain("<svg");
    expect((await call("GET", `/api/runs/${run}/files/draw/1/..%2f..%2fruns.db`, { cookie })).status).toBe(404);
  });

  it("learns a rule, shows it and forgets it again", async () => {
    const answer = await post("/api/changes", { workflow: "practice", step: "draw", field: "rule", value: "The leaves are red." });
    const { id } = JSON.parse(answer.body) as { id: number };
    const { rules } = await get<{ rules: { text: string }[] }>("/api/rules");
    expect(rules).toMatchObject([{ text: "The leaves are red.", undoneAt: null, stepTitle: "Draw the picture" }]);
    expect((await post(`/api/changes/${id}/undo`, {})).status).toBe(200);
    expect((await post(`/api/changes/${id}/undo`, {})).status).toBe(409);
    expect((await post("/api/changes", { workflow: "practice", field: "tries", value: 99 })).status).toBe(400);
  });
});
