// Turns a MusicXML document into what practising needs: the notes with their times, hands and fingers, the measures,
// the tempos, and the clefs and keys in force. Repeats are written out, so the measures stand in the order in which they
// are played. All times are in quarter notes from the start of the piece.

import { number, tempoOf } from "./musicxml.js";
import { playOrder, readMarks, writeOut } from "./repeats.js";

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const DEFAULT_TEMPO = 120; // quarter notes per minute
const GRACE_DURATION = 0.125; // nominal quarter-note length for keyboard highlight; does not advance measure time
const RIGHT = "R";
const LEFT = "L";

/** Also returns `xml`, the score with only its piano part and an id on every note, for the engraver. */
export function parseScore(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("This file is not a readable MusicXML score.");
  if (doc.documentElement.tagName !== "score-partwise") {
    throw new Error(`Expected a score-partwise MusicXML file, but found <${doc.documentElement.tagName}>.`);
  }
  const order = playOrder(readMarks([...doc.querySelectorAll("score-partwise > part")]));
  const parts = keepPianoParts(doc);
  if (order.some((source, i) => source !== i)) for (const part of parts) writeOut(part, order);
  const grandStaff = parts.length === 1;
  const raw = { notes: [], lengths: [], numbers: [], tempos: [], clefs: [], keys: [] };
  parts.forEach((part, i) => {
    readPart(part, raw, (staff) => (grandStaff ? staff - 1 : i));
  });
  if (!raw.notes.length) throw new Error("This score has no notes to practise.");

  const measures = []; // source: the place of the measure in the file, where repeated measures stand once
  let start = 0;
  raw.lengths.forEach((length, i) => {
    measures.push({ start, length, number: raw.numbers[i], source: order[i] ?? i });
    start += length;
  });
  const toTime = ({ measure, at }) => measures[measure].start + at;
  const notes = mergeTies(raw.notes.map((n) => ({ ...n, onset: toTime(n), offset: toTime(n) + n.duration })));
  const timed = (list) => list.map((c) => ({ ...c, at: toTime(c) })).sort((a, b) => a.at - b.at);
  const tempos = timed(raw.tempos);
  if (!tempos.length || tempos[0].at > 0) tempos.unshift({ at: 0, bpm: DEFAULT_TEMPO });
  return {
    title: doc.querySelector("work-title, movement-title")?.textContent.trim() ?? "",
    xml: new XMLSerializer().serializeToString(doc),
    staves: grandStaff ? number(parts[0], "staves", 1) : parts.length,
    notes,
    measures,
    tempos,
    clefs: timed(raw.clefs),
    keys: timed(raw.keys),
    end: start,
  };
}

/** The part with two staves or, without one, the first two parts, as some scores give each hand its own part. */
function keepPianoParts(doc) {
  const parts = [...doc.querySelectorAll("score-partwise > part")];
  const grand = parts.find((p) => number(p, "staves", 1) >= 2);
  const kept = grand ? [grand] : parts.slice(0, 2);
  const ids = new Set(kept.map((p) => p.id));
  for (const p of parts) if (!ids.has(p.id)) p.remove();
  for (const p of doc.querySelectorAll("part-list > score-part")) if (!ids.has(p.id)) p.remove();
  for (const g of doc.querySelectorAll("part-list > part-group")) g.remove();
  return kept;
}

