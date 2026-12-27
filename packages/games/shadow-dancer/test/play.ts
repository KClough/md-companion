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
export const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

/** Through the title, then through the first stage: right with knives, over the crates, now and then back. */
export function play(f: number): string {
  if (f < 760) return f > 300 && f % 120 < 6 ? "Start" : "";
  const g = f - 1560;
  if (g < 0) return "";
  return (g % 700 > 600 ? "Left" : "Right") + (g % 90 < 30 ? "+C" : "") + (g % 24 < 4 ? "+B" : "");
}

/** The same presses on two machines, one with the wide view. After every frame work RAM and the console's own picture must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480) {
  const plain = new Genesis(cartridge, { sound: true, render: true });
  const wide = new Genesis(cartridge, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  // The status display stays where the console has it, so that the whole middle compares.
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
