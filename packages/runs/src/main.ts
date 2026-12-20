#!/usr/bin/env node
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { show } from "./alerts.js";
import { startApp } from "./app.js";
import { appFolders } from "./claude/app.js";
import { install, openCommand, showsMessages, startHidden, uninstall } from "./desktop.js";
import { makeCode } from "./door.js";

const home = process.env.COPPICER_HOME ?? join(homedir(), ".coppicer");
const port = Number(process.env.COPPICER_PORT ?? 4310);
const address = `http://127.0.0.1:${port}`;
/** Shown unless COPPICER_CLAUDE=off. Both folders are only read. */
const claude = process.env.COPPICER_CLAUDE === "off" ? null : { root: process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), app: appFolders() };
const program = fileURLToPath(import.meta.url);
const has = (word: string) => process.argv.includes(word);

function open(): void {
  // After the # so that the code never reaches a log or another server.
  const link = `${address}/#code=${makeCode(home)}`;
  if (has("--no-open")) {
    if (!has("--background")) console.log(`Open this link once, within ten minutes:\n${link}`);
    return;
  }
  const [command, args] = openCommand(link);
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => console.log(`Open this link in your browser:\n${link}`)).unref();
}

async function isCoppicer(): Promise<boolean> {
  try {
    const response = await fetch(`${address}/api/hello`, { signal: AbortSignal.timeout(2000) });
    return ((await response.json()) as { name?: string }).name === "coppicer";
  } catch {
    return false;
  }
}

/** Asks again and again, for at most fifteen seconds. */
async function until(wanted: boolean): Promise<boolean> {
  for (let tries = 0; tries < 60; tries += 1) {
    if ((await isCoppicer()) === wanted) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

/** In this terminal, until it's closed. */
async function start(): Promise<void> {
  const app = await startApp(home, port, claude, { quit: () => close(), ...(process.env.COPPICER_ALERTS === "off" ? {} : { alert: show }) });
  const close = () => void app.close().then(() => process.exit(0));
  if (!has("--hidden")) {
    console.log(`Coppicer is running on ${address}. Keep this window open. Ctrl+C closes it.`);
    open();
  }
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
}

/** Without a terminal. It goes on until somebody closes it from its page or with "stop". */
async function startInBackground(): Promise<void> {
  if (!(await isCoppicer())) {
    const log = startHidden(program, home);
    if (!(await until(true))) {
      console.error(`Coppicer couldn't start. See ${log}`);
      if (process.platform === "win32") spawn("notepad.exe", [log], { stdio: "ignore", detached: true }).unref();
      process.exitCode = 1;
      return;
    }
  }
  open();
}

/** Closes a Coppicer that has no terminal. Its open runs go on at the next start. */
/** Says something to the Coppicer that runs on this computer, through the same door as its page. */
async function tell(path: string, body: unknown): Promise<Response> {
  const post = (to: string, what: unknown, cookie = "") => fetch(`${address}/api/${to}`, { method: "POST", headers: { "content-type": "application/json", origin: address, cookie }, body: JSON.stringify(what) });
  const entered = await post("session", { code: makeCode(home) });
  return post(path, body, entered.headers.get("set-cookie")?.split(";")[0]);
}

async function stop(): Promise<boolean> {
  if (!(await isCoppicer())) return true;
  return (await tell("quit", {})).ok && (await until(false));
}

/** `start <workflow> [choice]`, `time <workflow> <times>`, `set <workflow> <setting> <value>`, `again <run> <step> [note]` and `end <run>`: what the buttons on the page do, from the command line. */
async function order(what: string, [first = "", second = "", note]: string[]): Promise<string> {
  if (!(await isCoppicer())) return "Coppicer isn't running.";
  const answer =
    what === "start"
      ? await tell("runs", { workflow: first, ...(second && { choice: second }) })
      : what === "time"
        ? await tell("changes", { workflow: first, field: "at", value: second })
      : what === "set"
        ? await tell("changes", { workflow: first, field: `setting:${second}`, value: /^(true|false|-?\d+(\.\d+)?)$/.test(note ?? "") ? JSON.parse(note ?? "") : note })
      : await tell(`runs/${first}/control`, what === "again" ? { action: "redo", step: second, ...(note && { note }) } : { action: "stop" });
  const said = (await answer.json().catch(() => ({}))) as { run?: string; message?: string };
  if (!answer.ok) return `Coppicer said no: ${said.message ?? answer.status}`;
  return what === "start" ? `Started ${said.run ?? ""}`.trim() : what === "time" ? `${first} now starts at ${second}.` : what === "set" ? `${second} of ${first} is now ${note ?? ""}.` : what === "again" ? `${second} of ${first} starts again.` : `${first} is stopped.`;
}

async function makeApp(): Promise<void> {
  if (process.platform !== "win32") {
    console.error("The icon is only made on Windows for now. Start Coppicer with: pnpm start");
    process.exitCode = 1;
    return;
  }
  const stopped = await stop();
  if (has("remove")) {
    uninstall();
    console.log(`The icons are gone, and Coppicer doesn't start by itself anymore. Your own files are still in ${home}.`);
    return;
  }
  if (!stopped) {
    console.error("An older Coppicer is still running. Close its terminal window, and run this again.");
    process.exitCode = 1;
    return;
  }
  install(program);
  console.log("Coppicer is an app now. Its icon is on your desktop and in the start menu, and it starts by itself when you log in.\nRun this again after an update. To undo it: pnpm app remove");
  if (!showsMessages()) console.log("Your Windows shows no messages, so Coppicer can only tell you in its own window when something needs you. To change that: Settings > System > Notifications.");
  await startInBackground();
}

if (process.argv[2] === "app") await makeApp();
else if (process.argv[2] === "stop") console.log((await stop()) ? "Coppicer is closed." : "Coppicer didn't close. If it has a terminal window, close that.");
else if (["start", "time", "set", "again", "end"].includes(process.argv[2] ?? "")) console.log(await order(process.argv[2] ?? "", process.argv.slice(3)));
else if (has("--background")) await startInBackground();
else {
  try {
    await start();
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
}
