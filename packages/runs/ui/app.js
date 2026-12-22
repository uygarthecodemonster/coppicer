import { baseRoom, domeRoom, dress, filmDialog, isBaseRoom, isDomeRoom, isProject, projectRoom, TITLES } from "./base.js";
import { everywhere, found, sayings } from "./commands.js";
import { put } from "./html.js";
import { keptOf, listen, readKept, watchKept } from "./kept.js";
import { operations } from "./operations.js";
import { top } from "./parts.js";
import { listOf, pickedOf, toggled } from "./pick.js";
import { fileUrl, neverRan, room } from "./room.js";
import * as sheets from "./sheets.js";
import { small } from "./small.js";
import { arrange, fit, stageSize, traffic, zoomBy } from "./stage.js";
import { scaleOf } from "./timeline.js";
import { addressOf, between, clock, needPath, repairNote } from "./words.js";

const page = document.getElementById("page");
/** Whether this window is big enough for the Moon, and this computer can draw it. */
let draws = document.createElement("canvas").getContext("webgl2") !== null;
const canShow = () => draws && window.innerWidth >= 900;
const bar = document.getElementById("top");
const notice = document.getElementById("notice");
const dialog = document.getElementById("dialog");
const finder = document.getElementById("bar");

/** How the operator looks at things. It isn't part of the address, because it isn't about what is shown. */
const look = { world: window.localStorage.getItem("world"), show: window.localStorage.getItem("show") ?? "all", lens: null, all: false, everyone: false, tab: null, at: null, playing: null, rack: {}, picks: {} };
/** The window that stays on top, while it is open. */
let mini = null;
/** Coppicer as a place on the Moon, while it is shown that way. */
let moonView = null;
/** The run on the screen, for the parts that move by themselves. */
let shown = null;

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(path, body) {
  const response = await fetch(`/api/${path}`, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = await response.json();
  if (!response.ok) throw new Refused(response.status, answer.message);
  return answer;
}

let hiding;
function tell(text) {
  notice.textContent = text;
  clearTimeout(hiding);
  hiding = setTimeout(() => (notice.textContent = ""), 7000);
}

// Reading: the address decides the page, and the page is made again on every change.

const texts = new Map();
async function readTexts(run, step) {
  for (const file of step.files.filter(({ kind }) => kind === "text")) {
    const url = fileUrl(run.id, step.id, file);
    if (!texts.has(url)) texts.set(url, (await (await fetch(url)).text()).slice(0, 20_000));
  }
}

/** Without a chosen agent: whoever needs the operator, or who made what came out in the end. Null means everybody. */
function follow({ steps, endedAt, watched }) {
  // On the Moon nobody is visited until the operator goes there.
  if (look.everyone || moonView) return null;
  const last = (list) => list.toSorted((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)))[0] ?? null;
  const need = steps.find(({ ask }) => ask) ?? steps.find(({ state }) => state === "stuck" || state === "consulting");
  if (need || !endedAt) return need ?? null;
  if (watched) return watched === "swarm" ? steps[0] : null;
  return last(steps.filter(({ files }) => files.length > 0)) ?? last(steps.filter(({ output }) => output));
}

/** A session is a team. Of a big swarm, the way of the work has too many lines to read. */
const usual = (run) => (run.watched === "session" || run.steps.length > 14 ? "team" : "flow");

