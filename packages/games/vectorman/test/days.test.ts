import assert from "node:assert/strict";
import { test } from "node:test";
import { lit, pair } from "./pair.ts";
import { copies, rom, toDay, walk } from "./play.ts";

// Every day is reached with the game's own start level, by buttons.
function run(day: number, hz: 50 | 60, frames: number, cartridge?: Uint8Array, key = ""): void {
  const { plain, wide, renderer, step } = pair(hz, 480, cartridge);
  toDay(plain, day, hz, key);
  wide.restore(plain.snapshot());
  let sides = 0;
  for (let f = 0; f < frames; f++) {
    step(f < 120 ? "" : walk(f, f % 500 < 380 ? "Right" : "Left"));
    if (wide.ram[0xc47e] !== day) break;
    if (f > 2 && lit(wide)) {
      assert.equal(renderer.outWidth, 480, "size at " + wide.frame);
      assert.ok(renderer.mapDrawn, "sides at " + wide.frame);
      sides++;
    }
  }
  assert.ok(sides > frames - 220, "frames with sides: " + sides);
}

for (let day = 0; day < 16; day++)
  test("Day " + (day + 1) + ": sides on every lit frame, the console's own side untouched", { skip: !rom }, () => run(day, 60, 420));

test("The same at 50 Hz", { skip: !rom }, () => {
  for (const day of [0, 4, 10]) run(day, 50, 360);
});

test("The same on the other copies", { skip: copies.length < 2 }, () => {
  for (const { rom: other, sha1 } of copies.slice(1)) run(0, 60, 300, other, sha1);
});
