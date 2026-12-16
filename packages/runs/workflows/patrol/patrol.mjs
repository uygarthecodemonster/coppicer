// Looks after the repositories in the folder that Coppicer itself is in. It
// only reads: no fetch, no locks, and no hooks or helpers from their settings.
import { execFile } from "node:child_process";
import { existsSync, statfsSync, writeFileSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { connect, say } from "../../agents/step.mjs";
import { differences, parseStatus, report, sort } from "./findings.mjs";

const PLACE = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../../../..");
const DAY = 86_400_000;
const BUILDS = new Set(["node_modules", "target", "dist", "build", ".next", ".venv", "venv", ".godot"]);
const run = promisify(execFile);
const { start, rest } = await connect();

const git = async (path, ...args) => (await run("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", path, ...args], { windowsHide: true, maxBuffer: 20_000_000 })).stdout;
/** The helpers read. What the others do shows in the first word. */
const actOf = (text, who) => ({ Looking: "s", Comparing: "s", Reading: "r", Writing: "w" })[text.split(" ")[0]] ?? (who ? "r" : "x");
const activity = (text, done, total, who) => say({ type: "activity", text, act: actOf(text, who), done, total, ...(who ? { who } : {}) });
const give = (title, data) => say({ type: "output", title, data });
const from = (step) => start.inputs[step]?.data;

/** Folders can be extra worktrees of one repository. Their commits are counted once, for the main folder. */
async function look({ name, path, partOf }) {
  const state = parseStatus(await git(path, "status", "--porcelain=v2", "--branch", "--show-stash"));
  const remote = (await git(path, "remote")).trim() !== "";
  const unpushed = partOf ? 0 : Number(await git(path, "rev-list", "--count", "--branches", "--not", "--remotes"));
  const [time, ...subject] = (await git(path, "log", "-1", "--format=%ct %s").catch(() => "")).trim().split(" ");
  return { repo: name, partOf, remote, unpushed, ...state, lastCommit: subject.join(" ") || null, daysAgo: time ? Math.floor((Date.now() - Number(time) * 1000) / DAY) : null };
}

/** A few helpers share the repositories, so that a slow one doesn't hold up the rest. */
async function crew(repos, count, title, task, work) {
  const open = [...repos];
  const results = [];
  await Promise.all(
    Array.from({ length: Math.min(count, repos.length) }, async (_, index) => {
      const who = `${start.step}-${index + 1}`;
      say({ type: "helper", who, title: `${title} ${index + 1}`, task });
      let seen = 0;
      for (let repo = open.shift(); repo; repo = open.shift()) {
        await rest();
        activity(repo.name, null, null, who);
        activity(`${repos.length - open.length} of ${repos.length} folders`, results.length, repos.length);
        results.push(await work(repo, who));
        seen += 1;
      }
      say({ type: "helper-done", who, report: `${seen} folders` });
    }),
  );
  return results.sort((a, b) => a.repo.localeCompare(b.repo));
}

/** Only files that no other folder shares, because the others give no space back when they're deleted. */
async function sizeOf(folder) {
  let bytes = 0;
  const open = [folder];
  for (let next = open.pop(); next; next = open.pop()) {
    const entries = await readdir(next, { withFileTypes: true }).catch(() => []);
    open.push(...entries.filter((entry) => entry.isDirectory()).map((entry) => join(next, entry.name)));
    const files = await Promise.all(entries.filter((entry) => entry.isFile()).map((entry) => lstat(join(next, entry.name)).catch(() => null)));
    for (const file of files) if (file?.nlink === 1) bytes += file.size;
  }
  return bytes;
}