async function runPage(home, runId, workflowId, stepId) {
  const name = (id) => home.workflows.find((workflow) => workflow.id === id)?.name ?? id;
  const past = look.at ? `?at=${encodeURIComponent(look.at)}` : "";
  const asked = runId ? await call(`runs/${runId}${past}`) : null;
  const about = await call(`workflows/${workflowId ?? asked.run.workflow}`).catch((error) => {
    // The workflow's file is gone, but its old runs can still be read.
    if (asked && error.status === 404) return null;
    throw error;
  });
  const newest = about?.runs[0]?.id ?? runId;
  const answer = asked ?? (newest ? await call(`runs/${newest}${past}`) : null);
  if (!answer) return { title: about.workflow.name, crumbs: [{ label: about.workflow.name }], content: neverRan(about.workflow, about.next, name) };
  const { run } = answer;
  const step = run.steps.find(({ id }) => id === stepId) ?? follow(run);
  const log = step && (await call(`runs/${run.id}/steps/${step.id}${past}`));
  if (step) await readTexts(run, step);
  const view = {
    ...answer, ...look, lens: look.lens ?? usual(run), tab: look.tab ?? (run.endedAt && step?.files.length > 0 ? "result" : "live"), step, log, texts, past: look.at !== null, playing: look.playing !== null,
    workflow: about?.workflow ?? null, runs: about?.runs ?? [], latest: run.id === newest, size: stageSize(), bare: moonView !== null,
  };
  return { title: run.name, crumbs: [{ href: run.id === newest ? null : `/w/${run.workflow}`, label: run.name }], content: room(view), run: view };
}

/** A session of Claude Code, or one of its swarms. */
async function watchedPage([id, ...more]) {
  const swarm = more[0]?.startsWith("wf_") ? more[0] : null;
  const stepId = more[swarm ? 1 : 0];
  const base = `claude/${id}${swarm ? `/swarms/${swarm}` : ""}`;
  const past = look.at ? `at=${encodeURIComponent(look.at)}` : "";
  const answer = await call(`${base}?${look.all ? "all=1&" : ""}${past}`);
  const { run } = answer;
  const step = run.steps.find((item) => item.id === stepId) ?? follow(run);
  const log = step && (await call(`${base}/steps/${step.id}?${past}`));
  const lens = look.lens ?? usual(run);
  const tab = look.tab ?? (run.watched === "swarm" && run.endedAt && step?.id === "lead" ? "data" : "live");
  const view = { ...answer, ...look, lens, tab, step, log, texts, past: look.at !== null, playing: look.playing !== null, workflow: null, runs: [], latest: true, size: stageSize(), bare: moonView !== null };
  const crumbs = swarm ? [{ href: run.session.path, label: run.session.name }, { label: run.name }] : [{ label: run.name }];
  return { title: run.name, crumbs, content: room(view), run: view };
}

/** The numbers of the base. They are counted again a few seconds after somebody asked for them. */
let counted = { at: 0, numbers: null };

/** A room of the base in the ship, of the dome of a workflow, or the page of a project. */
async function roomPage(home, id, { workflow = null, project = null } = {}) {
  watchKept(home);
  if (Date.now() - counted.at > 5000) counted = { at: Date.now(), numbers: await call("numbers") };
  const data = { home, look, flat: moonView === null, numbers: counted.numbers, rules: id === "workshop" ? await call("rules") : null, detail: id === "dials" ? await call(`workflows/${workflow}`) : null };
  if (project) return { title: project, crumbs: [{ href: "/base", label: "The base" }, { label: project }], content: projectRoom(project, data), inside: true };
  const name = workflow ? home.workflows.find((one) => one.id === workflow).name : "The base";
  const first = id === (workflow ? "now" : "control");
  const crumbs = first ? [{ label: name }] : [{ href: workflow ? `/w/${workflow}/now` : "/base", label: name }, { label: TITLES[id] }];
  return { title: first ? name : `${name}, ${TITLES[id].toLowerCase()}`, crumbs, content: workflow ? domeRoom(id, workflow, data) : baseRoom(id, data), inside: true };
}

