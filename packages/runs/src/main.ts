#!/usr/bin/env node
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { startApp } from "./app.js";
import { appFolders } from "./claude/app.js";
import { makeCode } from "./door.js";

const home = process.env.COPPICER_HOME ?? join(homedir(), ".coppicer");
const port = Number(process.env.COPPICER_PORT ?? 4310);
/** Shown unless COPPICER_CLAUDE=off. Both folders are only read. */
const claude = process.env.COPPICER_CLAUDE === "off" ? null : { root: process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), app: appFolders() };

function open(): void {
  // After the # so that the code never reaches a log or another server.
  const link = `http://127.0.0.1:${port}/#code=${makeCode(home)}`;
  if (process.argv.includes("--no-open")) {
    console.log(`Open this link once, within ten minutes:\n${link}`);
    return;
  }
  const [command, ...args] = process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", link] : process.platform === "darwin" ? ["open", link] : ["xdg-open", link];
  spawn(command ?? "", args, { stdio: "ignore", detached: true }).on("error", () => console.log(`Open this link in your browser:\n${link}`)).unref();
}

async function isCoppicer(): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/hello`, { signal: AbortSignal.timeout(2000) });
    return ((await response.json()) as { name?: string }).name === "coppicer";
  } catch {
    return false;
  }
}

try {
  const app = await startApp(home, port, claude);
  console.log(`Coppicer is running on http://127.0.0.1:${port}. Keep this window open. Ctrl+C closes it.`);
  open();
  const close = () => void app.close().then(() => process.exit(0));
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
  if (await isCoppicer()) {
    console.log("Coppicer is already running. Opening it.");
    open();
  } else {
    console.error(`Port ${port} is used by another program. Set COPPICER_PORT to another number.`);
    process.exitCode = 1;
  }
}
