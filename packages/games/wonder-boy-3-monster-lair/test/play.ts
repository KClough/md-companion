// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Start through the title, then right with jumps and shots through the first round. */
export function play(f: number): string {
  if (f < 510) return f > 200 && f % 100 < 6 ? "Start" : "";
  return (f % 300 < 240 ? "Right" : "") + (f % 60 < 24 ? "+C" : "") + (f % 12 < 4 ? "+B" : "");
}

/** The same presses on two machines, one with the wide view. After every frame work RAM and the console's own picture below the status bar must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480) {
  const plain = new Genesis(cartridge, { sound: true, render: true });
  const wide = new Genesis(cartridge, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  const step = (buttons: string): void => {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + wide.frame);
    const p = plain.renderer!;
    const bar = renderer.outWidth > 320 ? 48 : 0;
    for (let y = bar; y < p.outHeight; y++) {
      const a = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = y * renderer.outWidth + renderer.left;
      if (a.some((c, x) => c !== renderer.pixels[at + x]))
        assert.fail("the console's picture differs on line " + y + ", frame " + wide.frame);
    }
    // The bar's two halves stand in the corners.
    if (bar && renderer.mapDrawn)
      for (let y = 0; y < bar; y++) {
        const row = p.pixels.subarray(y * 320, (y + 1) * 320);
        const line = renderer.pixels.subarray(y * width, (y + 1) * width);
        assert.deepEqual([line.slice(0, 160), line.slice(width - 160)], [row.slice(0, 160), row.slice(160)], "the bar, line " + y);
      }
  };
  return { plain, wide, rules, renderer, step };
}
