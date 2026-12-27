// The plan of a stage. The game keeps the whole of it in work RAM: two layers of 32 by 8 pieces, a piece 256 pixels
// each way, made of 16 by 16 blocks whose four cells are in the cartridge. Layer 0 is the scenery behind (plane A),
// layer 1 the ground (plane B, always in front). The addresses are the same in both checked cartridges.
import { u16, u32 } from "../shared/bytes.ts";
import type { Code } from "./code.ts";

const PIECES = [0x0000, 0x0100];
const ACROSS = 32;
const DOWN = 8;
/** Where the blocks' cells are in the cartridge. */
const BLOCKS = 0xf73c;
/** A plane shows the plan two cells higher than it is counted. */
export const LOWER = 2;
/** The camera of each layer, across and down. */
export const CAMERA = [
  [0xb074, 0xb070],
  [0xf74a, 0xf746],
];
const CELLS_DOWN = DOWN * 32;

/** The player's record, by a pointer: the stage and which half of it. */
export const PLAYER = 0xb2ce;
export const STAGE = 0x2e;
export const HALF = 0x2f;
/** The wind in the trees of the first stage: blowing, and which of 32 steps. */
const WIND = 0xeee7;
const STEP = 0xf726;
/** Strips of a tree, two cells wide, and the rows of one. */
const STRIPS = 30;
const STRIP_ROWS = 20;
/** The floor that rises in the third stage: standing in for the plan, and the height it has. */
const FLOOR = 0xf73a;
const FLOOR_AT = 0xf738;
const FLOOR_ROWS = 6;

export class Stage {
  /** The ground's width in cells, 0 while there is no stage. */
  width = 0;
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;
  private blocks = 0;
  private readonly code: Code;
  /** The third stage's rising floor is drawn, from this row of the plane down. */
  floor = -1;
  /** The trees lean: the strips' cells, by the column they begin at. */
  private readonly strips = new Map<number, number>();
  private leaning = false;

  constructor(ram: Uint8Array, rom: Uint8Array, code: Code) {
    this.ram = ram;
    this.rom = rom;
    this.code = code;
    for (let i = 0; i < STRIPS; i++) {
      const strip = u16(rom, code.trees + i * 2);
      this.strips.set((strip & 0xff0) >> 3, strip);
    }
  }

  /** What the game draws over the plan, by the state the last picture's lines were drawn with. */
  readMoving(): void {
    const { ram } = this;
    const player = u16(ram, PLAYER + 2);
    const stage = ram[player + STAGE];
    this.leaning = stage === 0 && ram[WIND] !== 0 && ((u16(ram, STEP) - 1) & 31) >= 8;
    this.floor = stage === 2 && ram[player + HALF] === 0 && u16(ram, FLOOR) ? ((u16(ram, FLOOR_AT) + 0xb0) & 0xf0) >> 3 : -1;
  }

  /** The ground's cell as the game has drawn it over the plan, or -1. */
  private moving(x: number, y: number): number {
    const row = y & 31;
    if (this.floor >= 0) {
      const down = (row - this.floor) & 31;
      return down < FLOOR_ROWS ? u16(this.rom, this.code.floor + down * 8 + (x & 3) * 2) : -1;
    }
    const strip = this.strips.get(x & ~1);
    if (strip === undefined) return -1;
    const number = strip & 15;
    let from = this.code.leaning + number * STRIP_ROWS * 4 + row * 4;
    if (strip & 0x8000 && row < STRIP_ROWS - 2) from += 8;
    else if (row >= STRIP_ROWS - (strip & 0x8000 && number !== 5 ? 2 : 0)) {
      if (number !== 5 || row !== STRIP_ROWS) return -1;
      from = this.code.root;
    }
    return u16(this.rom, from + (x & 1) * 2);
  }

  read(): void {
    this.blocks = u32(this.ram, BLOCKS) & 0xffffff;
    this.width = 0;
    if (this.blocks < 0x200 || this.blocks + 0x1000 > this.rom.length) return;
    for (let i = 0; i < ACROSS * DOWN; i++) if (this.ram[PIECES[1] + i]) this.width = Math.max(this.width, ((i % ACROSS) + 1) * 32);
  }

  /** The chip's entry for a cell of a layer, in the plane's own height. */
  entry(layer: number, x: number, y: number): number {
    const { ram } = this;
    if (layer === 1 && (this.leaning || this.floor >= 0)) {
      const drawn = this.moving(x, y);
      if (drawn >= 0) return drawn;
    }
    const down = (y + LOWER) & (CELLS_DOWN - 1);
    const across = x & (ACROSS * 32 - 1);
    const piece = ram[PIECES[layer] + (down >> 5) * ACROSS + (across >> 5)];
    const block = piece === 0 ? 0 : u16(ram, piece * 0x200 + ((down >> 1) & 15) * 32 + ((across >> 1) & 15) * 2) & 0x1ff;
    const cell = u16(this.rom, this.blocks + block * 8 + (down & 1) * 4 + (across & 1) * 2);
    return layer === 0 ? cell : (cell + 0x8000) & 0xffff;
  }
}
