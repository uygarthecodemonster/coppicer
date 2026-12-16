import { html } from "./html.js";
import { ago, headline, lasted, ruleLine, stepLine, when, workflowLine } from "./words.js";

const BUSY = ["working", "pausing", "paused", "asking"];
export const isOpen = (run) => BUSY.includes(run.state) || run.state === "stuck";

const shoots = (states) => html`<span class="shoots" aria-hidden="true">${states.map((state) => html`<i class="shoot ${state}"></i>`)}</span>`;

const button = (action, label, { kind = "", ...data } = {}) =>
  html`<button type="button" class="${kind}" data-do="${action}" ${Object.entries(data).map(([name, value]) => html` data-${name}="${value}"`)}>${label}</button>`;

const startButton = ({ id, choices }) => button(choices.length > 0 ? "choose" : "start", "Start now", { kind: "main", workflow: id });

const answers = (run, ask) => ask.options.map((option) => button("answer", option, { kind: "main", run, key: ask.key, choice: option }));

const redoButton = (run, step, label) => button(step.once && step.worked ? "ask-redo" : "redo", label, { run: run.id, step: step.id });

export const top = ({ hold, at }) => html`
  <a class="brand" href="/"><img src="/icon.svg" alt="" width="32" height="32">Coppicer</a>
  <nav>
    <a href="/rules" ${at === "rules" && html`aria-current="page"`}>Rules</a>
    ${button("hold", hold ? "Continue all" : "Pause all", { kind: hold ? "main" : "", on: hold ? "no" : "yes" })}
  </nav>`;

function need(item) {
  switch (item.kind) {
    case "question":
      return html`<li class="need" data-key="${item.run}-ask"><p>${item.name} asks</p>
        <h2>${item.ask.question}</h2>
        <div class="row">${answers(item.run, item.ask)}<a class="quiet" href="/r/${item.run}/${item.ask.step}">See what it's about</a></div></li>`;
    case "stuck":
      return html`<li class="need" data-key="${item.run}-stuck"><p>${item.name} is stuck at "${item.title}"</p>
        <h2>${item.reason}</h2>
        <div class="row">${button("change", "Change something", { kind: "main", run: item.run, step: item.step })}
          ${button("redo", "Try again as it is", { run: item.run, step: item.step })}<a class="quiet" href="/r/${item.run}/${item.step}">Look at it</a></div></li>`;
    case "late":
      return html`<li class="need" data-key="${item.workflow}-late"><p>${item.name}</p>
        <h2>Today's result is missing. It should have been here at ${item.doneBy}.</h2>
        <div class="row">${item.run ? html`<a class="button main" href="/r/${item.run}">Look at it</a>` : button("start", "Start it now", { kind: "main", workflow: item.workflow })}</div></li>`;
    default:
      return html`<li class="need" data-key="${item.folder}-broken"><p>The workflow in "${item.folder}" can't be used</p><h2>${item.message}</h2></li>`;
  }
}

export const home = (data) => html`
  <h1>${headline(data)}</h1>
  ${data.needs.length > 0 && html`<ul class="needs">${data.needs.map(need)}</ul>`}
  <ul class="workflows">${data.workflows.map(
    (workflow) => html`<li data-key="${workflow.id}"><a class="workflow ${workflow.run?.state} ${!workflow.on && "off"}" href="/w/${workflow.id}">
      <strong>${workflow.name}</strong><span class="line">${workflowLine(workflow)}</span>${workflow.run && shoots(workflow.run.steps)}</a></li>`,
  )}</ul>`;

function controls(run, workflow) {
  if (run && BUSY.includes(run.state)) {
    const resting = run.state === "paused" || run.state === "pausing";
    return html`${button(resting ? "resume" : "pause", resting ? "Go on" : "Pause", { kind: "main", run: run.id })}${button("stop", "Stop", { run: run.id })}`;
  }
  if (run?.state === "stuck") return button("stop", "Stop this run", { run: run.id });
  return workflow && startButton(workflow);
}

export const fileUrl = (run, step, file) => `/api/runs/${run.id}/files/${step.id}/${file.attempt}/${file.name}`;

