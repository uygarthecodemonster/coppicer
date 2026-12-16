// Shows what agents pass on: lists of things as tables, things as fields, the rest as text.
import { html } from "./html.js";

const MAX_ROWS = 60;
const MAX_COLUMNS = 7;
const isThing = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function cell(value) {
  if (value === null || value === undefined || value === "") return html`<i class="none">none</i>`;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "object") return html`<code>${JSON.stringify(value)}</code>`;
  return String(value);
}

/** A table only helps where every field is short. */
const fitsTable = (rows) => rows.every((row) => Object.values(row).every((value) => (typeof value === "object" && value !== null ? JSON.stringify(value).length <= 40 : String(value).length <= 90)));

const spaced = (name) => name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

function table(rows) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].slice(0, MAX_COLUMNS);
  const numeric = new Set(columns.filter((column) => rows.every((row) => row[column] === null || typeof row[column] === "number")));
  return html`<div class="wide"><table><thead><tr>${columns.map((column) => html`<th class="${numeric.has(column) && "number"}">${spaced(column)}</th>`)}</tr></thead>
    <tbody>${rows.slice(0, MAX_ROWS).map((row) => html`<tr>${columns.map((column) => html`<td class="${numeric.has(column) && "number"}">${cell(row[column])}</td>`)}</tr>`)}</tbody></table></div>
    ${rows.length > MAX_ROWS && html`<p class="more">and ${rows.length - MAX_ROWS} more</p>`}`;
}

export function data(value, depth = 0) {
  if (Array.isArray(value)) {
    if (value.length === 0) return html`<p class="none">An empty list</p>`;
    if (value.every(isThing)) return fitsTable(value) || depth >= 3 ? table(value) : html`<ol class="things">${value.slice(0, MAX_ROWS).map((item) => html`<li>${data(item, depth + 1)}</li>`)}</ol>${value.length > MAX_ROWS && html`<p class="more">and ${value.length - MAX_ROWS} more</p>`}`;
    return html`<ul class="list">${value.slice(0, MAX_ROWS).map((item) => html`<li>${cell(item)}</li>`)}</ul>`;
  }
  if (isThing(value) && depth < 3) {
    return html`<dl>${Object.entries(value).map(([name, item]) => html`<div class="${typeof item === "object" && item !== null && "block"}"><dt>${spaced(name)}</dt><dd>${typeof item === "object" && item !== null ? data(item, depth + 1) : cell(item)}</dd></div>`)}</dl>`;
  }
  if (typeof value === "string") return html`<p class="text">${value}</p>`;
  return html`<p class="text">${cell(value)}</p>`;
}