async function load() {
  const [area, id, more] = location.pathname.split("/").filter(Boolean);
  const home = { away: [], ...(await call("home")) };
  const name = (key) => home.workflows.find((workflow) => workflow.id === key)?.name ?? key;
  const next = await (async () => {
    if (!area) return { title: "Coppicer", crumbs: [], content: operations(home, look.show) };
    if (area === "base" && !more && isBaseRoom(id ?? "control")) return roomPage(home, id ?? "control");
    if (area === "w" && isDomeRoom(more) && home.workflows.some((one) => one.id === id)) return roomPage(home, more, { workflow: id });
    if (area === "p" && id && !more && isProject(home, decodeURIComponent(id))) return roomPage(home, "village", { project: decodeURIComponent(id) });
    if (area === "rules") return { title: "Rules", crumbs: [{ label: "Rules" }], content: sheets.rules(await call("rules")) };
    if (area === "w" && id && more === "settings") {
      const data = await call(`workflows/${id}`);
      return { title: `${data.workflow.name}, settings`, crumbs: [{ href: `/w/${id}`, label: data.workflow.name }, { label: "Settings" }], content: sheets.settings(data, name) };
    }
    if (area === "w" && id) return runPage(home, null, id, null);
    if (area === "r" && id) return runPage(home, id, null, more);
    if (area === "c" && id) return watchedPage(location.pathname.split("/").filter(Boolean).slice(1));
    return { title: "Coppicer", crumbs: [], content: sheets.missing };
  })();
  return { ...next, home, title: home.needs.length > 0 ? `(${home.needs.length}) ${next.title}` : next.title, top: top({ home, crumbs: next.crumbs, at: area, small: { can: "documentPictureInPicture" in window, open: mini !== null, moon: moonView === null && canShow() } }) };
}

let round = 0;
let silent = false;
let known = null;

/** A log that was read to its end stays at its end. */
function stickToEnd(work) {
  const before = page.querySelector("[data-stick]");
  const end = !before || before.scrollTop + before.clientHeight > before.scrollHeight - 12;
  work();
  const after = page.querySelector("[data-stick]");
  if (after && (end || after !== before)) after.scrollTop = after.scrollHeight;
}

async function refresh({ fresh = false } = {}) {
  const mine = ++round;
  let next;
  try {
    next = await load();
  } catch (error) {
    if (mine !== round) return;
    if (!(error instanceof Refused)) {
      // Old news must not look like good news.
      silent = true;
      document.body.classList.add("silent");
      document.title = "Coppicer is closed";
      return;
    }
    next = { title: "Coppicer", top: "", content: error.status === 401 ? sheets.locked : sheets.missing };
  }
  if (mine !== round) return;
  silent = false;
  document.body.classList.remove("silent");
  document.title = next.title;
  known = next.home ?? null;
  shown = next.run ?? null;
  put(bar, next.top);
  stickToEnd(() => {
    if (fresh) page.replaceChildren();
    put(page, next.content);
    // The map can only be laid out well once the page knows how much room there is.
    if (fresh && shown) put(page, room({ ...shown, size: stageSize() }));
    arrange();
  });
  document.body.classList.toggle("indoors", Boolean(next.inside));
  if (next.inside) dress(page);
  if (next.home) moonView?.show(next, { show: look.show });
  traffic(look.at ? null : (shown?.run ?? null));
  if (mini) put(mini.document.body, small(known));
}

/** Many changes at once become one refresh, and the last one is never missed. */
let busy = false;
let again = false;
async function changed() {
  again = true;
  if (busy) return;
  busy = true;
  while (again) {
    again = false;
    await refresh();
  }
  busy = false;
}

/** The map that an address belongs to. Behind it is only the agent that was chosen. */
const mapOf = (path) => /^\/(r\/[^/]+|c\/[^/]+(\/wf_[^/]+)?)/.exec(path)?.[0] ?? null;

async function go(path) {
  const same = shown !== null && mapOf(path) === addressOf(shown.run);
  if (!same) {
    backToNow();
    look.all = false;
  }
  look.everyone = false;
  if (path !== location.pathname) look.dial = 0;
  history.pushState(null, "", path);
  await refresh({ fresh: !same });
  if (!same) window.scrollTo(0, 0);
  else if (window.matchMedia("(max-width: 900px)").matches) page.querySelector(".side")?.scrollIntoView({ behavior: "smooth" });
}

