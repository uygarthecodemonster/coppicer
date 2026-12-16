import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { removeFolder } from "../src/folder.js";

const failing = (code: string, times: number) => {
  const calls = { count: 0 };
  const remove = () => {
    calls.count += 1;
    if (calls.count <= times) throw Object.assign(new Error(code), { code });
  };
  return { calls, remove };
};

describe("deleting a folder", () => {
  it("takes everything in it, and doesn't mind when it's already gone", () => {
    const dir = mkdtempSync(join(tmpdir(), "coppicer-folder-"));
    mkdirSync(join(dir, "deep"));
    writeFileSync(join(dir, "deep", "file.txt"), "text");
    removeFolder(dir);
    expect(existsSync(dir)).toBe(false);
    expect(() => removeFolder(dir)).not.toThrow();
  });

  it("waits while a program in it is still closing", () => {
    const { calls, remove } = failing("EBUSY", 3);
    removeFolder("busy", 2000, remove);
    expect(calls.count).toBe(4);
  });

  it("gives up when the program stays, and at once when waiting can't help", () => {
    const busy = failing("EBUSY", 1000);
    expect(() => removeFolder("busy", 200, busy.remove)).toThrow("EBUSY");
    expect(busy.calls.count).toBeGreaterThan(1);
    const broken = failing("EIO", 1000);
    expect(() => removeFolder("broken", 200, broken.remove)).toThrow("EIO");
    expect(broken.calls.count).toBe(1);
  });
});
