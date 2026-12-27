// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { knownCartridge } from "../level.ts";
import { game } from "../module.ts";
import { wideView } from "../wideview.ts";

export const rom = findGames()
  .filter((g) => g.known.game.id === game.id)
  .flatMap((g) => g.copies ?? [])
  .map((copy) => cartridgeImage(new Uint8Array(readFileSync(copy.path))))
  .find((image) => knownCartridge(image));

/** By this frame of `play` the first round is up. */
export const ROUND = 1100;
/** From power-on: Start past the title and the story, then a way to the right with jumps and shots. */
export function play(f: number): string {
  if (f < ROUND) return [700, 825, 950].some((from) => f >= from && f < from + 5) ? "Start" : "";
  const at = (f - ROUND) % 120;
  return "Right" + (at >= 60 && at < 80 ? "+B" : "") + (at % 30 < 4 ? "+A" : "");
}

/** The same presses on two machines, one with the bigger picture. After every frame work RAM, video RAM and the console's own picture must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480, height = 270) {
  const plain = new Genesis(cartridge, { sound: true, render: true });
  const wide = new Genesis(cartridge, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  rules.viewHeight = height;
  // Score and lives stay where the console has them, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const step = (buttons: string): void => {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === renderer.width && renderer.outHeight === 224;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + wide.frame);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video RAM, frame " + wide.frame);
    const p = plain.renderer!;
    for (let y = 0; y < p.outHeight; y++) {
      const a = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = (y + renderer.top) * renderer.outWidth + renderer.left;
      const x = a.findIndex((c, i) => c !== renderer.pixels[at + i]);
      if (x >= 0) assert.fail(`the console's picture differs at ${x}, ${y}, frame ${wide.frame}`);
    }
  };
  return { plain, wide, rules, renderer, step };
}