function readPart(part, raw, staffIndex) {
  let divisions = 1;
  let beats = 4;
  let unit = 1; // quarter notes in the lower number of the time signature
  [...part.querySelectorAll(":scope > measure")].forEach((element, measure) => {
    let time = 0;
    let longest = 0;
    let chordStart = 0;
    let graceOrder = 0;
    for (const el of element.children) {
      const duration = number(el, ":scope > duration", 0) / divisions;
      if (el.tagName === "attributes") {
        divisions = number(el, "divisions", divisions);
        beats = number(el, "beats", beats);
        unit = 4 / number(el, "beat-type", 4 / unit);
        readSignatures(el, raw, { measure, at: time }, staffIndex);
      } else if (el.tagName === "direction" || el.tagName === "sound") {
        const bpm = tempoOf(el);
        if (bpm) raw.tempos.push({ measure, at: time, bpm });
      } else if (el.tagName === "backup") {
        time -= duration;
        graceOrder = 0;
      } else if (el.tagName === "forward") {
        time += duration;
        graceOrder = 0;
      } else if (el.tagName === "note") {
        const id = `note-${part.id}-${raw.notes.length}-${measure}`.replace(/[^\w-]/g, "_");
        el.setAttribute("id", id);
        const inChord = Boolean(el.querySelector(":scope > chord"));
        const isGrace = Boolean(el.querySelector(":scope > grace"));
        if (isGrace) {
          if (!inChord || !graceOrder) graceOrder++;
          if (el.querySelector(":scope > pitch") && !el.querySelector(":scope > cue")) {
            const staff = staffIndex(number(el, ":scope > staff", 1));
            raw.notes.push({
              id,
              measure,
              at: time,
              duration: GRACE_DURATION,
              pitch: pitchOf(el),
              hand: staff ? LEFT : RIGHT,
              grace: graceOrder,
              ...marksOf(el),
            });
          }
          continue;
        }
        graceOrder = 0;
        const at = inChord ? chordStart : time;
        chordStart = at;
        if (!inChord) time += duration;
        if (el.querySelector(":scope > pitch") && !el.querySelector(":scope > cue")) {
          const staff = staffIndex(number(el, ":scope > staff", 1));
          raw.notes.push({ id, measure, at, duration, pitch: pitchOf(el), hand: staff ? LEFT : RIGHT, grace: 0, ...marksOf(el) });
        }
      }
      longest = Math.max(longest, time);
    }
    raw.lengths[measure] = Math.max(raw.lengths[measure] ?? 0, longest || beats * unit); // a measure may be empty
    raw.numbers[measure] ??= element.getAttribute("number") ?? String(measure + 1);
  });
}

function readSignatures(attributes, raw, place, staffIndex) {
  for (const clef of attributes.querySelectorAll("clef")) {
    raw.clefs.push({
      ...place,
      staff: staffIndex(Number(clef.getAttribute("number") ?? 1)),
      sign: clef.querySelector("sign").textContent,
      line: number(clef, "line", 0),
      octave: number(clef, "clef-octave-change", 0),
    });
  }
  const fifths = number(attributes, "key fifths", null);
  if (fifths !== null) raw.keys.push({ ...place, fifths });
}

function pitchOf(note) {
  const step = STEPS[note.querySelector("pitch > step").textContent];
  return 12 * (number(note, "pitch > octave", 4) + 1) + step + Math.round(number(note, "pitch > alter", 0));
}

function marksOf(note) {
  const ties = [...note.querySelectorAll(":scope > tie")].map((t) => t.getAttribute("type"));
  const finger = note.querySelector("fingering")?.textContent.match(/[1-5]/)?.[0] ?? "";
  return { finger, tieStart: ties.includes("start"), tieStop: ties.includes("stop") };
}

/** Grace notes (1, 2, ...) precede principal notes (0) at the same beat. */
const graceRank = (grace) => (grace ? grace : Infinity);

/** Joins tied notes into one, which keeps the ids of all of them. */
function mergeTies(notes) {
  notes.sort((a, b) => a.onset - b.onset || graceRank(a.grace) - graceRank(b.grace) || a.pitch - b.pitch);
  const open = new Map();
  const merged = [];
  for (const { id, onset, offset, pitch, hand, finger, grace, tieStart, tieStop } of notes) {
    if (grace) {
      merged.push({ ids: [id], onset, offset, pitch, hand, finger, grace });
      continue;
    }
    const key = `${hand}${pitch}`;
    let note = tieStop ? open.get(key) : undefined;
    open.delete(key);
    if (note && Math.abs(note.offset - onset) < 1e-4) {
      note.offset = offset;
      note.ids.push(id);
    } else {
      note = { ids: [id], onset, offset, pitch, hand, finger, grace: 0 };
      merged.push(note);
    }
    if (tieStart) open.set(key, note);
  }
  return merged;
}
