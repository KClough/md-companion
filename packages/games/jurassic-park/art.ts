// A thing's sprite list in the cartridge: 14 bytes a piece (its tiles' place, its place, what to add to the tile number,
// the chip's flips and palette, how many tiles, its size), ended by a long word of 0. The game's builder reads it at
// $2848, and sends the tiles to video memory from there.
import { s16 } from "../shared/bytes.ts";
import { u16, u32 } from "./memory.ts";

export interface Piece {
  /** Where its tiles are in the cartridge. */
  from: number;
  dx: number;
  dy: number;
  /** What the game adds up for the chip's word, without the thing's first tile. */
  look: number;
  flips: number;
  tiles: number;
  /** The chip's size byte: width - 1 in bits 2 and 3, height - 1 in bits 0 and 1. */
  size: number;
}

const PIECE = 14;
const MOST = 40;

/** Null where there is no list, or one whose tiles are not in the cartridge. */
export function pieces(rom: Uint8Array, at: number): Piece[] | null {
  const list: Piece[] = [];
  for (; list.length < MOST; at += PIECE) {
    if (at < 0x200 || at + PIECE > rom.length) return null;
    const from = u32(rom, at) & 0xffffff;
    if (from === 0) return list;
    const size = rom[at + 13] & 15;
    const tiles = (((size >> 2) & 3) + 1) * ((size & 3) + 1);
    if (from < 0x200 || from + tiles * 32 > rom.length) return null;
    const word = u16(rom, at + 10);
    list.push({
      from,
      dx: s16(rom, at + 4),
      dy: s16(rom, at + 6),
      look: u16(rom, at + 8) + (word & 0x07ff),
      flips: word & 0x9800,
      tiles,
      size,
    });
  }
  return null;
}

/** Bits of a thing's looks: not drawn at all, fixed on the screen, mirrored, upside down. */
export const FIXED = 0x20;
const HIDDEN = 0x02;
const OFF = 0x40;
export const hidden = (looks: number, looks2: number): boolean => (looks & HIDDEN) !== 0 || (looks2 & OFF) !== 0;

/** A piece's place from its thing's, as the game works it out. */
export function placed(p: Piece, looks: number): [number, number] {
  const wide = (((p.size >> 2) & 3) + 1) * 8;
  const high = ((p.size & 3) + 1) * 8;
  return [looks & 0x0800 ? -p.dx - wide : p.dx, looks & 0x1000 ? -p.dy - high : p.dy];
}
