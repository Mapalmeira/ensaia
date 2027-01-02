// The rules of practising, without any drawing: where the music is, whether it waits, and which notes were right.
//
// "play" runs through the piece at the chosen speed. "train" goes section by section: in the learn phase the music
// waits for every note, and in the perform phase the section is repeated in time. Too many errors there send the
// player back to the learn phase of the same section.
//
// The piece is divided into sections of some bars each, but training may also start from any note. The section practised
// then has as many bars, counted from that note, and the next one starts where it ends.
//
// Positions are in quarter notes; the clock is in seconds.

export const PLAY = "play";
export const LEARN = "learn";
export const PERFORM = "perform";

const TOLERANCE = 0.35; // s that a note may be early or late when the music does not wait
const BEAT_TOLERANCE = 1 / 3; // quarter notes that it may be, if that is longer, as it is when the music is slow
const CHORD_SPREAD = 0.5; // s after which a released key no longer counts towards a chord
const PRESS_AHEAD = 0.12; // s before its time that a key is highlighted
const RELEASE_AHEAD = 0.06; // s before its end that a key loses the highlight, which separates repeated notes
const COUNT_IN = 4; // s before the music starts, at any speed, counted from 3 down to 0
const CATCH_UP = 10; // share of the remaining distance covered per second, when the player is ahead of the page
const PAUSE_AFTER_LEARN = 0.9; // s
const PAUSE_AFTER_FAILURE = 1.8; // s

const HIT = "hit";
const MISS = "miss";

export class Practice {
  /** onMark(notes, state) reports notes that became "hit", "miss" or null; onJump() a sudden change of position. */
  constructor(score, options, { onMark = () => {}, onJump = () => {} } = {}) {
    this.score = score;
    this.options = { mode: PLAY, hands: "both", speed: 1, sectionSize: 4, allowedErrors: 0.2, ...options };
    this.onMark = onMark;
    this.onJump = onJump;
    this.clock = 0;
    this.playing = false;
    this.pressed = new Map(); // pitch -> clock when it was pressed, for the keys that are down
    this.performed = new Set(); // indices of the steps in the sections performed well
    this.passed = new Set(); // indices of the sections of the piece whose steps were all performed well
    this.prepare();
    this.goTo(0);
  }

  // ------------------------------------------------------------------------------ steps and sections

  /** Changes some options. A new choice of notes or section size restarts the current section. */
  configure(options) {
    const before = this.options;
    this.options = { ...before, ...options };
    const changed = (name) => before[name] !== this.options[name];
    if (changed("hands") || changed("sectionSize")) {
      this.clearMarks(0, this.steps.length);
      this.performed.clear();
      this.passed.clear();
      this.prepare();
    }
    if (!changed("hands") && !changed("sectionSize") && !changed("mode")) return;
    if (this.finished) this.startFrom(0);
    else if (before.mode === "train") this.startFrom(this.section.start);
    else this.goTo(Math.max(this.startAt, this.position)); // it is before the start during the count-in
  }

  prepare() {
    const { hands, sectionSize } = this.options;
    this.notes = this.score.notes.filter((n) => hands === "both" || n.hand === hands);
    this.steps = []; // the notes that start together: {onset, grace, keys: Map(pitch -> notes), results: Map(pitch -> state)}
    for (const note of this.notes) {
      const grace = note.grace ?? 0;
      let step = this.steps.at(-1);
      if (!step || note.onset - step.onset > 1e-4 || step.grace !== grace) {
        step = { onset: note.onset, grace, keys: new Map(), results: new Map() };
        this.steps.push(step);
      }
      step.keys.set(note.pitch, [...(step.keys.get(note.pitch) ?? []), note]);
    }
    this.sections = this.score.measures.filter((_, i) => i % sectionSize === 0).map((m) => this.sectionFrom(m.start));
  }

