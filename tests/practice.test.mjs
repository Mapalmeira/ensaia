// Tests of the practice rules. Run with: node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { LEARN, PERFORM, PLAY, Practice } from "../js/practice.js";

const FRAME = 0.02; // s

/** A piece in 4/4 at 60 quarters per minute, so that one quarter lasts one second. notes: [onset, pitch, hand, grace]. */
function piece(notes, measureCount = 2) {
  return {
    notes: notes.map(([onset, pitch, hand = "R", grace = 0]) => ({
      ids: [`${onset}-${pitch}`],
      onset,
      offset: onset + (grace ? 0.125 : 1),
      pitch,
      hand,
      finger: "",
      grace,
    })),
    measures: Array.from({ length: measureCount }, (_, i) => ({ start: i * 4, length: 4 })),
    tempos: [{ at: 0, bpm: 60 }],
    end: measureCount * 4,
  };
}

const SCALE = [[0, 60], [1, 62], [2, 64], [3, 65], [4, 67], [5, 69], [6, 71], [7, 72]];
const LONG_SCALE = Array.from({ length: 16 }, (_, i) => [i, 60 + i]); // four bars

function start(notes, options, measureCount) {
  const practice = new Practice(piece(notes, measureCount), { mode: "train", sectionSize: 1, ...options });
  practice.play();
  return practice;
}

function run(practice, seconds) {
  for (let t = 0; t < seconds; t += FRAME) practice.tick(FRAME);
}

function strike(practice, pitch) {
  const verdict = practice.press(pitch);
  practice.release(pitch);
  return verdict;
}

/** Plays every note of the current section in time, from the count-in on, except the pitches in `skip`. */
function performSection(practice, skip = []) {
  const { sectionIndex, section, steps } = practice;
  const pending = steps.slice(section.from, section.to);
  while (practice.playing && practice.phase === PERFORM && practice.sectionIndex === sectionIndex && !practice.rest) {
    practice.tick(FRAME);
    if (pending.length && practice.position >= pending[0].onset) {
      for (const pitch of pending.shift().keys.keys()) if (!skip.includes(pitch)) strike(practice, pitch);
    }
  }
}

function learnSection(practice) {
  for (const { keys } of practice.steps.slice(practice.section.from, practice.section.to)) {
    for (const pitch of keys.keys()) strike(practice, pitch);
  }
  while (practice.playing && practice.phase === LEARN) practice.tick(FRAME);
}

test("learning waits at a note until it is played", () => {
  const practice = start(SCALE);
  strike(practice, 60);
  run(practice, 5);
  assert.equal(practice.position, 1);
});

test("a wrong key does not move the music on", () => {
  const practice = start(SCALE);
  assert.equal(strike(practice, 61), "wrong");
  assert.equal(practice.next, 0);
});

test("a right note counts only after the wrong key is released", () => {
  const practice = start(SCALE);
  practice.press(61);
  practice.press(60);
  assert.equal(practice.next, 0);
  practice.release(61);
  assert.equal(practice.next, 1);
});

test("a wrong key released during a pause does not block the music", () => {
  const practice = start(SCALE);
  practice.press(61);
  practice.pause();
  practice.release(61);
  practice.play();
  strike(practice, 60);
  assert.equal(practice.next, 1);
});

test("a right note still held counts on resuming, once the wrong key was released during the pause", () => {
  const practice = start(SCALE);
  practice.press(61);
  practice.press(60);
  practice.pause();
  practice.release(61);
  assert.equal(practice.next, 0);
  practice.play();
  assert.equal(practice.next, 1);
});

test("a chord needs all its notes", () => {
  const practice = start([[0, 60], [0, 64], [1, 62]]);
  practice.press(60);
  assert.equal(practice.next, 0);
  practice.press(64);
  assert.equal(practice.next, 1);
});

test("notes of a chord struck far apart do not add up", () => {
  const practice = start([[0, 60], [0, 64], [1, 62]]);
  strike(practice, 60);
  run(practice, 1);
  strike(practice, 64);
  assert.equal(practice.next, 0);
});

test("a repeated note must be struck again", () => {
  const practice = start([[0, 60], [1, 60]]);
  practice.press(60);
  run(practice, 3);
  assert.equal(practice.next, 1);
});

