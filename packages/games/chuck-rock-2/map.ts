// The two layers of a stage as the game keeps them in work RAM: numbers of blocks, each block two cells by two, whose
// table the game unpacks into work RAM too. The routines read are the ones that draw a column of the ground ($202C0)
// and a row of the far layer ($20158). Work RAM as its low 16 bits.

/** The block table's address; the far layer's blocks begin FAR_BLOCKS after it. */
const BLOCKS = 0x03e2;
const FAR_BLOCKS = 0xf00;
/** The ground: a word a block. Whatever breaks is changed here too. */
const GROUND = 0x6ac6;
/** Its size in blocks, with the border. */
const ACROSS = 0x0b20;
const DOWN = 0x0b22;
/** Seven blocks stand round the stage on every side, where the camera never goes. */
export const EDGE = 7;
/** The far layer: a byte a block, 32 a row. It goes round every 512 pixels. */
const FAR = 0x5cc6;
const FAR_DOWN = 224;

export const word = (bytes: Uint8Array, at: number): number => (bytes[at & 0xffff] << 8) | bytes[(at + 1) & 0xffff];
export const s16 = (v: number): number => (v << 16) >> 16;

export class Layers {
  /** The stage in pixels, without its border. */
  width = 0;
  height = 0;
  private across = 0;
  private down = 0;
  private table = 0;
  /** The far layer's last cell row that the console's picture can show. */
  private farEnd = FAR_DOWN;
  /** By row of blocks of the far layer: 1 where only the console's 320 pixels are drawn and the rest is empty. */
  private readonly onePicture = new Uint8Array(FAR_DOWN / 2);
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  /** Reads the sizes. False when they are not a stage's. */
  measure(): boolean {
    const { ram } = this;
    this.across = word(ram, ACROSS);
    this.down = word(ram, DOWN);
    this.width = (this.across - 2 * EDGE) * 16;
    this.height = (this.down - 2 * EDGE) * 16;
    this.table = ((word(ram, BLOCKS) << 16) | word(ram, BLOCKS + 2)) & 0xffffff;
    // The border under the longest stage does not fit into work RAM any more; nothing of it is asked for.
    return this.across >= 32 && this.down >= 28 && GROUND + this.across * (this.down - EDGE) * 2 <= 0x10000;
  }

  /** How far down the far layer goes: the console's picture never shows more of it. `still`: it does not go sideways, so it may be one picture wide. */
  setFar(pixels: number, still: boolean): void {
    this.farEnd = Math.max(28, Math.min(FAR_DOWN, (pixels + 7) >> 3));
    const { ram } = this;
    for (let row = 0; row < FAR_DOWN / 2; row++) {
      const at = FAR + row * 32;
      let empty = still;
      for (let i = 21; i < 32 && empty; i++) if (ram[at + i] !== ram[at + 20]) empty = false;
      let drawn = false;
      for (let i = 0; i < 20 && empty; i++) if (ram[at + i] !== ram[at + 20]) drawn = true;
      this.onePicture[row] = empty && drawn ? 1 : 0;
    }
  }

  private cell(blocks: number, block: number, x: number, y: number): number {
    const at = this.table + blocks + s16(block << 3) + (y & 1) * 4 + (x & 1) * 2;
    if (at >= 0xff0000) return word(this.ram, at);
    return at >= 0 && at + 1 < this.rom.length ? word(this.rom.subarray(at, at + 2), 0) : 0;
  }

  /** The chip's entry for a cell of the ground, counted from the stage's first corner. */
  ground(x: number, y: number): number {
    const column = Math.max(0, Math.min(this.across - 1, (x >> 1) + EDGE));
    const row = Math.max(0, Math.min(this.down - 1, (y >> 1) + EDGE));
    return this.cell(0, word(this.ram, GROUND + (row * this.across + column) * 2), x, y);
  }

  /** The same for the far layer. Past its first and last row, and beside a row of one picture, it goes on as its reflection. */
  far(x: number, y: number): number {
    const { farEnd } = this;
    const down = y < 0 ? -1 - y : y >= farEnd ? 2 * farEnd - 1 - y : y;
    let across = x & 63;
    const turned = across >= 40 && this.onePicture[down >> 1] === 1;
    if (turned) across = across < 52 ? 79 - across : 63 - across;
    const entry = this.cell(FAR_BLOCKS, this.ram[(FAR + (down >> 1) * 32 + (across >> 1)) & 0xffff], across, down);
    return entry ^ ((turned ? 0x800 : 0) | (down === y ? 0 : 0x1000));
  }
}