  /** The section that starts at a position and ends at the same point of the bar, as many bars later as chosen. */
  sectionFrom(start) {
    const { measures } = this.score;
    const first = measures.findLastIndex((m) => m.start <= start + 1e-4);
    const beyond = measures[first + this.options.sectionSize];
    const last = measures.at(-1);
    const end = beyond ? beyond.start + Math.min(start - measures[first].start, beyond.length) : last.start + last.length;
    const [from, to] = [this.stepAt(start), this.stepAt(end)];
    const count = this.steps.slice(from, to).reduce((sum, s) => sum + s.keys.size, 0);
    return { start, end, from, to, count, measures: measures.slice(first).filter((m) => m.start < end - 1e-4) };
  }

  /** The section that training would go through from the note nearest to a position. */
  sectionNear(position) {
    return this.sectionFrom(this.nearestNote(position));
  }

  /** Onset of the note nearest to a position. The start of the piece stays as it is, with any rests before the music. */
  nearestNote(position) {
    if (position <= 0 || !this.steps.length) return 0;
    const near = this.stepAt(position);
    const [before, after] = [this.steps[near - 1], this.steps[near]];
    return (!after || (before && position - before.onset < after.onset - position) ? before : after).onset;
  }

  /** Index of the first step at or after a position. */
  stepAt(position) {
    const i = this.steps.findIndex((s) => s.onset >= position - 1e-4);
    return i < 0 ? this.steps.length : i;
  }

  sectionAt(position) {
    const i = this.sections.findIndex((s) => position < s.end - 1e-4);
    return i < 0 ? this.sections.length - 1 : i;
  }

  /** Index of the section of the piece in which the current one starts. */
  get sectionIndex() {
    return this.sectionAt(this.section.start);
  }

  get allowed() {
    return Math.floor(this.section.count * this.options.allowedErrors);
  }

  /** A wrong key struck instead of the right one, or the right one far too early, is one slip, not two errors. */
  get errors() {
    return Math.max(this.missed, this.extra);
  }

  /** Quarter notes that a note may be early or late. */
  get tolerance() {
    return Math.max(TOLERANCE * this.rate, BEAT_TOLERANCE);
  }

  /** Quarter notes per second now. */
  get rate() {
    return (this.tempo * this.options.speed) / 60;
  }

  get tempo() {
    // the count-in already goes at the pace of the music that follows it
    const at = this.phase === LEARN ? this.position : Math.max(this.position, this.startAt ?? 0);
    let { bpm } = this.score.tempos[0];
    for (const t of this.score.tempos) if (t.at <= at + 1e-4) bpm = t.bpm;
    return bpm;
  }

  // ------------------------------------------------------------------------------ moving around

  /** Moves to the note nearest to a position. */
  goTo(position) {
    this.startFrom(this.nearestNote(position));
  }

  goToSection(index) {
    this.startFrom(this.sections[index].start);
  }

  startFrom(start) {
    this.finished = false;
    this.section = this.sectionFrom(start);
    if (!this.steps.length) {
      this.moveTo(0);
      this.finish();
    } else if (this.options.mode === "train") {
      this.learn(start);
    } else {
      this.clearMarks(0, this.steps.length);
      this.runFrom(PLAY, start, this.steps.length);
      if (this.playing) this.countIn();
    }
  }

  play() {
    if (!this.steps.length) return;
    if (this.finished) this.startFrom(0);
    if (this.phase === PERFORM) this.perform();
    else if (this.phase === PLAY) {
      this.runFrom(PLAY, this.position <= this.startAt ? this.startAt : this.position, this.steps.length);
      this.countIn();
    }
    this.playing = true;
    if (this.phase === LEARN) this.checkStep();
  }

  pause() {
    this.playing = false;
  }

  /** Starts to learn the section that starts at a position, or the first one after it that has notes. */
  learn(start) {
    if (this.stepAt(start) === this.steps.length) {
      this.finish();
      return;
    }
    let section = this.sectionFrom(start);
    while (!section.count) section = this.sectionFrom(section.end);
    this.section = section;
    this.phase = LEARN;
    this.rest = 0;
    this.missed = this.extra = 0;
    this.next = this.section.from;
    this.hits = new Map(); // pitch -> clock, the keys of the next step already struck
    this.wrongKeys = new Set(); // wrong keys still down
    this.clearMarks(this.section.from, this.section.to);
    this.moveTo(this.section.start);
    for (const pitch of this.steps[this.next].keys.keys()) {
      const at = this.pressed.get(pitch);
      if (this.playing && at !== undefined && (this.clock - at) * this.rate <= this.tolerance) this.hits.set(pitch, at);
    }
    this.checkStep();
  }

