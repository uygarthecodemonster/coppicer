// Coppicer as a place: a camp on the Moon for every workflow, with everybody who works there. The page stays the same one as
// with the flat map. Here it is only shown differently: its panels float in space, and things on the Moon press its buttons.
import { html, put } from "./html.js";
import { shelf, shelfBroken, shelfWaits } from "./shelf.js";
import { hub } from "./moon/hub.js";
import { names } from "./moon/names.js";
import { goodNews, teamsOf, thingsOf } from "./moon/teams.js";
import { world } from "./moon/world.js";
import { isOpen } from "./parts.js";
import { still } from "./stage.js";

/** What stands beside somebody for each button that their panel has, and what is written on it. */
const OFFERS = { message: ["mailbox", "Send a message"], change: ["wrench", "Change something"], redo: ["again", "Do it again"], "ask-redo": ["again", "Do it again"], skip: ["no", "Skip it"] };
const TOOLS = { start: "Start", pause: "Pause", stop: "Stop", telescope: "History", workshop: "Settings", shelf: "Shelf" };
/** The parts of the first page that can be opened over the Moon. */
/** The panels of a colony that are so wide that it moves aside for them. */
const WIDE = ["hub", "shelf"];
const PARTS = { needs: ".rail", teams: ".teams", next: ".day" };
const PANELS = ".side:not(.everyone), .sheet, .rail, .teams, .day, .time, .everyone";
const TONES = { ask: "#ffb13d", wrong: "#ff7a5c" };
/** Nearer than this, somebody is visited. Farther than that, the whole Moon is in view. */
const [CLOSE, FAR] = [24, 64];

/** What says which thing is meant. */
const KEYS = ["team", "step", "tool", "hub", "thing", "offer"];

const campOf = (path, teams) => {
  const [area, id] = path.split("/").filter(Boolean);
  return teams.find((team) => (area === "w" ? team.workflow === id : area === "r" ? team.path === `/r/${id}` : area === "c" ? team.session === id : false)) ?? null;
};

/**
 * Puts the Moon behind the page. `act` does one of the page's actions, `go` opens an address, `tell` says something, and
 * `flat` goes back to the flat map.
 */
