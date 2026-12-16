import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadWorkflows } from "../src/workflow.js";
// @ts-expect-error The programs of a workflow are plain JavaScript.
import { mistakes } from "../workflows/brief/check.mjs";
// @ts-expect-error The programs of a workflow are plain JavaScript.
import { differences, parseStatus, report, sort } from "../workflows/patrol/findings.mjs";

const STATUS = `# branch.oid 1234
# branch.head main
# stash 2
1 .M N... 100644 100644 100644 a b src/a.ts
2 R. N... 100644 100644 100644 a b R100 new.ts\told.ts
u UU N... 100644 100644 100644 100644 a b c both.ts
? notes.txt
`;
const quiet = { branch: "main", partOf: null, remote: true, unpushed: 0, changed: 0, newFiles: 0, conflicts: 0, stashes: 0, lastCommit: "Start", daysAgo: 1 };

describe("the workflows that come with Coppicer", () => {
  it("are all valid", () => {
    const { workflows, problems } = loadWorkflows([fileURLToPath(new URL("../workflows", import.meta.url))]);
    expect(problems).toEqual([]);
    expect(workflows.map((workflow) => workflow.id)).toEqual(["brief", "patrol", "practice"]);
  });
});

describe("the repo patrol", () => {
  it("reads the state of a repository", () => {
    expect(parseStatus(STATUS)).toEqual({ branch: "main", changed: 2, newFiles: 1, conflicts: 1, stashes: 2 });
  });

  it("puts first what could get lost", () => {
    const states = [{ ...quiet, repo: "tidy" }, { ...quiet, repo: "messy", changed: 2, daysAgo: 9 }, { ...quiet, repo: "alone", unpushed: 1 }, { ...quiet, repo: "new", unpushed: 1, remote: false }];
    const list = sort(states, { freeGigabytes: 9.5, canBeBuiltAgain: [{ repo: "big", gigabytes: 4 }] });
    expect(list.map((thing: { level: string; repo: string }) => [thing.level, thing.repo])).toEqual([["now", "This disk"], ["now", "alone"], ["now", "new"], ["soon", "messy"]]);
    expect(list[1]).toMatchObject({ what: "1 commit only on this computer", next: "Push" });
    expect(report(list, [], { freeGigabytes: 9.5, canBeBuiltAgain: [] })).toContain("| now | alone | 1 commit only on this computer | Push |");
  });

  it("sees that somebody worked in the meantime", () => {
    expect(differences(quiet, { ...quiet, daysAgo: 2 })).toEqual([]);
    expect(differences(quiet, { ...quiet, unpushed: 1, lastCommit: "More" })).toEqual(["unpushed", "lastCommit"]);
  });
});

describe("the checker of the brief", () => {
  const patrol = { things: [{ repo: "alone", what: "12 commits only on this computer" }], twoWeeks: [{ repo: "tidy", commits: 40 }], freeGigabytes: 9.5 };
  const wrong = (brief: { headline: string; text: string; repos: string[] }) => mistakes(brief, patrol).map((check: { wrong: string | null }) => check.wrong).filter(Boolean);

  it("lets a true brief through", () => {
    expect(wrong({ headline: "Push alone first", text: "Its 12 commits are only here. The disk has 9.5 GB left.", repos: ["Alone"] })).toEqual([]);
  });

  it("finds invented names, invented numbers and too many words", () => {
    expect(wrong({ headline: "Push 13 commits", text: "word ".repeat(120), repos: ["ghost"] })).toEqual([
      "The patrol knows nothing called ghost.",
      "These numbers aren't in the patrol's result: 13.",
      "It has 120 words. At most 90 are wanted.",
    ]);
  });
});
