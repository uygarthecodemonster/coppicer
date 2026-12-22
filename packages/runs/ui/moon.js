// Coppicer as a place: a camp on the Moon for every workflow, with everybody who works there. The page stays the same one as
// with the flat map. Here it is only shown differently: its panels float in space, and things on the Moon press its buttons.
import { callsOf, keptOf, listen, waitingOf, watchKept } from "./kept.js";
import { inside, planOf } from "./moon/inside.js";
import { names } from "./moon/names.js";
import { teamsOf, thingsOf, villagesOf } from "./moon/teams.js";
import { world } from "./moon/world.js";
import { isOpen } from "./parts.js";
import { still } from "./stage.js";

/** What stands beside somebody for each button that their panel has, and what is written on it. */
const OFFERS = { message: ["mailbox", "Send a message"], change: ["wrench", "Change something"], redo: ["again", "Do it again"], "ask-redo": ["again", "Do it again"], skip: ["no", "Skip it"] };
const TOOLS = { start: "Start", pause: "Pause", stop: "Stop", telescope: "History", workshop: "Dials", shelf: "Shelf" };
/** The ship is the base, and its name says so. */
const SHIP = { id: "ship", label: "The base" };
/** The parts of the first page that can be opened over the Moon. */
const PARTS = { needs: ".rail", teams: ".teams", next: ".day" };
const PANELS = ".side:not(.everyone), .sheet, .rail, .teams, .day, .time, .everyone";
const TONES = { ask: "#ffb13d", wrong: "#ff7a5c" };
/** Nearer than this, somebody is visited. Farther than that, the whole Moon is in view. */
const [CLOSE, FAR] = [24, 64];

