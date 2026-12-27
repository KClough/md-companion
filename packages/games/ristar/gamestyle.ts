// Ristar's look for the second screen ("Second screen theme: Game"): the slanted capitals of its cards and
// password page, yellow with an orange edge, in the colours of the status display's own line.
//
// The font is packed in the cartridge at $1FE000: 42 tiles, the digits, two exclamation marks, a colon, then A to Z
// without O (the game writes 0) and with Q last. The colours are the 16 words at $1EEBE that the game loads into
// line 2 as every round begins. There is no window frame, so the panels stand on that line's darkest blue.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, type GameStyleFacts, type GameStyleView, gameStyleWatch, readGameStyle } from "../shared/gamestyle.ts";

const FONT_AT = 0x1fe000;
const LINE_AT = 0x1eebe;
const CODES = "0123456789\0!:ABCDEFGHIJKLMNPRSTUVWXYZ-.QO";
const FONT_TILES = CODES.length - 1;
const FONT_TILE = 0x100;

export const RISTAR_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: CODES.length,
  charOf: (code) => (code >= 1 && code <= CODES.length && CODES[code - 1] !== "\0" ? CODES[code - 1]! : ""),
  textColour: 3,
  backColour: 0,
  edgeColours: [4, 5],
  shadowColours: [1],
  // No frame: nine see-through tiles.
  frameTiles: Array.from({ length: 9 }, (_, i) => i),
  frameLine: 0,
  accents: { white: [0, 2], orange: [0, 4], night: [0, 11], sky: [0, 9] },
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 4.5,
};

/** The game's own packing ($4BBE): flags from the highest bit of a byte; a plain byte, or a copy of what came before. */
export function unpack(rom: Uint8Array, at: number, most: number): Uint8Array {
  const out = new Uint8Array(most);
  let [size, flags, left] = [0, 0, 0];
  const bit = (): number => {
    if (!left) [flags, left] = [rom[at++]!, 8];
    return (flags >> --left) & 1;
  };
  while (size < most && at < rom.length) {
    if (bit()) {
      out[size++] = rom[at++]!;
      continue;
    }
    let back: number;
    let count: number;
    if (bit()) {
      const pair = rom[at]! | (rom[at + 1]! << 8);
      at += 2;
      if (!pair) break;
      back = 0x2000 - (pair >> 3);
      count = pair & 7 ? (pair & 7) + 2 : rom[at++]! + 1;
    } else {
      count = bit() * 2;
      count += bit() + 2;
      back = 256 - rom[at++]!;
    }
    for (; count && size < most; count--, size++) out[size] = out[size - back] ?? 0;
  }
  return out;
}

/** The font and the line, laid out as video memory; null when the cartridge holds others at these places. */
export function ristarFontVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  if (rom.length < 0x200000) return null;
  const cram = new Uint16Array(64);
  for (let i = 1; i < 16; i++) cram[i] = (rom[LINE_AT + i * 2]! << 8) | rom[LINE_AT + i * 2 + 1]!;
  if (cram[2] !== 0xeee || cram[3] !== 0xee || cram[11] !== 0x422) return null;
  const vram = new Uint8Array(0x10000);
  const at = (FONT_TILE + 1) * 32;
  vram.set(unpack(rom, FONT_AT, FONT_TILES * 32), at);
  vram.copyWithin(at + FONT_TILES * 32, at, at + 32);
  return { vram, cram, reg: new Uint8Array(24) };
}

/** Null when this cartridge has no such font. */
export function readRistarStyle(rom: Uint8Array): GameStyleView | null {
  const vdp = ristarFontVdp(rom);
  const look = vdp && readGameStyle(RISTAR_STYLE, vdp);
  return look && RISTAR_STYLE.accept!(look) ? look : null;
}

export function ristarStyleWatch(machine: Genesis, feed: WatchFeed) {
  const vdp = ristarFontVdp(machine.rom);
  return gameStyleWatch(RISTAR_STYLE, () => vdp)(machine, feed);
}
