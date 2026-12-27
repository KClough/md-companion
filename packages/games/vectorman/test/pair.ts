import assert from "node:assert/strict";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { power } from "./play.ts";

/** The same presses on two machines, one with the wide view. After every frame the console's own side must be the same on both. */
export function pair(hz: 50 | 60, width = 480, cartridge?: Uint8Array) {
  const plain = power(hz, false, cartridge);
  const wide = power(hz, true, cartridge);
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  const view = rules as unknown as { maskLeft: number };
  function step(buttons: string): void {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    for (const m of [plain, wide] as Genesis[]) {
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
    }
    const at = "frame " + wide.frame;
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, " + at);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video RAM, " + at);
    const p = plain.renderer!;
    // The columns the game itself hides under a black strip are filled in; nothing else in the middle may differ.
    const strip = renderer.mapDrawn ? view.maskLeft : 0;
    for (let y = 0; y < p.outHeight; y++) {
      const a = p.pixels.subarray(y * p.width + strip, (y + 1) * p.width);
      const b = renderer.pixels.subarray(y * renderer.outWidth + renderer.left + strip, y * renderer.outWidth + renderer.left + p.width);
      if (Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) !== 0)
        assert.fail("the console's picture differs on line " + y + ", " + at);
    }
  }
  return { plain, wide, rules, renderer, step };
}

/** The screen is on and shows something. */
export function lit(m: Genesis): boolean {
  if ((m.vdp.reg[1] & 0x40) === 0) return false;
  const { pixels, outWidth } = m.renderer!;
  for (let i = 0; i < 184 * outWidth; i += 13) if (pixels[i] & 0xffffff) return true;
  return false;
}
