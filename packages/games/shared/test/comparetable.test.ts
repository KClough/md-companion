// The before-and-after table's letters without a game's look: readable at every unit a page gives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { plainScales, smallFor } from "../comparetable.ts";

test("letters without a game's look start at Size 3, the small print at Size 2, however small the unit", () => {
  for (const unit of [0.5, 3, 3.6, 5, 5.8]) assert.deepEqual(plainScales(unit), { body: 3, head: 3, small: 2 }, `unit ${unit}`);
  // The docked column and the handheld are as before.
  assert.deepEqual(plainScales(6), { body: 3, head: 3, small: 2 });
  assert.deepEqual(plainScales(8.13), { body: 4, head: 5, small: 4 });
});

test("on a handheld's second screen the small print is Size 4: a Size under the rows, never under 4 from Size 4 up", () => {
  assert.deepEqual([3, 4, 5, 6].map(smallFor), [3, 4, 4, 5]);
});
