import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeShortcut, openCommand, showCommand } from "../src/desktop.js";

const LINK = "http://127.0.0.1:4310/#code=abc";
const ENV = { "ProgramFiles(x86)": "C:\\Programs (x86)", ProgramFiles: "C:\\Programs" };

describe("a file of this computer", () => {
  it("is a page in the browser that opens links, without a shell in between", () => {
    const file = "C:\\desk\\001 & more\\report.html";
    expect(showCommand(file, "win32", "C:\\Chrome\\chrome.exe")).toEqual(["C:\\Chrome\\chrome.exe", ["file:///C:/desk/001%20&%20more/report.html"]]);
    expect(showCommand(file, "win32", null)).toEqual(["rundll32", ["url.dll,FileProtocolHandler", "file:///C:/desk/001%20&%20more/report.html"]]);
    expect(showCommand("/desk/report.html", "darwin")).toEqual(["open", ["/desk/report.html"]]);
    expect(showCommand("/desk/report.html", "linux")).toEqual(["xdg-open", ["/desk/report.html"]]);
  });
});

describe("the window of the page", () => {
  it("is one of its own when Edge or Chrome is there, and Edge goes first", () => {
    const edge = "C:\\Programs (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const chrome = "C:\\Programs\\Google\\Chrome\\Application\\chrome.exe";
    expect(openCommand(LINK, "win32", ENV, () => true)).toEqual([edge, [`--app=${LINK}`]]);
    expect(openCommand(LINK, "win32", ENV, (file) => file === chrome)).toEqual([chrome, [`--app=${LINK}`]]);
  });

  it("is a page in the usual browser everywhere else", () => {
    expect(openCommand(LINK, "win32", ENV, () => false)).toEqual(["rundll32", ["url.dll,FileProtocolHandler", LINK]]);
    expect(openCommand(LINK, "darwin")).toEqual(["open", [LINK]]);
    expect(openCommand(LINK, "linux")).toEqual(["xdg-open", [LINK]]);
  });
});

it.runIf(process.platform === "win32")("makes a shortcut with a path that has spaces and other letters", () => {
  const folder = mkdtempSync(join(tmpdir(), "coppicer şortcut "));
  try {
    const file = join(folder, "Coppicer.lnk");
    const args = '"C:\\my ağaç projects\\main.js" --background';
    makeShortcut({ file, program: process.execPath, args });
    expect(existsSync(file)).toBe(true);
    const read = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $l = (New-Object -ComObject Shell.Application).NameSpace($env:FOLDER).ParseName('Coppicer.lnk').GetLink; $icon = ''; $null = $l.GetIconLocation([ref]$icon); $l.Path; $l.Arguments; $icon";
    const [program, kept, icon] = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", read], { encoding: "utf8", env: { ...process.env, FOLDER: folder } }).trim().split(/\r?\n/);
    expect([program?.toLowerCase(), kept]).toEqual([process.execPath.toLowerCase(), args]);
    expect(existsSync(icon ?? "")).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);
