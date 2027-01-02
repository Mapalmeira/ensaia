// Tests of the order in which repeated measures are played. Run with: node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { playOrder } from "../js/repeats.js";

// [what it shows, the marks of each measure, the measures played, counted from 0]
const CASES = [
  ["no marks", [{}, {}, {}], "0 1 2"],
  ["a repeat between two signs", [{}, { forward: true }, { backward: true }, {}], "0 1 2 1 2 3"],
  ["nested repeats", [{ forward: true }, { forward: true }, { backward: true }, { backward: true }], "0 1 2 1 2 3 0 1 2 1 2 3"],
  ["nested repeats with alternate endings", [{ forward: true }, { forward: true }, { endings: [1], backward: true }, { endings: [2] }, { backward: true }], "0 1 2 1 3 4 0 1 2 1 3 4"],
  ["a repeat from the start of the piece", [{}, { backward: true }, {}], "0 1 0 1 2"],
  ["a repeat of one measure", [{}, { forward: true, backward: true }, {}], "0 1 1 2"],
  ["a repeat that starts where the last one ended", [{ backward: true }, { backward: true }], "0 0 1 1"],
  ["a repeat played three times", [{ backward: 3 }, {}], "0 0 0 1"],
  ["first and second endings", [{ forward: true }, { endings: [1], backward: true }, { endings: [2] }, {}], "0 1 0 2 3"],
  ["endings of two measures", [{}, { endings: [1] }, { endings: [1], backward: true }, { endings: [2] }, { endings: [2] }, {}], "0 1 2 0 3 4 5"],
  ["a first ending shared by two passes", [{}, { endings: [1, 2], backward: true }, { endings: [3] }], "0 1 0 1 0 2"],
  ["a second ending without a bracket", [{}, { endings: [1], backward: true }, {}, {}], "0 1 0 2 3"],
  ["two repeats with endings", [{}, { endings: [1], backward: true }, { endings: [2] }, { forward: true }, { endings: [1], backward: true }, { endings: [2] }], "0 1 0 2 3 4 3 5"],
  ["D.C. al Fine", [{}, { fine: true }, {}, { dacapo: true }], "0 1 2 3 0 1"],
  ["D.S. al Fine", [{}, { segno: true }, { fine: true }, { dalsegno: true }], "0 1 2 3 1 2"],
  ["D.S. al Coda", [{}, { segno: true }, { tocoda: true }, { dalsegno: true }, { coda: true }, {}], "0 1 2 3 1 2 4 5"],
  ["D.C. without taking the repeats again", [{}, { backward: true }, { dacapo: true, fine: true }], "0 1 0 1 2 0 1 2"],
  ["D.C. with the last ending only", [{}, { endings: [1], backward: true }, { endings: [2], fine: true }, { dacapo: true }], "0 1 0 2 3 0 2"],
];

for (const [name, measures, expected] of CASES) {
  test(name, () => assert.equal(playOrder(measures).join(" "), expected));
}

test("contradictory marks do not loop forever", () => {
  assert.ok(playOrder([{ backward: 1e9 }]).length <= 20);
});
