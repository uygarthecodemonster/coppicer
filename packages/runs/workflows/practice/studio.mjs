// What the actors of the practice studio make: lines, pictures and a melody.

export const COLOURS = { red: "#d9573f", blue: "#4a8fd6", yellow: "#f0b93a", pink: "#e58ab0", purple: "#8d6bc4", orange: "#ee8b3a", white: "#f4efe2", green: "#5fae66" };

export const colourIn = (text) => Object.keys(COLOURS).find((colour) => new RegExp(`\\b${colour}\\b`, "i").test(text));

const LINES = {
  1: "Every time, it grows back from the stump.",
  2: "Hazel is ready to cut again after 7 years.",
  3: "People built a road with this wood in 3807 BC.",
  5: "This tree is 2,000 years old. People keep cutting it down.",
};

/** The first draft starts at the beginning. The better one starts with the surprise. */
export function scenes(facts, better, seconds) {
  const known = facts.map(({ id }) => id).filter((id) => LINES[id]);
  const order = better ? [known.at(-1), known[0], known.find((id) => id === 3)] : known.slice(0, 3);
  return order.map((fact, index) => ({ scene: index + 1, line: LINES[fact], fact, seconds: seconds / order.length }));
}

const trunk = `<path d="M152 262l10-34q38-16 76 0l10 34q-48 14-96 0z" fill="#8a5a36"/><ellipse cx="200" cy="227" rx="38" ry="10" fill="#e0b583"/><ellipse cx="200" cy="227" rx="22" ry="5.5" fill="none" stroke="#a9794b" stroke-width="2.5"/>`;

function shoots(colour, count) {
  return Array.from({ length: count }, (_, index) => {
    const side = index % 2 ? 1 : -1;
    const lean = side * (14 + index * 9);
    const top = 150 - index * 17;
    return `<path d="M${200 + side * 10} 236Q${200 + lean * 0.4} 200 ${200 + lean} ${top}" fill="none" stroke="#6b4a2f" stroke-width="6" stroke-linecap="round"/><ellipse cx="${200 + lean + side * 24}" cy="${top - 10}" rx="30" ry="15" transform="rotate(${side * -24} ${200 + lean + side * 24} ${top - 10})" fill="${colour}"/>`;
  }).join("");
}

const road = Array.from({ length: 9 }, (_, index) => `<path d="M${176 - index * 14} ${150 + index * 17}h${48 + index * 28}v${7 + index}h-${48 + index * 28}z" fill="${index % 2 ? "#a9794b" : "#8a5a36"}"/>`).join("");

const picture = {
  1: (colour, big) => trunk + shoots(colour, big ? 4 : 2),
  2: (colour, big) => trunk + shoots(colour, big ? 5 : 3),
  3: (colour) => `<path d="M0 150h400v150H0z" fill="#8fae7c"/>${road}<circle cx="70" cy="130" r="34" fill="${colour}"/><circle cx="330" cy="126" r="40" fill="${colour}"/>`,
  5: (colour, big) => trunk + shoots(colour, big ? 7 : 4),
};

const wrap = (line) => {
  const words = line.split(" ");
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(" "), words.slice(half).join(" ")];
};

/** One panel for each scene, with its line under it. */
export function storyboard(list, colour, size) {
  const panels = list.map(({ scene, line, fact }, index) => {
    const x = index * 420;
    const text = wrap(line).map((part, row) => `<text x="${x + 200}" y="${336 + row * 24}" text-anchor="middle">${part}</text>`).join("");
    return `<svg x="${x}" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="${["#f7ead2", "#dfe9ea", "#f3dfcf"][(scene - 1) % 3]}"/><path d="M0 246h400v54H0z" fill="#c9a46c"/>${picture[fact](colour, size !== "Small")}</svg>${text}`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${list.length * 420 - 20} 376"><rect width="100%" height="100%" fill="#1b1712"/><g font-family="Georgia, serif" font-size="19" fill="#f4efe2">${panels.join("")}</g></svg>`;
}

const RATE = 8000;
const NOTES = [262, 330, 392, 523, 392, 330, 294, 349, 440, 587, 440, 349];

/** A small plucked melody as a WAV file. */
export function melody(seconds) {
  const length = Math.round(seconds * RATE);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36);
  header.writeUInt32LE(length, 40);
  const beat = RATE / 2;
  const samples = Buffer.alloc(length);
  for (let index = 0; index < length; index += 1) {
    const time = (index % beat) / RATE;
    const note = NOTES[Math.floor(index / beat) % NOTES.length];
    samples[index] = 128 + Math.round(60 * Math.exp(-5 * time) * Math.sin(2 * Math.PI * note * time));
  }
  return Buffer.concat([header, samples]);
}
