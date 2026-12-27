import assert from "node:assert/strict";
import { test } from "node:test";
import { wideRenderer } from "../../../wideview/render.ts";
import { status } from "../status.ts";
import { wideView } from "../wideview.ts";
import { AFTER, AIR, held, power, rom } from "./play.ts";

test("With the wide picture the game and the console's own picture stay as they are, and its size never changes in the light", {
  skip: !rom,
}, () => {
  const plain = power();
  const wide = power(60, true);
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  let stage = 0;
  let before = 0;
  for (const mask of held([...AIR, ...AFTER])) {
    rules.beforeFrame();
    // A bigger picture leaves out the console's limit of sprites on a line, so the limit is set alike on both.
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    for (const machine of [plain, wide]) {
      machine.setButtons(0, mask);
      machine.runFrame();
    }
    assert.ok(Buffer.compare(plain.ram, wide.ram) === 0, "work RAM at " + wide.frame);
    const { pixels: a, width } = plain.renderer!;
    const b = renderer.pixels;
    let lit = false;
    for (let y = 0; y < 224; y++)
      for (let x = 0; x < width; x++) {
        const pixel = a[y * width + x];
        lit ||= (pixel & 0xffffff) !== 0;
        if (pixel !== b[y * renderer.outWidth + renderer.left + x]) assert.fail("picture at " + [wide.frame, x, y]);
      }
    if (lit && before) assert.equal(renderer.outWidth, before, "size at " + wide.frame);
    before = lit ? renderer.outWidth : 0;
    if (status(wide.ram)?.hub === false && renderer.outWidth === 480) stage++;
  }
  assert.ok(stage > 300, "frames wide in the stage: " + stage);

  // A loaded state is wide from its first frame, without the objects of the moment left behind.
  const loaded = power(60, true);
  const again = wideView(loaded);
  again.viewWidth = 480;
  loaded.restore(wide.snapshot());
  again.beforeFrame();
  loaded.runFrame();
  assert.equal(wideRenderer(loaded)!.outWidth, 480);
});
