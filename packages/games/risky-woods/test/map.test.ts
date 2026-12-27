import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, play, power, rom } from "./play.ts";
import { FIELD, foreground, backdrop, camera, readStage, word } from "../map.ts";

const fresh = () => ({ number: 0, width: 0, blocks: 0, tiles: 0, words: false });

test("Both sides of the woods predict later console columns through a reversal", { skip: !rom }, () => {
  const m = power(60);
  advance(m, 1000);
  const {
    ram,
    vdp: { vram },
  } = m;
  const stage = readStage(ram, fresh())!;
  assert.deepEqual(stage, { number: 1, width: 320, blocks: 0x4b3c, tiles: 0x63c0 / 32, words: false });
  assert.equal(camera(ram, vram), 0);
  assert.equal(foreground(ram, stage, -1, 0), 0);
  assert.equal(foreground(ram, stage, stage.width * 2, 0), 0);
  // The plane is as tall as the grid: the row above the first, which a shake shows, is the last.
  for (let x = 0; x < 40; x++) assert.equal(foreground(ram, stage, x, -1), word(vram, 0x2000 + 31 * 128 + x * 2));
  // Freeze each forecast before moving, including the part not yet in video memory.
  const start = ram.slice(),
    sky = vram.slice();
  for (const direction of [1, -1]) {
    const initial = camera(ram, vram);
    const map = direction === 1 ? start : ram.slice();
    let newA = 0,
      newB = 0,
      stale = 0;
    const old = vram.slice();
    for (let n = 0; n < 270; n++) {
      advance(m, m.frame + 1, direction === 1 ? play : () => "Left+A");
      assert.ok(readStage(ram, fresh()));
      const x = camera(ram, vram);
      for (let y = 0; y < FIELD / 8; y++) {
        const scroll = 0x1400 + y * 32;
        assert.equal(-word(vram, scroll) & 511, x & 511);
        const bx = -word(vram, scroll + 2) & 511;
        const before = -word(old, scroll + 2) & 511;
        for (let i = x >> 3; i <= (x + 319) >> 3; i++) {
          const at = 0x2000 + y * 128 + (i & 63) * 2;
          const tile = foreground(map, stage, i, y);
          assert.equal(word(vram, at), tile);
          if (i * 8 >= initial + 320 || i * 8 + 7 < initial) {
            newA++;
            if (word(old, at) !== tile) stale++;
          }
        }
        for (let i = bx >> 3; i <= (bx + 319) >> 3; i++) {
          assert.equal(word(vram, y * 128 + (i & 63) * 2), backdrop(sky, i, y));
          if (i * 8 >= before + 320 || i * 8 + 7 < before) newB++;
        }
      }
    }
    assert.ok(direction * (camera(ram, vram) - initial) > 200);
    assert.ok(newA > 10000 && newB > 10000);
    if (direction === 1) assert.ok(stale > 1000);
  }
});
