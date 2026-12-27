import assert from "node:assert/strict";
import { test } from "node:test";
import { woodsButtons } from "../bot/woods.ts";
import { word } from "../map.ts";
import { inspectEdges } from "./edges.ts";
import { pair } from "./pair.ts";
import { advance, rom } from "./play.ts";

const signed = (v: number) => (v << 21) >> 21;

test("The sides stay, and shake with the middle, when a boulder lands", { skip: !rom }, () => {
  const { plain, wide, renderer, step } = pair(60);
  advance(plain, 2580, woodsButtons);
  wide.restore(plain.snapshot());
  const seen = new Set<number>();
  // Every pixel beside both edges, against the map at the height the chip has it.
  const stats = inspectEdges(wide);
  for (let frame = 2581; frame <= 2610; frame++) {
    step(woodsButtons);
    if (frame < 2583) continue;
    assert.ok(renderer.mapDrawn, "sides at " + frame);
    assert.equal(renderer.outWidth, 448);
    seen.add(signed(wide.vdp.vsram[0]));
  }
  assert.ok(stats.frames >= 20);
  assert.deepEqual([...seen].sort(), [-2, 0, 2]);
});

test("The picture keeps its size at a gate, through its message and as it opens", { skip: !rom }, () => {
  const { plain, wide, renderer, step } = pair(60);
  advance(plain, 4000, woodsButtons);
  wide.restore(plain.snapshot());
  let held = 0;
  for (let frame = 4001; frame <= 4520; frame++) {
    step(woodsButtons);
    if (frame < 4003) continue;
    assert.ok(renderer.mapDrawn, "sides at " + frame);
    if (word(wide.ram, 0x110c) !== 0) held++;
  }
  assert.ok(held > 200, "the gate took the pad");
});

test("The picture keeps its size when the time runs out", { skip: !rom }, () => {
  const { plain, wide, renderer, step } = pair(60);
  advance(plain, 1000);
  // Made up: the clock is set to its last three seconds.
  plain.ram.set([0x30, 0x3a, 0x30, 0x33], 0x1116);
  wide.restore(plain.snapshot());
  let over = 0,
    back = 0;
  for (let n = 0; n < 700; n++) {
    step(() => "");
    if (n < 2) continue;
    assert.equal(renderer.outWidth, 448, "size at " + plain.frame);
    // The restart takes the window off for a moment. There the sides may go only while the middle is black too.
    if (!renderer.mapDrawn)
      assert.ok(
        plain.renderer!.pixels.subarray(0, 320 * 176).every((c) => (c & 0xffffff) === 0),
        "sides at " + plain.frame,
      );
    if (word(plain.ram, 0x1120) !== 0) over++;
    else if (over) back++;
  }
  assert.ok(over > 100 && back > 100, "the clock ran out and the stage started again: " + [over, back]);
});
