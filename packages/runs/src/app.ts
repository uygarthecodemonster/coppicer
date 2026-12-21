import { mkdirSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { join } from "node:path";
import { alertFor, type Alert } from "./alerts.js";
import { AppList } from "./claude/app.js";
import { Facts } from "./claude/facts.js";
import { ClaudeWatch } from "./claude/watch.js";
import { Door } from "./door.js";
import { Engine } from "./engine.js";
import { Lookout } from "./lookout.js";
import { startDue } from "./schedule.js";
import { makeListener } from "./server.js";
import { Store } from "./store.js";
import { loadWorkflows } from "./workflow.js";

const TICK_MS = 10_000;

export interface App {
  port: number;
  store: Store;
  engine: Engine;
  close: () => Promise<void>;
}

/** Where Claude Code and its desktop app keep their files. */
export interface ClaudeFolders {
  root: string;
  app: string[];
}

/** What reaches the computer around the app. */
export interface Outside {
  /** The operator closed Coppicer from its page. */
  quit?: () => void;
  /** Opens a file of this computer with the program that belongs to it. */
  show?: (file: string) => void;
  /** Something waits for the operator. */
  alert?: (alert: Alert) => void;
}

/** Starts everything on 127.0.0.1. Port 0 picks a free one. */
export async function startApp(home: string, port: number, folders: ClaudeFolders | null = null, { quit, alert, show }: Outside = {}): Promise<App> {
  mkdirSync(join(home, "workflows"), { recursive: true });
  mkdirSync(join(home, "codes"), { recursive: true });
  const folder = join(home, "runs");

  // The port is taken first: it is also what keeps a second Coppicer away from the same files.
  let listener: RequestListener = (_request, response) => void response.writeHead(503).end();
  const server = createServer((request, response) => listener(request, response));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  const actual = typeof address === "object" && address ? address.port : port;

  const store = new Store(join(home, "runs.db"));
  const files = () => loadWorkflows(join(home, "workflows"));
  const engine = new Engine({ store, folder, workflows: () => files().workflows });
  const door = new Door(store, home, () => [`127.0.0.1:${actual}`, `localhost:${actual}`]);
  const claude = folders ? new ClaudeWatch(new Facts(folders.root, new AppList(folders.app)), store) : null;
  try {
    // The first look reads every session, which takes a while. Better now than in front of the operator.
    claude?.home(new Date());
  } catch (error) {
    console.error(error);
  }
  store.listen((event) => {
    const found = event && alertFor(event, store.run(event.run));
    if (found) alert?.(found);
  });
  listener = makeListener({ store, engine, door, folder, files, claude, quit, show });
  engine.resumeUnfinished();
  let closed = false;
  const tick = () => startDue(store, engine, files().workflows, new Date());
  tick();
  const lookout = new Lookout(store, engine);
  const clock = setInterval(() => {
    tick();
    lookout.look(files().workflows).catch((error: unknown) => closed || console.error(error));
  }, TICK_MS);
  // Another workflow may be waiting for this one's result.
  store.listen((event) => event?.type === "run.ended" && setImmediate(() => !closed && tick()));

  return {
    port: actual,
    store,
    engine,
    close: async () => {
      closed = true;
      clearInterval(clock);
      claude?.close();
      engine.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      store.close();
    },
  };
}
