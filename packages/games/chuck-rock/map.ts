// The two layers of a stage as the game keeps them in work RAM: numbers of blocks, each block two cells by two in the
// cartridge. The routines read are the ones that draw a whole picture ($ECC8), a column of the ground ($F54C) and a
// column of the far layer ($F8C0). Work RAM as its low 16 bits.

/** The block table's place in the cartridge; the far layer's blocks begin FAR_BLOCKS after it. */
const BLOCKS = 0x0606;
const FAR_BLOCKS = 0xc00;
/** The ground: a word a block. Whatever is eaten or broken is changed here too. */
export const GROUND = 0x2494;
export const GROUND_ACROSS = 334;
/** Seven blocks stand before the stage on each side of its first corner, where the camera never goes. */
export const EDGE = 7;
/** The far layer: a byte a block, 14 rows, as high as the picture. */
const FAR = 0xa70c;
const FAR_ACROSS = 160;
const FAR_ROWS = 28;
/** By how many bits the far layer goes slower than the ground, 2 or 1. */
const SLOWER = 0x05fc;
/** A stage is 36 blocks high; the camera's lowest place shows the last of them. */
export const STAGE_HEIGHT = 0x160 + 224;

export const word = (bytes: Uint8Array, at: number): number => (bytes[at & 0xffff] << 8) | bytes[(at + 1) & 0xffff];
export const s16 = (v: number): number => (v << 16) >> 16;

export class Layers {
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;
  /** The far layer's length in cells. */
  private farEnd = FAR_ACROSS * 2;
  /** The plain entry it goes on with above and below, or -1. */
  private above = -1;
  private below = -1;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  private cell(blocks: number, block: number, x: number, y: number): number {
    const { ram, rom } = this;
    const at = ((word(ram, BLOCKS) << 16) | word(ram, BLOCKS + 2)) + blocks + s16(block << 3) + (y & 1) * 4 + (x & 1) * 2;
    return at >= 0 && at + 1 < rom.length ? (rom[at] << 8) | rom[at + 1] : 0;
  }

  /** Reads how long the stage is, in pixels: round it the game keeps one block over and over. */
  measure(): number {
    const { ram } = this;
    const at = (row: number, column: number): number => word(ram, GROUND + (row * GROUND_ACROSS + column) * 2);
    const border = at(0, 0);
    let column = GROUND_ACROSS - 1;
    const plain = (): boolean => {
      for (let row = EDGE; row < EDGE + STAGE_HEIGHT / 16; row++) if (at(row, column) !== border) return false;
      return true;
    };
    while (column >= EDGE && plain()) column--;
    const length = Math.max(0, column + 1 - EDGE) * 16;
    // The far layer ends about where the console's picture stops at the stage's end; after it come odd cells at most.
    const filler = ram[FAR + FAR_ACROSS * 14 - 1];
    let end = FAR_ACROSS;
    for (; end > 0; end--) {
      let cells = 0;
      for (let row = 0; row < 14; row++) if (ram[FAR + row * FAR_ACROSS + end - 1] !== filler) cells++;
      if (cells > 3) break;
    }
    const shown = (Math.max(0, length - 320) >> (word(ram, SLOWER) & 7)) + 320;
    this.farEnd = Math.min(FAR_ACROSS, Math.max(end, (shown + 15) >> 4)) * 2;
    this.above = this.below = -1;
    this.above = this.plain(0);
    this.below = this.plain(FAR_ROWS - 1);
    return length;
  }

  /** The entry that fills more than half of a row of the far layer. */
  private plain(row: number): number {
    const count = new Map<number, number>();
    for (let x = 0; x < this.farEnd; x++) {
      const entry = this.far(x, row);
      count.set(entry, (count.get(entry) ?? 0) + 1);
    }
    for (const [entry, n] of count) if (n * 2 > this.farEnd) return entry;
    return -1;
  }

  /** The chip's entry for a cell of the ground, counted from the stage's first corner. */
  ground(x: number, y: number): number {
    const column = Math.max(0, Math.min(GROUND_ACROSS - 1, (x >> 1) + EDGE));
    const row = Math.max(0, (y >> 1) + EDGE);
    return this.cell(0, word(this.ram, GROUND + (row * GROUND_ACROSS + column) * 2), x, y);
  }

  /**
   * The same for the far layer. It does not go up and down, and it goes slower than the ground, so the sides reach
   * past its first and last columns and a tall picture past its rows: there it goes on as its reflection, or as
   * plain sky or grass where its outer row is mostly that.
   */
  far(x: number, y: number): number {
    const { farEnd } = this;
    const across = x < 0 ? -1 - x : x >= farEnd ? 2 * farEnd - 1 - x : x;
    const beyond = y < 0 ? this.above : y >= FAR_ROWS ? this.below : -1;
    if (beyond >= 0) return beyond;
    const down = y < 0 ? -1 - y : y >= FAR_ROWS ? 2 * FAR_ROWS - 1 - y : y;
    const entry = this.cell(FAR_BLOCKS, this.ram[(FAR + (down >> 1) * FAR_ACROSS + (across >> 1)) & 0xffff], across, down);
    return entry ^ ((across === x ? 0 : 0x800) | (down === y ? 0 : 0x1000));
  }
}
