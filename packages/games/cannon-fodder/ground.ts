// The ground of a phase as the game would draw it: each square of the map in work RAM is the number
// of a picture of 16 x 16 pixels in the cartridge, made of four tiles. A square changes when
// something on it is blown up. Pure.
import { VDP_LEVELS } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { SQUARE, cell, mapShape } from "./phase.ts";

/** For each of the five kinds of land: its squares and tiles, and its colours. */
const LAND = 0x41d8;
const COLOURS = 0x3d94;
const TILE_BYTES = 32;
export const PICTURE_BYTES = SQUARE * SQUARE;

/** A square's picture: a byte a pixel, the number of one of the console's 64 colours. */
export function squarePicture(rom: Uint8Array, terrain: number, number: number): Uint8Array {
  const land = u32(rom, LAND + terrain * 4);
  const tiles = land + 2 + u16(rom, land);
  const out = new Uint8Array(PICTURE_BYTES);
  for (let part = 0; part < 4; part++) {
    const word = u16(rom, land + 2 + number * 8 + part * 2);
    const at = tiles + (word & 0x7ff) * TILE_BYTES,
      line = ((word >> 13) & 3) * 16;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const from = at + (word & 0x1000 ? 7 - y : y) * 4,
          column = word & 0x800 ? 7 - x : x;
        const two = rom[from + (column >> 1)];
        out[((part >> 1) * 8 + y) * SQUARE + (part & 1) * 8 + x] = line + (column & 1 ? two & 15 : two >> 4);
      }
  }
  return out;
}

/** The 64 colours of a kind of land as 0xRRGGBB. */
export function landColours(rom: Uint8Array, terrain: number): number[] {
  const out = new Array<number>(64).fill(0);
  let at = u32(rom, COLOURS + terrain * 4);
  // Runs of colours: where one starts and how many it has, until a start that is none.
  for (let first = u16(rom, at); first < 64; first = u16(rom, at)) {
    const count = u16(rom, at + 2);
    at += 4;
    for (let i = 0; i < count && first + i < 64; i++, at += 2) {
      const c = u16(rom, at);
      const part = (shift: number) => VDP_LEVELS[(c >> shift) & 7];
      out[first + i] = (part(1) << 16) | (part(5) << 8) | part(9);
    }
  }
  return out;
}

export interface Land {
  columns: number;
  rows: number;
  colours: number[];
  /** For each square the place of its picture in `pictures`, two bytes, the high one first. */
  squares: Uint8Array;
  pictures: Uint8Array;
}
/** Everything the ground's picture depends on: the terrain, the number of columns and every square's number. Null outside a map. */
export function groundNumbers(ram: Uint8Array): Uint16Array | null {
  const shape = mapShape(ram);
  if (!shape) return null;
  const out = new Uint16Array(2 + shape.columns * shape.rows);
  out[0] = shape.terrain;
  out[1] = shape.columns;
  for (let i = 2; i < out.length; i++) out[i] = cell(ram, shape, i - 2, 0);
  return out;
}
export function landOf(ram: Uint8Array, rom: Uint8Array): Land | null {
  const shape = mapShape(ram);
  if (!shape) return null;
  const numbers = new Map<number, number>();
  const squares = new Uint8Array(shape.columns * shape.rows * 2);
  for (let row = 0, at = 0; row < shape.rows; row++)
    for (let column = 0; column < shape.columns; column++, at += 2) {
      const number = cell(ram, shape, column, row);
      let place = numbers.get(number);
      if (place === undefined) numbers.set(number, (place = numbers.size));
      squares[at] = place >> 8;
      squares[at + 1] = place & 255;
    }
  const pictures = new Uint8Array(numbers.size * PICTURE_BYTES);
  for (const [number, place] of numbers) pictures.set(squarePicture(rom, shape.terrain, number), place * PICTURE_BYTES);
  return { columns: shape.columns, rows: shape.rows, colours: landColours(rom, shape.terrain), squares, pictures };
}
