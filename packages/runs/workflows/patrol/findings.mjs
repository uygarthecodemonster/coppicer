// What the patrol makes of the things it reads.

const many = (count, one, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

/** Reads `git status --porcelain=v2 --branch --show-stash`. */
export function parseStatus(text) {
  const state = { branch: null, changed: 0, newFiles: 0, conflicts: 0, stashes: 0 };
  for (const line of text.split("\n")) {
    const [mark, key, ...rest] = line.split(" ");
    if (mark === "#") {
      if (key === "branch.head") state.branch = rest.join(" ");
      else if (key === "stash") state.stashes = Number(rest[0]);
    } else if (mark === "1" || mark === "2") state.changed += 1;
    else if (mark === "?") state.newFiles += 1;
    else if (mark === "u") state.conflicts += 1;
  }
  return state;
}

const COMPARED = ["branch", "unpushed", "changed", "newFiles", "conflicts", "lastCommit"];
export const differences = (before, now) => COMPARED.filter((key) => before[key] !== now[key]);

/** What could get lost comes first. */
export function sort(states, space) {
  const things = states.flatMap((state) => {
    const { repo, partOf, remote, unpushed, changed, newFiles, conflicts, stashes, daysAgo } = state;
    const found = [];
    if (conflicts > 0) found.push({ weight: 100, what: `${many(conflicts, "file")} with a merge conflict`, next: "Finish the merge" });
    if (unpushed > 0) found.push({ weight: 60 + Math.min(unpushed, 30), what: `${many(unpushed, "commit")} only on this computer`, next: remote ? "Push" : "Give it a place to push to" });
    if (changed + newFiles > 0) found.push({ weight: Math.min(50, 10 + changed + Math.min(daysAgo ?? 0, 30)), what: `${many(changed + newFiles, "file")} not committed, the last commit is ${many(daysAgo ?? 0, "day")} old`, next: "Commit or throw away" });
    if (stashes > 0 && !partOf) found.push({ weight: 8, what: many(stashes, "stash", "stashes"), next: "Use it or drop it" });
    return found.map((thing) => ({ repo, ...thing }));
  });
  const [biggest] = space.canBeBuiltAgain;
  if (space.freeGigabytes < 20) things.push({ repo: "This disk", weight: space.freeGigabytes < 10 ? 95 : 45, what: `${space.freeGigabytes} GB free`, next: biggest ? `Builds in ${biggest.repo} take ${biggest.gigabytes} GB` : "Make room" });
  return things.sort((a, b) => b.weight - a.weight).map(({ weight, ...thing }) => ({ level: weight >= 55 ? "now" : weight >= 20 ? "soon" : "later", ...thing }));
}

const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => " --- |").join("")}`, ...rows.map((row) => `| ${row.map((cell) => String(cell).replaceAll("|", "\\|")).join(" | ")} |`)].join("\n");

export function report(things, pulse, space) {
  return [
    "# Repo patrol",
    table(["When", "Where", "What", "Next"], things.map(({ level, repo, what, next }) => [level, repo, what, next])),
    "## The last two weeks",
    table(["Repository", "Commits", "Days"], pulse.filter(({ commits }) => commits > 0).map(({ repo, commits, activeDays }) => [repo, commits, activeDays])),
    `## Disk\n${space.freeGigabytes} GB free.`,
    table(["Repository", "GB that a build can make again"], space.canBeBuiltAgain.map(({ repo, gigabytes }) => [repo, gigabytes])),
  ].join("\n\n") + "\n";
}
