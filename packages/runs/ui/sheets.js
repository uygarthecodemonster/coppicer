// The pages and dialogs that are read and filled in: settings, rules and questions.
import { html } from "./html.js";
import { icon } from "./icons.js";
import { button, isOpen, key } from "./parts.js";
import { ago, count, daily, ruleLine } from "./words.js";

const FIELDS = { rule: "Rule", on: "Switched", at: "Starts", instructions: "Instructions", tries: "Tries", limitMinutes: "Time limit" };
const SETTING = "setting:";
const settingOf = ({ settings }, { field }) => settings.find(({ id }) => SETTING + id === field);
const fieldName = (workflow, change) => FIELDS[change.field] ?? settingOf(workflow, change)?.title ?? "A setting that is gone";
function valueOf(workflow, { field, value }) {
  if (field.startsWith(SETTING)) {
    const setting = settingOf(workflow, { field });
    if (typeof value === "boolean") return value ? "on" : "off";
    return `${setting?.options.find(({ id }) => id === value)?.title ?? value}${setting?.unit ? ` ${setting.unit}` : ""}`;
  }
  if (field === "on") return value ? "on" : "off";
  if (field === "at") return value ? daily(value) : "only by hand";
  return field === "limitMinutes" ? `${value} minutes` : value;
}

const HIDE = "It leaves the first page and stops starting by itself. You can bring it back at any time.";
const DELETE = "The workflow goes away for good, with all its runs and what they made.";

const worker = (step) => (step.model ? `Claude, ${step.model}${step.tools.length > 0 ? `, may use ${step.tools.join(", ")}` : ", without tools"}${step.folders?.length > 0 ? ` in ${step.folders.join(", ")}` : ""}` : step.by === "agent" ? "Agent" : "Code");

/** A field for each start of the day, and an empty one for another. Its key changes with the times, so what was typed into it doesn't stay. */
export const times = (at) => {
  const all = at?.split(", ") ?? ["07:30"];
  return html`${all.map((time, i) => html`<label data-key="${i}">${i ? "and at" : "Every day at"} <input type="time" name="value" value="${time}" ${!i && "required"}></label>`)}<label data-key="more ${at}">and at <input type="time" name="value" value=""></label>`;
};

/** What the workflow itself lets the operator adjust. `data-was` is how a field knows that it changed. */
const dialFields = {
  switch: ({ value }) => html`<input type="checkbox" role="switch" name="value" ${value && "checked"}>`,
  number: ({ value, min, max, unit }) => html`<input type="number" name="value" min="${min}" max="${max}" step="any" value="${value}" required>${unit && html`<i>${unit}</i>`}`,
  choice: ({ value, options }) => html`<select name="value">${options.map((option) => html`<option value="${option.id}" ${option.id === value && "selected"}>${option.title}</option>`)}</select>`,
  times: ({ title, value }) => html`${[...value.split(", "), ""].map((time, i) => html`<input type="time" name="value" data-key="${i} ${value}" value="${time}" aria-label="${title} ${i + 1}" ${!i && "required"}>`)}`,
};
const dial = (setting) => {
  const inside = html`<span><b>${setting.title}</b>${setting.about && html`<em>${setting.about}</em>`}</span><span class="field">${dialFields[setting.kind](setting)}</span>`;
  const data = html`class="dial" data-key="${setting.id} ${setting.value}" data-setting="${setting.id}" data-kind="${setting.kind}" data-was="${JSON.stringify(setting.value)}"`;
  return setting.kind === "times" ? html`<div ${data}>${inside}</div>` : html`<label ${data}>${inside}</label>`;
};
export const dials = ({ id, settings: all }) => all.length > 0 && html`<section class="plate dials"><h2>What you can adjust</h2>
  <form data-do="settings" data-workflow="${id}">${all.map(dial)}<div class="row"><button class="main">Save</button></div></form></section>`;