test("a learned section is repeated in time after a count-in", () => {
  const practice = start(SCALE);
  learnSection(practice);
  assert.equal(practice.phase, PERFORM);
  assert.equal(practice.sectionIndex, 0);
  assert.equal(practice.countdown, 3);
});

test("a section performed well leads to the next one", () => {
  const practice = start(SCALE);
  learnSection(practice);
  performSection(practice);
  assert.deepEqual([...practice.passed], [0]);
  assert.equal(practice.phase, LEARN);
  assert.equal(practice.sectionIndex, 1);
});

test("errors within the limit are forgiven", () => {
  const practice = start(SCALE, { allowedErrors: 0.25 });
  learnSection(practice);
  performSection(practice, [62]);
  assert.equal(practice.sectionIndex, 1);
});

test("missing the only note fails a one-note section", () => {
  const practice = start([[0, 60]], { allowedErrors: 0.3 }, 1);
  learnSection(practice);
  performSection(practice, [60]);
  run(practice, 2);
  assert.equal(practice.phase, LEARN);
});

test("too many errors return to the start of the same section", () => {
  const practice = start(SCALE, { allowedErrors: 0.25 });
  learnSection(practice);
  performSection(practice, [60, 62, 64]);
  run(practice, 2);
  assert.equal(practice.phase, LEARN);
  assert.equal(practice.sectionIndex, 0);
  assert.equal(practice.next, 0);
});

/** Learns the first section and performs it up to a position, which may lie in the count-in, without playing. */
function performUntil(position, notes = SCALE, options = {}) {
  const practice = start(notes, options);
  learnSection(practice);
  while (practice.position < position) practice.tick(FRAME);
  return practice;
}

test("extra notes count as errors when the music does not wait", () => {
  const practice = performUntil(0);
  assert.equal(strike(practice, 60), "right");
  assert.equal(strike(practice, 90), "wrong");
  assert.equal(practice.errors, 1);
});

test("a wrong key struck instead of the right one is a single error", () => {
  const practice = performUntil(0, SCALE, { allowedErrors: 0.25 });
  assert.equal(strike(practice, 61), "wrong");
  run(practice, 0.5);
  assert.equal(practice.missed, 1);
  assert.equal(practice.errors, 1);
});

for (const [name, position] of [["before", -0.33], ["after", 0.3]]) {
  test(`a note struck a little ${name} its time is right`, () => {
    const practice = performUntil(position);
    assert.equal(strike(practice, 60), "right");
    run(practice, 0.5);
    assert.equal(practice.errors, 0);
  });
}

test("slow music leaves more time for each note", () => {
  const practice = performUntil(-0.3, SCALE, { speed: 0.25 }); // 1.2 s early
  assert.equal(strike(practice, 60), "right");
});

test("a repeated note played late does not pass for the next one", () => {
  const practice = performUntil(0.2, [[0, 60], [0.25, 60], [0.5, 60], [4, 62]]);
  for (let i = 0; i < 3; i++) {
    assert.equal(strike(practice, 60), "right");
    run(practice, 0.25);
  }
  assert.equal(practice.errors, 0);
});

test("a section whose notes were all played ends on time", () => {
  const practice = performUntil(3.9, [[3.9, 60], [4, 62]]);
  strike(practice, 60);
  run(practice, 0.14);
  assert.equal(practice.sectionIndex, 1);
});

test("the last section ends the piece", () => {
  const practice = start(SCALE.slice(0, 4), {}, 1);
  learnSection(practice);
  performSection(practice);
  assert.equal(practice.finished, true);
  assert.equal(practice.playing, false);
});

test("sections without notes are skipped", () => {
  const practice = start([[0, 60], [8, 62]], {}, 3);
  learnSection(practice);
  performSection(practice);
  assert.equal(practice.sectionIndex, 2);
});

test("only the chosen hand is required", () => {
  const practice = start([[0, 60, "R"], [0, 40, "L"], [1, 62, "R"]], { hands: "R" });
  strike(practice, 60);
  assert.equal(practice.next, 1);
});

test("training goes to the note nearest to the position", () => {
  const practice = start(SCALE);
  practice.goTo(5.8);
  assert.equal(practice.position, 6);
  assert.equal(practice.next, 6);
});

test("a section started within a bar ends at the same point, as many bars later as chosen", () => {
  const practice = start(LONG_SCALE, { sectionSize: 2 }, 4);
  practice.goTo(2);
  assert.deepEqual([practice.section.start, practice.section.end], [2, 10]);
});