function result(run, step, file, texts) {
  const url = fileUrl(run, step, file);
  const shown = {
    picture: html`<a href="${url}" target="_blank"><img src="${url}" alt="${file.title}"></a>`,
    video: html`<video src="${url}" controls preload="metadata"></video>`,
    sound: html`<audio src="${url}" controls></audio>`,
    text: html`<blockquote>${texts.get(url)}</blockquote>`,
  }[file.kind];
  return html`<figure data-key="${url}">${shown}<figcaption>${file.title}</figcaption></figure>`;
}

function logLine(event) {
  switch (event.type) {
    case "step.started":
      return html`<b>Try ${event.attempt} began</b>`;
    case "step.ended":
      return html`<b>${{ ok: "Done", skipped: "Skipped", failed: "Went wrong" }[event.result]}</b>${event.reason && `: ${event.reason}`}`;
    case "file":
      return `Made: ${event.title}`;
    case "check":
      return `Checked "${event.name}": ${{ pass: "good", warn: "doubtful", fail: "not good" }[event.result]}`;
    case "ask":
      return `Asked: ${event.question}`;
    case "answer":
      return `You answered: ${event.choice}`;
    case "message":
      return `You said: ${event.text}`;
    case "reply":
      return `It said: ${event.text}`;
    case "control":
      return event.action === "skip" ? "You skipped it" : `You sent it back to this step${event.note ? `: ${event.note}` : ""}`;
    default:
      return event.text;
  }
}

const time = (at) => new Date(at).toLocaleTimeString("en-GB");

function panel({ run, step, log, texts }) {
  const stuck = run.state === "stuck" && run.current === step.id;
  const ask = run.ask?.step === step.id ? run.ask : null;
  const talk = log.events.filter(({ type }) => type === "message" || type === "reply");
  const doubts = step.checks.filter((check) => check.result !== "pass" && check.evidence !== step.reason);
  return html`<section class="panel" data-key="${run.id}-${step.id}">
    <h2>${step.title}</h2>
    <p class="line ${step.state}">${stepLine(step, run)}</p>
    ${ask && html`<div class="ask"><h3>${ask.question}</h3><div class="row">${answers(run.id, ask)}</div></div>`}
    ${doubts.map((check) => html`<p class="check ${check.result}"><b>${check.name}:</b> ${check.evidence ?? (check.result === "fail" ? "not good" : "doubtful")}</p>`)}
    ${step.files.map((file) => result(run, step, file, texts))}
    ${talk.length > 0 && html`<ul class="talk">${talk.map((event) => html`<li class="${event.type}">${event.text}</li>`)}</ul>`}
    ${step.state === "working" && step.by === "agent" && html`<form data-do="message" data-run="${run.id}"><label>Tell the agent something<input name="text" autocomplete="off" maxlength="1000"></label><button>Send</button></form>`}
    ${step.attempt > 0 && step.state !== "working" && html`<div class="row">
      ${button("change", "Change something", { kind: stuck ? "main" : "", run: run.id, step: step.id })}
      ${redoButton(run, step, "Do it again")}
      ${stuck && button("skip", "Skip this step", { run: run.id })}</div>`}
    ${log.events.length > 0 && html`<details data-key="log"><summary>Everything it did</summary><ol class="log">${log.events.map((event) => html`<li><time>${time(event.at)}</time><span>${logLine(event)}</span></li>`)}</ol></details>`}
    ${(log.instructions || log.rules.length > 0) && html`<details data-key="told"><summary>What it's told to do</summary>
      ${log.instructions && html`<p class="told">${log.instructions}</p>`}
      ${log.rules.length > 0 && html`<h3>Your rules</h3><ul class="told">${log.rules.map((rule) => html`<li>${rule.text}</li>`)}</ul>`}</details>`}
  </section>`;
}

const ENDS = { done: "finished", failed: "went wrong", stopped: "stopped by you" };

function headLine(run, workflow, latest) {
  if (!run) return workflow.about;
  if (!latest) return `An earlier run, from ${when(run.startedAt)}`;
  if (!isOpen(run)) return workflowLine({ run, next: workflow?.next, on: workflow?.on ?? true });
  const place = run.steps.findIndex(({ id }) => id === run.current);
  return place < 0 ? "Getting ready" : `Step ${place + 1} of ${run.steps.length}`;
}

