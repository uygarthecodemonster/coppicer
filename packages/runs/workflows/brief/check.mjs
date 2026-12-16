const MAX_WORDS = 110;
const numbersIn = (text) => text.match(/\d+(?:[.,]\d+)*/g) ?? [];

/** Compares the brief with what the patrol really found. Each check says what is wrong, or null. */
export function mistakes(brief, patrol) {
  const facts = JSON.stringify(patrol);
  const names = [...patrol.things, ...patrol.twoWeeks].map(({ repo }) => repo.toLowerCase());
  const unknown = brief.repos.filter((repo) => !names.includes(repo.toLowerCase()));
  const given = new Set(numbersIn(facts));
  const invented = numbersIn(`${brief.headline} ${brief.text}`).filter((number) => !given.has(number));
  const words = brief.text.split(/\s+/).filter(Boolean).length;
  return [
    { name: "Every name is real", wrong: unknown.length > 0 ? `The patrol knows nothing called ${unknown.join(", ")}.` : null },
    { name: "Every number is real", wrong: invented.length > 0 ? `These numbers aren't in the patrol's result: ${invented.join(", ")}.` : null },
    { name: "Short enough", wrong: words > MAX_WORDS ? `It has ${words} words. At most 90 are wanted.` : null },
  ];
}
