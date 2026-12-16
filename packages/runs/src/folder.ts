import { rmSync } from "node:fs";

const BUSY = new Set(["EBUSY", "EPERM", "ENOTEMPTY", "EACCES"]);

/**
 * Deletes a folder with everything in it. Windows keeps a folder busy until the last program in it is gone, and Node 22
 * gives up on that at once, whatever `maxRetries` says. So the waiting is done here.
 */
export function removeFolder(path: string, patience = 2000, remove: (path: string) => void = (folder) => rmSync(folder, { recursive: true, force: true })): void {
  const limit = Date.now() + patience;
  for (let wait = 20; ; wait = Math.min(wait * 2, 250)) {
    try {
      return remove(path);
    } catch (error) {
      if (!BUSY.has((error as NodeJS.ErrnoException).code ?? "") || Date.now() + wait > limit) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
}
