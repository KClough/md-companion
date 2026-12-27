import assert from "node:assert/strict";
import { wideRenderer } from "../../../wideview/render.ts";
import { advance, power, play } from "./play.ts";
import { wideView } from "../wideview.ts";

// Identical input and timing, one ordinary renderer and one with margins. A bigger picture has no sprite limit
// (the console leaves pieces out on a crowded line), so the limit is set the same way on both sides.
export function pair(hz: 50 | 60, width = 448) {
  const plain = power(hz),
    wide = power(hz, true);
  const rules = wideView(wide),
    renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  function step(input = play) {
    const frame = plain.frame + 1;
    rules.beforeFrame();
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    advance(plain, frame, input);
    advance(wide, frame, input);
    assert.equal(wide.frame, frame);
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM at " + frame);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video RAM at " + frame);
    const p = plain.renderer!,
      r = renderer;
    assert.equal(p.width, r.width);
    assert.equal(p.outHeight, r.outHeight);
    const a = p.pixels,
      b = r.pixels;
    for (let y = 0; y < p.outHeight; y++) {
      let j = y * r.outWidth + r.left;
      for (let i = y * p.width, end = i + p.width; i < end; i++, j++) {
        if (a[i] !== b[j]) assert.fail("console pixel at " + [frame, i % p.width, y]);
      }
    }
  }
  return { plain, wide, rules, renderer, step };
}
