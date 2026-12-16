import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import type { Store } from "./store.js";

const CODE_MS = 10 * 60_000;
const SESSION_MS = 90 * 24 * 3_600_000;
export const COOKIE = "coppicer";

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

/**
 * Makes a code that lets one browser in, once. It is left as a file, because
 * the command that opens the browser may not be the one that runs the server.
 */
export function makeCode(home: string): string {
  const folder = join(home, "codes");
  mkdirSync(folder, { recursive: true });
  const code = randomBytes(24).toString("base64url");
  writeFileSync(join(folder, hash(code)), "", { mode: 0o600 });
  return code;
}

/**
 * Decides who may talk to the server. Listening on 127.0.0.1 isn't enough: any
 * web page the operator visits can also send requests there.
 */
export class Door {
  constructor(private readonly store: Store, private readonly home: string, private readonly hosts: () => string[]) {}

  /** Null when the request may go on, or the reason why not. */
  refuse(request: IncomingMessage): string | null {
    const { host, origin, "sec-fetch-site": site, "content-type": type } = request.headers;
    if (!host || !this.hosts().includes(host)) return "wrong host";
    if (origin !== undefined && origin !== `http://${host}`) return "wrong origin";
    if (site !== undefined && site !== "same-origin" && site !== "none") return "from another site";
    if (request.method === "GET") return null;
    if (request.method !== "POST") return "wrong method";
    if (origin === undefined) return "no origin";
    return type === "application/json" ? null : "not JSON";
  }

  /** Takes a code in exchange for a session secret. */
  enter(code: string, now: Date): string | null {
    const folder = join(this.home, "codes");
    const wanted = hash(code);
    let found = false;
    for (const name of readdirSync(folder)) {
      const file = join(folder, name);
      const fresh = now.getTime() - statSync(file).mtimeMs < CODE_MS;
      if (name === wanted) found = fresh;
      if (name === wanted || !fresh) rmSync(file, { force: true });
    }
    if (!found) return null;
    const secret = randomBytes(32).toString("base64url");
    this.store.setNote(`session:${hash(secret)}`, new Date(now.getTime() + SESSION_MS).toISOString());
    return secret;
  }

  knows(request: IncomingMessage, now: Date): boolean {
    const secret = request.headers.cookie
      ?.split(";")
      .map((part) => part.trim().split("="))
      .find(([name]) => name === COOKIE)?.[1];
    const until = secret ? this.store.note(`session:${hash(secret)}`) : null;
    return until !== null && new Date(until) > now;
  }
}

export const cookieFor = (secret: string): string => `${COOKIE}=${secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}`;
