// The command bar: everything the operator can do or go to, found by typing.
// It only makes lists. What a command does is named in `data`, like on a button.
import { villagesOf } from "./moon/teams.js";
import { isOpen } from "./parts.js";
import { needPath, nextLine, runState } from "./words.js";

const go = (path) => ({ do: "go", path });

/** What can be done from every page. */
export function everywhere(home) {
  const name = (id) => home.workflows.find((workflow) => workflow.id === id)?.name ?? id;
  const needs = home.needs.filter(needPath).flatMap((need) => {
    const question = need.kind === "question" ? need.ask.question : need.kind === "claude" ? need.question : null;
    const open = { group: "Needs you", label: question ?? `${need.title ?? need.name} is stuck`, hint: need.name, sign: question ? "hand" : "octagon-x", data: go(needPath(need)) };
    const answers = need.kind === "question" && !need.ask.pick ? need.ask.options.map((option) => ({ group: "Needs you", label: `Answer: ${option}`, hint: need.title, sign: "check", data: { do: "answer", run: need.run, step: need.step, ask: need.ask.key, choice: option } })) : [];
    return [open, ...answers];
  });
  const workflows = home.workflows.flatMap((workflow) => {
    const { run, choices } = workflow;
    const start = choices.length > 0 ? { do: "choose", workflow: workflow.id } : { do: "start", workflow: workflow.id };
    return [
      { group: "Workflows", label: workflow.name, hint: run && isOpen(run) ? runState(run.state) : nextLine(workflow, name), sign: "workflow", data: go(`/w/${workflow.id}`) },
      run && isOpen(run) ? { group: "Workflows", label: `Stop ${workflow.name}`, hint: "", sign: "power", data: { do: "stop", run: run.id } } : { group: "Workflows", label: `Start ${workflow.name}`, hint: "", sign: "play", data: start },
      { group: "Workflows", label: `Settings of ${workflow.name}`, hint: "Times, instructions, tries", sign: "sliders", data: go(`/w/${workflow.id}/settings`) },
      { group: "Workflows", label: `Hide or delete ${workflow.name}`, hint: "", sign: "trash", data: { do: "put-away", workflow: workflow.id } },
    ];
  });
  const projects = villagesOf(home).filter(({ project }) => project).map(({ project, sub }) => ({ group: "Projects", label: project, hint: sub, sign: "network", data: go(`/p/${encodeURIComponent(project)}`) }));
  const away = home.away.flatMap(({ id, name: label, gone }) => [
    !gone && { group: "Hidden", label: `Bring back ${label}`, hint: "", sign: "eye", data: { do: "hide", workflow: id, on: "no" } },
    { group: "Hidden", label: `Delete ${label}`, hint: gone ? "Only its old runs are left" : "", sign: "trash", data: { do: "ask-delete", workflow: id } },
  ]).filter(Boolean);
  const agents = home.workflows.filter(({ run }) => run).flatMap(({ name: team, run, nodes }) => nodes.map((node) => ({ group: "Agents", label: node.title, hint: [node.role, team].filter(Boolean).join(", "), sign: "bot", data: go(`/r/${run.id}/${node.id}`) })));
  const sessions = (home.claude?.sessions ?? []).map(({ name: label, project, path, state }) => ({ group: "Claude Code", label, hint: [project, state !== "closed" && runState(state)].filter(Boolean).join(", "), sign: "bot", data: go(path) }));
  return [
    ...needs, ...projects, ...workflows, ...agents, ...sessions, ...away,
    { group: "Coppicer", label: "All workflows", hint: "The first page", sign: "network", data: go("/") },
    { group: "Coppicer", label: "The base", hint: "Every project in one line", sign: "workflow", data: go("/base") },
    { group: "Coppicer", label: "Rules", hint: "What agents follow in every run", sign: "book-open", hot: "u", data: go("/rules") },
    { group: "Coppicer", label: home.hold ? "Continue all" : "Hold all", hint: home.hold ? "Everything goes on" : "Every workflow waits", sign: home.hold ? "play" : "pause", hot: "h", data: { do: "hold", on: home.hold ? "no" : "yes" } },
    { group: "Coppicer", label: "The Moon or the flat map", hint: "The other way to look at everything", sign: "globe", hot: "g", data: { do: "world" } },
    { group: "Coppicer", label: "Small window", hint: "Stays on top of other programs", sign: "small-window", hot: "w", data: { do: "small" } },
    { group: "Coppicer", label: "Close Coppicer", hint: "Open runs go on at the next start", sign: "power", data: { do: "quit" } },
    { group: "Coppicer", label: "All keys", hint: "", sign: "keyboard", hot: "?", data: { do: "keys" } },
  ];
}

/** Whatever was typed can also be said to an agent, or kept as a rule. */
export function sayings(text, view) {
  const words = text.trim();
  if (words.length < 4) return [];
  const said = words.length > 60 ? `${words.slice(0, 59)}…` : words;
  const listens = view?.step && !view.run.watched && !view.past && view.step.by === "agent" && view.step.state === "working";
  return [
    listens && { group: "Say it", label: `Tell ${view.step.title}: “${said}”`, hint: "Right now", sign: "send", data: { do: "tell", run: view.run.id, step: view.step.id, text: words } },
    view && !view.run.watched && { group: "Say it", label: `Rule for ${view.run.name}: “${said}”`, hint: "From the next step on", sign: "book-open", data: { do: "rule", workflow: view.run.workflow, text: words } },
    { group: "Say it", label: `Rule for all workflows: “${said}”`, hint: "From the next step on", sign: "book-open", data: { do: "rule", text: words } },
  ].filter(Boolean);
}

/** How well one word fits a text: the start of it counts most, the middle of a word least. */
function fits(text, word) {
  const at = text.indexOf(word);
  if (at === -1) return 0;
  if (at === 0) return 4;
  return text.includes(` ${word}`) ? 3 : 1;
}

/** The commands that fit every typed word, the best first. Without words, all of them in their own order. */
export function found(list, typed) {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return list;
  return list
    .map((command, place) => {
      const [label, hint] = [command.label.toLowerCase(), `${command.hint ?? ""} ${command.group}`.toLowerCase()];
      const scores = words.map((word) => Math.max(fits(label, word) * 2, fits(hint, word)));
      return { command, place, score: scores.includes(0) ? 0 : scores.reduce((sum, score) => sum + score, 0) + 1 / label.length };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.place - b.place)
    .map(({ command }) => command);
}
