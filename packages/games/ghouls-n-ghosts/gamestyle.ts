// The panels' look, read from the cartridge as the page loads: the status display's letters and figures (packed at
// $55240), its line of colours, and the small frame round TIME.
import { u16 } from "../shared/bytes.ts";
import { readGameStyle, type GameStyleFacts, type GameStyleView } from "../shared/gamestyle.ts";
import { unpackNemesis } from "../shared/nemesis.ts";
import type { Code } from "./code.ts";

const FONT_AT = 0x55240;
const FONT_TILES = 182;
/** Where the game puts the font in video memory; the frame's pieces are tiles of it. */
const FONT_TILE = 0x54a;
/** A to Z without J, Q, V, X and Z, then the two marks of the font; digits from 26, the colon at 36. */
const LETTERS = "ABCDEFGHIKLMNOPRSTUWY-!";
const DIGITS_AT = 26;
/**
 * Letters and marks the game has none of, drawn here in the manner of its own (two pixels thick, seven rows): a
 * character per tile, kept past the font's block.
 */
const OWN_AT = 200;
const OWN: readonly (readonly [string, readonly number[]])[] = [
  ["J", [0x3e, 0x0c, 0x0c, 0x0c, 0xcc, 0xcc, 0x78]],
  ["Q", [0x7c, 0xc6, 0xc6, 0xc6, 0xde, 0xcc, 0x76]],
  ["V", [0xc6, 0xc6, 0xc6, 0x6c, 0x6c, 0x38, 0x10]],
  ["X", [0xc6, 0x6c, 0x38, 0x38, 0x6c, 0xc6, 0xc6]],
  ["Z", [0xfe, 0x0c, 0x18, 0x30, 0x60, 0xc0, 0xfe]],
  [".", [0, 0, 0, 0, 0, 0x60, 0x60]],
  [",", [0, 0, 0, 0, 0x60, 0x60, 0xc0]],
  ["?", [0x78, 0xcc, 0x0c, 0x18, 0x30, 0x00, 0x30]],
  ["'", [0x60, 0x60, 0xc0, 0, 0, 0, 0]],
  ["(", [0x18, 0x30, 0x60, 0x60, 0x60, 0x30, 0x18]],
  [")", [0x60, 0x30, 0x18, 0x18, 0x18, 0x30, 0x60]],
  ["+", [0, 0x30, 0x30, 0xfc, 0x30, 0x30, 0]],
  ["/", [0x06, 0x0c, 0x18, 0x30, 0x60, 0xc0, 0x80]],
];
const FACE = 7;
/** The frame's pieces: the line along the foot, the same turned over for the top, the line down a side, a foot's corner. */
const [ACROSS, OVER, DOWN, FOOT] = [0x572, 0x572 | 0x1000, 0x570, 0x571];

export const GHOULS_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: OWN_AT + OWN.length,
  charOf: (code) => {
    if (code >= OWN_AT) return OWN[code - OWN_AT]?.[0] ?? "";
    if (code >= DIGITS_AT && code < DIGITS_AT + 10) return String(code - DIGITS_AT);
    if (code === DIGITS_AT + 10) return ":";
    return LETTERS[code - 1] ?? "";
  },
  textColour: FACE,
  backColour: 0,
  // The figures are white; the letters' shadow is red.
  edgeColours: [2],
  shadowColours: [8],
  // The frame round TIME: corners, the line along the top and foot, the line down the sides, nothing in the middle.
  // Its top corners stop short of the word, so the foot's corners stand at the top too, turned over.
  frameTiles: [FOOT | 0x1000, OVER, FOOT | 0x1800, DOWN, FONT_TILE, DOWN | 0x800, FOOT, ACROSS, FOOT | 0x800],
  frameLine: 0,
  accents: { white: [0, 2], red: [0, 8] },
};

/** The look straight from the cartridge; null when it holds something else there. */
export function readGhoulsStyle(rom: Uint8Array, code: Code): GameStyleView | null {
  const font = unpackNemesis(rom, FONT_AT, FONT_TILES);
  if (!font || font.length !== FONT_TILES * 32) return null;
  // The line's first colour is number 1.
  const line = code.hudColours - 2;
  if (u16(rom, line + 4) !== 0xeee || u16(rom, line + 14) !== 0x0ae || u16(rom, line + 16) !== 0x00e) return null;
  const vram = new Uint8Array(0x10000);
  vram.set(font, FONT_TILE * 32);
  OWN.forEach(([, rows], n) => {
    const at = (FONT_TILE + OWN_AT + n) * 32;
    rows.forEach((bits, y) => {
      for (let x = 0; x < 8; x++) if (bits & (0x80 >> x)) vram[at + y * 4 + (x >> 1)]! |= x & 1 ? FACE : FACE << 4;
    });
  });
  const cram = new Uint16Array(64);
  for (let i = 1; i < 16; i++) cram[i] = u16(rom, line + i * 2);
  return readGameStyle(GHOULS_STYLE, { vram, cram, reg: new Uint8Array(24) });
}
