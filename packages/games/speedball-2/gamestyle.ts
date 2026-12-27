// Speedball 2's look for the second screen: the letters of its password page and the colours of its
// gym, read from the player's own cartridge, so the pages wear them from the first moment.
//
// The font is kept whole in the ROM at $2D7EC, 32 bytes a tile: capitals (colour 8), the digits 0 to 9
// (colour 1), small letters (colour 15), "+" and "-". Each is laid out here as code = ASCII in one
// colour. The few marks it lacks are drawn here. The colours are the gym's palette line at $29EDE: white, its dark blue-grey and its steel.

import { readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

const FONT_ROM = 0x2d7ec;
const LINE_ROM = 0x29ede;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz+-";
/** Our own drawings, eight rows each, bit 7 the leftmost dot. */
const MARKS: Record<string, number[]> = {
  ".": [0, 0, 0, 0, 0, 0xc0, 0xc0, 0],
  ",": [0, 0, 0, 0, 0, 0x60, 0x60, 0xc0],
  ":": [0, 0xc0, 0xc0, 0, 0xc0, 0xc0, 0, 0],
  "'": [0xc0, 0xc0, 0x80, 0, 0, 0, 0, 0],
  "/": [0x06, 0x0c, 0x0c, 0x18, 0x30, 0x30, 0x60, 0],
  "%": [0xc2, 0xc6, 0x0c, 0x18, 0x30, 0x66, 0x86, 0],
};
const [WHITE, DARK, STEEL, SHADE] = [2, 6, 3, 5];
const FRAME = [0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98];

export const SPEEDBALL_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 0x7a,
  charOf: (code) => {
    const c = String.fromCharCode(code);
    return LETTERS.includes(c) || c in MARKS ? c : "";
  },
  textColour: WHITE,
  backColour: DARK,
  shadowColours: [0],
  frameTiles: FRAME,
  frameLine: 0,
};

/** Null when this cartridge has no such letters. */
export function readSpeedballStyle(rom: Uint8Array): GameStyleView | null {
  if (rom.length < FONT_ROM + LETTERS.length * 32) return null;
  const vram = new Uint8Array(0x10000);
  for (const [i, c] of [...LETTERS].entries())
    for (let n = 0; n < 32; n++) {
      const pair = rom[FONT_ROM + i * 32 + n]!;
      vram[c.charCodeAt(0) * 32 + n] = (pair & 0xf0 ? WHITE << 4 : 0) | (pair & 0x0f ? WHITE : 0);
    }
  for (const [c, rows] of Object.entries(MARKS))
    for (const [y, row] of rows.entries())
      for (let x = 0; x < 8; x++) if (row & (0x80 >> x)) vram[c.charCodeAt(0) * 32 + y * 4 + (x >> 1)]! |= x & 1 ? WHITE : WHITE << 4;
  // A plain steel edge round the page, two dots wide with a shaded one inside it.
  for (const [i, tile] of FRAME.entries())
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const [col, row] = [i % 3, Math.floor(i / 3)];
        const edge = Math.min(col === 0 ? x : col === 2 ? 7 - x : 8, row === 0 ? y : row === 2 ? 7 - y : 8);
        const colour = edge < 2 ? STEEL : edge === 2 ? SHADE : DARK;
        vram[tile * 32 + y * 4 + (x >> 1)]! |= x & 1 ? colour : colour << 4;
      }
  const cram = new Uint16Array(64);
  for (let i = 0; i < 16; i++) cram[i] = (rom[LINE_ROM + 2 * i]! << 8) | rom[LINE_ROM + 2 * i + 1]!;
  // The pages' own back and letters must be the ones the gym has.
  if (cram[WHITE] !== 0xeee || cram[DARK] !== 0x422) return null;
  return readGameStyle(SPEEDBALL_STYLE, { vram, cram, reg: new Uint8Array(24) });
}