export function moon(page, { act, go, tell, flat }) {
  const host = document.createElement("div");
  host.id = "moon";
  const card = document.createElement("section");
  card.className = "card glass";
  const shut = document.createElement("button");
  Object.assign(shut, { type: "button", className: "shut", textContent: "×", title: "Close" });
  page.before(host);
  page.after(card, shut);
  document.body.classList.add("moon");

  let home = null;
  let teams = [];
  let things = [];
  let made = null;
  let view = null;
  /** Where the operator is: in a camp, with somebody, and which part of the page is open. */
  let at = { camp: null, step: null, key: null };
  let part = "";
  let offers = [];
  let panel = null;
  let [over, named] = [null, null];
  let t = 0;

  const teamBy = (id) => teams.find((team) => team.id === id);
  const same = (a, b) => Boolean(a && b) && KEYS.every((key) => a[key] === b[key]);

  const lineOf = (team) => home.workflows.find(({ id }) => id === team.workflow);

  /** Writes the panel of the colony again, with what is true now. */
  function tellHub() {
    const team = teamBy(at.camp);
    if (!team?.workflow) return open("");
    return put(card, hub(team, lineOf(team), (id) => home.workflows.find((one) => one.id === id)?.name ?? id));
  }

  /**
   * What stands on the shelves, by workflow, for the Moon: every film is a can there. It is read when the Moon is made, when
   * a run ends that fills a shelf, when its own workflow passes something on, and now and then.
   */
  const shelves = new Map();
  const stamps = new Map();
  const ORDER = ["next", "ready", "held", "away", "out"];
  const putShelf = (workflow) => {
    const [team, films] = [teams.find((one) => one.workflow === workflow), shelves.get(workflow)?.films];
    if (team && films && made) made.shelve(team.id, films);
  };
  function keepShelf(workflow, items) {
    const known = shelves.get(workflow) ?? { busy: false, again: false };
    known.films = items.map(({ id, state }) => ({ id, state })).toSorted((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
    shelves.set(workflow, known);
    putShelf(workflow);
  }
  async function readShelf(workflow) {
    const known = shelves.get(workflow) ?? { films: null, busy: false, again: false };
    shelves.set(workflow, known);
    // Its program takes a moment. Whoever asks meanwhile gets the next answer.
    known.again = known.busy;
    if (known.busy) return;
    known.busy = true;
    const answer = await fetch(`/api/workflows/${encodeURIComponent(workflow)}/shelf`).catch(() => null);
    const list = answer?.ok ? await answer.json().catch(() => null) : null;
    known.busy = false;
    if (list) keepShelf(workflow, list.items);
    if (known.again) readShelf(workflow);
  }
  /** Looks which shelves have something new: after a run that fills one, and after every piece of work of its own workflow. */
  function watchShelves() {
    for (const { id, shelf: has, fills, run } of home.workflows) {
      const stamp = run ? [run.id, isOpen(run), has ? run.handoffs : 0].join(" ") : "";
      const changed = stamps.has(id) && stamps.get(id) !== stamp;
      stamps.set(id, stamp);
      if (has && !shelves.has(id)) readShelf(id);
      else if (changed && fills && (has || !isOpen(run))) readShelf(fills);
    }
  }
  const again = window.setInterval(() => {
    if (!document.hidden) for (const workflow of shelves.keys()) readShelf(workflow);
  }, 300_000);
  /** How many films wait on the shelf of a workflow, if that is known. */
  const waiting = (workflow) => shelves.get(workflow)?.films?.filter(({ state }) => state === "ready" || state === "next").length;

  /** Reads the shelf once when it is opened: a film that plays must not be written again under the viewer. */
  async function tellShelf() {
    const team = teamBy(at.camp);
    if (!team?.workflow) return open("");
    put(card, shelfWaits(team.name));
    settlePanel();
    const answer = await fetch(`/api/workflows/${encodeURIComponent(team.workflow)}/shelf`).catch(() => null);
    const list = answer?.ok ? await answer.json().catch(() => null) : null;
    if (list) keepShelf(team.workflow, list.items);
    if (part !== "shelf" || teamBy(at.camp)?.id !== team.id) return undefined;
    put(card, list ? shelf(team.name, team.workflow, list.items) : shelfBroken(team.name));
    return settlePanel();
  }

  function open(next) {
    const last = part;
    part = next === part ? "" : next;
    document.body.dataset.open = part;
    if (part !== last) card.replaceChildren();
    if (part === "hub") tellHub();
    if (part === "shelf") tellShelf();
    if (part === "level") {
      const { level, part: done, lines } = goodNews(home);
      put(card, html`<h2>Level ${level}</h2><progress value="${done}" max="1"></progress>${lines.map((line) => html`<p>${line}</p>`)}`);
    }
    settlePanel();
    // The colony moves aside for its panel, and back again.
    if ([part, last].some((one) => WIDE.includes(one)) && at.camp && !at.step) made.aim(made.camp(at.camp, WIDE.includes(part) ? taken() : 0));
  }

  /** One step back: out of a panel, then away from somebody, then out of the camp. */
  function back() {
    if (part) return open("");
    const [path, team] = [location.pathname, campOf(location.pathname, teams)];
    if (path === "/") return undefined;
    if (path.endsWith("/settings")) return go(team?.home ?? "/");
    return go(team?.path && path.startsWith(`${team.path}/`) ? team.path : "/");
  }

  const sure = (text, label, action, data) => act("sure", { text, label, action, data });

  const tools = {
    start({ workflow, name, run }, line) {
      if (run && isOpen(run)) return ["paused", "pausing"].includes(run.state) ? act("resume", { run: run.id }) : tell(`${name} is at work already.`);
      return line.choices.length > 0 ? act("choose", { workflow }) : sure(`Start ${name} now?`, "Start", "start", { workflow });
    },
    pause: ({ name, run }) => (run && isOpen(run) ? act(["paused", "pausing"].includes(run.state) ? "resume" : "pause", { run: run.id }) : tell(`${name} isn't at work now.`)),
    stop: ({ name, run }) => (run && isOpen(run) ? sure(`Stop ${name}? What it made so far stays.`, "Stop it", "stop", { run: run.id }) : tell(`${name} isn't at work now.`)),
    telescope: ({ path, name }) => (path ? open("history") : tell(`${name} hasn't run yet.`)),
    workshop: ({ workflow }) => go(`/w/${workflow}/settings`),
    async shelf(team) {
      if (team.id !== at.camp || at.step) await go(team.home);
      return part === "shelf" ? undefined : open("shelf");
    },
  };

  const pressThing = {
    find: () => act("find", {}),
    rules: () => go("/rules"),
    hold: () => act("hold", { on: home.hold ? "no" : "yes" }),
    map: () => flat(),
    ship: () => go("/"),
    level: () => open("level"),
    energy: () => open("level"),
  };

  async function press(thing) {
    if (!thing) return back();
    if (thing.offer !== undefined) return offers[thing.offer]?.button.click();
    if (thing.back) return go("/");
    if (thing.thing) {
      const { path } = things.find(({ id }) => id === thing.thing) ?? {};
      if (path) return go(path);
      if (pressThing[thing.thing]) return pressThing[thing.thing]();
      if (!(thing.thing in PARTS)) return undefined;
      if (location.pathname !== "/") await go("/");
      return open(thing.thing);
    }
    const team = teamBy(thing.team);
    if (thing.tool) return tools[thing.tool](team, lineOf(team));
    if (!thing.step) {
      const there = team.id === at.camp && !at.step;
      if (!there) await go(team.id === at.camp && team.path ? team.path : team.home);
      if (team.workflow) return there || part !== "hub" ? open("hub") : undefined;
      return there ? open("everyone") : undefined;
    }
    if (team.id !== at.camp) return go(team.home);
    const step = team.steps.find(({ id }) => id === thing.step);
    if (step.map) return go(step.map);
    return team.path ? go(`${team.path}/${step.id}`) : tell(`${team.name} hasn't run yet, so ${step.title} has nothing to show.`);
  }
  shut.addEventListener("click", back);
  card.addEventListener("click", ({ target }) => {
    const [team, what] = [teamBy(at.camp), target.closest("[data-tool]")?.dataset.tool];
    if (team && what) tools[what](team, lineOf(team));
  });

  const floating = names(host, { pressed: press, pointed: (thing) => (named = thing), calm: still.matches });

  // ---- what is written where, for every picture

  function nameOfTeam(team, x, y, { far, lit, shown, ring }) {
    const item = { key: team.id, kind: "team", text: team.name, sub: team.sub, colour: team.colour, tone: team.tone || (team.awake ? "" : "idle"), live: team.tone === "live", awake: team.awake, thing: { team: team.id }, x, y, lit, ring };
    if (!far) return team.id === at.camp ? { ...item, pinned: [28, 24] } : lit && shown ? { ...item, pinned: [x + 14, y - 60] } : null;
    return item;
  }

  function nameOfPerson(team, { step: id, state, x, y }, lit) {
    const step = team.steps.find((one) => one.id === id);
    const acts = state === "ask" || state === "wrong" || state === "live";
    return { key: `${team.id}/${id}`, kind: "person", text: step.title, sub: acts ? step.says : "", colour: TONES[state] ?? team.colour, tone: acts ? state : "rest", thing: { team: team.id, step: id }, x, y, lit, rank: acts ? 1 : 4 };
  }

  /** Which tools of a camp can be used now, with the word for it. */
  function wordFor(tool, { run, path, workflow }) {
    if (tool === "shelf" && waiting(workflow) !== undefined) return `Shelf · ${waiting(workflow)}`;
    const busy = run && isOpen(run);
    const rests = busy && ["paused", "pausing"].includes(run.state);
    if (tool === "start") return busy && !rests ? null : rests ? "Go on" : "Start";
    if (tool === "pause") return busy && !rests ? "Pause" : null;
    if (tool === "stop") return busy ? "Stop" : null;
    return tool === "telescope" && !path ? null : TOOLS[tool];
  }

  function write(step) {
    if (!made) return;
    t += step;
    const [w, h] = [host.clientWidth, host.clientHeight];
    const { far: away } = made.eye;
    const [far, close] = [away > FAR, away < CLOSE];
    const pointed = named ?? over;
    // How high the small letters are.
    const letter = made.pixel() * 6;
    const items = [];
    const hidden = { left: [], right: [] };
    let link = null;
    for (const place of made.places()) {
      const { x, y, shown } = place;
      const inside = x > 0 && x < w && y > 0 && y < h;
      const thing = Object.fromEntries(KEYS.filter((key) => place[key] !== undefined).map((key) => [key, place[key]]));
      const lit = same(pointed, thing);
      const team = place.team && teamBy(place.team);
      if (place.offer !== undefined) {
        if (close && offers[place.offer]) items.push({ key: `!${place.offer}`, kind: "offer", text: offers[place.offer].text, colour: "#dfe9ff", thing, x, y: y + 10, must: true, rank: 0, lit });
      } else if (place.thing) {
        const one = things.find(({ id }) => id === place.thing);
        if (!close && shown && inside && one?.label) items.push({ key: `:${one.id}`, kind: "thing", text: one.label, colour: one.tone ? "#ffb13d" : "#9fc4ff", tone: one.tone ?? "", thing, x, y, lit, must: far, rank: one.tone ? 1 : 3 });
      } else if (place.hub) {
        if (!far && !close && shown && inside && place.team === at.camp) items.push({ key: `${place.team}:hub`, kind: "tool", text: team.workflow ? "Hub" : "Everyone", colour: team.colour, thing, x, y, lit, rank: 1 });
      } else if (place.tool) {
        const word = wordFor(place.tool, team);
        if (!close && shown && inside && place.team === at.camp && word) items.push({ key: `${place.team}:${place.tool}`, kind: "tool", text: word, colour: "#9fc4ff", thing, x, y, lit, rank: 2 });
      } else if (place.step) {
        if (place.held && panel) link = linkTo(team.colour, x, y);
        else if (shown && inside && !close && (lit || (!far && place.team === at.camp))) items.push(nameOfPerson(team, place, lit));
      } else if (!close) {
        if (far && (!shown || !inside)) hidden[made.side(place.team) < 0 || x < w / 2 ? "left" : "right"].push(team);
        else items.push(nameOfTeam(team, x, y, { far, shown, ring: place.ring, lit: pointed?.team === place.team }));
      }
    }
    // Whoever lives behind the ship has a name at the side, and a press on it goes there.
    for (const [side, list] of Object.entries(hidden)) {
      const apart = letter * 2.2 + 30;
      list.forEach((team, i) => items.push({ key: team.id, kind: "team", text: side === "left" ? `‹ ${team.name}` : `${team.name} ›`, sub: team.sub, colour: team.colour, tone: `${team.tone} aside ${side}`, thing: { team: team.id }, x: 0, y: 0, pinned: [side === "left" ? 24 : w - 24, h - 20 - (i + 1) * apart] }));
    }
    if (!far && !close) items.push({ key: "back", kind: "tool", text: "‹ The whole Moon", colour: "#9fc4ff", thing: { back: true }, x: 0, y: 0, pinned: [28, 24 + made.pixel() * 10 + letter * 1.1 + 34], lit: named?.back });
    const flows = made.flows().map(({ team, points }) => ({ points, colour: teamBy(team).colour }));
    floating.draw(items.filter(Boolean), { w, h, t, step, link, flows, dot: made.pixel() * (far ? 1 : 1.6) });
  }

  /** The line from somebody up to the panel that is about them. */
  function linkTo(colour, x, y) {
    const top = panel.top - 1;
    const side = panel.left > x ? 1 : -1;
    const bend = Math.min(Math.abs(panel.left - x), Math.max(0, y - top) * 0.75);
    return { colour, points: [[x, y], [x + bend * side, top], [side > 0 ? panel.right - 18 : panel.left + 18, top]] };
  }

  // ---- the page that floats over it

  /** How many pixels the panel takes, with whatever is right of it. */
  const taken = () => (panel ? host.clientWidth - panel.left : 0);

  function settlePanel() {
    const shownOne = [card, ...page.querySelectorAll(PANELS)].find((one) => one.getClientRects().length > 0);
    const box = shownOne?.getBoundingClientRect();
    panel = box && box.width > 0 ? box : null;
    shut.hidden = !panel;
    if (panel) Object.assign(shut.style, { left: `${panel.right - 44}px`, top: `${panel.top + 12}px` });
  }
  const watcher = new window.ResizeObserver(settlePanel);
  watcher.observe(document.body);

  /** The buttons of the one on the screen, which stand beside them as things. */
  function offered() {
    const answers = [...page.querySelectorAll('.attention button[data-do="answer"]')].map((button, i) => ({ button, what: i === 0 ? "yes" : "no", text: button.querySelector("span")?.textContent || button.dataset.choice }));
    const others = [...page.querySelectorAll(".commands button:not(:disabled)")].filter(({ dataset }) => dataset.do in OFFERS).map((button) => ({ button, what: OFFERS[button.dataset.do][0], text: OFFERS[button.dataset.do][1] }));
    return [...answers.slice(0, 3), ...others].slice(0, 4);
  }

  function build() {
    const eye = made?.eye;
    made?.end();
    made = world(host, { teams, things, eye, calm: still.matches, pressed: press, pointed: (thing) => (over = thing), drawing: write });
    for (const workflow of shelves.keys()) putShelf(workflow);
  }

  /** The newest state of everything. */
  function show(next, { show: which }) {
    home = next.home;
    view = next.run ?? null;
    things = thingsOf(home);
    teams = teamsOf(home, view, { show: which, kept: teams.map(({ session }) => session).filter(Boolean) });
    if (!made || !made.fits(teams)) {
      build();
      at.key = null;
    } else made.settle(teams);
    watchShelves();
    const camp = campOf(location.pathname, teams);
    const step = camp && view?.step && camp.steps.some(({ id }) => id === view.step.id) ? view.step.id : null;
    const key = [location.pathname, camp?.id, step].join(" ");
    const first = at.key === null;
    if (key !== at.key) {
      // Its panel stays open when a colony starts something new.
      const stays = part === "hub" && camp?.id === at.camp && !step;
      if (!first && part && !stays) open("");
      at = { camp: camp?.id ?? null, step, key };
      if (!step) {
        made.leave();
        if (!stays) made.aim(camp ? made.camp(camp.id) : made.whole());
      }
    }
    if (part === "hub") tellHub();
    offers = step ? offered() : [];
    settlePanel();
    if (step) made.visit(camp.id, step, offers.map(({ what }) => what), taken());
    floating.forget((name) => name.startsWith("!") || name.startsWith(":") || name === "back" || teams.some(({ id }) => name === id || name.startsWith(`${id}/`) || name.startsWith(`${id}:`)));
  }

  return {
    show, back,
    /** The one before or after the one that is looked at. */
    walk(by) {
      const team = teamBy(at.camp);
      if (!team?.path) return;
      const now = team.steps.findIndex(({ id }) => id === at.step);
      go(`${team.path}/${team.steps[(now + by + team.steps.length) % team.steps.length].id}`);
    },
    end() {
      watcher.disconnect();
      window.clearInterval(again);
      made?.end();
      floating.end();
      for (const one of [host, card, shut]) one.remove();
      document.body.classList.remove("moon");
      delete document.body.dataset.open;
    },
  };
}
