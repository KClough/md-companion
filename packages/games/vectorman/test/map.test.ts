import assert from "node:assert/strict";
import { test } from "node:test";
import { wideRenderer } from "../../../wideview/render.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { FIELD, Layer, LAYERS, word } from "../map.ts";
import { wideView } from "../wideview.ts";
import { lit, pair } from "./pair.ts";
import { power, rom, toDay, walk } from "./play.ts";

test("What the layout says of columns not yet streamed is what the chip holds when they come into view", { skip: !rom }, () => {
  // Days that scroll a long way, on plane A and (days 6 and 15) on plane B.
  for (const day of [0, 3, 4, 5, 7, 9, 11, 12, 14]) {
    const m = power(60);
    toDay(m, day, 60);
    for (let f = 0; f < 120; f++) m.runFrame();
    const plane = word(m.ram, 0xbe5e) === LAYERS[1] ? 1 : 0;
    const layer = new Layer(m.ram, m.rom);
    const foretold = new Map<number, number>();
    let checked = 0;
    let wrong = 0;
    for (let f = 0; f < 700; f++) {
      m.setButtons(0, buttonMask(walk(f, f % 500 < 380 ? "Right" : "Left")));
      m.runFrame();
      if (m.ram[0xc47e] !== day || m.ram[0xe87d] < 3 || !layer.read(LAYERS[plane])) break;
      const left = layer.cameraX >> 3;
      const top = layer.cameraY >> 3;
      for (let y = top + 1; y < top + FIELD / 8 - 1; y++) {
        // Written down 13 to 15 columns past each edge, further than the game streams.
        for (const x of [left - 15, left - 14, left + 53, left + 54]) foretold.set(y * 4096 + x + 1024, layer.entry(x, y));
        for (const x of [left + 1, left + 38]) {
          const was = foretold.get(y * 4096 + x + 1024);
          if (was === undefined) continue;
          checked++;
          if (was !== word(m.vdp.vram, plane * 0x2000 + (y & 31) * 128 + (x & 63) * 2)) wrong++;
        }
      }
    }
    assert.ok(checked > 1000, "day " + (day + 1) + ": " + checked + " cells came into view");
    assert.ok(wrong * 200 < checked, "day " + (day + 1) + ": " + wrong + " of " + checked + " differ");
  }
});

test("The picture grows and shrinks only in the dark: into a day, through a lost life, a pause and the next day", { skip: !rom }, () => {
  const { plain, wide, renderer, step } = pair(60);
  toDay(plain, 2, 60);
  wide.restore(plain.snapshot());
  let size = 320;
  const seen: string[] = [];
  const go = (frames: number, buttons: (f: number) => string): void => {
    for (let f = 0; f < frames; f++) {
      step(buttons(f));
      if (renderer.outWidth !== size) {
        assert.ok(!lit(wide), "a lit picture changed its size at " + wide.frame);
        seen.push(size + " to " + renderer.outWidth);
        size = renderer.outWidth;
      }
    }
  };
  go(260, () => "");
  go(5, () => "Start");
  go(60, () => "");
  go(5, () => "Start");
  // Made up: one point of energy left, so that the next hit takes the life.
  for (const m of [plain, wide]) m.ram[0xe879] = 1;
  const lives = wide.ram[0xe87d];
  for (let n = 0; n < 40 && wide.ram[0xe87d] === lives; n++) go(100, walk);
  assert.equal(wide.ram[0xe87d], lives - 1, "a life was lost");
  go(200, () => "");
  // Made up: the day's own word for "done" is set.
  for (const m of [plain, wide]) m.ram.set([4, 1], 0xe49c);
  go(260, () => "");
  assert.equal(wide.ram[0xc47e], 3, "the next day began");
  // Made up: and for "game over", which leaves the days.
  for (const m of [plain, wide]) m.ram.set([1, 1], 0xe49c);
  go(200, () => "");
  assert.ok(wide.ram[0xc47e] > 15);
  assert.deepEqual(seen, ["320 to 480", "480 to 320"]);
});

test("A state loaded in the middle of a day shows its sides, and what stands there, in the very next picture", { skip: !rom }, () => {
  const { plain, wide, rules, renderer, step } = pair(60);
  const count = (view: object): number => (view as { extraCount: number }).extraCount;
  toDay(plain, 0, 60);
  wide.restore(plain.snapshot());
  // On until something is about to stand beside the picture.
  for (let f = 0; f < 900 && (f < 200 || count(rules) < 3); f++) step(f < 120 ? "" : walk(f));
  const state = wide.snapshot();
  step("");
  const other = power(60, true);
  const view = wideView(other);
  view.viewWidth = 480;
  for (let f = 0; f < 10; f++) {
    view.beforeFrame();
    other.runFrame();
  }
  other.restore(state);
  view.beforeFrame();
  other.setButtons(0, 0);
  other.runFrame();
  const drawn = wideRenderer(other)!;
  assert.equal(drawn.outWidth, 480);
  assert.ok(drawn.mapDrawn);
  assert.ok(count(rules) > 0);
  assert.equal(count(view), count(rules));
  assert.equal(
    Buffer.compare(Buffer.from(drawn.pixels.buffer), Buffer.from(renderer.pixels.buffer)),
    0,
    "the same picture as without the load",
  );
});

test("Original keeps the console's picture", { skip: !rom }, () => {
  const m = power(60, true);
  const rules = wideView(m);
  toDay(m, 0, 60);
  for (let f = 0; f < 200; f++) {
    rules.beforeFrame();
    m.runFrame();
  }
  assert.equal(wideRenderer(m)!.outWidth, 320);
});
