// A stage's ground as the game keeps it: a plan of one byte for every 32 x 32 pixel block, and a dictionary of blocks,
// sixteen tile entries each. The routine that draws the columns ahead of the camera ($2D82 in the European cartridge)
// reads the same words, in every release, so what it will draw next is known before it does.
const MODE = 0xb1d0;
/** Masks for a pixel position across and down, both with the low five bits left out. */
const MASK_X = 0xb1e4;
const MASK_Y = 0xb1e6;
/** Bytes in one row of the plan. */
const STRIDE = 0xb1ec;
/** Pointers into the cartridge, or into work RAM for a plan the game changes. */
const BLOCKS = 0xb1f6;
const PLAN = 0xb1fa;

export function word(bytes: Uint8Array, at: number): number {
  return (bytes[at & 0xffff] << 8) | bytes[(at + 1) & 0xffff];
}
export const s16 = (v: number): number => (v << 16) >> 16;

export class Ground {
  /** The plan's size in cells. */
  width = 0;
  height = 0;
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;
  private stride = 0;
  private blocks = 0;
  private plan = 0;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  /** Reads where the plan is. False when the game draws this scene without one. */
  read(): boolean {
    const { ram } = this;
    const mode = word(ram, MODE);
    this.width = (word(ram, MASK_X) + 32) >> 3;
    this.height = (word(ram, MASK_Y) + 32) >> 3;
    this.stride = word(ram, STRIDE);
    this.blocks = this.pointer(BLOCKS);
    this.plan = this.pointer(PLAN);
    return mode >= 2 && mode <= 8 && this.blocks > 0 && this.plan > 0 && this.width * this.height <= 0x10000;
  }

  private pointer(at: number): number {
    return ((word(this.ram, at) << 16) | word(this.ram, at + 2)) >>> 0;
  }

  private byte(at: number): number {
    return at >= 0xffff0000 ? this.ram[at & 0xffff] : at < this.rom.length ? this.rom[at] : 0;
  }

  /** The number of the block that holds a cell. */
  block(x: number, y: number): number {
    return this.byte(this.plan + (y >> 2) * this.stride + (x >> 2));
  }

  /** The chip's entry for an 8-pixel cell; it goes round past the plan's ends, as the game's own reader does. */
  entry(x: number, y: number): number {
    x &= this.width - 1;
    y &= this.height - 1;
    const at = this.blocks + this.block(x, y) * 32 + ((y & 3) * 4 + (x & 3)) * 2;
    return (this.byte(at) << 8) | this.byte(at + 1);
  }
}
