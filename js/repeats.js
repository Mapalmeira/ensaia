// Writes out the repeats of a score, so that its measures stand in the order in which they are played: repeat signs,
// first and second endings, D.C., D.S., Fine and Coda.

import { tempoOf } from "./musicxml.js";

const MAX_GROWTH = 20; // times that a score may grow, a guard against marks that contradict each other
const JUMPS = ["dacapo", "dalsegno", "tocoda", "fine", "segno", "coda"]; // attributes of <sound>
const WORDS = {
  dacapo: /^\s*(d\.\s?c\.|da capo)/i,
  dalsegno: /^\s*(d\.\s?s\.|dal segno)/i,
  tocoda: /^\s*to coda/i,
  fine: /^\s*fine\.?\s*$/i,
};

// ------------------------------------------------------------------------------ order

/**
 * Indices of the measures in the order in which they are played. Each measure is described by its marks, all optional:
 * forward and backward (repeat signs; backward is the number of times to play, or true for two), endings (the numbers
 * of the bracket above it), segno, coda, tocoda, fine, dacapo and dalsegno.
 */
export function playOrder(measures) {
  const order = [];
  const segno = measures.findIndex((m) => m.segno);
  const coda = measures.findLastIndex((m) => m.coda);
  const repeats = []; // open repeat signs, from outermost to innermost
  let implicitStart = 0; // where an unmarked repeat begins
  let jumped = false; // after D.C. or D.S. the repeats are not taken again
  let i = 0;
  while (i < measures.length && order.length < MAX_GROWTH * measures.length) {
    const { forward, backward, endings, ...marks } = measures[i];
    if (forward && !jumped && repeats.at(-1)?.start !== i) repeats.push({ start: i, pass: 1 });
    const repeat = repeats.at(-1);
    const pass = repeat?.pass ?? 1;
    const last = Math.max(typeof backward === "number" ? backward : 2, ...endingsAround(measures, i));
    const leavesEndings = endings?.length && !measures[i + 1]?.endings?.length;
    const skipped = endings?.length && !endings.includes(jumped ? last : pass);
    if (!skipped) {
      order.push(i);
      if (jumped && marks.fine) break;
      if (jumped && marks.tocoda && coda > i) {
        i = coda;
        continue;
      }
      if (backward && !jumped && pass < last) {
        if (repeat) repeat.pass++;
        else repeats.push({ start: implicitStart, pass: 2 });
        i = repeats.at(-1).start;
        continue;
      }
      if (!jumped && (marks.dacapo || (marks.dalsegno && segno >= 0))) {
        jumped = true;
        i = marks.dacapo ? 0 : segno;
        repeats.length = 0;
        continue;
      }
    }
    if (leavesEndings || (backward && !endings?.length)) {
      repeats.pop();
      if (!repeats.length) implicitStart = i + 1;
    }
    i++;
  }
  return order;
}

/** The numbers of all the endings next to each other around a measure. */
function endingsAround(measures, i) {
  const numbers = [];
  for (let k = i; measures[k]?.endings?.length; k--) numbers.push(...measures[k].endings);
  for (let k = i + 1; numbers.length && measures[k]?.endings?.length; k++) numbers.push(...measures[k].endings);
  return numbers;
}

// ------------------------------------------------------------------------------ marks

/** The marks of every measure, gathered from all parts, since some programs write them in one part only. */
export function readMarks(parts) {
  const marks = [];
  for (const part of parts) {
    let endings = [];
    [...part.querySelectorAll(":scope > measure")].forEach((measure, i) => {
      const mark = (marks[i] ??= { endings: [] });
      const ending = [...measure.querySelectorAll("barline > ending")];
      const opening = ending.find((e) => e.getAttribute("type") === "start");
      if (opening) endings = (opening.getAttribute("number").match(/\d+/g) ?? [1]).map(Number);
      if (endings.length) mark.endings = endings;
      for (const repeat of measure.querySelectorAll("barline > repeat")) {
        if (repeat.getAttribute("direction") === "forward") mark.forward = true;
        else mark.backward = Number(repeat.getAttribute("times")) || true;
      }
      if (mark.backward || ending.some((e) => e.getAttribute("type") !== "start")) endings = [];
      for (const el of measure.querySelectorAll("direction, sound")) for (const name of jumpsOf(el)) mark[name] = true;
    });
  }
  // two signs of the coda without words are the place to leave from and the place to go to
  const codas = marks.filter((m) => m.coda);
  if (codas.length > 1 && !marks.some((m) => m.tocoda)) {
    codas[0].tocoda = true;
    codas[0].coda = false;
  }
  return marks;
}

