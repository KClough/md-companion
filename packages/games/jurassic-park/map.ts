// A level's two layers. The game unpacks both whole into work RAM: a map of blocks, and the blocks, 4 x 4 of the chip's
// entries each. Its own routines that draw ahead of the camera ($5464 and $5694) read them so.
import { s16 } from "../shared/bytes.ts";
import { u16, u32 } from "./memory.ts";

/** The two layers' records: the near one, plane A, and the far one, plane B. */
const LAYERS = [0x080c, 0x0960];
const BLOCKS = 0x9c;
const MAP = 0xa0;
const COLUMNS = 0xa4;
const ROWS = 0xa6;
const BLOCK_WIDTH = 0xa8;
const PLANE = 0xac;
const TILES = 0xc2;
/** The scroll in sixteenths of a pixel: across counted down, down counted up. */
const ACROSS = 0xd4;
const DOWN = 0xdc;

const MOST_BLOCKS = 0x800;

export class Layer {
  /** Size in cells of 8 pixels; 0 while there is none. */
  width = 0;
  height = 0;
  /** The pixel shown at the top left of the console's picture. */
  x = 0;
  y = 0;
  /** Where the plane is in video memory. */
  plane = 0;
  private blocks = 0;
  private map = 0;
  private columns = 0;
  private first = 0;
  private readonly ram: Uint8Array;
  private readonly at: number;

  constructor(ram: Uint8Array, layer: number) {
    this.ram = ram;
    this.at = LAYERS[layer];
  }

  read(): void {
    const { ram, at } = this;
    const blocks = u32(ram, at + BLOCKS);
    const map = u32(ram, at + MAP);
    const [columns, rows] = [u16(ram, at + COLUMNS), u16(ram, at + ROWS)];
    const fits =
      blocks >>> 16 === 0xff &&
      map >>> 16 === 0xff &&
      columns > 0 &&
      rows > 0 &&
      (map & 0xffff) + columns * rows * 2 <= 0x10000 &&
      u16(ram, at + BLOCK_WIDTH) === 4 &&
      u16(ram, at + BLOCK_WIDTH + 2) === 4;
    this.blocks = blocks & 0xffff;
    this.map = map & 0xffff;
    this.columns = columns;
    this.width = fits ? columns * 4 : 0;
    this.height = fits ? rows * 4 : 0;
    this.first = u16(ram, at + TILES);
    this.plane = u16(ram, at + PLANE);
    this.x = -(u32(ram, at + ACROSS) | 0) >> 4;
    this.y = (u32(ram, at + DOWN) | 0) >> 4;
  }

  /** The chip's entry for a cell. The game lets a map go round at its ends. */
  entry(x: number, y: number): number {
    const { ram, width, height } = this;
    if (!width || !height) return 0;
    x = ((x % width) + width) % width;
    y = ((y % height) + height) % height;
    const block = u16(ram, this.map + ((y >> 2) * this.columns + (x >> 2)) * 2);
    // The block's own flips turn each cell and the order of the cells.
    const flips = block & 0x1800;
    const column = flips & 0x800 ? 3 - (x & 3) : x & 3;
    const row = flips & 0x1000 ? 3 - (y & 3) : y & 3;
    const at = this.blocks + (block & (MOST_BLOCKS - 1)) * 32 + row * 8 + column * 2;
    return at + 1 < ram.length ? ((u16(ram, at) ^ flips) + this.first) & 0xffff : 0;
  }
}

/** A place the game keeps in eighths of a pixel. */
export const pixels = (ram: Uint8Array, at: number): number => s16(ram, at) >> 3;
