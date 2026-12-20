// What a workflow keeps ready: finished films, drafts, anything it made and will still use. Only the workflow knows what
// that is, so its own program lists it, and Coppicer shows the list. Pictures and films come from the folders where the
// workflow saves its work, and from nowhere else.
import { spawn } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";
import type { Workflow } from "./workflow.js";

/** How the page colours an item. "next" goes out next, "out" is out, "held" has a fault, "away" was put aside. */
const STATES = ["ready", "next", "out", "held", "away"] as const;

export interface ShelfItem {
  id: string;
  title: string;
  state: (typeof STATES)[number];
  /** One sentence about where it stands. */
  note: string;
  /** When it was made. */
  at: string | null;
  /** When it goes out, if it has its time. */
  due: string | null;
  points: { name: string; value: number }[];
  picture: boolean;
  film: boolean;
  links: { name: string; url: string }[];
}

type Kind = "picture" | "film";
type Files = Record<Kind, string | null>;

const LIMIT_MS = 20_000;
const MOST = 200;
const SHOWN = new Set([".jpg", ".jpeg", ".png", ".webp", ".mp4", ".webm"]);
/** The files behind the list that was read last, so that a picture needs no second run of the program. */
const kept = new Map<string, Map<string, Files>>();

const cut = (value: unknown, most: number): string => (typeof value === "string" ? value.trim().slice(0, most) : "");

/** The whole path of a file the page may show: in a folder where the workflow saves its work, and a picture or a film. */
function shown(workflow: Workflow, path: unknown): string | null {
  if (typeof path !== "string" || !SHOWN.has(extname(path).toLowerCase())) return null;
  try {
    const real = realpathSync(resolve(workflow.folder, path));
    if (!statSync(real).isFile()) return null;
    const within = workflow.saves.some((folder) => {
      const rest = relative(realpathSync(folder), real);
      return rest !== "" && !rest.startsWith("..") && !isAbsolute(rest);
    });
    return within ? real : null;
  } catch {
    return null;
  }
}

function ask(workflow: Workflow): Promise<unknown> {
  const [command = "", ...rest] = workflow.shelf;
  return new Promise((done, fail) => {
    const child = spawn(command === "node" ? process.execPath : command, rest, { cwd: workflow.folder, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    const parts: Buffer[] = [];
    let size = 0;
    const late = setTimeout(() => child.kill(), LIMIT_MS);
    child.stdout.on("data", (part: Buffer) => {
      size += part.length;
      if (size < 4_000_000) parts.push(part);
    });
    child.on("error", (error) => {
      clearTimeout(late);
      fail(error);
    });
    child.on("close", () => {
      clearTimeout(late);
      try {
        done(JSON.parse(Buffer.concat(parts).toString("utf8")));
      } catch {
        fail(new Error("The shelf's program didn't answer with a list."));
      }
    });
  });
}

/** The list as the page gets it. What the program says is cut to size, and a file outside the saved folders is left out. */
const moment = (value: unknown): string | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);

export async function readShelf(workflow: Workflow): Promise<{ items: ShelfItem[] }> {
  if (workflow.shelf.length === 0) return { items: [] };
  const said = (await ask(workflow)) as { items?: unknown } | null;
  const files = new Map<string, Files>();
  const items: ShelfItem[] = [];
  for (const raw of Array.isArray(said?.items) ? said.items.slice(0, MOST) : []) {
    const one = (raw ?? {}) as Record<string, unknown>;
    const id = cut(one.id, 120);
    if (!/^[\w.-]+$/.test(id) || files.has(id)) continue;
    const own: Files = { picture: shown(workflow, one.picture), film: shown(workflow, one.film) };
    files.set(id, own);
    const points = Object.entries((typeof one.points === "object" && one.points) || {}).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]));
    const links = (Array.isArray(one.links) ? one.links : []).map((link: Record<string, unknown> | null) => ({ name: cut(link?.name, 30), url: cut(link?.url, 300) })).filter(({ name, url }) => name && url.startsWith("https://"));
    items.push({
      id,
      title: cut(one.title, 160) || id,
      state: STATES.find((state) => state === one.state) ?? "ready",
      note: cut(one.note, 400),
      at: moment(one.at),
      due: moment(one.due),
      points: points.slice(0, 8).map(([name, value]) => ({ name: name.slice(0, 30), value })),
      picture: own.picture !== null,
      film: own.film !== null,
      links: links.slice(0, 6),
    });
  }
  kept.set(workflow.id, files);
  return { items };
}

/** The picture or the film of one item, or null when it has none that may be shown. */
export async function fileOf(workflow: Workflow, item: string, kind: Kind): Promise<string | null> {
  if (!kept.get(workflow.id)?.has(item)) await readShelf(workflow);
  return kept.get(workflow.id)?.get(item)?.[kind] ?? null;
}
