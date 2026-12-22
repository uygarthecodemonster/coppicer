import { describe, expect, it } from "vitest";
import { parseLine } from "../src/step-process.js";

const thing = (id: string, more: object = {}) => ({ id, title: `Thing ${id}`, ...more });
const ask = (pick: unknown) => parseLine(JSON.stringify({ type: "ask", key: "go", question: "Which?", options: ["Delete", "Keep"], pick }));

describe("a question with a list", () => {
  it("fills in what a thing doesn't say, and ticks nothing by itself", () => {
    expect(ask([thing("a", { bytes: "5", picked: "yes" })])).toEqual({
      type: "ask", key: "go", question: "Which?", options: ["Delete", "Keep"], danger: false,
      pick: [{ id: "a", title: "Thing a", about: null, how: null, bytes: null, part: null, picked: false }],
    });
    expect(ask(undefined)).not.toHaveProperty("pick");
  });

  it("is no question when the things can't be told apart, or nobody would read them all", () => {
    for (const pick of [[], "a", [null], [thing("a"), thing("a")], [{ id: "a" }], Array.from({ length: 61 }, (_, i) => thing(String(i)))]) expect(ask(pick), JSON.stringify(pick).slice(0, 60)).toMatchObject({ type: "said" });
    expect(ask(Array.from({ length: 60 }, (_, i) => thing(String(i))))).toMatchObject({ type: "ask" });
  });
});
