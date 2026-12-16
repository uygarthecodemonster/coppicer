import { describe, expect, it } from "vitest";
// @ts-expect-error The page's own files are plain JavaScript.
import { everywhere, found, sayings } from "../ui/commands.js";

interface Command {
  group: string;
  label: string;
  data: Record<string, string>;
}

const home = {
  hold: false,
  needs: [
    { run: "r1", step: "art", kind: "question", name: "Practice studio", title: "Art director", ask: { key: "size", question: "How big should the trees be?", options: ["Small", "Big"] } },
    { run: "r2", step: "critic", kind: "stuck", name: "Other studio", title: "Critic" },
  ],
  workflows: [
    { id: "patrol", name: "Repo patrol", choices: [], nodes: [], after: null, at: null, enabled: true },
    { id: "practice", name: "Practice studio", choices: [{ id: "ask" }], run: { id: "r1", state: "working" }, nodes: [{ id: "art", title: "Art director", role: "Pictures" }], after: null, at: null, enabled: true },
  ],
};
const all = everywhere(home) as Command[];
const labels = (list: Command[]) => list.map(({ label }) => label);

describe("the command bar", () => {
  it("offers the answers to a question, and the way to whoever is stuck", () => {
    expect(all.find(({ label }) => label === "Answer: Small")?.data).toEqual({ do: "answer", run: "r1", step: "art", ask: "size", choice: "Small" });
    expect(all.find(({ label }) => label === "Critic is stuck")?.data).toEqual({ do: "go", path: "/r/r2/critic" });
  });

  it("starts what rests and stops what works", () => {
    expect(labels(all)).toEqual(expect.arrayContaining(["Start Repo patrol", "Stop Practice studio"]));
    expect(labels(all)).not.toContain("Start Practice studio");
  });

  it("names what every command does", () => {
    expect(all.filter(({ data }) => !data.do)).toEqual([]);
  });

  it("finds by parts of words, the best first", () => {
    expect(labels(found(all, "start pat"))[0]).toBe("Start Repo patrol");
    expect(labels(found(all, "art"))[0]).toBe("Art director");
    expect(found(all, "nothing like this")).toEqual([]);
    expect(found(all, "  ")).toEqual(all);
  });

  it("offers a typed sentence as a message or a rule", () => {
    const view = { run: { id: "r1", name: "Practice studio", workflow: "practice" }, step: { id: "art", title: "Art director", by: "agent", state: "working" }, past: null };
    const said = sayings(" keep it small ", view) as Command[];
    expect(said.map(({ data }) => data)).toEqual([
      { do: "tell", run: "r1", step: "art", text: "keep it small" },
      { do: "rule", workflow: "practice", text: "keep it small" },
      { do: "rule", text: "keep it small" },
    ]);
    expect(sayings("keep it small", { ...view, step: { ...view.step, state: "ok" } })).toHaveLength(2);
    expect(sayings("keep it small", null)).toHaveLength(1);
    expect(sayings("hi", view)).toEqual([]);
  });
});
