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
/** Every checked copy here, by its version. */
export const copies = (found?.copies ?? []).filter((c) => c.identity.support === "supported" && !/\.(zip|7z)$/i.test(c.path));
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Start through the title, then through the first stage: right, now and then back, with jumps and knives. */
export function play(f: number): string {
  if (f < 900) return f > 300 && f % 120 < 6 ? "Start" : "";
  return (f % 700 > 600 ? "Left" : "Right") + (f % 90 < 20 ? "+C" : "") + (f % 30 < 5 ? "+B" : "");
}

/** The same presses on two machines, one with the wide view. After every frame work RAM and the console's own picture must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480) {
  const plain = new Genesis(cartridge, { sound: true, render: true });
  const wide = new Genesis(cartridge, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  // The bar stays where the console has it, so that the whole middle compares.
  rules.panelsAtEdges = false;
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
    for (let y = 0; y < p.outHeight; y++) {
      const a = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = y * renderer.outWidth + renderer.left;
      if (a.some((c, x) => c !== renderer.pixels[at + x]))
        assert.fail("the console's picture differs on line " + y + ", frame " + wide.frame);
    }
  };
  return { plain, wide, rules, renderer, step };
}
