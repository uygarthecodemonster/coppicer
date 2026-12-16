// The two steps of the brief that must not guess, so they aren't agents.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect, say } from "../../agents/step.mjs";
import { mistakes } from "./check.mjs";

const { start } = await connect();

if (start.step === "desk") {
  const patrol = start.inputs.patrol?.data;
  if (!patrol) {
    say({ type: "problem", text: "There is no patrol result yet. Start the repo patrol first." });
    process.exit(1);
  }
  say({ type: "output", title: "Patrol result", data: patrol });
} else {
  const brief = start.inputs.writer.data;
  const found = mistakes(brief, start.inputs.desk.data);
  for (const { name, wrong } of found) say({ type: "check", name, result: wrong ? "fail" : "pass", evidence: wrong });
  const wrong = found.map((check) => check.wrong).filter(Boolean);
  if (wrong.length > 0) say({ type: "back", to: "writer", note: wrong.join(" ") });
  else {
    writeFileSync(join(start.folder, "brief.md"), `# ${brief.headline}\n\n${brief.text}\n`);
    say({ type: "file", name: "brief.md", title: brief.headline });
    say({ type: "output", title: brief.headline, data: brief.text });
  }
}
process.exit(0);
