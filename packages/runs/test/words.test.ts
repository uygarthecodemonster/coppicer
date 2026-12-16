import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { data } from "../ui/data.js";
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
    expect(words.headline({ needs: [], workflows: [{ run: { state: "working" } }], hold: false })).toBe("All is well, 1 team at work");
  });

  it("tell honestly whether a rule helped", () => {
    expect(words.ruleLine({ undoneAt: null, runsSince: 0, troubleSince: 0 }, now)).toBe("No new run since then.");
    expect(words.ruleLine({ undoneAt: null, runsSince: 4, troubleSince: 0 }, now)).toContain("nothing went wrong");
    expect(words.ruleLine({ undoneAt: null, runsSince: 4, troubleSince: 1 }, now)).toContain("still went wrong in 1");
  });

  it("say when a workflow starts next", () => {
    const name = (id: string) => `the ${id}`;
    expect(words.nextLine({ on: true, next: "2026-12-17T07:30:00", after: null }, name, now)).toBe("Starts tomorrow at 07:30");
    expect(words.nextLine({ on: true, next: null, after: "patrol" }, name, now)).toBe("Starts after the patrol");
    expect(words.nextLine({ on: true, next: null, after: null }, name, now)).toBe("Starts by hand");
    expect(words.nextLine({ on: false, next: null, after: "patrol" }, name, now)).toBe("Switched off");
  });

  it("say what an agent waits for", () => {
    const steps = [{ id: "a", title: "Chief", state: "ok", needs: [] }, { id: "b", title: "Writer", state: "todo", needs: ["a"] }, { id: "c", title: "Critic", state: "todo", needs: ["a", "b"] }];
    expect(steps.slice(1).map((step) => words.unitLine(step, { steps }))).toEqual(["Next in line", "Waits for Writer"]);
  });

  it("run like a clock", () => {
    expect([0, 69, 3849].map((seconds) => words.counter(seconds))).toEqual(["00:00", "01:09", "1:04:09"]);
  });

  it("tell who passes what to whom", () => {
    const name = (id: string) => ({ writer: "Writer" })[id] ?? id;
    expect(words.eventLine({ type: "back", to: "writer", note: "Shorter" }, name)).toBe("Sends it back to Writer: Shorter");
    expect(words.eventLine({ type: "output", title: "4 facts" }, name)).toBe('Passes on "4 facts"');
  });
});

it("shows passed data as a table, and keeps it harmless", () => {
  const shown = show(data([{ repo: "<b>one</b>", commitsToday: 3 }, { repo: null, commitsToday: 4 }]));
  expect(shown).toContain("commits today</th>");
  expect(shown).toContain("&lt;b&gt;one&lt;/b&gt;");
  expect(show(data({ scenes: [], ready: true }))).toContain("An empty list");
});

it("keeps an agent's words from becoming part of the page", () => {
  const text = `<img src=x onerror="alert(1)">`;
  expect(show(html`<p title="${text}">${[text, null, false]}</p>`)).toBe(
    `<p title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>`,
  );
});
