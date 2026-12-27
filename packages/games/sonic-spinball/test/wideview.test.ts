import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { before, wideView } from "../wideview.ts";
import { pair, play, rom } from "./play.ts";

test("the console's picture stands in the middle, and nearer an end of the table where the table ends", () => {
  assert.equal(before(640, 320, 1280, 400), 160);
  assert.equal(before(640, 320, 1280, 40), 40);
  assert.equal(before(640, 320, 1280, 960), 320);
  assert.equal(before(320, 320, 1280, 500), 0);
  assert.equal(before(1400, 320, 1280, 500), 560);
});

test("from power-on into the first table: the game and its own part of the picture are untouched, and the size stays", {
  skip: !rom,
}, () => {
  const { wide, rules, renderer, step } = pair(rom!);
  let most = 0;
  for (let f = 0; f < 4400; f++) {
    step(play(f));
    if (f < 540) continue;
    assert.equal(rules.scene, "table", "frame " + f);
    assert.ok(renderer.mapDrawn, "drawn from the table, frame " + f);
    assert.deepEqual([renderer.outWidth, renderer.outHeight], [480, 270]);
    const { vdp } = wide;
    const map = renderer.map!;
    // The sides stand where the chip showed the table below the strip.
    assert.deepEqual(
      [map.originX[0], map.originY[0]],
      [-(((vdp.vram[0xfc00] << 8) | vdp.vram[0xfc01]) << 16) >> 16, vdp.vsram[0]],
      "frame " + f,
    );
    most = Math.max(most, renderer.map!.extraCount!);
  }
  assert.ok(most > 10, "things beside the picture: " + most);
});

test("the score strip goes across the top of the bigger picture, whole", { skip: !rom }, () => {
  const plain = new Genesis(rom!, { render: true });
  const wide = new Genesis(rom!, { render: drawWide });
  const rules = wideView(wide);
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  for (let f = 0; f < 760; f++) {
    rules.beforeFrame();
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(play(f)));
      m.runFrame();
    }
  }
  const { pixels, outWidth } = wideRenderer(wide)!;
  assert.equal(rules.scene, "table");
  for (let y = 0; y < 24; y++) {
    const line = plain.renderer!.pixels.subarray(y * 320, (y + 1) * 320);
    assert.deepEqual(pixels.subarray(y * outWidth + 80, y * outWidth + 400), line, "line " + y);
    assert.equal(pixels[y * outWidth], line[0]);
    assert.equal(pixels[y * outWidth + 479], line[0]);
  }
});
