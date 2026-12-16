import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeFolder } from "../src/folder.js";
import { overview } from "../src/overview.js";
import { save } from "../src/saves.js";
import { Bench } from "./scratch.js";

let dir: string;
let work: string;
const git = (folder: string, ...args: string[]): string => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "coppicer-saves-")));
  execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", join(dir, "github.git")], { windowsHide: true });
  work = join(dir, "work");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", "--template=", work], { windowsHide: true });
  for (const [key, value] of [["user.name", "Test"], ["user.email", "test@example.com"], ["commit.gpgsign", "false"], ["core.hooksPath", "none"]]) git(work, "config", key as string, value as string);
  mkdirSync(join(work, "reports"));
  writeFileSync(join(work, ".gitignore"), "*.big\n");
  writeFileSync(join(work, "notes.txt"), "mine\n");
  git(work, "add", ".");
  git(work, "commit", "--quiet", "-m", "First");
  git(work, "remote", "add", "origin", join(dir, "github.git"));
  git(work, "push", "--quiet", "--set-upstream", "origin", "main");
});
afterEach(() => removeFolder(dir, 10_000));

describe("save", () => {
  it("commits only its own folder, without what git ignores", async () => {
    writeFileSync(join(work, "reports", "one.txt"), "1");
    writeFileSync(join(work, "reports", "film.big"), "big");
    writeFileSync(join(work, "notes.txt"), "still writing\n");
    const saved = await save(join(work, "reports"), "News: first report", false);
    expect(saved).toMatchObject({ files: 1, pushed: false, problem: null });
    expect(git(work, "show", "--name-only", "--format=%s")).toBe("News: first report\n\nreports/one.txt");
    expect(git(work, "status", "--porcelain")).toBe("M notes.txt");
    expect(git(join(dir, "github.git"), "rev-list", "--count", "main")).toBe("1");
  });

  it("leaves what somebody else has staged out of its commit", async () => {
    writeFileSync(join(work, "notes.txt"), "staged by hand\n");
    git(work, "add", "notes.txt");
    writeFileSync(join(work, "reports", "one.txt"), "1");
    await save(join(work, "reports"), "News", false);
    expect(git(work, "show", "--name-only", "--format=")).toBe("reports/one.txt");
    expect(git(work, "diff", "--cached", "--name-only")).toBe("notes.txt");
  });

  it("pushes everything when the run is over, and is silent when nothing is new", async () => {
    writeFileSync(join(work, "reports", "one.txt"), "1");
    await save(join(work, "reports"), "News", false);
    expect(await save(join(work, "reports"), "News: finished", true)).toMatchObject({ files: 0, commit: null, pushed: true, problem: null });
    expect(git(join(dir, "github.git"), "log", "-1", "--format=%s", "main")).toBe("News");
    expect(await save(join(work, "reports"), "News: finished", true)).toBeNull();
    expect(await save(join(work, "never-made"), "News: finished", true)).toBeNull();
  });

  it("says what went wrong and never forces a push", async () => {
    const other = join(dir, "other");
    execFileSync("git", ["clone", "--quiet", join(dir, "github.git"), other], { windowsHide: true, stdio: "ignore" });
    for (const [key, value] of [["user.name", "Other"], ["user.email", "other@example.com"], ["core.hooksPath", "none"], ["commit.gpgsign", "false"]]) git(other, "config", key as string, value as string);
    git(other, "commit", "--quiet", "--allow-empty", "-m", "From elsewhere");
    git(other, "push", "--quiet");
    writeFileSync(join(work, "reports", "one.txt"), "1");
    const saved = await save(join(work, "reports"), "News", true);
    expect(saved).toMatchObject({ files: 1, pushed: false });
    expect(saved?.problem).toBeTruthy();
    expect(git(join(dir, "github.git"), "log", "-1", "--format=%s", "main")).toBe("From elsewhere");
  });

  it("keeps two commits at the same time apart", async () => {
    mkdirSync(join(work, "letters"));
    writeFileSync(join(work, "reports", "one.txt"), "1");
    writeFileSync(join(work, "letters", "two.txt"), "2");
    const both = await Promise.all([save(join(work, "reports"), "A", false), save(join(work, "letters"), "B", false)]);
    expect(both.map((saved) => saved?.problem)).toEqual([null, null]);
    expect(git(work, "log", "-2", "--format=%s")).toBe("B\nA");
  });
});

describe("a workflow that saves its work", () => {
  let bench: Bench;
  beforeEach(() => (bench = new Bench()));
  afterEach(() => bench.clean());
  const write = (name: string) => `writeFileSync(${JSON.stringify(join(work, "reports", name))}, "x"); say({ type: "output", title: "Report ${name}", data: null });`;

  it("commits after each step and pushes at the end", async () => {
    bench.workflow("news", [{ id: "one", code: write("one.txt") }, { id: "two", code: write("two.txt") }], { saves: [join(work, "reports")] });
    const run = bench.engine.start("news", { trigger: "hand" });
    const view = await bench.until(run, ({ saved }) => saved.some(({ pushed }) => pushed), "the push");
    expect(view.state).toBe("done");
    expect(view.saved.at(-1)?.problem).toBeNull();
    const told = git(join(dir, "github.git"), "log", "--format=%s", "main").split("\n");
    expect(told.at(-1)).toBe("First");
    expect(told).toContain("news: Report one.txt");
    expect(git(work, "status", "--porcelain")).toBe("");
  });

  it("tells the operator when the work couldn't go to GitHub", async () => {
    git(work, "remote", "set-url", "origin", join(dir, "gone.git"));
    bench.workflow("news", [{ id: "one", code: write("one.txt") }], { saves: [join(work, "reports")] });
    const run = bench.engine.start("news", { trigger: "hand" });
    await bench.until(run, ({ saved }) => saved.some(({ problem }) => problem), "the problem");
    const { needs } = overview(bench.store, { workflows: bench.all, problems: [] }, new Date());
    expect(needs).toMatchObject([{ kind: "unsaved", run, workflow: "news", folder: join(work, "reports") }]);
  });

  it("finds folders from the workflow's own folder", () => {
    bench.workflow("news", [{ id: "one", code: "" }], { saves: ["out"] });
    expect(bench.all[0]?.saves).toEqual([join(bench.dir, "workflows", "news", "out")]);
  });
});
