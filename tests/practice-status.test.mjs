// Tests the status announced during the timed phase of training.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Practice } from "../js/practice.js";
import { practiceStatus } from "../js/practice-status.js";

test("the screen reader announcement omits the changing error count", () => {
  const practice = new Practice({
    measures: [{ start: 0, length: 2, number: "1", source: 0 }],
    notes: [
      { onset: 0, offset: 1, pitch: 60, hand: "R" },
      { onset: 1, offset: 2, pitch: 62, hand: "R" },
    ],
    tempos: [{ at: 0, bpm: 60 }],
    end: 2,
  }, { mode: "train", allowedErrors: 0.5 });
  practice.play();
  practice.press(60);
  practice.release(60);
  practice.press(62);
  practice.release(62);
  practice.tick(1);
  practice.tick(4);
  const before = practiceStatus(practice, null);

  practice.press(61);
  const after = practiceStatus(practice, null);
  assert.notEqual(after.detail, before.detail);
  assert.equal(after.announcement, before.announcement);
});
