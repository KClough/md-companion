// The levels as the cartridge keeps them: a list of screens for each of the two planes, each screen packed on its own.
// The game copies the places of a level's lists into work RAM when the level begins, and everything here starts from those.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";

/** Four worlds of play; the fifth is the hall with the orchestra, the titles and the end. */
export const WORLD = 0x792;
export const WORLDS = 4;
/** The part of the world under way ($1582), and how many it has; the last is the bonus room. */
export const PART = 0x78c;
export const PARTS = 0x7a0;
/** 1 in the world that goes up instead of along. */
const TALL = 0x79e;
/** For each plane: which screens follow each other, where each is packed, how many there are, and where the lower half begins ($138C). */
const PLANES = [
  { order: 0x8d2, packed: 0x8d6, count: 0x8de, split: 0x8f6, more: 0 },
  // The near one is always in front, in the fourth palette ($8DEC).
  { order: 0x8fe, packed: 0x902, count: 0x90a, split: 0x922, more: 0xe000 },
] as const;
const ACROSS = 40;
const DOWN = 32;

export const CAMERA_X = 0x800;
export const CAMERA_Y = 0x804;
/** Not 0 where the near plane passes by faster than the ground. */
const FASTER = 0x770;
/** The player's foot from the left and the top of the picture, and their width and height. */
export const PLAYER_X = 0x7fc;
export const PLAYER_Y = 0x7fe;
export const PLAYER_W = 0x7cc;
export const PLAYER_H = 0x7ce;

/** The routines this reads the same way as: the screens, the columns, the things, the score that is counted as notes. */
export function sameCode(rom: Uint8Array): boolean {
  return (
    u32(rom, 0xa9fe) === 0x4e560000 && u32(rom, 0x45c4) === 0x4e56fffc && u32(rom, 0x86d4) === 0x33fc0001 && u32(rom, 0xb946) === 0x00ff244c
  );
}

export const isTall = (ram: Uint8Array): boolean => ram[TALL] === 1;

/** The part's number while it goes to be loaded anew, with the old one still on the screen ($240C, $CFFE). */
export const GOES = 0xff;

/** Cells across and down of the part under way, or null when there is none in memory. */
export function partSize(rom: Uint8Array, ram: Uint8Array): [number, number] | null {
  if (ram[WORLD] >= WORLDS || (ram[PART] >= ram[PARTS] && ram[PART] !== GOES) || ram[TALL] > 1) return null;
  const at = u32(ram, PLANES[0].count);
  if (at < 0x200 || at >= rom.length) return null;
  const screens = u16(rom, at);
  if (screens < 1 || screens > 30) return null;
  return isTall(ram) ? [ACROSS, screens * DOWN] : [screens * ACROSS, DOWN];
}

const unpacked = new WeakMap<Uint8Array, Map<number, Uint16Array>>();

/** One screen of 40 by 32 cells ($A9FE): runs of one entry, and runs of different ones with the high bit set. */
function screen(rom: Uint8Array, at: number): Uint16Array {
  let known = unpacked.get(rom);
  if (!known) unpacked.set(rom, (known = new Map()));
  let cells = known.get(at);
  if (cells) return cells;
  cells = new Uint16Array(ACROSS * DOWN);
  known.set(at, cells);
  let p = at + 2;
  if (u16(rom, at) === 0) {
    for (let i = 0; i < cells.length; i++, p += 2) cells[i] = u16(rom, p);
    return cells;
  }
  for (let i = 0; i < cells.length && p < rom.length - 3; ) {
    const run = u16(rom, p);
    p += 2;
    if (run === 0) break;
    const length = Math.min(run & 0x7fff, cells.length - i);
    if (run > 0x8000) for (let n = 0; n < length; n++, p += 2) cells[i++] = u16(rom, p);
    else {
      cells.fill(u16(rom, p), i, i + length);
      i += length;
      p += 2;
    }
  }
  return cells;
}

/** The chip's entry for a cell of a plane's own world, 0 outside it. */
export function planeCell(rom: Uint8Array, ram: Uint8Array, plane: 0 | 1, x: number, y: number): number {
  const lists = PLANES[plane];
  const tall = isTall(ram);
  const n = Math.floor(tall ? y / DOWN : x / ACROSS);
  if (x < 0 || y < 0 || (tall ? x >= ACROSS : y >= DOWN) || n >= u16(rom, u32(ram, lists.count))) return 0;
  const row = y & (DOWN - 1);
  const lower = tall || row >= u16(rom, u32(ram, lists.split)) ? 1 : 0;
  const which = rom[u32(ram, lists.order) + n * 2 + lower];
  return screen(rom, u32(rom, u32(ram, lists.packed) + which * 4))[row * ACROSS + (x % ACROSS)] | lists.more;
}

/** Where a plane stands for this camera ($CAEC): the near one a quarter faster where the level asks for it. */
export function planeAt(ram: Uint8Array, plane: 0 | 1, x: number, y: number): [number, number] {
  if (plane === 0 || ram[FASTER] === 0) return [x, y];
  return isTall(ram) ? [x, y + (y >> 2)] : [x + (x >> 2), y];
}

/** A part is up and lit. */
export function partUp({ rom, ram, vdp }: Genesis): boolean {
  return partSize(rom, ram) !== null && (vdp.reg[1] & 0x40) !== 0 && vdp.reg[16] === 1 && vdp.reg[2] === 0x30;
}
