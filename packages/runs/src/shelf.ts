// What a workflow keeps ready: finished films, drafts, anything it made and will still use. Only the workflow knows what
// that is, so its own program lists it, and Coppicer shows the list. Pictures and films come from the folders where the
// workflow saves its work, and from nowhere else.
import { realpathSync, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";
import { ask, cut, moment } from "./ask.js";
import { WorkflowError, type Workflow } from "./workflow.js";

/**
 * How the page colours an item. "next" goes out next, "out" is out, "held" is held up and needs the operator, "done" is
 * finished for good, "away" was put aside.
 */
const STATES = ["ready", "next", "out", "held", "done", "away"] as const;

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
  /** Its time can be changed from the page. */
  moves: boolean;
  points: { name: string; value: number }[];
  picture: boolean;
  film: boolean;
  /** A page of its own, such as a report, that opens in the browser. */
  page: boolean;
  /** It can be put aside from the page. */
  aside: boolean;
  links: { name: string; url: string }[];
}

type Kind = "picture" | "film" | "page";
type Files = Record<Kind, string | null>;

const MOST = 200;
const SHOWN = new Set([".jpg", ".jpeg", ".png", ".webp", ".mp4", ".webm"]);
const PAGES = new Set([".html", ".htm"]);
/** The files behind the list that was read last, so that a picture needs no second run of the program. */
const kept = new Map<string, Map<string, Files>>();

/** The whole path of a file the page may show: in a folder where the workflow saves its work, and a picture or a film, or a page. */
function shown(workflow: Workflow, path: unknown, kinds = SHOWN): string | null {
  if (typeof path !== "string" || !kinds.has(extname(path).toLowerCase())) return null;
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

/** The list as the page gets it. What the program says is cut to size, and a file outside the saved folders is left out. */
export async function readShelf(workflow: Workflow): Promise<{ items: ShelfItem[] }> {
  if (workflow.shelf.length === 0) return { items: [] };
  const said = (await ask(workflow, workflow.shelf).catch(() => {
    throw new Error("The shelf's program didn't answer with a list.");
  })) as { items?: unknown } | null;
  const files = new Map<string, Files>();
  const items: ShelfItem[] = [];
  for (const raw of Array.isArray(said?.items) ? said.items.slice(0, MOST) : []) {
    const one = (raw ?? {}) as Record<string, unknown>;
    const id = cut(one.id, 120);
    if (!/^[\w.-]+$/.test(id) || files.has(id)) continue;
    const own: Files = { picture: shown(workflow, one.picture), film: shown(workflow, one.film), page: shown(workflow, one.page, PAGES) };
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
      moves: one.moves === true && workflow.move.length > 0,
      points: points.slice(0, 8).map(([name, value]) => ({ name: name.slice(0, 30), value })),
      picture: own.picture !== null,
      film: own.film !== null,
      page: own.page !== null,
      aside: one.aside === true && workflow.aside.length > 0,
      links: links.slice(0, 6),
    });
  }
  kept.set(workflow.id, files);
  return { items };
}

/** Other programs have to hear of the new time, and they may be slow. */
const MOVE_MS = 90_000;

/** Gives one item another time. It answers with what happened, in a sentence, and fails with the reason when it can't. */
export async function moveItem(workflow: Workflow, item: string, at: string): Promise<string> {
  if (workflow.move.length === 0 || !/^[\w.-]+$/.test(item) || item.startsWith("-")) throw new WorkflowError("Its time can't be changed.");
  const answer = (await ask(workflow, [...workflow.move, item, at], MOVE_MS).catch(() => null)) as { said?: unknown; problem?: unknown } | null;
  const said = cut(answer?.said, 400);
  if (!said) throw new WorkflowError(cut(answer?.problem, 400) || "The program that changes the time didn't answer. Look at the shelf in a minute before you try again.");
  return said;
}

/** Puts one item aside for good. It answers with what happened, in a sentence, and fails with the reason when it can't. */
export async function putAside(workflow: Workflow, item: string): Promise<string> {
  if (workflow.aside.length === 0 || !/^[\w.-]+$/.test(item) || item.startsWith("-")) throw new WorkflowError("It can't be put aside.");
  const answer = (await ask(workflow, [...workflow.aside, item], MOVE_MS).catch(() => null)) as { said?: unknown; problem?: unknown } | null;
  const said = cut(answer?.said, 400);
  if (!said) throw new WorkflowError(cut(answer?.problem, 400) || "The program that puts things aside didn't answer. Look at the shelf in a minute before you try again.");
  return said;
}

/** The picture, the film or the page of one item, or null when it has none that may be shown. */
export async function fileOf(workflow: Workflow, item: string, kind: Kind): Promise<string | null> {
  if (!kept.get(workflow.id)?.has(item)) await readShelf(workflow);
  return kept.get(workflow.id)?.get(item)?.[kind] ?? null;
}
