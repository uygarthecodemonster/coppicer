import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canonicalThrough, isInside } from "../src/paths.js";

let root: string;
let home: string;
const link = (target: string, at: string) => {
  try {
    fs.symlinkSync(target, at, "junction");
    return true;
  } catch {
    // No right to make links here. The tests fail on that, so that they never pass without checking.
    return false;
  }
};

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "conductor-paths-")));
  home = path.join(root, "home");
  fs.mkdirSync(path.join(home, "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "elsewhere"));
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("whether a path is inside a folder", () => {
  it("holds for the folder, what is in it, and what is not there yet", () => {
    expect(isInside(home, home)).toBe(true);
    expect(isInside(path.join(home, "src"), home)).toBe(true);
    expect(isInside(path.join(home, "new", "deeper", "file.ts"), home)).toBe(true);
    expect(isInside(path.join(home, "..conductor", "x"), home)).toBe(true);
  });

  it("fails for what is beside or above it", () => {
    expect(isInside(root, home)).toBe(false);
    expect(isInside(path.join(root, "elsewhere", "x"), home)).toBe(false);
    expect(isInside(path.join(home, "..", "elsewhere"), home)).toBe(false);
    expect(isInside(path.join(root, "home-2"), home)).toBe(false);
  });

  it("follows a link to where it leads", () => {
    expect(link(path.join(root, "elsewhere"), path.join(home, "out"))).toBe(true);
    expect(isInside(path.join(home, "out"), home)).toBe(false);
    expect(isInside(path.join(home, "out", "new.txt"), home)).toBe(false);
  });

  it("follows a link whose target does not exist yet, because writing to it would create the target", () => {
    expect(link(path.join(root, "not-there-yet"), path.join(home, "later"))).toBe(true);
    expect(isInside(path.join(home, "later"), home)).toBe(false);
    expect(isInside(path.join(home, "later", "new.txt"), home)).toBe(false);
    expect(canonicalThrough(path.join(home, "later", "new.txt"))).toBe(canonicalThrough(path.join(root, "not-there-yet", "new.txt")));
  });

  it("stays inside for such a link that leads back in", () => {
    expect(link(path.join(home, "src", "soon"), path.join(home, "inner"))).toBe(true);
    expect(isInside(path.join(home, "inner", "x.ts"), home)).toBe(true);
  });
});
