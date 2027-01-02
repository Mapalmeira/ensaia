// Describes the current practice position and phase for the controls and screen reader.

import { LEARN } from "./practice.js";

/** The printed numbers of the bars of a section, such as "Bars 7–8, 5–6" where a repeat goes back. */
export function barsOf({ measures }) {
  const runs = [];
  for (const m of measures) {
    if (runs.at(-1)?.at(-1).source === m.source - 1) runs.at(-1).push(m);
    else runs.push([m]);
  }
  const names = runs.map((r) => (r.length > 1 ? `${r[0].number}–${r.at(-1).number}` : r[0].number));
  return `${measures.length > 1 ? "Bars" : "Bar"} ${names.join(", ")}`;
}

function describe(practice, preview, training) {
  const { phase, playing, rest, errors, allowed, finished, countdown } = practice;
  if (preview !== null) return [training ? barsOf(practice.sectionNear(preview)) : "", ""];
  if (!practice.steps.length) return ["This hand has no notes", "Choose the other one"];
  if (finished) return ["End of the piece", "Press start to go again"];
  if (!training) return ["", ""];
  const bars = barsOf(practice.section);
  if (rest && phase === LEARN) return [bars, "Every note found. Now in time"];
  if (rest) return [bars, "Too many errors. Once more from the start"];
  if (!playing) return [bars, "Press start. First find the notes, then play in time"];
  if (phase === LEARN) return [bars, "Find the highlighted keys. The music waits"];
  return [bars, countdown !== null ? "Get ready to play in time" : `In time. Errors: ${errors} of ${allowed} allowed`];
}

export function practiceStatus(practice, preview) {
  const { mode, speed } = practice.options;
  const training = mode === "train";
  const [headline, detail] = describe(practice, preview, training);
  const showSection = training && preview === null;
  const { start, end } = practice.section;
  return {
    headline,
    detail,
    // Announce phase and section changes without reading out every error.
    announcement: `${headline} ${detail.replace(/ Errors:.*/, "")}`.trim(),
    bounds: showSection ? [start, end] : [0, 0],
    active: showSection ? practice.sectionIndex : practice.sectionAt(preview ?? Math.max(0, practice.position)),
    pace: `${Math.round(speed * 100)}%  ♩ = ${Math.round(practice.tempo * speed)}`,
    passed: practice.passed,
    playing: practice.playing,
    training,
  };
}