/** What says which thing is meant. */
const KEYS = ["team", "step", "tool", "hub", "thing", "offer", "village"];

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
  /** A room of the ship or of a dome is drawn here, in front of the Moon. */
  const hall = Object.assign(document.createElement("div"), { id: "rooms", hidden: true });
  const shut = document.createElement("button");
  Object.assign(shut, { type: "button", className: "shut", textContent: "×", title: "Close" });
  page.before(host, hall);
  page.after(shut);
  document.body.classList.add("moon");

  let home = null;
  let teams = [];
  let villages = [];
  let things = [];
  let made = null;
  let rooms = null;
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

  /** Every film on a shelf is a can on the Moon: what waits is in front. */
  const ORDER = ["next", "ready", "held", "away", "out", "done"];
  const putShelf = (workflow) => {
    const [team, items] = [teams.find((one) => one.workflow === workflow), keptOf(workflow)];
    if (team && items && made) made.shelve(team.id, items.map(({ id, state }) => ({ id, state })).toSorted((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)));
  };
  const unheard = listen(putShelf);

  /** The room that the page shows is drawn in front of the Moon, which rests meanwhile. */
  function enter() {
    const root = page.querySelector(".inside");
    hall.hidden = !root;
    made?.rest(Boolean(root));
    if (!root) return rooms?.hide();
    rooms ??= inside(hall, { calm: still.matches });
    return rooms.show(planOf(root));
  }
  document.fonts?.ready.then(() => rooms && enter());

  function open(next) {
    part = next === part ? "" : next;
    document.body.dataset.open = part;
    settlePanel();
  }

  /** One step back: out of a panel, then away from somebody, then out of the camp. */
  function back() {
    if (part) return open("");
    const [path, team] = [location.pathname, campOf(location.pathname, teams)];
    if (path === "/") return undefined;
    // Out of a room: from the ship to the Moon, and from a dome to its colony.
    if (page.querySelector(".inside")) return go(path.startsWith("/base") ? "/" : (team?.home ?? "/"));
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
    workshop: ({ workflow }) => go(`/w/${workflow}/dials`),
    shelf: ({ workflow }) => go(`/w/${workflow}/shelf`),
  };

  const pressThing = {
    find: () => act("find", {}),
    rules: () => go("/base/workshop"),
    hold: () => act("hold", { on: home.hold ? "no" : "yes" }),
    map: () => flat(),
    ship: () => go("/base"),
    needs: () => go("/base"),
    teams: () => go("/base"),
    level: () => go("/base/numbers"),
    energy: () => go("/base/numbers"),
  };

  async function press(thing) {
    if (!thing) return back();
    if (thing.village) return go(`/p/${encodeURIComponent(villages.find(({ id }) => id === thing.village).project)}`);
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
      // Its dome is the door to its rooms. A press on its name only goes there first.
      if (team.workflow && (thing.hub || there)) return go(`/w/${team.workflow}/now`);
      if (!there) await go(team.id === at.camp && team.path ? team.path : team.home);
      return there ? open("everyone") : undefined;
    }
    if (team.id !== at.camp) return go(team.home);
    const step = team.steps.find(({ id }) => id === thing.step);
    if (step.map) return go(step.map);
    return team.path ? go(`${team.path}/${step.id}`) : tell(`${team.name} hasn't run yet, so ${step.title} has nothing to show.`);
  }
  shut.addEventListener("click", back);

  const floating = names(host, { pressed: press, pointed: (thing) => (named = thing), calm: still.matches });

  // ---- what is written where, for every picture

  /** While papers wait on the desk of a colony that rests, its name says so, in the colour of what needs the operator. */
  function deskOf(team) {
    const calls = team.keeps === "papers" && !team.tone ? callsOf(team.workflow) : 0;
    return calls ? { sub: `${calls} ${calls === 1 ? "waits" : "wait"} on your desk`, tone: "ask" } : { sub: team.sub, tone: team.tone };
  }

  function nameOfTeam(team, x, y, { far, lit, shown, ring }) {
    const { sub, tone } = deskOf(team);
    const item = { key: team.id, kind: "team", text: far && team.project ? team.project : team.name, sub, colour: team.colour, tone: tone || (team.awake ? "" : "idle"), live: tone === "live", awake: team.awake, thing: { team: team.id }, x, y, lit, ring };
    if (!far) return team.id === at.camp ? { ...item, pinned: [28, 24] } : lit && shown ? { ...item, pinned: [x + 14, y - 60] } : null;
    return item;
  }

  function nameOfPerson(team, { step: id, state, x, y }, lit) {
    const step = team.steps.find((one) => one.id === id);
    const acts = state === "ask" || state === "wrong" || state === "live";
    return { key: `${team.id}/${id}`, kind: "person", text: step.title, sub: acts ? step.says : "", colour: TONES[state] ?? team.colour, tone: acts ? state : "rest", thing: { team: team.id, step: id }, x, y, lit, rank: acts ? 1 : 4 };
  }

  /** Which tools of a camp can be used now, with the word for it. */
  function wordFor(tool, { run, path, workflow, keeps }) {
    if (tool === "shelf" && keeps === "papers") return callsOf(workflow) ? `Your desk · ${callsOf(workflow)}` : "Your desk";
    if (tool === "shelf" && waitingOf(workflow) !== undefined) return `Shelf · ${waitingOf(workflow)}`;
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
      if (place.village) {
        const village = villages.find(({ id }) => id === place.village);
        if (!far || !village) continue;
        const one = { id: `v:${village.id}`, name: village.name, sub: village.sub, colour: village.colour, tone: village.tone, thing };
        if (!shown || !inside) hidden[place.side < 0 || (place.side === 0 && x < w / 2) ? "left" : "right"].push(one);
        else items.push({ key: one.id, kind: "team", text: village.name, sub: village.sub, colour: village.colour, tone: village.tone || (village.awake ? "" : "idle"), live: village.tone === "live", awake: village.awake, thing, x, y, lit: pointed?.village === village.id, ring: place.ring });
      } else if (place.offer !== undefined) {
        if (close && offers[place.offer]) items.push({ key: `!${place.offer}`, kind: "offer", text: offers[place.offer].text, colour: "#dfe9ff", thing, x, y: y + 10, must: true, rank: 0, lit });
      } else if (place.thing) {
        const one = place.thing === SHIP.id ? SHIP : things.find(({ id }) => id === place.thing);
        if (!close && shown && inside && one?.label) items.push({ key: `:${one.id}`, kind: "thing", text: one.label, colour: one.tone ? "#ffb13d" : "#9fc4ff", tone: one.tone ?? "", thing, x, y, lit, must: far, rank: one.tone ? 1 : 3 });
      } else if (place.hub) {
        if (!far && !close && shown && inside && place.team === at.camp) items.push({ key: `${place.team}:hub`, kind: "tool", text: team.workflow ? "Hub" : "Everyone", colour: team.colour, thing, x, y, lit, rank: 1 });
      } else if (place.tool) {
        const word = wordFor(place.tool, team);
        const calls = place.tool === "shelf" && team.keeps === "papers" && callsOf(team.workflow) > 0;
        if (!close && shown && inside && place.team === at.camp && word) items.push({ key: `${place.team}:${place.tool}`, kind: "tool", text: word, colour: calls ? "#ffb13d" : "#9fc4ff", thing, x, y, lit, rank: calls ? 1 : 2 });
      } else if (place.step) {
        if (place.held && panel) link = linkTo(team.colour, x, y);
        else if (shown && inside && !close && (lit || (!far && place.team === at.camp))) items.push(nameOfPerson(team, place, lit));
      } else if (!close) {
        // From far away a village has one name for all of its camps.
        if (far && villages.some(({ project, workflows }) => project && project === team.project && workflows.length > 1)) continue;
        if (far && (!shown || !inside)) hidden[made.side(place.team) < 0 || x < w / 2 ? "left" : "right"].push(team);
        else items.push(nameOfTeam(team, x, y, { far, shown, ring: place.ring, lit: pointed?.team === place.team }));
      }
    }
    // Whoever lives behind the ship has a name at the side, and a press on it goes there.
    for (const [side, list] of Object.entries(hidden)) {
      const apart = letter * 2.2 + 30;
      list.forEach((team, i) => items.push({ key: team.id, kind: "team", text: side === "left" ? `‹ ${team.name}` : `${team.name} ›`, sub: team.sub, colour: team.colour, tone: `${team.tone} aside ${side}`, thing: team.thing ?? { team: team.id }, x: 0, y: 0, pinned: [side === "left" ? 24 : w - 24, h - 20 - (i + 1) * apart] }));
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
    const shownOne = [...page.querySelectorAll(PANELS)].find((one) => one.getClientRects().length > 0);
    const box = shownOne?.getBoundingClientRect();
    panel = box && box.width > 0 ? box : null;
    shut.hidden = !panel;
    if (panel) Object.assign(shut.style, { left: `${panel.right - 44}px`, top: `${panel.top + 12}px` });
  }
  const watcher = new window.ResizeObserver(() => {
    settlePanel();
    if (rooms) enter();
  });
  watcher.observe(document.body);

  /** The buttons of the one on the screen, which stand beside them as things. */
  function offered() {
    const answers = [...page.querySelectorAll('.attention button:is([data-do="answer"], [data-do="go"])')].map((button, i) => ({ button, what: i === 0 ? "yes" : "no", text: button.querySelector("span")?.textContent || button.dataset.choice }));
    const others = [...page.querySelectorAll(".commands button:not(:disabled)")].filter(({ dataset }) => dataset.do in OFFERS).map((button) => ({ button, what: OFFERS[button.dataset.do][0], text: OFFERS[button.dataset.do][1] }));
    return [...answers.slice(0, 3), ...others].slice(0, 4);
  }

  function build() {
    const eye = made?.eye;
    made?.end();
    made = world(host, { teams, things, eye, calm: still.matches, pressed: press, pointed: (thing) => (over = thing), drawing: write });
    for (const { workflow } of teams) if (workflow) putShelf(workflow);
  }

  /** The newest state of everything. */
  function show(next, { show: which }) {
    home = next.home;
    view = next.run ?? null;
    things = thingsOf(home);
    villages = villagesOf(home);
    teams = teamsOf(home, view, { show: which, kept: teams.map(({ session }) => session).filter(Boolean) });
    if (!made || !made.fits(teams)) {
      build();
      at.key = null;
    } else made.settle(teams);
    watchKept(home);
    const camp = campOf(location.pathname, teams);
    const step = camp && view?.step && camp.steps.some(({ id }) => id === view.step.id) ? view.step.id : null;
    const key = [location.pathname, camp?.id, step].join(" ");
    const first = at.key === null;
    if (key !== at.key) {
      if (!first && part) open("");
      at = { camp: camp?.id ?? null, step, key };
      if (!step) {
        made.leave();
        made.aim(camp ? made.camp(camp.id) : made.whole());
      }
    }
    enter();
    offers = step ? offered() : [];
    settlePanel();
    if (step) made.visit(camp.id, step, offers.map(({ what }) => what), taken());
    floating.forget((name) => name.startsWith("!") || name.startsWith(":") || name === "back" || villages.some(({ id }) => name === `v:${id}`) || teams.some(({ id }) => name === id || name.startsWith(`${id}/`) || name.startsWith(`${id}:`)));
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
      unheard();
      made?.end();
      rooms?.end();
      floating.end();
      for (const one of [host, hall, shut]) one.remove();
      document.body.classList.remove("moon");
      delete document.body.dataset.open;
    },
  };
}
