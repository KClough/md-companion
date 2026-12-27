// What the Map page marks: where the player is, what is still lying in the level, and the ways out. The supplies are in
// the list of what is placed in the level, the ways out among its grounds, both as the game itself uses them.
import { s16 } from "../shared/bytes.ts";
import { Layer, pixels } from "./map.ts";
import { AT_X, AT_Y, CAMERA_X, CAMERA_Y, LEVEL, PLACED, PLACED_SIZE, placeName, RAPTOR, RECORD, THINGS, u16, u32 } from "./memory.ts";
import { present } from "./waiting.ts";

/** The routine that makes a thing to pick up; its kind follows in the record, $0F00 and more. */
const MAKES_SUPPLY = 0x3ecf6;
const MAKE = 0x04;
const X = 0x0c;
const Y = 0x0e;
const KIND = 0x1c;
/** In the level's record: the grounds, by rooms of 128 pixels; and the mark of the ground that ends the level. */
const GROUNDS = 0x46;
const WAY_OUT = 0x0200;

/** By kind: what it is. 1 to 7 are the weapons; the raptor finds only meat, and Dr Grant all but meat. */
export const FUEL = 0;
export const MEAT = 8;
export const FIRST_AID = 9;

export interface Spot {
  x: number;
  y: number;
}
export interface Supply extends Spot {
  kind: number;
}
export interface Place {
  level: number;
  name: string;
  raptor: boolean;
  /** All in pixels of the level. */
  width: number;
  height: number;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  supplies: Supply[];
  ways: Spot[];
}

export function supplies(ram: Uint8Array, width: number, height: number): Supply[] {
  const found: Supply[] = [];
  for (let at = PLACED; at + PLACED_SIZE <= ram.length && u16(ram, at); at += PLACED_SIZE) {
    const kind = u16(ram, at + KIND);
    if (u32(ram, at + MAKE) !== MAKES_SUPPLY || kind >> 8 !== 0x0f || (kind & 0xff) > FIRST_AID || !present(ram, at)) continue;
    // The first level goes round from its last row to its first, and the game counts on.
    const [x, y] = [u16(ram, at + X), u16(ram, at + Y) % height];
    if (x < width) found.push({ x, y, kind: kind & 0xff });
  }
  return found;
}

const waysOf = new Map<number, Spot[]>();
/** The middle of each ground that ends the level, by the level's record. */
export function waysOut(rom: Uint8Array, record: number): Spot[] {
  const grounds = u32(rom, record + GROUNDS);
  const rooms = u16(rom, grounds) * u16(rom, grounds + 2);
  const found = new Map<string, Spot>();
  for (let i = 0; i < rooms; i++) {
    // Ten bytes each: marks, then the corners in eighths of a pixel.
    for (let at = u32(rom, grounds + 4 + i * 4); at > 0x200 && at + 10 <= rom.length && u16(rom, at); at += 10) {
      if (u16(rom, at) !== WAY_OUT) continue;
      const [x0, y0, x1, y1] = [2, 4, 6, 8].map((o) => u16(rom, at + o) >> 3);
      found.set(`${x0} ${y0}`, { x: (x0 + x1) >> 1, y: (y0 + y1) >> 1 });
    }
  }
  // The canyon's is cut in three: near ones are one.
  const ways: Spot[] = [];
  for (const spot of found.values()) if (!ways.some((w) => Math.abs(w.x - spot.x) < 160 && Math.abs(w.y - spot.y) < 64)) ways.push(spot);
  return ways;
}

function ways(rom: Uint8Array, record: number): Spot[] {
  let known = waysOf.get(record);
  if (!known) waysOf.set(record, (known = waysOut(rom, record)));
  return known;
}

/** Call it only for a level that is loaded (memory.ts, `inLevel`). */
export function place(rom: Uint8Array, ram: Uint8Array): Place | null {
  const near = new Layer(ram, 0);
  near.read();
  if (!near.width) return null;
  const [width, height] = [near.width * 8, near.height * 8];
  const round = (y: number): number => ((y % height) + height) % height;
  return {
    level: ram[LEVEL],
    name: placeName(ram[LEVEL]),
    raptor: ram[RAPTOR] !== 0,
    width,
    height,
    x: pixels(ram, THINGS + AT_X),
    y: round(pixels(ram, THINGS + AT_Y)),
    screenX: s16(ram, CAMERA_X),
    screenY: round(s16(ram, CAMERA_Y)),
    supplies: supplies(ram, width, height),
    ways: ways(rom, u32(ram, RECORD)),
  };
}
