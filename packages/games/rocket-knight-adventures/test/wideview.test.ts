import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFor } from "../../index.ts";
import { Ground, s16, word } from "../map.ts";
import { game } from "../module.ts";
import { leftMargin } from "../wideview.ts";
import { buttons, pair, rom } from "./play.ts";

test("the console's picture stands in the middle, nearer an end of the room at that end", () => {
  assert.equal(leftMargin(480, 0, 2000, 1000), 80);
  assert.equal(leftMargin(480, 0, 2000, 0), 0);
  assert.equal(leftMargin(480, 0, 2000, 1680), 160);
  assert.equal(leftMargin(480, 512, 832, 512), 80, "a room of one picture");
  assert.equal(leftMargin(320, 0, 2000, 500), 0);
});

test("the cartridge is known and asks for a European console", { skip: !rom }, () => {
  assert.equal(game.identify(rom!).support, "supported");
  assert.equal(gameFor(rom!).known.game.id, "rocket-knight-adventures");
  assert.equal(game.region?.(rom!), "europe");
});

/** Cells of the ground in the console's picture that are not what the plan says, below the status bar. */
function unlike(m: ReturnType<typeof pair>["plain"], ground: Ground, cameraX: number): number {
  const { vram } = m.vdp;
  let n = 0;
  for (let y = 4; y < 28; y++)
    for (let x = (cameraX + 7) >> 3; x < (cameraX + 320) >> 3; x++)
      if (word(vram, 0xc000 + (y & 63) * 128 + (x & 63) * 2) !== ground.entry(x, y)) n++;
  return n;
}

test("the first stage: a rocket burst, one back, and on; the console's own picture and memory untouched", { skip: !rom }, () => {
  const { plain, wide, rules, renderer, step } = pair();
  const ground = new Ground(plain.ram, plain.rom);
  let saved = plain.snapshot();
  let [fastest, back, odd, width, black] = [0, 0, 0, 0, true];
  let camera = 0;
  const things = { placed: 0, listed: 0, past: 0 };
  for (let f = 0; f < 3000; f++) {
    step(buttons(f));
    if ((renderer.outWidth === 480) !== (width === 480))
      assert.ok(black || !wide.vdp.cram.some((c) => c !== 0), "the size changes only while nothing is shown, frame " + f);
    width = renderer.outWidth;
    black = !wide.vdp.cram.some((c) => c !== 0);
    if (f < 1580) continue;
    if (!black) assert.ok(renderer.mapDrawn && width === 480, "wide, frame " + f);
    const { vram, reg } = wide.vdp;
    const list = (reg[5] & 0x7e) << 9;
    for (let n = 0, i = 0; n < 80; n++) {
      if (i >= 10 && word(vram, list + i * 8 + 6) !== 0) {
        things.listed++;
        if (rules.spriteSet[i]) things.placed++;
        if (rules.spriteSet[i] && rules.spriteEntry[i * 4] >= 384) things.past++;
      }
      i = vram[list + i * 8 + 3] & 127;
      if (i === 0 || i >= 80) break;
    }
    const x = s16(word(plain.ram, 0xb1d2));
    // The columns are drawn as the camera moves: the ones in view were in the wide picture's side before.
    if (ground.read() && word(plain.ram, 0xb1d6) === 0) odd = Math.max(odd, unlike(plain, ground, camera));
    if (Math.abs(x - camera) < 64) {
      fastest = Math.max(fastest, x - camera);
      back = Math.min(back, x - camera);
    }
    camera = x;
    if (f === 2000) saved = plain.snapshot();
  }
  assert.ok(fastest >= 6 && back < 0, "the camera went fast one way and came back");
  assert.equal(odd, 0, "cells unlike the plan");
  assert.ok(
    things.placed > things.listed * 0.95 && things.past > 0,
    "things have their whole place, past the reach of the chip's nine bits too: " + JSON.stringify(things),
  );
  plain.restore(saved);
  wide.restore(saved);
  for (let f = 0; f < 30; f++) {
    step("Right");
    assert.equal(renderer.outWidth, 480, "wide from the first frame after a load");
  }
  assert.equal(rules.scene, "stage");
});
