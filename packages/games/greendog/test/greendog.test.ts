import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFor } from "../../index.ts";
import { word } from "../facts.ts";
import { before } from "../wideview.ts";
import { pair, play, rom } from "./play.ts";

test("the cartridge is known, and another one with its serial gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "greendog");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x5b28] ^= 1;
  assert.notEqual(known.game.identify(other).support, "supported");
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the console's picture stands in the middle, nearer an end of the stage at that end", () => {
  assert.equal(before(160, 9600, 3000), 80);
  // One pixel is left on the short side: the status bar's two parts need both sides.
  assert.equal(before(160, 9600, 0), 1);
  assert.equal(before(160, 9600, 9280), 159);
  assert.equal(before(160, 400, 20), 80);
});

test("the first stage: the console's own part untouched, and what the sides show is what comes into the picture", { skip: !rom }, () => {
  const p = pair(rom!);
  const { vram, vsram, reg } = p.wide.vdp;
  const lit = (): boolean => p.plain.renderer!.pixels.some((c) => (c & 0xffffff) !== 0);
  /** By plane and cell of the stage: what the side showed there, 6 cells outside the picture. */
  const shown = new Map<string, number>();
  let width = 0;
  let dark = true;
  let met = 0;
  let wrong = 0;
  let saved = p.plain.snapshot();
  for (let f = 0; f < 4300; f++) {
    // The next picture's place, as the game has already worked it out.
    const cameraX = -((word(p.wide.ram, 0x5c) << 16) >> 16);
    const cameraY = -((word(p.wide.ram, 0x5e) << 16) >> 16);
    p.step(play(f));
    if (f > 2 && p.renderer.outWidth !== width) {
      assert.ok(width === 0 || (dark && !lit()), "it grows in the dark, frame " + f);
      width = p.renderer.outWidth;
    }
    dark = !lit();
    if (f === 3000) saved = p.plain.snapshot();
    if (!p.renderer.mapDrawn || f % 2) continue;
    for (let plane = 0; plane < 2; plane++) {
      for (let line = 60; line < 220; line += 8) {
        // Plane A's ground and plane B's water go with the camera; far layers do not, and are left out.
        const h = word(vram, ((reg[13] & 63) << 10) + line * 4 + plane * 2);
        if (((-h - cameraX) & 511) !== 0 || ((vsram[plane] - cameraY) & 255) !== 0) continue;
        const first = (((-h + 256) & 511) - 256) >> 3;
        const row = (((vsram[plane] + 128) & 255) - 128 + line) >> 3;
        const key = (side: number): string => [plane, (cameraY + line) >> 3, (cameraX >> 3) + side].join();
        for (const side of [-6, 45]) shown.set(key(side), p.rules.tile(plane, first + side, row));
        for (const inside of [2, 37]) {
          const was = shown.get(key(inside));
          if (was === undefined) continue;
          met++;
          const base = plane ? (reg[4] & 7) << 13 : (reg[2] & 0x38) << 10;
          if (was !== word(vram, base + (row & 31) * 128 + ((first + inside) & 63) * 2)) wrong++;
        }
      }
    }
  }
  assert.equal(width, 480);
  assert.ok(met > 5000, met + " cells came into the picture");
  assert.equal(wrong, 0, wrong + " of " + met + " were not what the side had shown");
  p.load(saved);
  for (let f = 0; f < 60; f++) {
    p.step("Right");
    assert.ok(p.renderer.outWidth === 480 && p.renderer.mapDrawn, "wide from the first frame after a load");
  }
});
