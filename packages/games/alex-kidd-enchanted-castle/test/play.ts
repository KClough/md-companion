// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { BEATS, HANDS, match, type Hand } from "../hands.ts";
import { word } from "../map.ts";
import { game } from "../module.ts";
import { wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Start through the title, then through the first stage: right, with jumps and punches. */
export function play(f: number): string {
  if (f < 1500) return f > 200 && f % 100 < 6 ? "Start" : "";
  return "Right" + (f % 80 < 20 ? "+C" : "") + (f % 30 < 5 ? "+B" : "");
}

/**
 * To the first gambling house: the first chest's money, the first door, yes to the bet. In a match it chooses the hand
 * that wins, or in the first round of all the one that draws; `early` presses the jump button half-way through a round.
 */
export function gambler(m: Genesis, early: boolean): () => string {
  let waited = 0;
  let round = 0;
  let choosing = false;
  return () => {
    const { ram, frame: f } = m;
    const doing = (ram[0xc141] >> 2) & 31;
    if (doing === 2) {
      const x = word(ram, 0xd018) - 128 + word(ram, 0xc210) - word(ram, 0xc234);
      if (!(ram[0xfe1f] | ram[0xfe20])) return x < 44 ? "Right" : f % 16 < 4 ? "B" : ++waited > 60 ? "Right" : "";
      if (Math.abs(x - 143) > 1) return x < 143 ? "Right" : "Left";
      return f % 40 < 10 ? "Up" : "";
    }
    if (doing !== 5) return f > 200 && f % 100 < 6 ? "Start" : "";
    const now = match(m.rom, ram);
    const open = ram[0xd024] === 0x44;
    if (open && !choosing) round++;
    choosing = open;
    if (!open || !now?.other) return f % 30 < 4 ? "C" : f % 30 > 12 && f % 4 < 2 ? "Up" : "";
    if (early && word(ram, 0xd02e) === 300) return "C";
    const want: Hand = round === 1 && !early ? now.other : BEATS[now.other];
    return ram[0xe190] !== HANDS.indexOf(want) && f % 8 < 2 ? "Up" : "";
  };
}

/** The same presses on two machines, one with the wide view. After every frame work RAM and the console's own picture must be the same on both. */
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
    for (let y = 0; y < p.outHeight; y++) {
      const a = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = y * renderer.outWidth + renderer.left;
      if (a.some((c, x) => c !== renderer.pixels[at + x]))
        assert.fail("the console's picture differs on line " + y + ", frame " + wide.frame);
    }
  };
  return { plain, wide, rules, renderer, step };
}
