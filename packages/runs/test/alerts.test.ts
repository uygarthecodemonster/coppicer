import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { alertFor, toast, type Alert } from "../src/alerts.js";
import { Bench } from "./scratch.js";

vi.setConfig({ testTimeout: 30_000 });

let bench: Bench;
let alerts: Alert[];
beforeEach(() => {
  bench = new Bench();
  alerts = [];
  bench.store.listen((event) => {
    const found = event && alertFor(event, bench.store.run(event.run));
    if (found) alerts.push(found);
  });
});
afterEach(() => bench.clean());

it("tells the operator about a question and about a step that can't go on, and about nothing else", async () => {
  bench.workflow("daily", [
    { id: "look", code: `say({ type: "check", name: "Pages", result: "warn" }); say({ type: "ask", key: "now", question: "Is this right?", options: ["Yes", "No"] }); await hear();` },
    { id: "send", tries: 1, code: `say({ type: "problem", text: "No connection" }); process.exit(1);` },
  ]);
  const run = bench.engine.start("daily", { trigger: "hand" });
  await bench.state(run, "asking");
  expect(alerts).toEqual([{ title: "daily has a question", text: "Is this right?" }]);
  bench.engine.answer(run, "look", "now", "Yes");
  await bench.state(run, "stuck");
  expect(alerts.slice(1)).toEqual([{ title: "daily is stuck", text: "Send: No connection" }]);
});

it("can't be changed by what an agent writes", () => {
  expect(toast({ title: "A", text: `</text><image src="x"/>&` })).toContain("<text>&#60;/text&#62;&#60;image src=&#34;x&#34;/&#62;&#38;</text>");
});
