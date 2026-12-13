import fs from "node:fs";
import path from "node:path";

/**
 * Comparing folders the way the file system does: links and junctions resolved, and letter case ignored on Windows.
 * A check that compared the text of two paths would be passed by a link that leads somewhere else.
 */

export function canonical(p: string): string {
  const resolved = fs.existsSync(p) ? fs.realpathSync.native(p) : path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function samePath(a: string, b: string): boolean {
  return canonical(a) === canonical(b);
}

/** Whether `child` is `parent` or lies inside it. `child` may not exist yet, so its existing ancestor is resolved. */
export function isInside(child: string, parent: string): boolean {
  let existing = path.resolve(child);
  const missing: string[] = [];
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    missing.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  const relative = path.relative(canonical(parent), path.join(canonical(existing), ...missing.map((part) => (process.platform === "win32" ? part.toLowerCase() : part))));
  // A folder whose own name begins with two dots ("..conductor") is inside; only ".." itself leads out.
  return relative === "" || !(relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative));
}
