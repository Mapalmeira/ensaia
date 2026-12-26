// Tests of the movement of the strip. Run with: node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { curve, straightest } from "../js/curve.js";

const BLEND = 0.5;
const POINTS = [[0, 10], [1, 20], [2, 60], [2.5, 62], [4, 100]];
const TIMES = Array.from({ length: 121 }, (_, i) => -1 + i / 20);
// four notes in each bar, 10 apart, and 4 more for each bar line
const BARS = Array.from({ length: 33 }, (_, i) => [i, 10 * i + 4 * Math.floor(i / 4)]);

const speedOf = ({ at }) => (t) => (at(t + 1e-4) - at(t - 1e-4)) / 2e-4;

/** The place of a line of corners at a time. */
function onLine(corners, t) {
  const i = Math.max(1, corners.findIndex(([end]) => end >= t));
  const [[t0, x0], [t1, x1]] = [corners[i - 1], corners[i]];
  return x0 + ((x1 - x0) * (t - t0)) / (t1 - t0);
}

test("the straightest line stays within the slack of every point", () => {
  const corners = straightest(POINTS, 3);
  for (const [t, x] of POINTS) assert.ok(Math.abs(onLine(corners, t) - x) <= 3 + 1e-9, `at ${t}`);
});

test("the straightest line starts at the first point and ends at the last", () => {
  const corners = straightest(POINTS, 3);
  assert.deepEqual([corners[0], corners.at(-1)], [POINTS[0], POINTS.at(-1)]);
});

test("without slack, the straightest line passes through every point", () => {
  const corners = straightest(POINTS, 0);
  for (const [t, x] of POINTS) assert.ok(Math.abs(onLine(corners, t) - x) < 1e-9, `at ${t}`);
});

test("bar lines do not change the speed", () => {
  const speed = speedOf(curve(BARS, 3, BLEND));
  const speeds = BARS.slice(4, -4).map(([t]) => speed(t));
  assert.ok(Math.max(...speeds) - Math.min(...speeds) < 1e-6);
});

test("evenly spaced points give a constant speed", () => {
  const speed = speedOf(curve([[0, 0], [1, 10], [2, 20], [3, 30]], 2, BLEND));
  for (const t of TIMES) assert.ok(Math.abs(speed(t) - 10) < 1e-6, `at ${t}`);
});

test("the curve never goes back", () => {
  const { at } = curve(POINTS, 3, BLEND);
  for (const t of TIMES) assert.ok(at(t + 0.05) > at(t), `at ${t}`);
});

test("the inverse gives the time of a place", () => {
  const { at, inverse } = curve(POINTS, 3, BLEND);
  for (const t of TIMES) assert.ok(Math.abs(inverse(at(t)) - t) < 1e-4, `at ${t}`);
});

test("the speed does not jump", () => {
  const speed = speedOf(curve(POINTS, 3, BLEND));
  for (const t of TIMES) assert.ok(Math.abs(speed(t + 0.001) - speed(t - 0.001)) < 0.5, `at ${t}`);
});
