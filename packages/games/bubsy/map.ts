// A chapter's ground as the game keeps it: a plan in work RAM, one word for every 32 x 32 pixel block, a table of
// blocks in the cartridge, sixteen words each, and a table that gives the chip's entry for each of those. The routine
// that draws the columns ahead of the camera reads the same three, so what it will draw next is known before it does.
import { u16 } from "../shared/bytes.ts";

/** Blocks in a row of the plan, and rows. */
const ACROSS = 0x2a2e;
const DOWN = 0x2a30;
const PLAN = 0x2a32;
/** The plan's memory ends where the player's records begin. */
const PLAN_END = 0xd37a;
const BLOCKS = 0x6276a;
/** Four bytes each: what the ground does, then the chip's entry. */
const ENTRIES = 0x51e02;

export const CAMERA_X = 0x6e;
export const CAMERA_Y = 0x70;
/** The lowest and highest place of the camera, across and down. */
export const LEAST_X = 0x76;
export const LEAST_Y = 0x78;
export const MOST_X = 0x7a;
export const MOST_Y = 0x7c;
export const CHAPTER = 0x248;

/** Code of the checked cartridge: the column routine, the things' loop, the routine that draws one, the list of what waits. */
const CODE: readonly (readonly [number, readonly number[]])[] = [
  [0x4062, [0x41f9, 0x00ff, 0x2a32]],
  [0x40a0, [0x41f9, 0x0006, 0x276a, 0x43f9, 0x0005, 0x1e02]],
  [0x140742, [0x2f0d, 0x4bf9, 0x00ff, 0x1f84]],
  [0x140768, [0x2279, 0x00ff, 0x00d4]],
  [0xf3464, [0x1039, 0x00ff, 0x00ce]],
  [0x1b25c, [0x2079, 0x00ff, 0x008a]],
  [0x3df6, [0x1039, 0x00ff, 0x00cf]],
];

/** False for a copy whose code lies elsewhere or was changed there. */
export function sameCode(rom: Uint8Array): boolean {
  return rom.length >= 0x200000 && CODE.every(([at, words]) => words.every((w, i) => u16(rom, at + i * 2) === w));
}

export class Ground {
  /** The plan's size in cells of 8 pixels. */
  width = 0;
  height = 0;
  private blocks = 0;
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  /** Reads the plan's size. False when there is none. */
  read(): boolean {
    this.blocks = u16(this.ram, ACROSS);
    const rows = u16(this.ram, DOWN);
    this.width = this.blocks * 4;
    this.height = rows * 4;
    return this.blocks > 0 && rows > 0 && PLAN + this.blocks * rows * 2 <= PLAN_END;
  }

  /** The chip's entry for a cell of the plan. */
  entry(x: number, y: number): number {
    const { ram, rom } = this;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    const block = u16(ram, PLAN + ((y >> 2) * this.blocks + (x >> 2)) * 2);
    const cell = u16(rom, BLOCKS + block * 32 + ((y & 3) * 4 + (x & 3)) * 2);
    return u16(rom, ENTRIES + cell * 4 + 2);
  }
}