test("a section started near the end of the piece ends with it", () => {
  const practice = start(LONG_SCALE, { sectionSize: 2 }, 4);
  practice.goTo(10);
  assert.equal(practice.section.end, 16);
});

test("a section started within a bar is performed from the same note", () => {
  const practice = start(SCALE);
  practice.goTo(2);
  learnSection(practice);
  assert.equal(practice.phase, PERFORM);
  assert.equal(practice.startAt, 2);
});

test("training goes on where a section started within a bar ends", () => {
  const practice = start(LONG_SCALE, {}, 4);
  practice.goTo(2);
  learnSection(practice);
  performSection(practice);
  assert.equal(practice.phase, LEARN);
  assert.equal(practice.section.start, 6);
});

test("too many errors return to the note where the section was started", () => {
  const practice = start(SCALE);
  practice.goTo(2);
  learnSection(practice);
  performSection(practice, [64, 65, 67, 69]);
  run(practice, 2);
  assert.equal(practice.phase, LEARN);
  assert.equal(practice.position, 2);
});

test("a section of the piece is passed only when all its notes were performed", () => {
  const practice = start(LONG_SCALE, {}, 4);
  practice.goTo(2);
  for (let i = 0; i < 2; i++) {
    learnSection(practice);
    performSection(practice);
  }
  assert.deepEqual([...practice.passed], [1]);
});

test("a new section size keeps the note where the section starts", () => {
  const practice = start(LONG_SCALE, {}, 4);
  practice.goTo(2);
  practice.configure({ sectionSize: 2 });
  assert.deepEqual([practice.section.start, practice.section.end], [2, 10]);
});

test("switching hands clears marks from the previous attempt", () => {
  const marks = new Map();
  const practice = new Practice(piece([[0, 48, "L"], [0, 60]]), { mode: "train" }, {
    onMark: (notes, state) => {
      for (const note of notes) {
        if (state) marks.set(note.pitch, state);
        else marks.delete(note.pitch);
      }
    },
  });
  practice.play();
  strike(practice, 48);
  strike(practice, 60);
  assert.equal(marks.size, 2);

  practice.configure({ hands: "R" });
  assert.equal(marks.size, 0);
});

test("a section chosen on the map starts with its rests", () => {
  const practice = start([[0, 60], [3.5, 62], [6, 64]]);
  practice.goToSection(1);
  assert.equal(practice.position, 4);
});

test("a note held from before the section is not asked for", () => {
  const score = piece([[0, 40, "L"], [2, 60]]);
  score.notes[0].offset = 4;
  const practice = new Practice(score, { mode: "train" });
  practice.goTo(2);
  assert.deepEqual(practice.targets().map((t) => t.pitch), [60]);
});

test("a key pressed during a pause changes nothing", () => {
  const practice = start(SCALE);
  practice.goTo(2);
  practice.pause();
  assert.equal(strike(practice, 64), "free");
  run(practice, 1);
  assert.deepEqual([practice.position, practice.next], [2, 2]);
});

test("a piece opened to play through has a current section", () => {
  const practice = new Practice(piece(SCALE), { mode: "play" });
  assert.equal(practice.sectionIndex, 0);
});

test("a hand without notes leaves nothing to play", () => {
  const practice = start(SCALE, { hands: "L" });
  assert.equal(practice.playing, false);
  assert.deepEqual(practice.targets(), []);
});

test("the count-in goes from 3 to 0 and then disappears", () => {
  const practice = start(SCALE, { mode: "play" });
  const shown = [];
  for (let t = 0; t < 5; t += FRAME) {
    if (shown.at(-1) !== practice.countdown) shown.push(practice.countdown);
    practice.tick(FRAME);
  }
  assert.deepEqual(shown, [3, 2, 1, 0, null]);
});

for (const speed of [0.25, 0.5, 1]) {
  test(`the count-in lasts four seconds at speed ${speed}`, () => {
    const practice = start(SCALE, { mode: "play", speed });
    let seconds = 0;
    for (; practice.countdown !== null; seconds += FRAME) practice.tick(FRAME);
    assert.ok(Math.abs(seconds - 4) < 2 * FRAME, `${seconds} s`);
  });
}

test("changing the speed during the count-in does not change its length", () => {
  const practice = start(SCALE, { mode: "play" });
  run(practice, 2);
  practice.configure({ speed: 0.25 });
  run(practice, 1.5);
  assert.equal(practice.countdown, 0);
  run(practice, 0.6);
  assert.equal(practice.countdown, null);
});