// Looking back: the run as it was at a moment.

function backToNow() {
  clearInterval(look.playing);
  Object.assign(look, { at: null, playing: null });
}
const timeScale = () => {
  const { from, to } = page.querySelector(".time[data-from]").dataset;
  return scaleOf(shown.history.spans, from, to);
};

const PLAY_SECONDS = 30;
function play() {
  if (look.playing) {
    clearInterval(look.playing);
    look.playing = null;
    return;
  }
  const scale = timeScale();
  let at = look.at ? scale.ratio(look.at) : 0;
  look.at = scale.time(at);
  look.playing = setInterval(() => {
    at += 0.2 / PLAY_SECONDS;
    if (at >= 1) backToNow();
    else look.at = scale.time(at);
    changed();
  }, 200);
}

let scrubbing = false;
function scrub(event) {
  const box = page.querySelector(".time[data-from] .track")?.getBoundingClientRect();
  if (!box) return;
  clearInterval(look.playing);
  look.playing = null;
  const ratio = (event.clientX - box.x) / box.width;
  look.at = ratio >= 0.995 ? null : timeScale().time(ratio);
  changed();
}
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest?.(".time[data-from] .track")) return;
  scrubbing = true;
  scrub(event);
});
document.addEventListener("pointermove", (event) => scrubbing && scrub(event));
for (const name of ["pointerup", "pointercancel"]) document.addEventListener(name, () => (scrubbing = false));

// Writing: every button and form names what it does in `data-do`.

function openDialog(content) {
  dialog.replaceChildren();
  put(dialog, content);
  if (!dialog.open) dialog.showModal();
}

const control = (run, action, more) => call(`runs/${run}/control`, { action, ...more });

async function stepOf({ run: runId, step: stepId }) {
  const { run } = await call(`runs/${runId}`);
  return { run, step: run.steps.find(({ id }) => id === stepId) };
}

const lineOf = (id) => [...known.workflows, ...known.away].find((workflow) => workflow.id === id);

/** Coppicer as a place. Its files are big, so they are only read once somebody wants to see it. */
async function land() {
  try {
    const { moon } = await import("./moon.js");
    moonView ??= moon(page, {
      go, tell,
      act: (name, data) => act(() => actions[name](data)),
      flat: () => act(actions.world),
    });
  } catch (error) {
    console.error(error);
    [moonView, draws] = [null, false];
    tell("The Moon can't be shown here, so this is the flat map.");
  }
}

/** Changes to the other look. */
async function move() {
  if (moonView) {
    moonView.end();
    moonView = null;
  } else await land();
  await refresh({ fresh: true });
}

