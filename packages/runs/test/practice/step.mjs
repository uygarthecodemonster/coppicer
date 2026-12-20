// Ten actors that show what a team of agents looks like. They don't think, but
// each one really works with what the others pass on.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect, say } from "../../agents/step.mjs";
import { COLOURS, colourIn, melody, scenes, storyboard } from "./studio.mjs";

const SECOND = 1000;
const HOOK = "The first line doesn't make anyone curious. Start with the oldest tree.";

let colour = null;
const { start, rest, ask } = await connect({
  onMessage: (text) => {
    colour = colourIn(text) ?? colour;
    say({ type: "reply", text: colourIn(text) ? `Good idea. The leaves will be ${colour}.` : "I read it, and I keep it in mind." });
  },
});

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * SECOND));

/** What kind of thing an actor pretends to do, by the first word of it. */
const ACTS = { Reading: "r", Looking: "r", Watching: "r", Comparing: "s", Searching: "s", Copying: "w", Fact: "s", Writing: "w", Painting: "w", Putting: "w", Laying: "w", Handing: "a", Choosing: "t", Planning: "t", Counting: "x", Tuning: "x", Playing: "x", Listening: "x", Measuring: "x" };

async function work(texts, { seconds = 1.1, who } = {}) {
  for (const [index, text] of texts.entries()) {
    await rest();
    say({ type: "activity", text, act: ACTS[text.split(" ")[0]] ?? "t", done: index, total: texts.length, ...(who ? { who } : {}) });
    await sleep(seconds);
  }
}

/** Sends a helper off with a task and brings back what it found. */
async function send(who, title, task, texts, report, seconds) {
  say({ type: "helper", who, title, task });
  await work(texts, { seconds, who });
  say({ type: "helper-done", who, report });
}

const save = (name, title, content) => {
  writeFileSync(join(start.folder, name), content);
  say({ type: "file", name, title });
};
const give = (title, data) => say({ type: "output", title, data });
const from = (step) => start.inputs[step]?.data;

/** One of them is wrong, so that the fact checker has something to find. */
const LIBRARY = [
  { reader: "Woodland reader", facts: [{ id: 1, fact: "A coppiced tree is cut down to a stump, and it grows again.", source: "Woodland handbook" }, { id: 2, fact: "Hazel can be cut again after about 7 years.", source: "Woodland handbook" }] },
  { reader: "History reader", facts: [{ id: 3, fact: "The Sweet Track, a road of wood in England, was built in 3807 BC.", source: "Tree ring dating" }, { id: 4, fact: "A cut tree never grows again.", source: "Somebody's comment", against: 1 }] },
  { reader: "Record reader", facts: [{ id: 5, fact: "A coppiced lime tree in Westonbirt is about 2,000 years old.", source: "Westonbirt Arboretum" }] },
];

