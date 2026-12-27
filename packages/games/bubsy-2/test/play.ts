// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
export const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

/** Bubsy can be moved in the first level from here on. */
export const STARTS = 2700;

const PRESSES: readonly (readonly [from: number, to: number, buttons: string])[] = [
  [900, 905, "Start"],
  [1265, 1270, "Start"],
  // To the first door of the hall, and in.
  [1870, 1914, "Right"],
  [1934, 1950, "Right"],
  [1970, 1990, "Up"],
];
/** Through the title and the hall, then to the right through the first level with jumps, now and then back. */
export function play(f: number): string {
  if (f < STARTS) return PRESSES.find(([from, to]) => f >= from && f < to)?.[2] ?? "";
  const g = f - STARTS;
  return (g % 900 > 700 ? "Left" : "Right") + (g % 100 < 20 ? "+A" : "");
}

/** The same presses on two machines, one with the wide view. After every frame work RAM and the console's own picture must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480, height = 270) {
  const plain = new Genesis(cartridge, { sound: true, render: true });
  const wide = new Genesis(cartridge, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  rules.viewHeight = height;
  // The figures stay where the console has them, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const step = (buttons: string): void => {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = rules.scene !== "level";
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + wide.frame);
    const p = plain.renderer!;
    for (let y = 0; y < p.outHeight; y++) {
      const a = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = (renderer.top + y) * renderer.outWidth + renderer.left;
      if (a.some((c, x) => c !== renderer.pixels[at + x]))
        assert.fail("the console's picture differs on line " + y + ", frame " + wide.frame);
    }
  };
  return { plain, wide, rules, renderer, step };
}