const actions = {
  cancel: () => dialog.close(),
  sure: (data) => openDialog(sheets.sureDialog(data)),
  async world() {
    look.world = moonView ? "map" : "moon";
    window.localStorage.setItem("world", look.world);
    await move();
  },
  keys: () => openDialog(sheets.keysDialog),
  go: ({ path }) => go(path),
  lens: ({ lens }) => void (look.lens = lens),
  find: openFinder,
  small: openSmall,
  show({ path }) {
    window.focus();
    return go(path);
  },
  tell: ({ run, step, text }) => control(run, "message", { step, text }),
  async rule({ workflow, text }) {
    await call("changes", { workflow: workflow ?? null, field: "rule", value: text });
    tell("Saved as a rule. You can take it back under Rules.");
  },
  tab: ({ tab }) => void (look.tab = tab),
  zoom: ({ by }) => zoomBy(Number(by)),
  fit,
  play,
  now: backToNow,
  async everyone() {
    await go(addressOf(shown.run));
    look.everyone = true;
  },
  "show-only"({ show }) {
    look.show = show;
    window.localStorage.setItem("show", show);
  },
  all: () => void (look.all = !look.all),
  async remove({ session, swarm }) {
    await call(`claude/${session}/remove`, { swarm: swarm ?? null });
    tell("Removed from Coppicer. Claude Code still has it.");
    if (shown) await go(swarm ? `/c/${session}` : "/");
  },
  restore: () => call("claude/restore", {}),
  message: () => page.querySelector(".say input")?.focus(),
  "next-need": () => {
    const needs = known?.needs ?? [];
    const at = needs.findIndex((need) => needPath(need) === location.pathname);
    const next = needs.slice(at + 1).find(needPath) ?? needs.find(needPath);
    return go(next ? needPath(next) : "/");
  },
  choose: async ({ workflow }) => openDialog(sheets.chooseDialog(await call(`workflows/${workflow}`))),
  "ask-start": ({ workflow, name }) => openDialog(sheets.sureDialog({ text: `Start ${name} now?`, label: "Start", action: "start", data: { workflow } })),
  "ask-stop": ({ run, name }) => openDialog(sheets.sureDialog({ text: `Stop ${name}? What it made so far stays.`, label: "Stop it", action: "stop", data: { run } })),
  async start({ workflow, choice }) {
    dialog.close();
    const { run } = await call("runs", { workflow, choice });
    // Whoever started it from its room stays there and sees it begin.
    if (!document.body.classList.contains("indoors")) await go(`/r/${run}`);
  },
  "more-dials": () => void (look.dial = (look.dial ?? 0) + 1),
  /** Shows the films that stand further along a rack. */
  rack({ workflow, by }) {
    look.rack[workflow] = Math.max(0, (look.rack[workflow] ?? 0) + Number(by));
  },
  film({ workflow, item }) {
    const one = keptOf(workflow)?.find(({ id }) => id === item);
    if (one) openDialog(filmDialog(workflow, one));
  },
  /** The page of a paper opens in the browser of this computer, from its own file, where it keeps what is written in it. */
  async "open-page"({ workflow, item }) {
    const { said } = await call(`workflows/${workflow}/shelf/${item}/open`, {});
    tell(said);
  },
  "ask-aside": ({ workflow, item, title }) => openDialog(sheets.sureDialog({ text: `Take ${title} off your desk?`, label: "Take it off", action: "aside", data: { workflow, item } })),
  async aside({ workflow, item }) {
    dialog.close();
    const { said } = await call(`workflows/${workflow}/shelf/${item}/aside`, {});
    await readKept(workflow);
    tell(said);
  },
  pause: ({ run }) => control(run, "pause"),
  resume: ({ run }) => control(run, "resume"),
  stop({ run }) {
    dialog.close();
    return control(run, "stop");
  },
  skip: ({ run, step }) => control(run, "skip", { step }),
  async redo({ run, step }) {
    dialog.close();
    await control(run, "redo", { step });
  },
  "ask-redo": async (data) => openDialog(sheets.onceDialog(await stepOf(data))),
  answer: ({ run, step, ask, choice }) => control(run, "answer", { step, key: ask, choice }),
  pick({ run, thing }) {
    const need = listOf(known, run);
    if (need) look.picks = toggled(look.picks, need, thing);
  },
  "answer-picked"({ run, step, ask, choice }) {
    const need = listOf(known, run);
    if (!need) throw new Refused(409, "This question is no longer open.");
    return control(run, "answer", { step, key: ask, choice, picked: pickedOf(look.picks, need) });
  },
  "put-away": ({ workflow }) => openDialog(sheets.awayDialog(lineOf(workflow))),
  "ask-delete": ({ workflow }) => openDialog(sheets.deleteDialog(lineOf(workflow))),
  async hide({ workflow, on }) {
    dialog.close();
    await call(`workflows/${workflow}/hide`, { on: on === "yes" });
    if (on !== "yes") return;
    tell("Hidden. It waits at the end of your workflows on the first page.");
    await go("/");
  },
  async delete({ workflow }) {
    const { name } = lineOf(workflow);
    dialog.close();
    await call(`workflows/${workflow}/delete`, {});
    tell(`${name} is deleted.`);
    await go("/");
  },
  quit: () => call("quit", {}),
  hold: ({ on }) => call("hold", { on: on === "yes" }),
  undo: ({ change }) => call(`changes/${change}/undo`, {}),
  set: ({ workflow, field, value }) => call("changes", { workflow, field, value: JSON.parse(value) }),
  change: async (data) => openDialog(sheets.changeDialog(await stepOf(data))),
  async "copy-text"({ text }) {
    await navigator.clipboard.writeText(text);
    tell("Copied. Paste it to Claude.");
  },
  async copy(data) {
    const { run, step } = await stepOf(data);
    await navigator.clipboard.writeText(repairNote(run, step));
    dialog.close();
    tell("Copied. Paste it into Claude Code.");
  },
};

