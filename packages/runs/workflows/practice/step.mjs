// Pretends to be an agent. It shows how any program can talk to Coppicer:
// one JSON object per line, in both directions.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const COLOURS = { red: "#d9573f", blue: "#4a8fd6", yellow: "#f0b93a", pink: "#e58ab0", purple: "#8d6bc4", orange: "#ee8b3a", white: "#f4efe2", green: "#5fae66" };

const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let start;
let paused = false;
let goOn = () => {};
const heard = [];
const answers = new Map();

const started = new Promise((resolve) => {
  createInterface({ input: process.stdin }).on("line", (line) => {
    const message = JSON.parse(line);
    if (message.type === "start") {
      start = message;
      resolve();
    } else if (message.type === "pause") paused = true;
    else if (message.type === "resume") {
      paused = false;
      goOn();
    } else if (message.type === "message") {
      heard.push(message.text);
      const colour = colourIn(message.text);
      say({ type: "reply", text: colour ? `Good idea. The leaves will be ${colour}.` : "I read it, and I keep it in mind." });
    } else if (message.type === "answer") answers.get(message.key)?.(message.choice);
  }).on("close", () => process.exit(0));
});

const colourIn = (text) => Object.keys(COLOURS).find((colour) => new RegExp(`\\b${colour}\\b`, "i").test(text));

async function work(lines, ms = 1500) {
  for (const [index, text] of lines.entries()) {
    if (paused) {
      say({ type: "paused" });
      await new Promise((resolve) => (goOn = resolve));
    }
    say({ type: "activity", text, done: index, total: lines.length });
    await sleep(ms);
  }
}

const ask = (key, question, options) =>
  new Promise((resolve) => {
    answers.set(key, resolve);
    say({ type: "ask", key, question, options });
  });

function plant(colour, shoots) {
  const leaves = Array.from({ length: shoots }, (_, index) => {
    const side = index % 2 ? 1 : -1;
    const lean = side * (14 + index * 9);
    const top = 150 - index * 17;
    return `<path d="M${200 + side * 10} 236Q${200 + lean * 0.4} 200 ${200 + lean} ${top}" fill="none" stroke="#6b4a2f" stroke-width="6" stroke-linecap="round"/>
    <ellipse cx="${200 + lean + side * 24}" cy="${top - 10}" rx="30" ry="15" transform="rotate(${side * -24} ${200 + lean + side * 24} ${top - 10})" fill="${COLOURS[colour]}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#f7ead2"/><path d="M0 246h400v54H0z" fill="#c9a46c"/>${leaves}<path d="M152 262l10-34q38-16 76 0l10 34q-48 14-96 0z" fill="#8a5a36"/><ellipse cx="200" cy="227" rx="38" ry="10" fill="#e0b583"/><ellipse cx="200" cy="227" rx="22" ry="5.5" fill="none" stroke="#a9794b" stroke-width="2.5"/></svg>`;
}

const steps = {
  async idea() {
    await work(["Looking at the last ten pictures", "Thinking of something new", "Choosing one"]);
    if (start.choice === "ask") {
      const choice = await ask("shoots", "How big should the plant be?", ["Small", "Big"]);
      await work([`You want it ${choice.toLowerCase()}, noted`]);
    }
    writeFileSync(join(start.folder, "idea.txt"), "An old tree stump that grows again.\n");
    say({ type: "file", name: "idea.txt", title: "The idea" });
  },

  async draw() {
    if (start.choice === "break" && start.attempt === 1) {
      await work(["Opening the paint box"]);
      process.exit(3);
    }
    await work(["Drawing the stump", "Drawing the first shoots"]);
    if (start.choice === "silent" && start.attempt <= 2) await sleep(3_600_000);
    await work(["Colouring the leaves"]);
    const words = [start.instructions, ...start.rules, ...start.notes, ...heard];
    const colour = words.map(colourIn).filter(Boolean).pop() ?? "green";
    writeFileSync(join(start.folder, "plant.svg"), plant(colour, start.answers.shoots === "Small" ? 3 : 6));
    say({ type: "file", name: "plant.svg", title: `The plant, with ${colour} leaves` });
  },

  async text() {
    await work(["Writing the first sentence", "Reading it once more"]);
    const changed = start.rules.length + start.notes.filter((note) => !note.startsWith("The last try failed")).length + heard.length > 0;
    const long = "This is a very long sentence about a tree stump, and it goes on and on until nobody wants to read it anymore.";
    const good = "They cut the tree down. It grew back.";
    const bad = start.choice === "check" && !changed;
    writeFileSync(join(start.folder, "text.txt"), `${bad ? long : good}\n`);
    say({ type: "file", name: "text.txt", title: "The text" });
    say({ type: "check", name: "Short enough", result: bad ? "fail" : "pass", evidence: bad ? "The sentence is too long to read at once." : null });
  },

  async check() {
    await work(["Looking at the picture", "Reading the text"]);
    const picture = readFileSync(start.earlier.draw?.[0] ?? "", "utf8");
    say({ type: "check", name: "The picture is there", result: picture.startsWith("<svg") ? "pass" : "fail", evidence: null });
    say({ type: "check", name: "The text is there", result: start.earlier.text?.length ? "pass" : "warn", evidence: null });
  },

  async shelf() {
    await work(["Putting it on the shelf"]);
    say({ type: "reply", text: "It's on the shelf. This is only practice, so nothing was posted." });
  },
};

await started;
await steps[start.step]();
process.exit(0);
