// Tests of the merging of shapes. Run with: node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { placeGlyph, polygonOutline, readPlace } from "../js/merge.js";

test("a glyph is scaled, turned upside down and moved", () => {
  const place = { x: 100, y: 200, scaleX: 0.5, scaleY: 0.5 };
  assert.equal(placeGlyph("M 10 20 Q -4 0 0.5 -8 Z", place), "M 105 190 Q 98 200 100.3 204 Z");
});

test("the place of a glyph is read from its transform", () => {
  assert.deepEqual(readPlace("translate(117, 2146) scale(0.72, 0.72)"), { x: 117, y: 2146, scaleX: 0.72, scaleY: 0.72 });
});

test("a transform that turns the glyph gives no place", () => {
  assert.equal(readPlace("translate(1, 2) rotate(90) scale(0.72, 0.72)"), null);
});

test("a missing transform gives no place", () => {
  assert.equal(readPlace(null), null);
});

test("a polygon becomes a closed outline", () => {
  assert.equal(polygonOutline("1,2 3,4 5,-6"), "M1 2 3 4 5 -6Z");
});
