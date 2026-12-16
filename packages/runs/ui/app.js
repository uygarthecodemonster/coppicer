import { put } from "./html.js";
import { operations } from "./operations.js";
import { top } from "./parts.js";
import { fileUrl, neverRan, room } from "./room.js";
import * as sheets from "./sheets.js";
import { arrange, fit, stageSize, traffic, zoomBy } from "./stage.js";
import { scaleOf } from "./timeline.js";
import { between, clock, repairNote } from "./words.js";

const page = document.getElementById("page");
const bar = document.getElementById("top");
const notice = document.getElementById("notice");
const dialog = document.getElementById("dialog");

/** How the operator looks at things. It isn't part of the address, because it isn't about what is shown. */
const look = { lens: "flow", tab: null, at: null, playing: null };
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

/** Without a chosen agent: who needs the operator, who began last, or who gave the last result. */
function follow({ steps, endedAt }) {
  const newest = (list, key) => list.toSorted((a, b) => String(b[key]).localeCompare(String(a[key])))[0];
  return (
    steps.find(({ ask }) => ask) ??
    steps.find(({ state }) => state === "stuck" || state === "consulting") ??
    newest(steps.filter(({ state }) => state === "working"), "startedAt") ??
    (endedAt && newest(steps.filter(({ files }) => files.length > 0), "endedAt")) ??
    newest(steps.filter(({ output }) => output), "endedAt") ??
    steps[0]
  );
}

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
  const log = await call(`runs/${run.id}/steps/${step.id}${past}`);
  await readTexts(run, step);
  const view = {
    ...answer, ...look, tab: look.tab ?? (run.endedAt && step.files.length > 0 ? "result" : "live"), step, log, texts, past: look.at !== null, pinned: step.id === stepId, playing: look.playing !== null,
    workflow: about?.workflow ?? null, runs: about?.runs ?? [], latest: run.id === newest, size: stageSize(),
  };
  return { title: run.name, crumbs: [{ href: `/w/${run.workflow}`, label: run.name }, { label: step.title }], content: room(view), run: view };
}

async function load() {
  const [area, id, more] = location.pathname.split("/").filter(Boolean);
  const home = await call("home");
  const name = (key) => home.workflows.find((workflow) => workflow.id === key)?.name ?? key;
  const next = await (async () => {
    if (!area) return { title: "Coppicer", crumbs: [], content: operations(home) };
    if (area === "rules") return { title: "Rules", crumbs: [{ label: "Rules" }], content: sheets.rules(await call("rules")) };
    if (area === "w" && id && more === "settings") {
      const data = await call(`workflows/${id}`);
      return { title: `${data.workflow.name}, settings`, crumbs: [{ href: `/w/${id}`, label: data.workflow.name }, { label: "Settings" }], content: sheets.settings(data, name) };
    }
    if (area === "w" && id) return runPage(home, null, id, null);
    if (area === "r" && id) return runPage(home, id, null, more);
    return { title: "Coppicer", crumbs: [], content: sheets.missing };
  })();
  return { ...next, home, title: home.needs.length > 0 ? `(${home.needs.length}) ${next.title}` : next.title, top: top({ home, crumbs: next.crumbs, at: area }) };
}

let round = 0;
let silent = false;
let needs = [];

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
  needs = next.home?.needs ?? [];
  shown = next.run ?? null;
  put(bar, next.top);
  stickToEnd(() => {
    if (fresh) page.replaceChildren();
    put(page, next.content);
  });
  arrange();
  traffic(look.at ? null : (shown?.run ?? null));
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

