import fs from "node:fs";
import path from "node:path";

/**
 * Comparing folders the way the file system does: links and junctions resolved, and letter case ignored on Windows.
 * A check that compared the text of two paths would be passed by a link that leads somewhere else.
 */

export function canonical(p: string): string {
  let resolved = path.resolve(p);
  try {
    if (fs.existsSync(p)) resolved = fs.realpathSync.native(p);
  } catch {
    // It exists and may not be looked into (a system folder). Then nothing behind it can be reached either.
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function samePath(a: string, b: string): boolean {
  return canonical(a) === canonical(b);
}

/** Where a link that leads to nothing yet would lead, or null when `p` is not such a link. */
function danglingTarget(p: string): string | null {
  try {
    return fs.lstatSync(p).isSymbolicLink() ? path.resolve(path.dirname(p), fs.readlinkSync(p)) : null;
  } catch {
    return null;
  }
}

/**
 * A path as the file system would resolve it, for a file that may not exist yet: the part that exists is resolved
 * and the rest is appended. A link whose target does not exist yet is followed too, because writing to it would
 * create the target.
 */
export function canonicalThrough(p: string): string {
  let existing = path.resolve(p);
  const missing: string[] = [];
  let followed = 0;
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    const target = followed < 40 ? danglingTarget(existing) : null;
    if (target) {
      followed += 1;
      existing = target;
      continue;
    }
    missing.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  return path.join(canonical(existing), ...missing.map((part) => (process.platform === "win32" ? part.toLowerCase() : part)));
}

/** Whether `child` is `parent` or lies inside it. `child` may not exist yet, so its existing ancestor is resolved. */
export function isInside(child: string, parent: string): boolean {
  const relative = path.relative(canonical(parent), canonicalThrough(child));
  // A folder whose own name begins with two dots ("..conductor") is inside; only ".." itself leads out.
  return relative === "" || !(relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative));
}
