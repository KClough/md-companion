// The stage map. All twelve stages use one record at $FF20EC (the foreground streamer at $B150E reads it): the grid of
// 16-pixel blocks, its width in blocks, the four tile entries of every block, and the first tile. Grids with more than
// 255 kinds of block hold words, the others bytes.
export const FIELD = 176;
const ROWS = 16;
const GRID = 0x373c;

export function word(bytes: Uint8Array, at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

export interface Stage {
  /** 1 to 8: the scrolling stages. 9 to 12: the four short ones where a guardian waits. */
  number: number;
  /** In blocks. */
  width: number;
  blocks: number;
  tiles: number;
  words: boolean;
}

/** The stage in work RAM, or null when the record is not one the streamer could use. */
export function readStage(ram: Uint8Array, into: Stage): Stage | null {
  const number = word(ram, 0x14c4);
  const kinds = word(ram, 0x20f4);
  const width = word(ram, 0x2102);
  const blocks = word(ram, 0x20fc);
  const words = kinds > 255;
  if (number < 1 || number > 12 || width !== (number < 9 ? 320 : 63) || word(ram, 0x2104) !== ROWS) return null;
  if (word(ram, 0x20f6) !== 0xffff || word(ram, 0x20f8) !== GRID || word(ram, 0x20fa) !== 0xffff) return null;
  if (blocks !== GRID + width * ROWS * (words ? 2 : 1) || word(ram, 0x2120) !== 0 || word(ram, 0x2122) & 31) return null;
  into.number = number;
  into.width = width;
  into.blocks = blocks;
  into.tiles = word(ram, 0x2122) >> 5;
  into.words = words;
  return into;
}

// The camera word can already be advancing towards the next frame. Unwrap
// the chip's horizontal scroll at the nearest copy of the 512-pixel plane.
export function camera(ram: Uint8Array, vram: Uint8Array): number {
  const x = word(ram, 0x11d0);
  return x + (((-word(vram, 0x1400) - x + 256) & 511) - 256);
}

/** The first 8-pixel column the sides leave black. The last column of blocks in a guardian's room is a wall the camera stops short of (671 + 320). */
export function mapEnd(stage: Stage): number {
  return (stage.number < 9 ? stage.width : stage.width - 1) * 2;
}

/** The entry of an 8-pixel cell of the foreground. The plane is as tall as the grid, so a shake shows its last row above the first. */
export function foreground(ram: Uint8Array, stage: Stage, x: number, y: number): number {
  if (x < 0 || x >= stage.width * 2) return 0;
  y &= ROWS * 2 - 1;
  const at = (y >> 1) * stage.width + (x >> 1);
  const block = stage.words ? word(ram, GRID + at * 2) : ram[GRID + at];
  return (word(ram, (stage.blocks + block * 8 + (y & 1) * 4 + (x & 1) * 2) & 0xffff) + stage.tiles) & 0xffff;
}

// The entire looping background fits in video memory. Each band of eight
// lines uses its own horizontal scroll. Only the foreground needs streaming.
export function backdrop(vram: Uint8Array, x: number, y: number): number {
  return y < 0 || y >= FIELD / 8 ? 0 : word(vram, 128 * y + 2 * (x & 63));
}