/** The names of the jump marks in a <direction> or <sound>. */
function jumpsOf(el) {
  const sound = el.tagName === "sound" ? el : el.querySelector("sound");
  const names = new Set(JUMPS.filter((name) => (sound?.getAttribute(name) ?? "no") !== "no"));
  for (const words of el.querySelectorAll("words")) {
    for (const [name, pattern] of Object.entries(WORDS)) if (pattern.test(words.textContent)) names.add(name);
  }
  if (el.querySelector("direction-type > segno") && !names.has("dalsegno")) names.add("segno");
  if (el.querySelector("direction-type > coda") && !names.has("tocoda")) names.add("coda");
  return [...names];
}

// ------------------------------------------------------------------------------ writing out

/** Rewrites a <part> so that its measures follow the order, without the marks that asked for it. */
export function writeOut(part, order) {
  const measures = [...part.querySelectorAll(":scope > measure")];
  const states = statesBefore(measures);
  const written = order.filter((i) => measures[i]).map((i, k, kept) => {
    const copy = measures[i].cloneNode(true);
    for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
    copy.removeAttribute("id");
    removeMarks(copy);
    if (k && i !== kept[k - 1] + 1) enter(copy, states[kept[k - 1] + 1], states[i]);
    return copy;
  });
  part.replaceChildren(...written);
}

function removeMarks(measure) {
  for (const barline of measure.querySelectorAll("barline")) {
    if (barline.querySelector("repeat, ending")) barline.remove();
  }
  for (const direction of measure.querySelectorAll(":scope > direction")) {
    if (!jumpsOf(direction).length) continue;
    const bpm = tempoOf(direction);
    if (bpm) direction.before(soundOf(measure, bpm));
    direction.remove();
  }
}

function soundOf(measure, bpm) {
  const sound = measure.ownerDocument.createElement("sound");
  sound.setAttribute("tempo", bpm);
  return sound;
}

/** The clefs, key, time, divisions and tempo in force before each measure, and after the last one. */
function statesBefore(measures) {
  let state = {};
  const states = [state];
  for (const measure of measures) {
    state = { ...state };
    for (const el of measure.children) {
      if (el.tagName === "attributes") for (const a of el.children) if (kindOf(a)) state[kindOf(a)] = a;
      const bpm = /^(direction|sound)$/.test(el.tagName) && tempoOf(el);
      if (bpm) state.tempo = bpm;
    }
    states.push(state);
  }
  return states;
}

/** A name for the attributes that stay in force, with the staff that they concern. */
function kindOf(attribute) {
  const staff = attribute.getAttribute("number") ?? "";
  return /^(divisions|key|time|clef)$/.test(attribute.tagName) ? attribute.tagName + (attribute.tagName === "clef" ? staff || 1 : staff) : null;
}

/** After a jump, states at the start of a measure what differs from the place where the music comes from. */
function enter(measure, from, wanted) {
  const same = (a, b) => a?.textContent.replace(/\s/g, "") === b?.textContent.replace(/\s/g, "");
  const attributes = measure.ownerDocument.createElement("attributes");
  const own = new Set();
  for (const el of measure.children) {
    if (/^(note|backup|forward)$/.test(el.tagName)) break;
    if (el.tagName !== "attributes") continue;
    for (const a of [...el.children]) {
      const kind = kindOf(a);
      if (!kind) continue;
      own.add(kind);
      if (same(a, from[kind])) a.remove(); // already in force
    }
  }
  for (const order of ["divisions", "key", "time", "clef"]) {
    for (const [kind, a] of Object.entries(wanted)) {
      if (kind.startsWith(order) && !own.has(kind) && !same(a, from[kind])) attributes.append(a.cloneNode(true));
    }
  }
  if (wanted.tempo && wanted.tempo !== from.tempo) measure.prepend(soundOf(measure, wanted.tempo));
  if (attributes.children.length) measure.prepend(attributes);
}
