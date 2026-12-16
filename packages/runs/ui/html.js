// A few lines instead of a framework: templates that escape everything, and an
// update that changes only what is different, so that open sections, scroll
// positions, half-typed words and things on their way survive it.

class Safe {
  constructor(text) {
    this.text = text;
  }
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function show(value) {
  if (value instanceof Safe) return value.text;
  if (Array.isArray(value)) return value.map(show).join("");
  if (value === null || value === undefined || value === false) return "";
  return String(value).replace(/[&<>"']/g, (character) => ESCAPES[character]);
}

export const html = (strings, ...values) => new Safe(strings.reduce((text, part, index) => text + show(values[index - 1]) + part));

const alike = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && a.dataset?.key === b.dataset?.key;

function update(old, fresh) {
  if (old.nodeType !== Node.ELEMENT_NODE) {
    if (old.data !== fresh.data) old.data = fresh.data;
    return;
  }
  // A section the reader opened stays open, and what was placed by hand stays in its place.
  const kept = (name) => name === "style" || (name === "open" && old.nodeName === "DETAILS");
  for (const { name } of [...old.attributes]) if (!fresh.hasAttribute(name) && !kept(name)) old.removeAttribute(name);
  for (const { name, value } of fresh.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  // What a script of the page filled by itself, such as the light on the map, isn't ours to change.
  if (old.hasAttribute("data-own")) return;
  if (old.nodeName === "INPUT" || old.nodeName === "TEXTAREA") {
    // Words that are being typed are never replaced.
    if (old.value === old.defaultValue || old.value === fresh.defaultValue) old.value = fresh.defaultValue;
    old.defaultValue = fresh.defaultValue;
    return;
  }
  updateChildren(old, fresh);
}

function updateChildren(old, fresh) {
  let place = old.firstChild;
  for (const wanted of [...fresh.childNodes]) {
    let match = place;
    while (match && !alike(match, wanted)) match = match.nextSibling;
    if (!match) {
      old.insertBefore(wanted, place);
      continue;
    }
    while (place !== match) {
      const gone = place;
      place = place.nextSibling;
      gone.remove();
    }
    update(match, wanted);
    place = match.nextSibling;
  }
  while (place) {
    const gone = place;
    place = place.nextSibling;
    gone.remove();
  }
}

export function put(element, content) {
  const fresh = document.createElement(element.nodeName);
  fresh.innerHTML = show(content);
  updateChildren(element, fresh);
}
