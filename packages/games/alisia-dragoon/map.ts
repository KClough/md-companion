// A stage's two layers, as the game's own column and row writers read them ($C0E4 to $CF9A): one word for every
// 16 by 16 pixels, unpacked into work RAM whole when the stage begins, and four tile entries a block in the cartridge.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";

/** Bytes a row, and rows. Both layers start at a fixed place. */
const LAYERS = [
  { map: 0x1a4c, row: 0x0470, rows: 0x0472, x: 0x01a8, y: 0x01aa },
  { map: 0x6560, row: 0x0474, rows: 0x0476, x: 0x0468, y: 0x046a },
] as const;
const BLOCKS = 0x0554;
/** Cells the chip's planes are wide. */
const PLANE = 64;

export class Layer {
  /** In cells of 8 pixels. */
  width = 0;
  height = 0;
  /** The camera as the game holds it: the world pixel under the status bar's left end. */
  x = 0;
  y = 0;
  private blocks = 0;
  private readonly machine: Genesis;
  private readonly at: (typeof LAYERS)[number];

  constructor(machine: Genesis, plane: 0 | 1) {
    this.machine = machine;
    this.at = LAYERS[plane];
  }

  read(): boolean {
    const { ram, rom } = this.machine;
    const row = u16(ram, this.at.row);
    this.width = row;
    this.height = u16(ram, this.at.rows) * 2;
    this.x = u16(ram, this.at.x);
    this.y = u16(ram, this.at.y);
    this.blocks = u32(ram, BLOCKS);
    const end = this.at.map + (row * this.height) / 2;
    return row >= 40 && (row & 1) === 0 && this.height >= 24 && end <= 0xb070 && this.blocks > 0 && this.blocks + 0x1000 <= rom.length;
  }

  /** The entry of an 8-pixel cell; -1 past the ends. */
  entry(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return -1;
    const { ram, rom } = this.machine;
    const block = u16(ram, this.at.map + (y >> 1) * this.width + (x >> 1) * 2);
    const at = this.blocks + ((block & 0x7fc) << 1) + (((y & 1) ^ ((block >> 1) & 1)) << 2) + (((x & 1) ^ (block & 1)) << 1);
    return u16(rom, at) ^ 0x400 ^ ((block & 3) << 11);
  }

  /** A far layer exactly as wide as the chip's plane goes round, as the plane does. */
  get round(): boolean {
    return this.width === PLANE;
  }
}
