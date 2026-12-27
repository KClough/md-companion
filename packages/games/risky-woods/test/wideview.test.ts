import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, play, rom } from "./play.ts";
import { pair } from "./pair.ts";
import { FIELD, word } from "../map.ts";

test("The two margins leave all console pixels, the bottom window and RAM alone", { skip: !rom }, () => {
  const { plain, wide, rules, renderer: r, step } = pair(60);
  advance(plain, 700);
  wide.restore(plain.snapshot());
  let visible = 0;
  for (let f = 701; f <= 1550; f++) {
    step();
    if (f <= 900) assert.equal(r.outWidth, 320, "console at " + f);
    if (f >= 903) {
      assert.ok(r.mapDrawn, "map at " + f);
      assert.equal(r.outWidth, 448);
    }
    if (!r.mapDrawn) continue;
    visible++;
    let left = 0,
      right = 0;
    for (let y = 0; y < 224; y++) {
      const row = y * r.outWidth;
      for (let x = 0; x < 64; x++) {
        const l = r.pixels[row + x] & 0xffffff;
        const h = r.pixels[row + 384 + x] & 0xffffff;
        if (y >= FIELD) assert.equal(l | h, 0);
        else {
          if (l) left++;
          if (h) right++;
        }
      }
    }
    if (f === 1000) assert.equal(left, 0);
    if (f === 1150) assert.ok(left > 4000 && right > 4000);
  }
  assert.equal(visible, 1550 - 902);
  const state = plain.snapshot();
  rules.forceConsole = true;
  step();
  assert.equal(r.outWidth, 320);
  rules.forceConsole = false;
  plain.restore(state);
  wide.restore(state);
  step();
  assert.ok(r.mapDrawn);
  for (let n = 0; n < 80; n++) {
    step((i) => (i < 1556 || (i >= 1601 && i < 1606) ? "Start" : play(i)));
    if (n === 25) {
      // A pause holds the same picture, so the sides stay.
      assert.notEqual(word(wide.ram, 0x113e), 0);
      assert.ok(r.mapDrawn);
    }
  }
  assert.equal(word(wide.ram, 0x113e), 0);
  assert.ok(r.mapDrawn);
});

test("Powering on again at 50 Hz returns from a wide stage to the original title", { skip: !rom }, () => {
  const first = pair(50, 401);
  for (let i = 0; i < 305; i++) first.step();
  const title = first.renderer.pixels.slice();
  for (let i = 305; i < 1150; i++) first.step();
  assert.ok(first.renderer.mapDrawn);
  assert.equal(first.renderer.outWidth, 401);
  assert.equal(first.renderer.left, 40);
  assert.equal(first.renderer.right, 41);

  // As in the player's power-on path, reset constructs a new machine.
  const reset = pair(50, 401);
  for (let i = 0; i < 305; i++) reset.step();
  assert.equal(reset.renderer.outWidth, 320);
  assert.equal(reset.renderer.mapDrawn, false);
  assert.deepEqual(reset.renderer.pixels, title);
});