async function go(path) {
  const [area, id] = path.split("/").filter(Boolean);
  const same = area === "r" && shown?.run.id === id;
  if (!same) backToNow();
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

const actions = {
  close: () => dialog.close(),
  keys: () => openDialog(sheets.keysDialog),
  lens: ({ lens }) => void (look.lens = lens),
  tab: ({ tab }) => void (look.tab = tab),
  zoom: ({ by }) => zoomBy(Number(by)),
  fit,
  play,
  now: backToNow,
  follow: () => go(`/r/${shown.run.id}`),
  message: () => page.querySelector(".say input")?.focus(),
  "next-need": () => {
    const at = needs.findIndex((need) => need.run && location.pathname === `/r/${need.run}/${need.step}`);
    const next = needs.slice(at + 1).find((need) => need.run) ?? needs.find((need) => need.run);
    return go(next ? `/r/${next.run}/${next.step ?? ""}` : "/");
  },
  choose: async ({ workflow }) => openDialog(sheets.chooseDialog(await call(`workflows/${workflow}`))),
  async start({ workflow, choice }) {
    dialog.close();
    const { run } = await call("runs", { workflow, choice });
    await go(`/r/${run}`);
  },
  pause: ({ run }) => control(run, "pause"),
  resume: ({ run }) => control(run, "resume"),
  stop: ({ run }) => control(run, "stop"),
  skip: ({ run, step }) => control(run, "skip", { step }),
  async redo({ run, step }) {
    dialog.close();
    await control(run, "redo", { step });
  },
  "ask-redo": async (data) => openDialog(sheets.onceDialog(await stepOf(data))),
  answer: ({ run, step, ask, choice }) => control(run, "answer", { step, key: ask, choice }),
  hold: ({ on }) => call("hold", { on: on === "yes" }),
  undo: ({ change }) => call(`changes/${change}/undo`, {}),
  set: ({ workflow, field, value }) => call("changes", { workflow, field, value: JSON.parse(value) }),
  change: async (data) => openDialog(sheets.changeDialog(await stepOf(data))),
  async copy(data) {
    const { run, step } = await stepOf(data);
    await navigator.clipboard.writeText(repairNote(run, step));
    dialog.close();
    tell("Copied. Paste it into Claude Code.");
  },
};

const forms = {
  async message({ run, step }, values, { form }) {
    if (!values.get("text").trim()) return;
    await control(run, "message", { step, text: values.get("text") });
    form.reset();
  },
  time: ({ workflow }, values) => call("changes", { workflow, field: "at", value: values.get("value") }),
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

document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-do]");
  if (button) return void act(() => actions[button.dataset.do]({ ...button.dataset }));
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

/** J and K walk over the teams or agents of the page. */
function walk(by) {
  const all = [...page.querySelectorAll("[data-nav]")];
  const at = all.findIndex((item) => item === document.activeElement || item.getAttribute("aria-current") === "true");
  const next = all[(at + by + all.length) % all.length];
  if (next?.classList.contains("unit")) go(next.getAttribute("href"));
  else next?.focus();
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.matches("input:not([type=radio]), textarea, select")) {
    if (event.key === "Escape") event.target.blur();
    return;
  }
  if (event.target.matches("button, a, summary") && (event.key === " " || event.key === "Enter")) return;
  const place = dialog.open ? dialog : document;
  const pressed = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const target = [...place.querySelectorAll("[data-hot]")].find((item) => item.dataset.hot === pressed && !item.disabled && item.offsetParent);
  if (target) {
    event.preventDefault();
    target.click();
  } else if (!dialog.open && (pressed === "j" || pressed === "k")) walk(pressed === "j" ? 1 : -1);
});

window.addEventListener("popstate", () => {
  backToNow();
  refresh({ fresh: true });
});
let resizing;
window.addEventListener("resize", () => {
  clearTimeout(resizing);
  resizing = setTimeout(changed, 120);
});

const code = new URLSearchParams(location.hash.slice(1)).get("code");
if (code) {
  history.replaceState(null, "", location.pathname);
  await call("session", { code }).catch(() => undefined);
}
await refresh();
// The map can only be drawn to fit after the page knows how big it is.
if (shown) await changed();
new EventSource("/api/live").addEventListener("message", changed);
setInterval(() => {
  for (const item of document.querySelectorAll("[data-since]")) item.textContent = between(item.dataset.since, look.at ?? undefined);
  for (const item of document.querySelectorAll("[data-clock]")) item.textContent = clock(new Date(), true);
}, 1000);
// Without news only the times change, but a closed Coppicer must show quickly.
setInterval(changed, 15_000);
setInterval(() => silent && changed(), 3000);
