// Small readers of MusicXML elements, shared by the modules that work on scores.

const BEAT_UNITS = { whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25 };

/** The number in the first element that matches the selector, or the fallback. */
export function number(parent, selector, fallback) {
  const value = parseFloat(parent.querySelector(selector)?.textContent);
  return Number.isFinite(value) ? value : fallback;
}

/** Quarter notes per minute given by a <direction> or <sound>, or null. */
export function tempoOf(el) {
  const sound = el.tagName === "sound" ? el : el.querySelector("sound[tempo]");
  const written = parseFloat(sound?.getAttribute("tempo"));
  if (written > 0) return written;
  const metronome = el.querySelector("metronome");
  if (!metronome) return null;
  const unit = BEAT_UNITS[metronome.querySelector("beat-unit")?.textContent] ?? 1;
  return number(metronome, "per-minute", 0) * unit * (metronome.querySelector("beat-unit-dot") ? 1.5 : 1) || null;
}
