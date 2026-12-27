// Landstalker's look for the second screen ("Second screen theme: Game"): the letters of its talk
// box, the box's frame and its colours, read from the player's own ROM and the running game.
//
// The game keeps no font in video memory: it draws each line of a conversation into tiles as it
// goes ($A500 on, two tiles tall a line). The letters come from a 1-bit font in the ROM, 30 bytes a
// letter (15 rows of one word, the letter in the high 8 bits), found through the pointer its
// letter routine loads (`movea.l (MainFontPtr).l,a0` then `adda.l d7,a0`, at $23644 in the US
// cartridge and $2365A in the French one; routine and label from the public disassembly, github.com/lordmir/landstalker_disasm,
// code/text/stringfuncs2.asm). Codes, read from the letters themselves: 0 space, 1-10 the digits,
// $0B-$24 capitals, $25-$3E small letters, then punctuation; $55-$61 French accents. The routine draws a set bit in
// colour 11 and leaves the rest in colour 10.
//
// The talk box is on the window plane in palette line 3: mirrored corner $6B5, top and bottom $6B6,
// sides $6B7, inside colour 10; the same line and tiles make the status strip at the top of the
// screen ($6B4 its blank), so they are in video memory whenever Nigel is in play. In play line 3
// holds a deep violet back (10), white letters (11) and a grey bevel (14); the opening sequence
// (the strip's first tile with priority) uses other colours and is not read.

import type { Genesis } from "../../machine/src/genesis.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";

/** The letter routine's `movea.l (MainFontPtr).l,a0; adda.l d7,a0`: in the US cartridge, then in the French one. */
const FONT_LOAD_AT = [0x23644, 0x2365a];
export const GLYPH_BYTES = 30;
export const FRAME_CORNER = 0x6b5;
export const FRAME_TOP = 0x6b6;
export const FRAME_SIDE = 0x6b7;
/** The status strip's first word in work RAM: this tile, line 3, no priority, in play only. */
export const HUD_ROW = 0x1c00;
export const HUD_IN_PLAY = 0x66b4;

/** Where the look is laid out for the shared reader: tiles of a made-up video memory. */
const FONT_TILE = 0x100;
const LOWER = 0x80;
const FILL_TILE = 0x300;
const LAST_CODE = 0x4f;
/** The French font goes on with accented letters; the US cartridge has something else there. */
const FRENCH_LAST_CODE = 0x62;
const PUNCTUATION: Record<number, string> = {
  0x40: ".",
  0x41: ",",
  0x42: "?",
  0x43: "!",
  0x44: "/",
  0x47: ":",
  0x48: "-",
  0x49: "'",
  0x4e: "(",
  0x4f: ")",
  0x55: "é",
  0x56: "à",
  0x57: "è",
  0x58: "ù",
  0x59: "â",
  0x5a: "ê",
  0x5b: "î",
  0x5c: "ô",
  0x5d: "û",
  0x5e: "ç",
  0x5f: "ë",
  0x60: "ï",
  0x61: "ü",
  0x62: ";",
};

export function charOf(code: number): string {
  if (code >= 1 && code <= 10) return String.fromCharCode(0x30 + code - 1);
  if (code >= 0x0b && code <= 0x24) return String.fromCharCode(0x41 + code - 0x0b);
  if (code >= 0x25 && code <= 0x3e) return String.fromCharCode(0x61 + code - 0x25);
  return PUNCTUATION[code] ?? "";
}

export const LS_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  lowerTile: LOWER,
  charOf,
  textColour: 11,
  backColour: 10,
  frameTiles: [
    FRAME_CORNER,
    FRAME_TOP,
    FRAME_CORNER | 0x800,
    FRAME_SIDE,
    FILL_TILE,
    FRAME_SIDE | 0x800,
    FRAME_CORNER | 0x1000,
    FRAME_TOP | 0x1000,
    FRAME_CORNER | 0x1800,
  ],
  frameLine: 3,
  stillLines: [3],
  accept: (look) => lsLookFits(look),
  accents: { grey: [3, 14] },
};

/** A look worth keeping: readable letters on a back that is not black (a fade, or the opening's box). */
export function lsLookFits(look: GameStyleView): boolean {
  return look.back !== "#000000" && contrast(look.text, look.back) >= 4.5;
}

/** The font's place in the ROM and its last letter, or null when the routine is at neither known address. */
export function fontOf(rom: Uint8Array): { at: number; last: number } | null {
  const w = (a: number) => (rom[a]! << 8) | rom[a + 1]!;
  const l = (a: number) => w(a) * 0x10000 + w(a + 2);
  const load = FONT_LOAD_AT.find((a) => a + 8 <= rom.length && w(a) === 0x2079 && w(a + 6) === 0xd1c7);
  if (load === undefined) return null;
  const last = load === FONT_LOAD_AT[0] ? LAST_CODE : FRENCH_LAST_CODE;
  const ptr = l(load + 2);
  if (ptr + 4 > rom.length) return null;
  const at = l(ptr);
  return at + (last + 1) * GLYPH_BYTES <= rom.length ? { at, last } : null;
}

/** The letters as 4-bit tiles (upper half at `FONT_TILE + code`, lower at `+ LOWER`): set bits text, the rest back. */
export function fontTiles(rom: Uint8Array, font: number, last = LAST_CODE): Uint8Array {
  const vram = new Uint8Array(0x10000);
  for (let code = 1; code <= last; code++) {
    for (let row = 0; row < 16; row++) {
      const bits = row < 15 ? rom[font + code * GLYPH_BYTES + row * 2]! : 0;
      const at = (FONT_TILE + code + (row >> 3) * LOWER) * 32 + (row & 7) * 4;
      for (let x = 0; x < 8; x += 2) {
        const hi = bits & (0x80 >> x) ? 11 : 10;
        const lo = bits & (0x40 >> x) ? 11 : 10;
        vram[at + (x >> 1)] = (hi << 4) | lo;
      }
    }
  }
  vram.fill(0xaa, FILL_TILE * 32, FILL_TILE * 32 + 32);
  return vram;
}

/** The ROM's letters with the live frame and colours, laid out as video memory; null outside play. */
export function lsVdp(machine: Genesis, font: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  if (u16(machine.ram, HUD_ROW) !== HUD_IN_PLAY) return null;
  const live = machine.vdp.vram;
  font.set(live.subarray(FRAME_CORNER * 32, (FRAME_SIDE + 1) * 32), FRAME_CORNER * 32);
  return { vram: font, cram: machine.vdp.cram, reg: machine.vdp.reg };
}

/** The shared watcher, reading the made-up video memory; nothing when the ROM's letters are at neither known place. */
export function lsStyleWatch(machine: Genesis, feed: Parameters<ReturnType<typeof gameStyleWatch>>[1]) {
  const found = fontOf(machine.rom);
  const font = found && fontTiles(machine.rom, found.at, found.last);
  return gameStyleWatch({ ...LS_STYLE, lastCode: found?.last ?? LAST_CODE }, (m) => (font ? lsVdp(m, font) : null))(machine, feed);
}