const forms = {
  /** Another time for a thing on a shelf. The answer stands in the window, because the notice would be behind it. */
  async move({ workflow, item }, values, { form }) {
    const [button, answer] = [form.querySelector("button"), form.querySelector("output")];
    const at = new Date(values.get("at"));
    if (Number.isNaN(at.getTime())) return;
    button.disabled = true;
    answer.textContent = "Changes it everywhere. This takes a few seconds.";
    try {
      const { said } = await call(`workflows/${workflow}/shelf/${item}/move`, { at: at.toISOString() });
      await readKept(workflow);
      const one = keptOf(workflow)?.find(({ id }) => id === item);
      // The window says the new time too, unless it was closed or shows something else by now.
      if (one && dialog.open && dialog.contains(form)) openDialog(filmDialog(workflow, one));
      const place = dialog.querySelector(`form.move[data-item="${item}"] output`);
      if (place) place.textContent = said;
      else tell(said);
      return;
    } catch (error) {
      answer.textContent = error instanceof Refused ? error.message : "That didn't work. Is Coppicer still open?";
    }
    button.disabled = false;
  },
  async message({ run, step }, values, { form }) {
    if (!values.get("text").trim()) return;
    await control(run, "message", { step, text: values.get("text") });
    form.reset();
  },
  time: ({ workflow }, values) => call("changes", { workflow, field: "at", value: values.getAll("value").filter(Boolean).join(", ") }),
  async settings({ workflow }, _values, { form }) {
    const read = { switch: ([field]) => field.checked, number: ([field]) => Number(field.value), choice: ([field]) => field.value, times: (fields) => fields.map(({ value }) => value).filter(Boolean).sort().join(", ") };
    const all = [...form.querySelectorAll("[data-setting]")].map((row) => ({ ...row.dataset, value: read[row.dataset.kind]([...row.querySelectorAll("input, select")]) }));
    const edited = all.filter(({ value, was }) => JSON.stringify(value) !== was);
    for (const { setting, value } of edited) await call("changes", { workflow, field: `setting:${setting}`, value });
    tell(edited.length > 0 ? "Saved. It counts from the next step that starts." : "You didn't change anything.");
  },
  /** The clocks of a workflow: a time that was typed is saved when its field is left. */
  async dials({ workflow }, _values, { form }) {
    const two = (number) => String(number).padStart(2, "0");
    for (const block of form.querySelectorAll("[data-times]")) {
      const times = [...block.querySelectorAll(".flaps")].map((one) => [...one.querySelectorAll("input")].map(({ value }) => (/^\d{1,2}$/.test(value.trim()) ? Number(value) : -1)));
      if (times.some(([hour, minute]) => hour < 0 || hour > 23 || minute < 0 || minute > 59)) return tell("A time is an hour from 0 to 23 and minutes from 0 to 59.");
      const value = [...new Set(times.map(([hour, minute]) => `${two(hour)}:${two(minute)}`))].sort().join(", ");
      if (value === block.dataset.was) continue;
      await call("changes", { workflow, field: block.dataset.times, value: value || null });
      tell("Saved. It counts from the next start.");
    }
    return undefined;
  },
  async step({ workflow, step }, _values, { form }) {
    const edited = [...form.querySelectorAll("[data-was]")].filter((field) => field.value !== field.dataset.was);
    for (const field of edited) await call("changes", { workflow, step, field: field.name, value: field.type === "number" ? Number(field.value) : field.value });
    tell(edited.length > 0 ? "Saved." : "You didn't change anything.");
  },
  async rule(_data, values, { form }) {
    await call("changes", { workflow: values.get("workflow") || null, field: "rule", value: values.get("value") });
    form.reset();
  },
  async "save-change"({ run }, values, { button }) {
    const [text, step, scope] = ["text", "step", "scope"].map((name) => values.get(name));
    const once = scope === "once";
    if (!once) {
      const { run: view } = await call(`runs/${run}`);
      await call("changes", { workflow: scope === "all" ? null : view.workflow, step: scope === "step" ? step : null, field: "rule", value: text, because: run });
      dialog.close();
      tell("Saved as a rule. You can take it back under Rules.");
    }
    if (once || button === "now") await control(run, "redo", { step, note: once ? text : null });
    dialog.close();
  },
};

