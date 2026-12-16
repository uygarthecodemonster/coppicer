// A short message of the desktop when something waits for the operator, who may not have Coppicer open.
import { execFile } from "node:child_process";
import type { RunEvent, RunView } from "./events.js";

export interface Alert {
  title: string;
  text: string;
}

/** Where Windows looks up the name and the picture of a sender. `pnpm app` writes them there. */
export const SENDER = "HKCU:\\Software\\Classes\\AppUserModelId\\Coppicer";
const MOST = 180;

/** Only what stops until the operator does something is worth a message. */
export function alertFor(event: RunEvent, run: RunView | null): Alert | null {
  if (!run) return null;
  const step = run.steps.find(({ id }) => id === event.step)?.title;
  if (event.type === "ask") return { title: `${run.name} has a question`, text: short(event.question) };
  if (event.type === "step.stuck") return { title: `${run.name} is stuck`, text: short(`${step}: ${event.reason}`) };
  return null;
}

const short = (text: string): string => (text.length > MOST ? `${text.slice(0, MOST - 1)}…` : text);
const plain = (text: string): string => text.replace(/[<>&"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

export const toast = ({ title, text }: Alert): string => `<toast><visual><binding template="ToastGeneric"><text>${plain(title)}</text><text>${plain(text)}</text></binding></visual></toast>`;

// Windows ignores senders that it doesn't know, so before `pnpm app` the message comes in the name of PowerShell.
const SHOW = `
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$sender = if (Test-Path '${SENDER}') { 'Coppicer' } else { '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe' }
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml($env:TOAST)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($sender).Show((New-Object Windows.UI.Notifications.ToastNotification $xml))`;

/** Shows the message. Nothing depends on it, so a failure only goes into the log. */
export function show(alert: Alert): void {
  const failed = (error: Error | null) => error && console.error(`A message couldn't be shown: ${error.message.split("\n")[0]}`);
  if (process.platform === "win32") {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", SHOW], { windowsHide: true, env: { ...process.env, TOAST: toast(alert) } }, failed);
  } else if (process.platform === "darwin") {
    execFile("osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", alert.title, alert.text], failed);
  } else {
    execFile("notify-send", ["--app-name", "Coppicer", alert.title, alert.text], failed);
  }
}