const steps = {
  async chief() {
    await work(["Looking at the last ten stories", "Choosing a subject", "Writing the assignment"]);
    give("Assignment", { subject: "Trees that live longer when you cut them", scenes: 3, seconds: start.settings.seconds, mood: start.settings.mood === "quick" ? "quick and bright" : "calm, with one surprise" });
  },

  async research() {
    await work(["Planning who reads what"]);
    await Promise.all(
      LIBRARY.map(({ reader, facts }, index) =>
        send(`reader-${index + 1}`, reader, `Find facts about "${from("chief").subject.toLowerCase()}"`, ["Searching the shelf", "Reading", "Copying the source"], facts.map(({ fact }) => fact).join(" "), 1 + index * 0.4),
      ),
    );
    const facts = LIBRARY.flatMap((shelf) => shelf.facts);
    give(`${facts.length} facts with sources`, facts.map(({ id, fact, source }) => ({ id, fact, source })));
  },

  async facts() {
    const all = from("research");
    await work(all.map(({ id, source }) => `Fact ${id}: checking "${source}"`), { seconds: 0.7 });
    const wrong = LIBRARY.flatMap((shelf) => shelf.facts).filter(({ id, against }) => against && all.some((fact) => fact.id === id));
    for (const { id, against } of wrong) say({ type: "check", name: `Fact ${id}`, result: "warn", evidence: `It disagrees with fact ${against}, so it was dropped.` });
    const good = all.filter(({ id }) => !wrong.some((fact) => fact.id === id));
    say({ type: "check", name: "Every fact has a source", result: good.every(({ source }) => source) ? "pass" : "fail" });
    give(`${good.length} checked facts`, good);
  },

  async writer() {
    const notes = start.notes.filter((note) => !note.startsWith("The last try failed"));
    await work([notes.length > 0 ? `Reading the note: ${notes.at(-1)}` : "Reading the facts", "Writing the lines", "Counting the seconds"]);
    const told = start.rules.length > 0 || notes.some((note) => note !== HOOK);
    const better = start.choice === "stuck" ? told : told || notes.length > 0;
    give(better ? "Script with a new first line" : "First draft", { title: "The tree that wants to be cut", scenes: scenes(from("facts"), better, from("chief").seconds) });
  },

  async critic() {
    const script = from("writer");
    await work(["Reading it like a bored viewer", "Comparing every line with the facts"]);
    const known = from("facts").map(({ id }) => id);
    say({ type: "check", name: "Every line has a fact", result: script.scenes.every(({ fact }) => known.includes(fact)) ? "pass" : "fail" });
    const curious = script.scenes[0].fact === Math.max(...known);
    say({ type: "check", name: "The first line stops you", result: curious ? "pass" : "fail", evidence: curious ? null : `"${script.scenes[0].line}"` });
    if (!curious) return say({ type: "back", to: "writer", note: HOOK });
    give("Approved script", script);
  },

  async art() {
    const { scenes: list } = from("critic");
    await work(["Handing out the scenes"]);
    const size = start.choice === "ask" ? await ask("size", "How big should the trees be?", ["Small", "Big"]) : "Big";
    if (start.choice === "silent" && start.attempt === 1) await sleep(3600);
    await Promise.all(
      list.map(({ scene, line }) => send(`painter-${scene}`, `Painter ${scene}`, `Paint: "${line}"`, ["Sketching", "Painting the stump", "Painting the leaves"], "Done, one picture.", 1.2 + scene * 0.4)),
    );
    const told = [start.instructions, ...start.rules, ...start.notes].map(colourIn).filter(Boolean).at(-1);
    const leaves = colour ?? told ?? "green";
    const pictures = list.map((scene) => ({ scene: scene.scene, file: `scene-${scene.scene}.svg`, leaves, size }));
    for (const [index, { file }] of pictures.entries()) save(file, `Scene ${index + 1}, with ${leaves} leaves`, storyboard([list[index]], COLOURS[leaves], size));
    give(`${pictures.length} pictures`, pictures);
  },

  async sound() {
    await work(["Tuning", "Playing the melody"]);
    if (start.choice === "lead" && !start.notes.includes("Close the window first, then record again.")) {
      say({ type: "problem", text: "There is street noise in the recording." });
      process.exit(1);
    }
    const seconds = from("critic").scenes.reduce((sum, scene) => sum + scene.seconds, 0);
    save("melody.wav", "The melody", melody(seconds));
    await work(["Listening to it once"]);
    give("Melody", { file: "melody.wav", seconds });
  },

  async join() {
    const { title, scenes: list } = from("critic");
    await work(["Putting the pictures in order", "Laying the sound under them"]);
    let at = 0;
    const timeline = list.map(({ scene, line, seconds }) => ({ scene, line, picture: from("art").find((picture) => picture.scene === scene)?.file ?? null, from: at, to: (at += seconds) }));
    const { leaves, size } = from("art")[0];
    save("storyboard.svg", title, storyboard(list, COLOURS[leaves], size));
    give("Finished story", { title, seconds: at, sound: from("sound").file, timeline });
  },

  async check() {
    const story = from("join");
    await work(["Watching it once", "Measuring it"]);
    const picture = readFileSync(start.inputs.join.files[0] ?? "", "utf8");
    say({ type: "check", name: "The story has a picture", result: picture.startsWith("<svg") ? "pass" : "fail" });
    say({ type: "check", name: "No scene without a picture", result: story.timeline.every((scene) => scene.picture) ? "pass" : "fail" });
    say({ type: "check", name: "At most 9 seconds", result: story.seconds <= 9 ? "pass" : "fail", evidence: `${story.seconds} seconds` });
    give("Approval", { title: story.title, approved: true });
  },

  async shelf() {
    await work(["Putting it on the shelf"]);
    give("On the shelf", { title: from("join").title, posted: false, why: "This is only practice." });
  },
};

if (start.mode === "repair") {
  await work([`Reading what happened to "${start.about.title}"`, "Deciding what to do"]);
  const noise = start.about.problem.includes("noise");
  say({ type: "decide", redo: noise, note: noise ? "Close the window first, then record again." : "I don't know how to solve this." });
} else await steps[start.step]();
process.exit(0);