export function run({ workflow, run: shown, step, log, texts, runs, latest }) {
  return html`
  <p class="back">${latest ? html`<a href="/">All workflows</a>` : html`<a href="/w/${shown.workflow}">The newest run</a>`}</p>
  <div class="head"><div><h1>${workflow?.name ?? shown.name}</h1>
    <p class="line">${headLine(shown, workflow, latest)}</p></div>
    <div class="row">${latest && controls(shown, workflow)}${workflow && html`<a class="button" href="/w/${workflow.id}/settings">Settings</a>`}</div></div>
  ${shown
    ? html`<div class="split"><ol class="steps">${shown.steps.map(
        (item) => html`<li data-key="${item.id}"><a class="step ${item.state}" href="/r/${shown.id}/${item.id}" ${item.id === step?.id && html`aria-current="true"`}>
          <i class="shoot ${item.state}" aria-hidden="true"></i><strong>${item.title}</strong><span class="line">${stepLine(item, shown)}</span></a></li>`,
      )}</ol>${step && panel({ run: shown, step, log, texts })}</div>`
    : html`<p class="empty">It hasn't run yet.</p>`}
  ${runs.length > 1 && html`<details data-key="runs"><summary>Earlier runs</summary><ul class="earlier">${runs.slice(1).map(
    (item) => html`<li data-key="${item.id}"><a href="/r/${item.id}">${when(item.startedAt)}</a><span class="line">${ENDS[item.state] ?? "open"}${item.endedAt && `, after ${lasted(item.startedAt, item.endedAt)}`}</span>${shoots(item.steps)}</li>`,
  )}</ul></details>`}`;
}

const FIELDS = { rule: "Rule", on: "Switched", at: "Starts", instructions: "Instructions", tries: "Tries", limitMinutes: "Time limit" };
function valueOf({ field, value }) {
  if (field === "on") return value ? "on" : "off";
  if (field === "at") return value ? `every day at ${value}` : "only by hand";
  return field === "limitMinutes" ? `${value} minutes` : value;
}

export const settings = ({ workflow, changes }) => html`
  <p class="back"><a href="/w/${workflow.id}">${workflow.name}</a></p>
  <h1>Settings</h1>
  <p class="line">A change counts from the next step that starts. You can take every change back.</p>
  <section class="setting"><h2>${workflow.on ? "It's switched on" : "It's switched off"}</h2>
    ${button("set", workflow.on ? "Switch it off" : "Switch it on", { workflow: workflow.id, field: "on", value: JSON.stringify(!workflow.on) })}</section>
  <section class="setting"><h2>${workflow.at ? `It starts every day at ${workflow.at}` : "It only starts by hand"}</h2>
    <div class="row"><form data-do="time" data-workflow="${workflow.id}"><label>Every day at<input type="time" name="value" value="${workflow.at ?? "07:30"}" required></label><button>Save the time</button></form>
    ${workflow.at && button("set", "Only by hand", { workflow: workflow.id, field: "at", value: "null" })}</div></section>
  <section class="each"><h2>Steps</h2>${workflow.steps.map(
    (step) => html`<details data-key="${step.id}"><summary>${step.title}</summary>
      <form data-do="step" data-workflow="${workflow.id}" data-step="${step.id}">
        ${step.by === "agent" ? html`<label>What the agent should do<textarea name="instructions" rows="4" data-was="${step.instructions}">${step.instructions}</textarea></label>` : html`<p class="line">This step is fixed code, so there is nothing to tell it.</p>`}
        <div class="row"><label>Tries before it asks you<input type="number" name="tries" min="1" max="5" value="${step.tries}" data-was="${step.tries}" required></label>
        <label>Time limit in minutes<input type="number" name="limitMinutes" min="1" max="720" value="${step.limitMinutes}" data-was="${step.limitMinutes}" required></label></div>
        <button class="main">Save</button></form></details>`,
  )}</section>
  ${changes.length > 0 && html`<details data-key="history"><summary>What you changed so far</summary><ul class="changes">${changes.map(
    (change) => html`<li data-key="${change.id}" class="${change.undoneAt && "undone"}"><b>${FIELDS[change.field]}: ${valueOf(change)}</b>
      <span class="line">${workflow.steps.find(({ id }) => id === change.step)?.title ?? (change.workflow ? "the whole workflow" : "all workflows")}, ${ago(change.at)}</span>
      ${change.undoneAt ? html`<span class="line">taken back</span>` : button("undo", "Take it back", { change: change.id })}</li>`,
  )}</ul></details>`}`;

const ruleItem = (rule) => html`<li data-key="${rule.id}" class="rule ${rule.undoneAt && "undone"}"><h2>${rule.text}</h2>
  <p class="line">${rule.workflow === null ? "All workflows" : `${rule.workflowName ?? rule.workflow}${rule.stepTitle ? `, at "${rule.stepTitle}"` : ""}`}. ${ruleLine(rule)}</p>
  ${!rule.undoneAt && button("undo", "Take it back", { change: rule.id })}</li>`;

export function rules({ rules: all, workflows }) {
  const active = all.filter((rule) => !rule.undoneAt);
  const old = all.filter((rule) => rule.undoneAt);
  return html`<p class="back"><a href="/">All workflows</a></p>
  <h1>Rules</h1>
  <p class="line">Agents follow these in every run, from the next step that starts.</p>
  <form class="add" data-do="rule"><label>New rule<textarea name="value" rows="2" maxlength="500" required placeholder="For example: keep every sentence under ten words"></textarea></label>
    <div class="row"><label>For<select name="workflow"><option value="">All workflows</option>${workflows.map(({ id, name }) => html`<option value="${id}">${name}</option>`)}</select></label><button class="main">Add the rule</button></div></form>
  ${active.length > 0 ? html`<ul class="rules">${active.map(ruleItem)}</ul>` : html`<p class="empty">There are no rules yet.</p>`}
  ${old.length > 0 && html`<details data-key="old"><summary>Rules you took back</summary><ul class="rules">${old.map(ruleItem)}</ul></details>`}`;
}

const cancel = button("close", "Cancel");

export const chooseDialog = ({ workflow }) => html`<h2 id="dialog-title">What should happen?</h2>
  <ul class="choices">${workflow.choices.map((choice) => html`<li>${button("start", choice.title, { workflow: workflow.id, choice: choice.id })}</li>`)}</ul>
  <div class="row">${cancel}</div>`;

export const onceDialog = ({ run: shown, step }) => html`<h2 id="dialog-title">Do "${step.title}" twice?</h2>
  <p>It already worked in this run, and it's meant to happen only once. If it posts or sends something, that will happen a second time.</p>
  <div class="row">${button("redo", "Yes, do it twice", { kind: "main", run: shown.id, step: step.id })}${cancel}</div>`;

/** Earlier steps are offered too, because a check often fails over work that another step did. */
export function changeDialog({ run: shown, step }) {
  const agents = shown.steps.slice(0, shown.steps.indexOf(step) + 1).filter((item) => item.by === "agent" && item.attempt > 0);
  const target = agents.at(-1);
  const copy = (label, kind) => button("copy", label, { kind, run: shown.id, step: step.id });
  if (!target) {
    return html`<h2 id="dialog-title">This step is fixed code</h2><p>There is no agent here that could follow your words. Claude Code can change the code: copy this note and paste it there.</p>
      <div class="row">${copy("Copy the note", "main")}${cancel}</div>`;
  }
  return html`<h2 id="dialog-title">What should be different?</h2>
  <form data-do="save-change" data-run="${shown.id}">
    <textarea name="text" rows="3" maxlength="500" required autofocus aria-labelledby="dialog-title" placeholder="For example: keep the sentences short"></textarea>
    <label>Which step is it about<select name="step">${agents.map((item) => html`<option value="${item.id}" ${item === target && html`selected`}>${item.title}</option>`)}</select></label>
    <fieldset><legend>For how long</legend>
      <label class="pick"><input type="radio" name="scope" value="once" checked>Only this time</label>
      <label class="pick"><input type="radio" name="scope" value="step">Always, in this step</label>
      <label class="pick"><input type="radio" name="scope" value="workflow">Always, in all steps of "${shown.name}"</label>
      <label class="pick"><input type="radio" name="scope" value="all">Always, in every workflow</label></fieldset>
    <div class="row"><button class="main" value="now">Save and do it again</button><button class="later" value="later">Save for next time</button>${cancel}</div>
    ${step.by === "code" && html`<p class="line">"${step.title}" itself is fixed code. If the code is wrong, ${copy("copy a note for Claude Code", "link")}.</p>`}
  </form>`;
}

export const locked = html`<h1>This browser isn't connected yet</h1>
  <p>Start Coppicer from its command again. If it's already running, the command only opens a page that works.</p>`;

export const missing = html`<h1>There is nothing here</h1><p><a href="/">Go to all workflows</a></p>`;
