// Coppicer as an app of the desktop: a window of its own, an icon, and a start without a terminal.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SENDER } from "./alerts.js";

const ICON = fileURLToPath(new URL("../ui/coppicer.ico", import.meta.url));
const PICTURE = fileURLToPath(new URL("../ui/coppicer.png", import.meta.url));
const BROWSERS = ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"];

/** The command that shows a link. On Windows, Edge or Chrome gives it a window of its own, without tabs and an address bar. */
export function openCommand(link: string, platform: string = process.platform, env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = existsSync): [string, string[]] {
  if (platform === "darwin") return ["open", [link]];
  if (platform !== "win32") return ["xdg-open", [link]];
  const places = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter((place) => place !== undefined);
  const browser = BROWSERS.flatMap((name) => places.map((place) => `${place}\\${name}`)).find(exists);
  return browser ? [browser, [`--app=${link}`]] : ["rundll32", ["url.dll,FileProtocolHandler", link]];
}

/** The browser that Windows opens links with, or else Edge or Chrome, or null. */
function browserOf(env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = existsSync): string | null {
  try {
    const ask = (args: string[]) => execFileSync("reg", ["query", ...args], { encoding: "utf8", windowsHide: true, timeout: 5000 });
    const id = /ProgId\s+REG_SZ\s+(\S+)/.exec(ask(["HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice", "/v", "ProgId"]))?.[1];
    const program = id && /"([^"]+\.exe)"/i.exec(ask([`HKCR\\${id}\\shell\\open\\command`, "/ve"]))?.[1];
    if (program && exists(program)) return program;
  } catch {
    // Windows didn't say. One of the usual ones will do.
  }
  const places = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter((place) => place !== undefined);
  return BROWSERS.flatMap((name) => places.map((place) => `${place}\\${name}`)).find(exists) ?? null;
}

/**
 * The command that shows a page of this computer in the browser. On Windows a file that ends in .html may belong to
 * an editor, so the page goes to the browser that opens links.
 */
export function showCommand(file: string, platform: string = process.platform, browser: string | null = platform === "win32" ? browserOf() : null): [string, string[]] {
  if (platform === "darwin") return ["open", [file]];
  if (platform !== "win32") return ["xdg-open", [file]];
  const link = pathToFileURL(file, { windows: true }).href;
  return browser ? [browser, [link]] : ["rundll32", ["url.dll,FileProtocolHandler", link]];
}

/** Opens a file with the program that belongs to it, and doesn't wait for it. */
export function showFile(file: string): void {
  const [command, args] = showCommand(file);
  spawn(command, args, { detached: true, windowsHide: true, stdio: "ignore" }).on("error", () => undefined).unref();
}

/** Starts this program once more, without a window. What it says goes into the log. */
export function startHidden(program: string, home: string): string {
  mkdirSync(home, { recursive: true });
  const log = join(home, "coppicer.log");
  const file = openSync(log, "w");
  spawn(process.execPath, [...process.execArgv, program, "--hidden"], { cwd: home, detached: true, windowsHide: true, stdio: ["ignore", file, file] }).unref();
  closeSync(file);
  return log;
}

export interface Shortcut {
  file: string;
  program: string;
  args: string;
}

/** Windows only makes shortcuts through its own script objects. */
const runPowerShell = (script: string, values: Record<string, string>): string =>
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true, env: { ...process.env, ...values } });

export function makeShortcut({ file, program, args }: Shortcut): void {
  // This object fills a file that is already there. The better known WScript.Shell can't write names with letters such as "ş".
  writeFileSync(file, "");
  // 7 starts it minimized: the short start has nothing to show.
  const script = "$l = (New-Object -ComObject Shell.Application).NameSpace($env:FOLDER).ParseName($env:NAME).GetLink; $l.Path = $env:PROGRAM; $l.Arguments = $env:ARGS; $l.SetIconLocation($env:ICON, 0); $l.Description = 'The control room for your agents'; $l.ShowCommand = 7; $l.Save($env:LINK)";
  runPowerShell(script, { LINK: file, FOLDER: dirname(file), NAME: basename(file), PROGRAM: program, ARGS: args, ICON: ICON });
}

/** The desktop, the start menu, and the folder of what starts at login. */
function folders(): { desktop: string; menu: string; login: string } {
  const [desktop = "", menu = "", login = ""] = runPowerShell("[Console]::OutputEncoding = [Text.Encoding]::UTF8; 'Desktop', 'Programs', 'Startup' | ForEach-Object { [Environment]::GetFolderPath($_) }", {}).trim().split(/\r?\n/);
  return { desktop, menu, login };
}

export function install(program: string): void {
  const start = [...process.execArgv, `"${program}"`, "--background"].join(" ");
  const { desktop, menu, login } = folders();
  for (const folder of [desktop, menu]) makeShortcut({ file: join(folder, "Coppicer.lnk"), program: process.execPath, args: start });
  makeShortcut({ file: join(login, "Coppicer.lnk"), program: process.execPath, args: `${start} --no-open` });
  // The name and the picture of its messages.
  runPowerShell(`$null = New-Item -Force '${SENDER}'; Set-ItemProperty '${SENDER}' DisplayName 'Coppicer'; Set-ItemProperty '${SENDER}' IconUri $env:PICTURE`, { PICTURE });
}

/** Whether the operator lets programs show messages at all. */
export const showsMessages = (): boolean => runPowerShell("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications' -ErrorAction SilentlyContinue).ToastEnabled", {}).trim() !== "0";

export function uninstall(): void {
  for (const folder of Object.values(folders())) rmSync(join(folder, "Coppicer.lnk"), { force: true });
  runPowerShell(`if (Test-Path '${SENDER}') { Remove-Item '${SENDER}' }`, {});
}
