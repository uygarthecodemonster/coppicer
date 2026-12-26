// Stands in for the claude command in tests: it speaks the same lines and thinks nothing.
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const valueOf = (name) => args[args.indexOf(name) + 1];
const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const answer = (content, parent = null) => write({ type: "assistant", parent_tool_use_id: parent, message: { content } });
const heard = [];

createInterface({ input: process.stdin })
  .on("line", (line) => {
    const text = JSON.parse(line).message.content[0].text;
    heard.push(text);
    if (heard.length > 1) return write({ type: "result", subtype: "success", is_error: false, usage: {}, structured_output: { heard } });
    writeFileSync("arguments.json", JSON.stringify(args));
    write({ type: "system", subtype: "init" });
    if (text.includes("A step of your team failed")) return write({ type: "result", subtype: "success", is_error: false, usage: {}, structured_output: { redo: true, note: "Use the other pen" } });
    if (text.includes("unpaid")) return write({ type: "result", subtype: "success", is_error: true, usage: {}, result: "Claude Code can't use your Claude subscription, usually because a payment is past due. Pay or renew at https://claude.ai/settings/billing, or use an Anthropic API key instead" });
    if (text.includes("limit")) return write({ type: "result", subtype: "error_max_turns", is_error: true, usage: {}, result: "You've hit your limit" });
    answer([{ type: "text", text: "I ask a reader." }]);
    answer([{ type: "tool_use", id: "t1", name: "Task", input: { subagent_type: "reader", description: "Read page 1" } }]);
    answer([{ type: "tool_use", id: "t2", name: "Read", input: { file_path: "/notes/page1.txt" } }], "t1");
    write({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "Nothing new" }] }] } });
    write({
      type: "result", subtype: "success", is_error: false,
      modelUsage: { [valueOf("--model")]: { inputTokens: 10, outputTokens: 20, cacheCreationInputTokens: 5, cacheReadInputTokens: 900 } },
      ...(text.includes("send it back") ? { structured_output: { back: { to: "write", note: "Shorter" } } } : { structured_output: { facts: ["a"] } }),
    });
    // The real one often has a word to add after its result, and then waits.
    write({ type: "system", subtype: "task_summary", detail: null });
  })
  .on("close", () => process.exit(0));