async function act(work) {
  try {
    await work();
  } catch (error) {
    tell(error instanceof Refused ? error.message : "That didn't work. Is Coppicer still open?");
  }
  await changed();
}

// The command bar.

const PRIMARY = { "Needs you": 0, "This page": 1 };
const finding = { all: [], list: [], at: 0 };

/** Every button that can be pressed now is a command too, so the bar never offers what the page doesn't. */
const onPage = () => [...page.querySelectorAll("button[data-do][data-hot]:not(:disabled)")].filter((item) => item.offsetParent && !item.matches('[role="tab"], .on') && !["zoom", "answer"].includes(item.dataset.do))
  .map((item) => ({ group: "This page", label: item.title || item.querySelector("span, b")?.textContent || item.firstChild.textContent, hint: shown?.run.name ?? "", hot: item.dataset.hot, sign: item.dataset.sign, data: { ...item.dataset } }));

function showFound(at = 0) {
  const text = document.getElementById("bar-text");
  const list = document.getElementById("bar-list");
  const said = sayings(text.value, shown);
  const hits = found(finding.all, text.value);
  // Whoever types a sentence wants to say something. Whoever types a word is looking for something.
  finding.list = [...hits.slice(0, text.value ? 8 : 60), ...said];
  finding.at = (at + finding.list.length) % Math.max(1, finding.list.length);
  put(list, sheets.barList(finding.list, finding.at));
  text.setAttribute("aria-activedescendant", `bar-${finding.at}`);
  list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
}

function openFinder() {
  if (!known) return;
  finding.all = [...everywhere(known), ...onPage()].sort((a, b) => (PRIMARY[a.group] ?? 2) - (PRIMARY[b.group] ?? 2));
  finder.replaceChildren();
  put(finder, sheets.barDialog);
  finder.showModal();
  showFound();
}

function pick(index) {
  const command = finding.list[index];
  if (!command) return;
  finder.close();
  act(() => actions[command.data.do](command.data));
}

finder.addEventListener("input", () => showFound());
finder.addEventListener("click", (event) => {
  const item = event.target.closest("[data-pick]");
  if (item) pick(Number(item.dataset.pick));
  else if (event.target === finder) finder.close();
});
finder.addEventListener("keydown", (event) => {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (by) showFound(finding.at + by);
  else if (event.key === "Enter" && !event.isComposing) pick(finding.at);
  else return;
  event.preventDefault();
});

// The small window is a page of its own, so it needs its own ears and its own clock.

