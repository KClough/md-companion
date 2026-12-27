// The two layers of a day. Each has one record in work RAM, read by the game's own column and row streamers ($7C96 to
// $7F4A): where its layout starts, its size in blocks of 32 pixels, the grid of block numbers, the sixteen tile entries
// of every block, the first tile and which way it goes round. Layouts and blocks lie in work RAM or in the cartridge.
export const FIELD = 184;
/** The entry the game's streamer writes outside a layout. */
export const BLANK = 0x7ff;
/** The records of plane A and plane B. */
export const LAYERS: readonly number[] = [0xaf68, 0xb5a0];

export function word(bytes: Uint8Array, at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

export class Layer {
  /** The world pixel of the layout's first column and row. */
  x = 0;
  y = 0;
  /** In blocks. */
  width = 0;
  height = 0;
  /** The camera's place on the layout, in pixels. */
  cameraX = 0;
  cameraY = 0;
  /** The game itself lets the layout go round sideways. */
  endless = false;
  /** Streamed in columns of 256 pixels from the layout's top, whatever the camera's height. */
  columnsOnly = false;
  private rows = 0;
  private grid = 0;
  private blocks = 0;
  private gridBytes: Uint8Array;
  private blockBytes: Uint8Array;
  private tiles = 0;
  /** In 16-pixel steps; -1: it does not go round. */
  private roundX = -1;
  private roundY = -1;
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = this.gridBytes = this.blockBytes = ram;
    this.rom = rom;
  }

  /** Reads the record at `at`, for planes `rows` cells tall. False when it is not one the streamer could use. */
  read(at: number, rows = 32): boolean {
    const { ram, rom } = this;
    this.x = word(ram, at + 2);
    this.y = word(ram, at + 4);
    this.width = word(ram, at + 6);
    this.height = word(ram, at + 8);
    if (((this.x | this.y) & 0xff) !== 0 || this.width < 1 || this.width > 512 || this.height < 1 || this.height > 256) return false;
    if (word(ram, at + 10) !== 4 || word(ram, at + 12) !== 4) return false;
    this.gridBytes = ram[at + 0xf] === 0xff ? ram : rom;
    this.blockBytes = ram[at + 0x13] === 0xff ? ram : rom;
    this.grid = word(ram, at + 0x10) + (this.gridBytes === ram ? 0 : ram[at + 0xf] << 16);
    this.blocks = word(ram, at + 0x14) + (this.blockBytes === ram ? 0 : ram[at + 0x13] << 16);
    if (this.grid + this.width * this.height * 2 > this.gridBytes.length || this.blocks + 32 > this.blockBytes.length) return false;
    this.tiles = word(ram, at + 0x16);
    this.cameraX = word(ram, at + 0x1a) - this.x;
    this.cameraY = word(ram, at + 0x22) - this.y;
    // Two movers: $7AF6 streams what the camera comes to, both ways. $441E streams only what the flags ask for; the
    // rest of the plane stays as it was filled when the day began, so the layout goes round with the plane.
    const round = ram[at + 0x3a];
    const plain = word(ram, at + 0x42) === 0x441e;
    this.roundX = round & 1 ? word(ram, at + 0x628) : plain && !(round & 8) ? 31 : -1;
    this.roundY = round & 2 ? word(ram, at + 0x62a) : plain && !(round & 16) ? (rows >> 1) - 1 : -1;
    this.columnsOnly = plain && (round & 0x1a) === 8;
    this.endless = (round & 1) !== 0;
    this.rows = at + 0x50;
    return true;
  }

  /** The chip's entry for an 8-pixel cell of the layout, as the game's streamer makes it. */
  entry(x: number, y: number): number {
    if (this.roundX >= 0) x = ((((x >> 1) & this.roundX) << 1) | (x & 1)) >>> 0;
    return this.direct(x, this.rowOf(y));
  }

  /** It goes round sideways, by the game's flag or because the plane does. */
  get repeats(): boolean {
    return this.roundX >= 0;
  }

  /** The layout's row shown at row `y`. */
  rowOf(y: number): number {
    return this.roundY < 0 ? y : ((((y >> 1) & this.roundY) << 1) | (y & 1)) >>> 0;
  }

  /** The same, not gone round. */
  direct(x: number, y: number): number {
    const { ram } = this;
    if (x < 0 || y < 0 || x >= this.width * 4 || y >= this.height * 4) return BLANK;
    const block = word(this.gridBytes, this.grid + (word(ram, this.rows + (y >> 2) * 2) + (x >> 2)) * 2) & 0x7ff;
    const at = this.blocks + ((block << 21) >> 16) + (y & 3) * 8 + (x & 3) * 2;
    return (word(this.blockBytes, this.blockBytes === ram ? at & 0xffff : at) + this.tiles) & 0xffff;
  }
}
