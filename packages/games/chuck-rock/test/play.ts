// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Start through the title into the first stage and to the right with jumps and belly-butts, as far as the first cliff. */
export function play(f: number): string {
  if (f < 750) return f > 200 && f < 560 && f % 100 < 6 ? "Start" : "";
  if (f >= FROM_CLIFF - 140) return "Right";
  return (f % 700 > 560 ? "Left" : "Right") + (f % 90 < 40 ? "+C" : "") + (f % 45 > 40 ? "+B" : "");
}

/** Where the two ways on begin, as buttons and frames each. */
export const FROM_CLIFF = 1640;
/** The rock beside the cliff is lifted, carried back and thrown to both sides. */
export const ROCK: readonly (readonly [string, number])[] = [
  ["Left", 14],
  ["", 4],
  ["Down", 16],
  ["Down+B", 6],
  ["", 40],
  ["Left", 50],
  ["Left+B", 6],
  ["", 80],
];
/** Over the cliff by way of the rock, and on. */
export const OVER: readonly (readonly [string, number])[] = [
  ["Left", 30],
  ["Right+C", 14],
  ["", 24],
  ["Right+C", 40],
  ["Right", 60],
];

/** The same presses on two machines, one with the wide view. After every frame work RAM and the console's own picture must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480, height = 270) {
  const plain = new Genesis(cartridge, { version: 0xe0, sound: true, render: true });
  const wide = new Genesis(cartridge, { version: 0xe0, sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  rules.viewHeight = height;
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
      const at = (y + renderer.top) * renderer.outWidth + renderer.left;
      if (a.some((c, x) => c !== renderer.pixels[at + x]))
        assert.fail("the console's picture differs on line " + y + ", frame " + wide.frame);
    }
  };
  const load = (state: MachineState): void => {
    plain.restore(state);
    wide.restore(state);
  };
  return { plain, wide, rules, renderer, step, load };
}