async function buildFolders(path, depth = 0) {
  const entries = (await readdir(path, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory() && entry.name !== ".git");
  const found = entries.filter((entry) => BUILDS.has(entry.name)).map((entry) => join(path, entry.name));
  if (depth >= 2) return found;
  const deeper = await Promise.all(entries.filter((entry) => !BUILDS.has(entry.name)).map((entry) => buildFolders(join(path, entry.name), depth + 1)));
  return [...found, ...deeper.flat()];
}

const steps = {
  async lead() {
    activity(`Looking for repositories in ${basename(PLACE)}`);
    const names = (await readdir(PLACE, { withFileTypes: true })).filter((entry) => entry.isDirectory() && existsSync(join(PLACE, entry.name, ".git"))).map((entry) => entry.name);
    if (names.length === 0) {
      say({ type: "problem", text: "There are no git repositories next to Coppicer." });
      process.exit(1);
    }
    const homes = await Promise.all(names.map(async (name) => dirname((await git(join(PLACE, name), "rev-parse", "--path-format=absolute", "--git-common-dir")).trim())));
    const folders = names.map((name, index) => ({ name, path: join(PLACE, name), partOf: basename(homes[index]) === name ? null : basename(homes[index]) }));
    give(`${folders.length} folders to visit`, folders);
  },

  async scouts() {
    const repos = from("lead");
    const states = await crew(repos, 4, "Scout", "Read the state of each repository", look);
    give(`State of ${states.length} folders`, states);
  },

  async pulse() {
    const days = await crew(from("lead").filter(({ partOf }) => !partOf), 2, "Reader", "Count the commits of the last two weeks", async ({ name, path }) => {
      const dates = (await git(path, "log", "--all", "--since=14.days", "--format=%cs").catch(() => "")).split("\n").filter(Boolean);
      return { repo: name, commits: dates.length, activeDays: new Set(dates).size, last: dates.sort().at(-1) ?? null };
    });
    give("Work of two weeks", days.sort((a, b) => b.commits - a.commits));
  },

  async space() {
    const folders = (
      await crew(from("lead"), 3, "Meter", "Measure folders that a build can make again", async ({ name, path }, who) => {
        let bytes = 0;
        for (const folder of await buildFolders(path)) {
          activity(`${name}: ${basename(folder)}`, null, null, who);
          bytes += await sizeOf(folder);
        }
        return { repo: name, gigabytes: Math.round(bytes / 1e8) / 10 };
      })
    ).filter(({ gigabytes }) => gigabytes >= 0.1);
    const { bavail, bsize } = statfsSync(PLACE);
    give("Disk space", { freeGigabytes: Math.round((bavail * bsize) / 1e8) / 10, canBeBuiltAgain: folders.sort((a, b) => b.gigabytes - a.gigabytes) });
  },

  async sorter() {
    activity("Comparing what could get lost");
    const list = sort(from("scouts"), from("space"));
    give(`${list.length} things to look at`, list);
  },

  async second() {
    const listed = new Set(from("sorter").map(({ repo }) => repo));
    const before = from("scouts").filter(({ repo }) => listed.has(repo));
    const changed = [];
    for (const [index, state] of before.entries()) {
      await rest();
      activity(`Reading ${state.repo} once more`, index, before.length);
      const now = await look({ name: state.repo, path: join(PLACE, state.repo), partOf: state.partOf });
      if (differences(state, now).length > 0) changed.push(`${state.repo} (${differences(state, now).join(", ")})`);
    }
    say({ type: "check", name: "The list is still true", result: changed.length === 0 ? "pass" : "fail", evidence: changed.join("; ") || `${before.length} folders read twice` });
    if (changed.length > 0) return say({ type: "back", to: "scouts", note: `Somebody worked while you looked. Read again: ${changed.join("; ")}` });
    give("Confirmed", { folders: before.length, changed: 0 });
  },

  async report() {
    activity("Writing the report");
    writeFileSync(join(start.folder, "patrol.md"), report(from("sorter"), from("pulse"), from("space")));
    say({ type: "file", name: "patrol.md", title: "Patrol report" });
    const { freeGigabytes } = from("space");
    give("Patrol result", { things: from("sorter"), twoWeeks: from("pulse").filter(({ commits }) => commits > 0), freeGigabytes });
  },
};

if (start.mode === "repair") say({ type: "decide", redo: false, note: "This patrol has no AI, so please look at it yourself." });
else await steps[start.step]();
process.exit(0);
