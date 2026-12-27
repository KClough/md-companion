import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { placesOf } from "../sprites.ts";
import { buttons, copies, END, power, rom } from "./play.ts";

test("The US, European and Japanese cartridges each have their own places", { skip: copies.length < 3 }, () => {
  const places = copies.map((c) => placesOf(new Uint8Array(readFileSync(c.path))));
  assert.ok(places.every((p) => p));
  assert.equal(new Set(places).size, copies.length);
});

test("With the wide picture the game and the console's own picture stay as they are, and its size never changes in the light", {
  skip: !rom,
}, () => {
  const plain = power();
  const wide = power(true);
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  let stage = 0;
  let before = 0;
  for (let frame = 0; frame < END; frame++) {
    rules.beforeFrame();
    // A bigger picture leaves out the console's limit of sprites on a line, so the limit is set alike on both.
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    for (const machine of [plain, wide]) {
      machine.setButtons(0, buttons(frame));
      machine.runFrame();
    }
    assert.ok(Buffer.compare(plain.ram, wide.ram) === 0, "work RAM at " + frame);
    const { pixels: a, width } = plain.renderer!;
    const b = renderer.pixels;
    const { outWidth, left } = renderer;
    let lit = false;
    for (let y = 0; y < 224; y++)
      for (let x = 0; x < width; x++) {
        const pixel = a[y * width + x];
        lit ||= (pixel & 0xffffff) !== 0;
        // The status bar's two halves stand in the corners.
        const to = outWidth < 480 || y >= 32 ? left + x : x < 160 ? x : outWidth - 320 + x;
        if (pixel !== b[y * outWidth + to]) assert.fail("picture at " + [frame, x, y]);
      }
    if (lit && before) assert.equal(outWidth, before, "size at " + frame);
    before = lit ? outWidth : 0;
    if (outWidth === 480) stage++;
  }
  assert.ok(stage > 1200, "frames wide in the stage: " + stage);

  // A loaded state is wide from its first frame.
  const loaded = power(true);
  const again = wideView(loaded);
  again.viewWidth = 480;
  loaded.restore(wide.snapshot());
  again.beforeFrame();
  loaded.runFrame();
  assert.equal(wideRenderer(loaded)!.outWidth, 480);
});