  perform() {
    this.clearMarks(this.section.from, this.section.to);
    this.runFrom(PERFORM, this.section.start, this.section.to);
    this.countIn();
  }

  /** Starts a phase in which the music does not wait, judging the steps from `start` up to the index `to`. */
  runFrom(phase, start, to) {
    this.phase = phase;
    this.rest = 0;
    this.missed = this.extra = 0; // notes not played in time, and keys struck that match no note
    this.startAt = start;
    this.next = this.stepAt(start); // the first step that may still be played
    this.to = to;
    this.heard = false;
    this.lead = 0; // seconds left of the count-in
    this.moveTo(start);
  }

  countIn() {
    this.lead = COUNT_IN;
    this.moveTo(this.startAt - this.lead * this.rate);
  }

  moveTo(position) {
    const jumped = Math.abs(position - (this.position ?? position)) > 0.5;
    this.position = position;
    if (jumped) this.onJump();
  }

  finish() {
    this.finished = true;
    this.playing = false;
  }

  // ------------------------------------------------------------------------------ time

  tick(seconds) {
    if (!this.playing) return;
    this.clock += seconds;
    if (this.phase === LEARN) this.tickLearn(seconds);
    else if (!this.rest) this.tickInTime(seconds);
    if (this.rest) {
      this.rest = Math.max(0, this.rest - seconds);
      if (!this.rest) this.phase === LEARN ? this.perform() : this.learn(this.section.start);
    }
  }

  tickLearn(seconds) {
    const { from, to, start } = this.section;
    const reached = this.next > from ? this.steps[this.next - 1].onset : start;
    const target = this.next < to ? this.steps[this.next].onset : reached;
    const advance = this.rate * seconds;
    const catchUp = Math.max(0, reached - this.position) * Math.min(1, CATCH_UP * seconds);
    this.position = Math.min(target, this.position + Math.max(advance, catchUp));
  }

  tickInTime(seconds) {
    if (this.lead > 0) {
      // measured from the start, so that a change of speed does not change the length of the count-in
      this.lead -= seconds;
      this.position = this.startAt - this.lead * this.rate;
      return;
    }
    this.position += this.rate * seconds;
    while (this.next < this.to) {
      const step = this.steps[this.next];
      if (step.results.size < step.keys.size && step.onset + this.tolerance >= this.position) break;
      this.next++;
      for (const pitch of step.keys.keys()) {
        if (step.results.has(pitch)) continue;
        // someone who only watches the score go by makes no mistakes
        if (this.phase === PERFORM || this.heard) this.judge(step, pitch, MISS);
        if (this.phase === PERFORM) this.countError("missed");
      }
      if (this.rest) return;
    }
    const end = this.phase === PERFORM ? this.section.end : this.score.end;
    if (this.next < this.to || this.position < end) return;
    if (this.phase === PLAY) {
      this.finish();
    } else {
      this.pass();
      this.learn(this.section.end);
    }
  }

  /** Records that the current section was performed well, and which sections of the piece that completes. */
  pass() {
    for (let i = this.section.from; i < this.section.to; i++) this.performed.add(i);
    for (const [index, { from, to }] of this.sections.entries()) {
      const steps = Array.from({ length: to - from }, (_, i) => from + i);
      if (steps.length && steps.every((i) => this.performed.has(i))) this.passed.add(index);
    }
  }

  // ------------------------------------------------------------------------------ keys

  /** A key went down. Returns the verdict on it: "right", "wrong" or "free" when nothing was expected. */
  press(pitch) {
    this.pressed.set(pitch, this.clock);
    if (!this.playing || this.rest) return "free";
    return this.phase === LEARN ? this.pressLearn(pitch) : this.pressInTime(pitch);
  }

