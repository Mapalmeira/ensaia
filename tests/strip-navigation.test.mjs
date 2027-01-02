// Tests manual movement along the score independently of pointer events.
import assert from "node:assert/strict";
import { test } from "node:test";
import { StripNavigation } from "../js/strip-navigation.js";

// In these tests, 100 pixels of horizontal drag moves the score by one beat.
const navigation = () => new StripNavigation((position, pixels) => position - pixels / 100);

test("small pointer movements do not start a drag", () => {
  const strip = navigation();
  strip.startDrag(4, 100, 0);
  strip.moveDrag(97, 30);
  assert.equal(strip.position, null);
});

test("a held drag does not settle", () => {
  const strip = navigation();
  strip.startDrag(4, 100, 0);
  strip.moveDrag(0, 40);
  assert.equal(strip.advance(1), false);
});

test("a quick release keeps the strip moving in the drag direction", () => {
  const strip = navigation();
  strip.startDrag(4, 100, 0);
  strip.moveDrag(0, 40);
  const positionAtRelease = strip.position;
  strip.endDrag(50);
  strip.advance(0.05);
  assert.ok(strip.position > positionAtRelease);
});

test("releasing after holding still stops the drag at its current position", () => {
  const strip = navigation();
  strip.startDrag(4, 100, 0);
  strip.moveDrag(0, 40);
  strip.endDrag(200);
  strip.advance(0.1);
  assert.equal(strip.position, 5);
});

test("scrolling resumes practice only after the strip rests", () => {
  const strip = navigation();
  strip.scroll(4, 100);
  assert.equal(strip.advance(0.1), false);
  assert.equal(strip.advance(0.11), true);
});
