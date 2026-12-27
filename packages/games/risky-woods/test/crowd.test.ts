import assert from "node:assert/strict";
import { test } from "node:test";
import { woodsButtons } from "../bot/woods.ts";
import { word } from "../map.ts";
import { pair } from "./pair.ts";
import { advance, rom } from "./play.ts";

test("A line with more sprites than the console can draw does not change the picture's size", { skip: !rom }, () => {
  const { plain, wide, renderer, step } = pair(50);
  advance(plain, 2320, woodsButtons);
  wide.restore(plain.snapshot());
  for (let frame = 2321; frame <= 2480; frame++) {
    const list = plain.ram.slice(0x215c, 0x215c + 640);
    step(woodsButtons);
    assert.ok(renderer.mapDrawn, "sides at " + frame);
    assert.equal(renderer.outWidth, 448);
    if (frame === 2366) {
      assert.deepEqual(plain.vdp.vram.slice(0x1000, 0x1280), list);
      let pixels = 0,
        count = 0;
      for (let at = 0; at < list.length; at += 8) {
        const y = (word(list, at) & 511) - 128;
        const size = list[at + 2];
        if (40 >= y && 40 < y + 8 * (1 + (size & 3))) {
          pixels += 8 * (1 + ((size >> 2) & 3));
          count++;
        }
      }
      assert.equal(count, 13);
      assert.equal(pixels, 344);
    }
  }
});