  release(pitch) {
    this.pressed.delete(pitch);
    // a key released during a pause is no longer down either, but the music moves on only when it resumes
    if (this.phase === LEARN && this.wrongKeys.delete(pitch) && this.playing) this.checkStep();
  }

  pressLearn(pitch) {
    const step = this.steps[this.next];
    const right = step.keys.has(pitch);
    if (right) this.hits.set(pitch, this.clock);
    else this.wrongKeys.add(pitch);
    this.checkStep();
    return right ? "right" : "wrong";
  }

  /** Moves on when every key of the step was struck, more or less together, and no wrong key is down. */
  checkStep() {
    if (this.next >= this.section.to || this.wrongKeys.size) return;
    const step = this.steps[this.next];
    for (const pitch of step.keys.keys()) {
      const at = this.hits.get(pitch);
      if (at === undefined || (!this.pressed.has(pitch) && this.clock - at > CHORD_SPREAD)) return;
    }
    for (const pitch of step.keys.keys()) this.judge(step, pitch, HIT);
    this.hits.clear();
    this.next++;
    if (this.next === this.section.to) this.rest = PAUSE_AFTER_LEARN;
  }

  pressInTime(pitch) {
    this.heard = true;
    const window = this.tolerance;
    let outside = false; // it belongs to a neighbouring section
    for (const [i, step] of this.steps.entries()) {
      if (Math.abs(step.onset - this.position) > window || !step.keys.has(pitch) || step.results.has(pitch)) continue;
      if (i < this.next || i >= this.to) {
        outside = true;
        continue;
      }
      // the first one and not the nearest, or a repeated note played late would pass for the next one
      this.judge(step, pitch, HIT);
      return "right";
    }
    if (outside || this.position < this.startAt - window) return "free";
    if (this.phase === PERFORM) this.countError("extra");
    return "wrong";
  }

  /** kind: "missed" or "extra". */
  countError(kind) {
    this[kind]++;
    if (this.errors > this.allowed) this.rest = PAUSE_AFTER_FAILURE;
  }

  judge(step, pitch, state) {
    step.results.set(pitch, state);
    this.onMark(step.keys.get(pitch), state);
  }

  clearMarks(from, to) {
    for (const step of this.steps.slice(from, to)) {
      for (const pitch of step.results.keys()) this.onMark(step.keys.get(pitch), null);
      step.results.clear();
    }
  }

  // ------------------------------------------------------------------------------ what to show

  /** The notes whose keys should be pressed now, or kept down when `held`. */
  targets() {
    if (this.finished || this.rest) return [];
    if (this.phase === LEARN) {
      const step = this.steps[this.next];
      const now = step.onset;
      const held = this.notes
        // a note from before the section was never struck, so there is nothing to keep down
        .filter((n) => !n.grace && n.onset >= this.section.start - 1e-4 && n.onset < now - 1e-4 && n.offset > now + 1e-4)
        .map((n) => ({ ...n, held: true }));
      const current = [...step.keys.values()].flat().map((n) => ({ ...n, held: this.hits.has(n.pitch) }));
      return [...held, ...current];
    }
    const from = this.position + PRESS_AHEAD * this.rate;
    const until = this.position + RELEASE_AHEAD * this.rate;
    const targets = [];
    // this runs in every frame, so only the notes that sound now are copied
    for (let i = this.stepAt(this.startAt); i < this.to && this.steps[i].onset <= from; i++) {
      for (const [pitch, notes] of this.steps[i].keys) {
        for (const n of notes) if (n.offset > until) targets.push({ ...n, held: this.steps[i].results.get(pitch) === HIT });
      }
    }
    return targets;
  }

  /** The number of the count-in to show, from 3 to 0, or null once the music has started. */
  get countdown() {
    if (!this.playing || this.phase === LEARN || this.rest || this.lead <= 0) return null;
    return Math.ceil(this.lead - 1e-4) - 1;
  }
}
