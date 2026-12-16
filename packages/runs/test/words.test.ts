import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { html, show } from "../ui/html.js";
// @ts-expect-error The page's own files are plain JavaScript.
import * as words from "../ui/words.js";

const now = new Date("2026-12-16T12:00:00");
const before = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();

describe("the words on the page", () => {
  it.each([
    [1, "1 second"],
    [89, "89 seconds"],
    [300, "5 minutes"],
    [7200, "2 hours"],
    [3 * 86_400, "3 days"],
  ])("say how long %i seconds are", (seconds, text) => {
    expect(words.lasted(before(seconds), now)).toBe(text);
  });

  it("name the day", () => {
    expect(words.when("2026-12-16T07:05:00", now)).toBe("today at 07:05");
    expect(words.when("2026-12-17T07:30:00", now)).toBe("tomorrow at 07:30");
    expect(words.when("2026-11-02T07:30:00", now)).toBe("2 November at 07:30");
  });

  it("put what needs the operator first", () => {
    expect(words.headline({ needs: [{}], workflows: [], hold: true })).toBe("1 thing needs you");
    expect(words.headline({ needs: [], workflows: [], hold: true })).toBe("Everything is paused");
    expect(words.headline({ needs: [], workflows: [{ run: { state: "working" } }], hold: false })).toContain("work is going on");
  });

  it("tell honestly whether a rule helped", () => {
    expect(words.ruleLine({ undoneAt: null, runsSince: 0, troubleSince: 0 }, now)).toBe("No run has used it yet.");
    expect(words.ruleLine({ undoneAt: null, runsSince: 4, troubleSince: 0 }, now)).toContain("nothing went wrong");
    expect(words.ruleLine({ undoneAt: null, runsSince: 4, troubleSince: 1 }, now)).toContain("still went wrong in 1");
  });

  it("describe a workflow in one line", () => {
    const run = { state: "done", endedAt: before(600) };
    expect(words.workflowLine({ run, next: "2026-12-17T07:30:00", on: true }, now)).toBe("Finished 10 minutes ago. Starts tomorrow at 07:30.");
    expect(words.workflowLine({ run: null, next: null, on: false }, now)).toBe("It's switched off.");
  });
});

it("keeps an agent's words from becoming part of the page", () => {
  const text = `<img src=x onerror="alert(1)">`;
  expect(show(html`<p title="${text}">${[text, null, false]}</p>`)).toBe(
    `<p title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>`,
  );
});