test("the music follows the tempo marks of the score", () => {
  const score = { ...piece(SCALE), tempos: [{ at: 0, bpm: 60 }, { at: 4, bpm: 120 }] };
  const practice = new Practice(score, { mode: "play" });
  practice.play();
  const pace = () => {
    const { position } = practice;
    run(practice, 0.5);
    return Math.round((practice.position - position) * 10) / 10;
  };
  while (practice.position < 1) practice.tick(FRAME);
  assert.equal(pace(), 0.5);
  while (practice.position < 5) practice.tick(FRAME);
  assert.equal(pace(), 1);
});

test("the count-in takes the tempo of the section that follows", () => {
  const score = { ...piece(SCALE), tempos: [{ at: 0, bpm: 60 }, { at: 4, bpm: 120 }] };
  const practice = new Practice(score, { mode: "play" });
  practice.goTo(4);
  practice.play();
  assert.equal(practice.tempo, 120);
});

test("speed scales the pace of the music", () => {
  const practice = start(SCALE, { mode: "play", speed: 0.5 });
  const before = practice.position;
  run(practice, 2);
  assert.ok(Math.abs(practice.position - before - 1) < 0.05);
});

test("a paused piece does not move", () => {
  const practice = start(SCALE, { mode: "play" });
  practice.pause();
  const { position } = practice;
  run(practice, 1);
  assert.equal(practice.position, position);
});

test("playing through does not mark notes as missed for someone who only watches", () => {
  const marks = [];
  const practice = new Practice(piece(SCALE), { mode: "play" }, { onMark: (_, state) => marks.push(state) });
  practice.play();
  run(practice, 14);
  assert.equal(practice.phase, PLAY);
  assert.equal(practice.finished, true);
  assert.deepEqual(marks, []);
});

test("switching from train to play through while playing starts with a count-in", () => {
  const practice = start(SCALE, { mode: "train" });
  practice.configure({ mode: "play" });
  assert.equal(practice.phase, PLAY);
  assert.equal(practice.countdown, 3);
});

const WITH_GRACE = [[0, 62, "R", 1], [0, 64, "R", 0], [1, 65, "R", 0]];

test("learning requires the grace note before its principal note", () => {
  const practice = start(WITH_GRACE, {}, 1);
  assert.equal(strike(practice, 64), "wrong");
  assert.equal(practice.next, 0);
  assert.equal(strike(practice, 62), "right");
  assert.equal(practice.next, 1);
  assert.equal(strike(practice, 64), "right");
  assert.equal(practice.next, 2);
});

test("learning shows only the grace note as target before advancing to the principal note", () => {
  const practice = start(WITH_GRACE, {}, 1);
  assert.deepEqual(practice.targets().map((t) => t.pitch), [62]);
  strike(practice, 62);
  assert.deepEqual(practice.targets().map((t) => t.pitch), [64]);
});

test("a grace note held legato into its principal note does not block learning", () => {
  const practice = start(WITH_GRACE, {}, 1);
  practice.press(62);
  assert.equal(practice.next, 1);
  practice.press(64);
  assert.equal(practice.next, 2);
});

test("skipping a grace note in perform mode counts as a missed error", () => {
  const practice = start(WITH_GRACE, {}, 1);
  learnSection(practice);
  performSection(practice, [62]);
  assert.equal(practice.missed, 1);
});

test("playing a grace note and its principal note in perform mode counts no errors", () => {
  const practice = start(WITH_GRACE, {}, 1);
  learnSection(practice);
  performSection(practice);
  assert.equal(practice.errors, 0);
  assert.deepEqual([...practice.passed], [0]);
});

test("a grace note at a barline belongs to the section that starts there", () => {
  const practice = start([[0, 60], [4, 62, "R", 1], [4, 64, "R", 0]], {}, 2);
  assert.equal(practice.sections[0].count, 1);
  assert.equal(practice.sections[1].count, 2);
});

test("multiple sequential grace notes are stepped in order before the principal note", () => {
  const practice = start([[0, 60, "R", 1], [0, 62, "R", 2], [0, 64, "R", 0]], {}, 1);
  assert.deepEqual(practice.steps.map((s) => [...s.keys.keys()]), [[60], [62], [64]]);
});
