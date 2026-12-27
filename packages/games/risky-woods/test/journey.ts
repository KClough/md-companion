// Longer, cartridge-dependent check. Run directly with Node from the project root.
import assert from "node:assert/strict";
import { woodsButtons } from "../bot/woods.ts";
import { backdrop, camera, FIELD, foreground, readStage, word, type Stage } from "../map.ts";
import { inspectEdges } from "./edges.ts";
import { pair } from "./pair.ts";

const { step, plain, wide, renderer } = pair(60);
const edges = inspectEdges(wide);
const {
  ram,
  vdp: { vram },
} = plain;
let grid = ram.slice();
let sky = vram.slice();
const max = [0, 0, 0];
const forecasts = [0, 0, 0];
const stage: Stage = { number: 0, width: 0, blocks: 0, tiles: 0, words: false };
// Wide from the first message of each stage to the end of its count: through falls, restarts, both gates, both rescues and every shake.
const wideFrom = [
  [903, 8500],
  [8704, 10050],
];

for (let f = 1; f <= 10050; f++) {
  step(woodsButtons);
  const inside = wideFrom.some(([a, b]) => f >= a && f <= b);
  if (inside) assert.ok(renderer.mapDrawn, "missing sides at " + f);
  // The stage has just gone from the screen: its size follows two frames later, in the dark.
  else if (f !== 8501 && f !== 8502) assert.ok(renderer.outWidth <= 320, "expected console at " + f);
  // The map and the backdrop as each stage comes up.
  if (f === 903 || f === 8704) {
    assert.equal(word(ram, 0x14c4), f === 903 ? 1 : 2);
    assert.ok(readStage(ram, stage));
    assert.equal(camera(ram, vram), 0);
    grid = ram.slice();
    sky = vram.slice();
  }
  // Two frames after the locked gate sends the player back, the console shows the old ground at the new place.
  if (!renderer.mapDrawn || f === 5923 || f === 5924) continue;
  const number = word(ram, 0x14c4);
  readStage(ram, stage);
  const x = camera(ram, vram);
  max[number] = Math.max(max[number], x);
  for (let y = 0; y < FIELD / 8; y++) {
    const bx = -word(vram, 0x1402 + y * 32) & 511;
    for (let i = bx >> 3; i <= (bx + 319) >> 3; i++)
      assert.equal(backdrop(sky, i, y), word(vram, y * 128 + (i & 63) * 2), "backdrop at " + f);
    // Test the original forecast as the far edge of each new column arrives.
    // The live seam check separately covers the sprites and both sides.
    const col = (x + 319) >> 3;
    if (col >= 40) {
      assert.equal(foreground(grid, stage, col, y), word(vram, 0x2000 + y * 128 + (col & 63) * 2), "foreground at " + [f, col, y]);
      forecasts[number]++;
    }
  }
  if (f === 8250) {
    // At the far right the camera stops one pixel before the end of the grid.
    assert.equal(x, stage.width * 16 - 321);
    for (let y = 0; y < FIELD; y++) {
      for (let i = renderer.left + 321; i < renderer.outWidth; i++) assert.equal(renderer.pixels[y * renderer.outWidth + i] & 0xffffff, 0);
    }
  }
}
assert.equal(max[1], 4799);
assert.ok(max[2] > 1050);
assert.ok(forecasts[1] > 100000 && forecasts[2] > 10000);
assert.equal(word(ram, 0x14c4), 2);
console.log({ frames: plain.frame, max, forecasts, edges });
