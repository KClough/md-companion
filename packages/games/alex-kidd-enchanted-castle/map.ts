// A stage as the game keeps it in work RAM: for each plane a plan of 16 x 16 pixel blocks, one byte a block, and in the
// cartridge a dictionary of blocks, four of the chip's entries each. The routines that draw ahead of the camera ($7980
// and $7AC0 in the checked cartridge) read the same bytes.
const PLANS = [0x8000, 0x4000];
/** The scroll of each plane across. It counts down from the plan's right end as the camera goes right. */
export const SCROLLS = [0xc234, 0xc254];
export const CAMERA_Y = 0xc244;
const LAYERS = [0xc160, 0xc164];
const BLOCKS = 0xc168;
const FROM = 0xc210;
const WIDE = 0xc212;
const TO = 0xc214;
/** Not 0 where the plan is higher than it is long and the camera goes from room to room. */
const ROOMS = 0xc220;
const STAGE = 0xfe0a;

export const word = (bytes: Uint8Array, at: number): number => (bytes[at] << 8) | bytes[at + 1];
export const long = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

export class Stage {
  /** Counted from 0. */
  number = 0;
  /** The plan's size in cells of 8 pixels; 0 while there is none. */
  width = 0;
  height = 0;
  /** What the scroll across stands at when the camera is at the stage's left end, and at its right end. */
  from = 0;
  to = 0;
  /** The camera goes from room to room instead of along the stage. */
  rooms = false;
  private row = 0;
  private skip = 0;
  private blocks = 0;
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  read(): void {
    const { ram } = this;
    this.number = word(ram, STAGE);
    this.rooms = word(ram, ROOMS) !== 0;
    this.row = this.rooms ? 160 : 256;
    this.height = (this.rooms ? 98 : 28) * 2;
    this.from = word(ram, FROM);
    this.to = word(ram, TO);
    const wide = word(ram, WIDE);
    // The stage ends where the plan's rows end; a shorter one begins further in.
    this.skip = this.row - (wide >> 4);
    this.blocks = long(ram, BLOCKS);
    const known = LAYERS.every((at) => long(ram, at) - 1 < this.rom.length) && this.blocks - 1 < this.rom.length - 2048;
    this.width = known && wide >= 320 && this.skip >= 0 ? wide >> 3 : 0;
  }

  /** The chip's entry for a cell, counted from the stage's top left corner. */
  entry(plane: number, x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    const block = this.ram[PLANS[plane] + (y >> 1) * this.row + this.skip + (x >> 1)];
    return word(this.rom, this.blocks + block * 8 + (y & 1) * 4 + (x & 1) * 2);
  }
}
