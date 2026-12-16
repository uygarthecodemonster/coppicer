import { put } from "./html.js";
import * as pages from "./pages.js";
import { repairNote } from "./words.js";

const page = document.getElementById("page");
const bar = document.getElementById("top");
const notice = document.getElementById("notice");
const dialog = document.getElementById("dialog");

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
    const url = pages.fileUrl(run, step, file);
    if (!texts.has(url)) texts.set(url, (await (await fetch(url)).text()).slice(0, 20_000));
  }
}

/** Without a step in the address: what it's doing now, or else the last result. */
function pick(run, wanted) {
  if (wanted) return run.steps.find(({ id }) => id === wanted);
  const current = run.steps.find(({ id }) => id === run.current);
  return pages.isOpen(run) ? current : (run.steps.findLast((step) => step.files.length > 0) ?? current);
}

async function runPage(runId, workflowId, stepId) {
  const asked = runId ? await call(`runs/${runId}`) : null;
  const about = await call(`workflows/${workflowId ?? asked.workflow}`).catch((error) => {
    // The workflow's file is gone, but its old runs can still be read.
    if (asked && error.status === 404) return null;
    throw error;
  });
  const newest = about?.runs[0]?.id ?? runId;
  const run = asked ?? (newest ? await call(`runs/${newest}`) : null);
  const step = run && pick(run, stepId);
  const log = step && (await call(`runs/${run.id}/steps/${step.id}`));
  if (step) await readTexts(run, step);
  const workflow = about && { ...about.workflow, next: about.next };
  return {
    title: workflow?.name ?? run.name,
    content: pages.run({ workflow, run, step, log, texts, runs: about?.runs ?? [], latest: (run?.id ?? null) === newest }),
  };
}

async function load() {
  const [area, id, more] = location.pathname.split("/").filter(Boolean);
  const home = await call("home");
  const shown = await (async () => {
    if (!area) return { title: home.needs.length > 0 ? `(${home.needs.length}) Coppicer` : "Coppicer", content: pages.home(home) };
    if (area === "rules") return { title: "Rules", content: pages.rules(await call("rules")) };
    if (area === "w" && id && more === "settings") {
      const data = await call(`workflows/${id}`);
      return { title: `${data.workflow.name}, settings`, content: pages.settings(data) };
    }
    if (area === "w" && id) return runPage(null, id, null);
    if (area === "r" && id) return runPage(id, null, more);
    return { title: "Coppicer", content: pages.missing };
  })();
  return { ...shown, top: pages.top({ hold: home.hold, at: area }) };
}

let round = 0;
let silent = false;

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
    next = { title: "Coppicer", top: "", content: error.status === 401 ? pages.locked : pages.missing };
  }
  if (mine !== round) return;
  silent = false;
  document.body.classList.remove("silent");
  document.title = next.title;
  put(bar, next.top);
  if (fresh) page.replaceChildren();
  put(page, next.content);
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
  const sameRun = area === "r" && page.querySelector(`.step[href^="/r/${id}/"]`) !== null;
  history.pushState(null, "", path);
  await refresh({ fresh: !sameRun });
  if (!sameRun) window.scrollTo(0, 0);
  else if (window.matchMedia("(max-width: 800px)").matches) page.querySelector(".panel")?.scrollIntoView();
}

// Writing: every button and form names what it does in `data-do`.

function openDialog(content) {
  dialog.replaceChildren();
  put(dialog, content);
  dialog.showModal();
}

const control = (run, action, more) => call(`runs/${run}/control`, { action, ...more });

async function stepOf({ run: runId, step: stepId }) {
  const run = await call(`runs/${runId}`);
  return { run, step: run.steps.find(({ id }) => id === stepId) };
}

const actions = {
  close: () => dialog.close(),
  choose: async ({ workflow }) => openDialog(pages.chooseDialog(await call(`workflows/${workflow}`))),
  async start({ workflow, choice }) {
    dialog.close();
    await call("runs", { workflow, choice });
    await go(`/w/${workflow}`);
  },
  pause: ({ run }) => control(run, "pause"),
  resume: ({ run }) => control(run, "resume"),
  stop: ({ run }) => control(run, "stop"),
  skip: ({ run }) => control(run, "skip"),
  async redo({ run, step }) {
    dialog.close();
    await control(run, "redo", { step });
  },
  "ask-redo": async (data) => openDialog(pages.onceDialog(await stepOf(data))),
  answer: ({ run, key, choice }) => control(run, "answer", { key, choice }),
  hold: ({ on }) => call("hold", { on: on === "yes" }),
  undo: ({ change }) => call(`changes/${change}/undo`, {}),
  set: ({ workflow, field, value }) => call("changes", { workflow, field, value: JSON.parse(value) }),
  change: async (data) => openDialog(pages.changeDialog(await stepOf(data))),
  async copy(data) {
    const { run, step } = await stepOf(data);
    await navigator.clipboard.writeText(repairNote(run, step));
    dialog.close();
    tell("Copied. Paste it into Claude Code.");
  },
};

const forms = {
  async message({ run }, values, { form }) {
    if (!values.get("text").trim()) return;
    await control(run, "message", { text: values.get("text") });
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
      const { workflow } = await call(`runs/${run}`);
      await call("changes", { workflow: scope === "all" ? null : workflow, step: scope === "step" ? step : null, field: "rule", value: text, because: run });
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

window.addEventListener("popstate", () => refresh({ fresh: true }));

const code = new URLSearchParams(location.hash.slice(1)).get("code");
if (code) {
  history.replaceState(null, "", location.pathname);
  await call("session", { code }).catch(() => undefined);
}
await refresh();
new EventSource("/api/live").addEventListener("message", changed);
// Without news only "2 minutes ago" changes, but a closed Coppicer must show quickly.
setInterval(changed, 15_000);
setInterval(() => silent && changed(), 3000);