async function openSmall() {
  if (mini) return mini.close();
  mini = await window.documentPictureInPicture.requestWindow({ width: 372, height: 300 });
  const style = mini.document.createElement("link");
  Object.assign(style, { rel: "stylesheet", href: new URL("/style.css", location.href).href });
  mini.document.head.append(style);
  mini.document.title = "Coppicer";
  mini.document.body.className = "mini";
  mini.document.addEventListener("click", pressed);
  mini.setInterval(() => tickClocks(mini.document), 1000);
  mini.addEventListener("pagehide", () => {
    mini = null;
    changed();
  });
}

function pressed(event) {
  const button = event.target.closest("button[data-do]");
  if (button) act(() => actions[button.dataset.do]({ ...button.dataset }));
  return button !== null;
}

document.addEventListener("click", (event) => {
  if (pressed(event)) return;
  const link = event.target.closest("a[href^='/']:not([target])");
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  go(link.getAttribute("href"));
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  event.preventDefault();
  act(() => forms[form.dataset.do]({ ...form.dataset }, new FormData(form), { form, button: event.submitter?.value }));
});

/** A form that saves by itself does so when one of its fields was changed. */
document.addEventListener("change", (event) => {
  const form = event.target.closest?.("form[data-auto]");
  if (form) act(() => forms[form.dataset.do]({ ...form.dataset }, new FormData(form), { form }));
});

/** J and K walk over the teams or agents of the page. */
function walk(by) {
  if (moonView) return moonView.walk(by);
  const all = [...page.querySelectorAll("[data-nav]")];
  const at = all.findIndex((item) => item === document.activeElement || item.getAttribute("aria-current") === "true");
  const next = all[(at + by + all.length) % all.length];
  if (next?.classList.contains("unit")) go(next.getAttribute("href"));
  else next?.focus();
  return undefined;
}

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (finder.open) finder.close();
    else if (!dialog.open) openFinder();
    return;
  }
  if (finder.open) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.matches("input:not([type=radio]), textarea, select")) {
    if (event.key === "Escape" || (event.key === "Enter" && event.target.closest("form[data-auto]"))) event.target.blur();
    return;
  }
  if (event.target.matches("button, a, summary") && (event.key === " " || event.key === "Enter")) return;
  const place = dialog.open ? dialog : document;
  const hit = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const target = [...place.querySelectorAll("[data-hot]")].find((item) => item.dataset.hot === hit && !item.disabled && item.offsetParent);
  if (target) {
    event.preventDefault();
    target.click();
  } else if (!dialog.open && hit === "?") actions.keys();
  else if (!dialog.open && moonView && hit === "g") act(actions.world);
  else if (!dialog.open && moonView && hit === "Escape") moonView.back();
  else if (!dialog.open && (hit === "j" || hit === "k")) walk(hit === "j" ? 1 : -1);
});

window.addEventListener("popstate", () => {
  backToNow();
  refresh({ fresh: true });
});
let resizing;
window.addEventListener("resize", () => {
  clearTimeout(resizing);
  resizing = setTimeout(() => {
    const fits = look.world !== "map" && canShow();
    if (fits === (moonView !== null)) changed();
    else move();
  }, 120);
});

const code = new URLSearchParams(location.hash.slice(1)).get("code");
if (code) {
  history.replaceState(null, "", location.pathname);
  await call("session", { code }).catch(() => undefined);
}
// A shelf that was read anew is shown at once to whoever stands in front of it.
listen(() => document.body.classList.contains("indoors") && changed());
if (look.world !== "map" && canShow()) await land();
await refresh({ fresh: true });
new EventSource("/api/live").addEventListener("message", changed);
function tickClocks(place) {
  for (const item of place.querySelectorAll("[data-since]")) item.textContent = between(item.dataset.since, look.at ?? undefined);
  for (const item of place.querySelectorAll("[data-clock]")) item.textContent = clock(new Date(), true);
}
setInterval(() => tickClocks(document), 1000);
// Without news only the times change, but a closed Coppicer must show quickly.
setInterval(changed, 15_000);
setInterval(() => silent && changed(), 3000);
