// Ys III's look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts), read from the
// running console. Measured in the weapon shop, on the Equipment page and on the Status page of both
// copies: one 8 x 8 alphabet stays in video memory from tile $780 (figures $780 to $789, ! ? / = in
// $78A to $78D, a colon in $78F, capitals $790 to $7A9, ' and . in $7AE and $7AF, small letters $7B0
// to $7C9), the letters in colour 2 of palette line 0 with a dark shade (colour 14) on the black of
// colour 1. The capitals stand on the seventh row of their tile and the small letters on the eighth.
// Every box, the shops' and the Start menu's, is tile $7CA (corner), $7CB (top) and $7CC (sides),
// mirrored by flip bits, on the same line: a thin white edge on black. The shops write their own
// words in a thinner face made as they are said; the panels keep to the one that stays.
//
// The letters are laid out in a private copy, two tiles tall: the capitals a row lower than they are
// kept, so that both kinds stand on one line. The game's own pages write capitals only, and its g, j,
// p, q and y stop at the line; their tails are drawn here, in the font's two-dot strokes.

import type { Genesis } from "../../machine/src/genesis.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

const LIVE = 0x780;
const FONT = 0x100;
const LOWER = 0x80;
const FILL = 0x2f0;
const CORNER = 0x7ca;
const TOP = 0x7cb;
const SIDE = 0x7cc;
const SMALL_A = 0x30;
const SMALL_Z = 0x49;
const MARKS: Record<number, string> = { 0x0a: "!", 0x0b: "?", 0x0c: "/", 0x0f: ":", 0x2e: "'", 0x2f: "." };

/** Our own two rows under the line for the letters the game keeps without a tail (bit 7 the leftmost dot). */
const TAILS: Record<string, [number, number]> = { g: [0x06, 0x7c], j: [0x18, 0x70], p: [0xc0, 0xc0], q: [0x06, 0x06], y: [0x30, 0xe0] };

/** Tile $780 + n as a character; the shared reader counts from 1, so its code is n + 1. */
function charOf(code: number): string {
  const n = code - 1;
  if (n >= 0 && n < 10) return String(n);
  if (n >= 0x10 && n < 0x2a) return String.fromCharCode(65 + n - 0x10);
  if (n >= SMALL_A && n <= SMALL_Z) return String.fromCharCode(97 + n - SMALL_A);
  return MARKS[n] ?? "";
}

export const YS3_STYLE: GameStyleFacts = {
  fontTile: FONT,
  lowerTile: LOWER,
  lastCode: SMALL_Z + 1,
  charOf,
  textColour: 2,
  backColour: 1,
  shadowColours: [14],
  frameTiles: [CORNER, TOP, CORNER | 0x800, SIDE, FILL, SIDE | 0x800, CORNER | 0x1000, TOP | 0x1000, CORNER | 0x1800],
  frameLine: 0,
  stillLines: [0],
  accept: (look) => ysLookFits(look),
  // The dark green of the picture's own frame and the orange of its bars.
  accents: { window: [0, 14], bar: [0, 6] },
};

/** White on black, as every box has it: not a fade. */
export function ysLookFits(look: GameStyleView): boolean {
  return look.back === "#000000" && contrast(look.text, look.back) >= 10;
}

/** The console's letters and box laid out for the shared reader. */
export function ysTiles(live: Uint8Array): Uint8Array {
  const vram = new Uint8Array(0x10000);
  vram.fill(0x11, FONT * 32, (FONT + 2 * LOWER) * 32);
  vram.fill(0x11, FILL * 32, (FILL + 1) * 32);
  vram.set(live.subarray(CORNER * 32, (SIDE + 1) * 32), CORNER * 32);
  for (let n = 0; n <= SMALL_Z; n++) {
    const from = (LIVE + n) * 32;
    const to = (FONT + n + 1) * 32;
    if (n >= SMALL_A) vram.set(live.subarray(from, from + 32), to);
    else vram.set(live.subarray(from, from + 28), to + 4);
    TAILS[charOf(n + 1)]?.forEach((bits, row) => {
      const at = to + LOWER * 32 + 4 * row;
      for (let x = 0; x < 8; x++) if (bits & (0x80 >> x)) vram[at + (x >> 1)]! ^= x & 1 ? 0x03 : 0x30;
    });
  }
  return vram;
}

export const ysStyleWatch = gameStyleWatch(YS3_STYLE, (m: Genesis) => ({ vram: ysTiles(m.vdp.vram), cram: m.vdp.cram, reg: m.vdp.reg }));
