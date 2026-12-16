// The list of chats in the Claude desktop app. A chat that is deleted there
// keeps its log on disk, so only this list knows that it's gone.
import { homedir } from "node:os";
import { join } from "node:path";
import { asText, changedAt, entries, readJson, Remembered } from "./files.js";

export interface AppChat {
  title: string | null;
  archived: boolean;
}

/** Where the app keeps its files on Windows, macOS and Linux. */
export function appFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const local = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Claude-Data") : null;
  return [
    ...(local ? entries(local).filter((entry) => entry.folder).map(({ name }) => join(local, name)) : []),
    ...(env.APPDATA ? [join(env.APPDATA, "Claude")] : []),
    join(homedir(), "Library", "Application Support", "Claude"),
    join(homedir(), ".config", "Claude"),
  ];
}

export class AppList {
  private readonly read = new Remembered<{ session: string | null; chat: AppChat }>();

  constructor(private readonly folders: string[]) {}

  private files(): string[] {
    const inside = (folder: string) => entries(folder).filter((entry) => entry.folder).map(({ name }) => join(folder, name));
    return this.folders
      .flatMap((folder) => inside(join(folder, "claude-code-sessions")).flatMap(inside))
      .flatMap((folder) => entries(folder).filter(({ name }) => /^local_.+\.json$/.test(name)).map(({ name }) => join(folder, name)));
  }

  /** By the id of the session, or null when there is no desktop app. Only these three fields are ever kept. */
  chats(): Map<string, AppChat> | null {
    const files = this.files();
    if (files.length === 0) return null;
    const found = new Map<string, AppChat>();
    for (const file of files) {
      const { session, chat } = this.read.get(file, () => {
        const data = readJson(file);
        return { session: asText(data?.cliSessionId), chat: { title: asText(data?.title), archived: data?.isArchived === true } };
      });
      if (session) found.set(session, chat);
    }
    return found;
  }

  pulse(): string {
    return this.files().map(changedAt).join();
  }
}