export const settings = ({ workflow, hidden, changes }, name) => html`<div class="sheet">
  <h1>${workflow.name}: settings</h1>
  <p class="lead">A change counts from the next step that starts. You can take every change back.</p>
  ${hidden && html`<section class="plate"><ul class="changes"><li><div><b>It's hidden</b><p>It isn't on the first page and doesn't start by itself.</p></div>${button("hide", "Bring it back", { kind: "main", sign: "eye", workflow: workflow.id, on: "no" })}</li></ul></section>`}
  ${dials(workflow)}
  <section class="plate pair"><div><h2>${workflow.on ? "It's switched on" : "It's switched off"}</h2>
    ${button("set", workflow.on ? "Switch it off" : "Switch it on", { workflow: workflow.id, field: "on", value: JSON.stringify(!workflow.on) })}</div>
  <div><h2>${workflow.at ? `It starts ${daily(workflow.at, workflow.weekday)}` : workflow.after ? `It starts when ${name(workflow.after)} is done` : "It only starts by hand"}</h2>
    <div class="row"><form class="row" data-do="time" data-workflow="${workflow.id}">${times(workflow.at)}<button>Save</button></form>
    ${workflow.at && button("set", "No fixed time", { workflow: workflow.id, field: "at", value: "null" })}</div></div></section>
  <section class="plate each"><h2>The team</h2>${workflow.steps.map(
    (step) => html`<details data-key="${step.id}"><summary><b>${step.title}</b><span>${step.role}</span><em>${worker(step)}</em></summary>
      <form data-do="step" data-workflow="${workflow.id}" data-step="${step.id}">
        ${step.by === "agent" ? html`<label>What it should do<textarea name="instructions" rows="4" data-was="${step.instructions}">${step.instructions}</textarea></label>` : html`<p>This step is fixed code, so there is nothing to tell it.</p>`}
        <div class="row"><label>Tries before it asks for help <input type="number" name="tries" min="1" max="5" value="${step.tries}" data-was="${step.tries}" required></label>
        <label>Time limit in minutes <input type="number" name="limitMinutes" min="1" max="720" value="${step.limitMinutes}" data-was="${step.limitMinutes}" required></label>
        <button class="main">Save</button></div></form></details>`,
  )}</section>
  ${workflow.saves.length > 0 && html`<section class="plate"><h2>Its work goes to GitHub</h2><p>A commit after each step, and a push when the run ends.</p><ul class="changes">${workflow.saves.map((folder) => html`<li data-key="${folder}"><div><b>${folder}</b></div></li>`)}</ul></section>`}
  ${changes.length > 0 && html`<section class="plate"><h2>What you changed</h2><ul class="changes">${changes.map(
    (change) => html`<li data-key="${change.id}" class="${change.undoneAt && "undone"}"><div><b>${fieldName(workflow, change)}: ${valueOf(workflow, change)}</b>
      <p>${workflow.steps.find(({ id }) => id === change.step)?.title ?? (change.workflow ? "The whole team" : "All workflows")}, ${ago(change.at)}</p></div>
      ${change.undoneAt ? html`<em>taken back</em>` : button("undo", "Take it back", { change: change.id })}</li>`,
  )}</ul></section>`}
  <section class="plate"><h2>You don't need it any more?</h2><ul class="changes">
    ${!hidden && html`<li><div><b>Hide it</b><p>${HIDE}</p></div>${button("hide", "Hide it", { sign: "eye-off", workflow: workflow.id, on: "yes" })}</li>`}
    <li><div><b>Delete it</b><p>${DELETE}</p></div>${button("ask-delete", "Delete it", { kind: "danger", sign: "trash", workflow: workflow.id })}</li></ul></section></div>`;

const ruleItem = (rule) => html`<li data-key="${rule.id}" class="${rule.undoneAt && "undone"}"><div><b>${rule.text}</b>
  <p>${rule.workflow === null ? "All workflows" : `${rule.workflowName ?? rule.workflow}${rule.stepTitle ? `, ${rule.stepTitle}` : ""}`}. ${ruleLine(rule)}</p></div>
  ${!rule.undoneAt && button("undo", "Take it back", { change: rule.id })}</li>`;

export function rules({ rules: all, workflows }) {
  const active = all.filter((rule) => !rule.undoneAt);
  const old = all.filter((rule) => rule.undoneAt);
  return html`<div class="sheet"><h1>Rules</h1>
  <p class="lead">Agents follow these in every run, from the next step that starts. One rule is built in: finished work is committed after each step and pushed to GitHub when the run ends.</p>
  <form class="plate" data-do="rule"><label>New rule<textarea name="value" rows="2" maxlength="500" required placeholder="For example: keep every sentence under ten words"></textarea></label>
    <div class="row"><label>For <select name="workflow"><option value="">all workflows</option>${workflows.map(({ id, name }) => html`<option value="${id}">${name}</option>`)}</select></label><button class="main">Add the rule</button></div></form>
  ${active.length > 0 ? html`<section class="plate"><ul class="changes">${active.map(ruleItem)}</ul></section>` : html`<p class="empty">There are no rules yet.</p>`}
  ${old.length > 0 && html`<details data-key="old"><summary>Rules you took back</summary><ul class="changes">${old.map(ruleItem)}</ul></details>`}</div>`;
}

const cancel = button("cancel", "Cancel");

/** Asks once more. `action` is the button of the page that would do it. */
export const sureDialog = ({ text, label, action, data }) => html`<h2 id="dialog-title">${text}</h2>
  <div class="row">${button(action, label, { kind: action === "stop" ? "danger" : "main", hot: "Enter", ...data })}${cancel}</div>`;

export const chooseDialog = ({ workflow }) => html`<h2 id="dialog-title">What should happen?</h2>
  <ul class="choices">${workflow.choices.map((choice, index) => html`<li>${button("start", choice.title, { hot: String(index + 1), workflow: workflow.id, choice: choice.id })}</li>`)}</ul>
  <div class="row">${cancel}</div>`;

const atWork = ({ name, run }) => html`<h2 id="dialog-title">${name} is at work</h2><p>Stop it first. Then you can hide or delete it.</p>
  <div class="row">${button("stop", "Stop it", { kind: "danger", sign: "power", run: run.id })}${cancel}</div>`;

export const awayDialog = (workflow) => workflow.run && isOpen(workflow.run) ? atWork(workflow) : html`<h2 id="dialog-title">What should happen to ${workflow.name}?</h2>
  <ul class="choices">
    <li>${button("hide", html`<b>Hide it</b>${HIDE}`, { sign: "eye-off", hot: "1", workflow: workflow.id, on: "yes" })}</li>
    <li>${button("ask-delete", html`<b>Delete it</b>${DELETE}`, { sign: "trash", hot: "2", workflow: workflow.id })}</li></ul>
  <div class="row">${cancel}</div>`;

/** `gone` means that only its old runs are left. */
export const deleteDialog = (workflow) => workflow.run && isOpen(workflow.run) ? atWork(workflow) : html`<h2 id="dialog-title">Delete ${workflow.name} for good?</h2>
  <p>This deletes ${workflow.gone ? "" : "its folder with all its programs, your rules and settings for it, and "}${workflow.runs > 0 ? `${count(workflow.runs, "run")} with everything they made` : "its place in the list"}. You can't get it back.</p>
  <div class="row">${button("delete", "Delete it for good", { kind: "danger", sign: "trash", workflow: workflow.id })}${!workflow.gone && button("hide", "Hide it instead", { sign: "eye-off", workflow: workflow.id, on: "yes" })}${cancel}</div>`;

export const onceDialog = ({ run, step }) => html`<h2 id="dialog-title">Do "${step.title}" twice?</h2>
  <p>It already worked in this run, and it's meant to happen only once. If it posts or sends something, that will happen a second time.</p>
  <div class="row">${button("redo", "Yes, do it twice", { kind: "main", run: run.id, step: step.id })}${cancel}</div>`;

/** Every step whose work is in what this one got, itself included. */
function sources(run, step) {
  const found = new Set([step.id]);
  for (let size = 0; size !== found.size; ) {
    size = found.size;
    for (const other of run.steps) if (found.has(other.id)) for (const need of other.needs) found.add(need);
  }
  return run.steps.filter((other) => found.has(other.id));
}

/** Earlier steps are offered too, because a check often fails over work that another step did. */
export function changeDialog({ run, step }) {
  const agents = sources(run, step).filter((item) => item.by === "agent" && item.attempt > 0);
  const blamed = run.backs.findLast((back) => back.from === step.id)?.to;
  const target = agents.find((item) => item.id === blamed) ?? (agents.includes(step) ? step : agents.at(-1));
  const copy = (label, kind) => button("copy", label, { kind, run: run.id, step: step.id });
  if (!target) {
    return html`<h2 id="dialog-title">This step is fixed code</h2><p>There is no agent here that could follow your words. Claude Code can change the code: copy this note and paste it there.</p>
      <div class="row">${copy("Copy the note", "main")}${cancel}</div>`;
  }
  return html`<h2 id="dialog-title">What should be different?</h2>
  <form data-do="save-change" data-run="${run.id}">
    <textarea name="text" rows="3" maxlength="500" required autofocus aria-labelledby="dialog-title" placeholder="For example: keep the sentences short"></textarea>
    <label>Which agent is it about <select name="step">${agents.map((item) => html`<option value="${item.id}" ${item === target && html`selected`}>${item.title}</option>`)}</select></label>
    <fieldset><legend>For how long</legend>
      <label class="pick"><input type="radio" name="scope" value="once" checked>Only this time</label>
      <label class="pick"><input type="radio" name="scope" value="step">Always, for this agent</label>
      <label class="pick"><input type="radio" name="scope" value="workflow">Always, for the whole team of "${run.name}"</label>
      <label class="pick"><input type="radio" name="scope" value="all">Always, in every workflow</label></fieldset>
    <div class="row"><button class="main" value="now">Save and do it again</button><button class="later" value="later">Save for next time</button>${cancel}</div>
    ${step.by === "code" && html`<p>"${step.title}" itself is fixed code. If the code is wrong, ${copy("copy a note for Claude Code", "bare")}.</p>`}
  </form>`;
}

/** The command bar. Its list is made again with every letter. */
export const barDialog = html`<label class="query">${icon("search", 18)}<input type="text" id="bar-text" role="combobox" aria-expanded="true" aria-controls="bar-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Find an agent, start something, or type what should change"></label>
  <ul id="bar-list" role="listbox" aria-label="Commands"></ul>`;

export const barList = (commands, at) => commands.length === 0 ? html`<li class="empty">Nothing fits. Type four letters or more to make it a rule.</li>` : commands.map((command, index) => html`${command.group !== commands[index - 1]?.group && html`<li class="group" role="presentation">${command.group}</li>`}
  <li role="option" id="bar-${index}" class="${index === at && "on"}" aria-selected="${index === at}" data-pick="${index}">${command.sign ? icon(command.sign) : html`<i></i>`}<b>${command.label}</b><span>${command.hint}</span>${command.hot && key(command.hot)}</li>`);

const KEYS = [
  ["Everywhere", [["Ctrl K", "Find or do anything"], ["w", "Small window that stays on top"], [" ", "Go to the next thing that needs you"], ["h", "Hold or continue everything"], ["u", "Rules"], ["g", "The Moon or the flat map"], ["j", "Next team or agent"], ["k", "Previous team or agent, or skip a stuck one"]]],
  ["In a run", [["c", "Who is at work"], ["f", "Who passes to whom"], ["0", "Show everybody"], ["l", "Live log"], ["d", "Data in and out"], ["v", "Result"], ["o", "Orders"], ["Escape", "Back to everyone"]]],
  ["Commands", [["p", "Pause or go on"], ["x", "Stop the run"], ["m", "Message the agent"], ["e", "Change something"], ["r", "Do it again"], ["t", "Play the run again"], ["n", "Back to now"]]],
];
export const keysDialog = html`<h2 id="dialog-title">Keys</h2><div class="keys">${KEYS.map(([title, list]) => html`<section><h3>${title}</h3><dl>${list.map(([hot, what]) => html`<div><dt>${key(hot)}</dt><dd>${what}</dd></div>`)}</dl></section>`)}</div><div class="row">${button("cancel", "Close", { kind: "main" })}</div>`;

export const locked = html`<div class="sheet"><h1>This browser isn't connected yet</h1>
  <p>Start Coppicer from its command again. If it's already running, the command only opens a page that works.</p></div>`;

export const missing = html`<div class="sheet"><h1>There is nothing here</h1><p><a class="button" href="/">Go to all workflows</a></p></div>`;
