// A track as the game holds it while a race is on: 32 x 32 blocks of 96 pixels ($55CA), each of 12 x 12 tile entries
// ($59C6), and the order in which its blocks are driven through ($3A20), which the game counts laps by. The grid goes
// round: past its last block the game draws the first one again. Its unused parts hold rubbish on a few tracks.
import { u16, u32 } from "../shared/bytes.ts";

/** Work RAM. The kind of vehicle and which of its tracks, both from 0; one player against three others, or a pair ($0A08, $066C); cars. */
export const VEHICLE = 0x8052;
export const TRACK = 0x8054;
export const PLAYERS = 0x8056;
export const CAR_COUNT = 0x8058;
/** Set from the first frame a race can be driven until its picture has faded out ($142E, $16EA). */
export const RACING = 0x8047;
/** The camera the next picture is made for ($56D8): the world's pixel at the picture's top left. */
export const CAMERA_X = 0x80a6;
export const CAMERA_Y = 0x80a8;
/** Four cars of 234 bytes. */
export const CARS = 0xa612;
export const CAR = 0xea;
export const CAR_X = 0x52;
export const CAR_Y = 0x54;

const GRID = 0xbf78;
const BLOCKS = 0x0200;
export const SIDE = 32;
/** A block in cells of 8 pixels, and in pixels. */
const CELLS = 12;
export const BLOCK = CELLS * 8;
/** The world's size in cells. */
const WORLD = SIDE * CELLS;
/** Where the order of the blocks lies in the cartridge, and how many steps a lap has. */
const ORDER_ROWS = 0xbf66;
const ORDER_LISTS = 0xbf6a;
export const STEPS = 0x8070;

/** Vehicles with an entry of their own in the game's lists (sports cars to choppers, and the bonus races' trucks). */
export const BONUS_VEHICLE = 8;

/**
 * Columns of a track's grid that hold other tracks' blocks, far from the road: the console never came near them. A block of the
 * same track's plain floor stands there in the bigger picture: the white round the bath, the dark round the pool table.
 */
const RUBBISH: { vehicle: number; track: number; from: number; to: number; floor: number }[] = [
  { vehicle: 1, track: 0, from: 18, to: 31, floor: 0x68 },
  { vehicle: 1, track: 1, from: 0, to: 6, floor: 0x68 },
  { vehicle: 1, track: 1, from: 26, to: 31, floor: 0x68 },
  { vehicle: 2, track: 1, from: 19, to: 30, floor: 0x3b },
];

/** The cartridge holds the routines this module follows where it expects them. */
export function knownCartridge(rom: Uint8Array): boolean {
  return (
    rom.length === 0x80000 &&
    u32(rom, 0x59c6) === 0x2f007000 &&
    u32(rom, 0x5d66) === 0x907880a6 &&
    u32(rom, 0x5f14) === 0x3d7c5000 &&
    u32(rom, 0x3a20) === 0x2278bf66 &&
    u32(rom, 0x142e) === 0x50f88047
  );
}

const wrap = (n: number, size: number): number => ((n % size) + size) % size;

/** The entry the game puts at an 8-pixel cell of the track. */
export function trackEntry(ram: Uint8Array, cellX: number, cellY: number): number {
  const x = wrap(cellX, WORLD);
  const y = wrap(cellY, WORLD);
  const column = (x / CELLS) | 0;
  let block = ram[GRID + ((y / CELLS) | 0) * SIDE + column];
  const vehicle = ram[VEHICLE + 1];
  if (vehicle === 1 || vehicle === 2)
    for (const part of RUBBISH)
      if (part.vehicle === vehicle && part.track === ram[TRACK + 1] && column >= part.from && column <= part.to) block = part.floor;
  return u16(ram, BLOCKS + (block & 63) * CELLS * CELLS * 2 + ((y % CELLS) * CELLS + (x % CELLS)) * 2);
}

/** Which step of a lap a block belongs to, from 1; 0 off the road ($3A20). */
export function stepOf(rom: Uint8Array, ram: Uint8Array, column: number, row: number): number {
  const rows = u32(ram, ORDER_ROWS);
  const lists = u32(ram, ORDER_LISTS);
  if (rows + 0x800 > rom.length || lists + 0x200 > rom.length) return 0;
  const kind = rom[rows + row];
  if (kind === 0) return 0;
  // The first few rows are written out whole; the others are lists of column and step.
  if (kind < 8) return rom[rows + kind * SIDE + column];
  for (let at = lists + kind + 2; (rom[at] & 0x80) === 0 && at + 1 < rom.length; at += 2) if (rom[at] === column) return rom[at + 1];
  return 0;
}

export interface Place {
  x: number;
  y: number;
}
export interface Road {
  /** The part of the world that holds the road and a block round it, in pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The middle of a block for each step of the lap, in the order they are driven. */
  way: Place[];
}

/** The road of the race in work RAM; null when there is none. */
export function road(rom: Uint8Array, ram: Uint8Array): Road | null {
  const steps = u16(ram, STEPS);
  if (steps < 8 || steps > 255) return null;
  const at: Place[][] = Array.from({ length: steps + 1 }, () => []);
  let [x0, y0, x1, y1] = [SIDE, SIDE, -1, -1];
  for (let row = 0; row < SIDE; row++)
    for (let column = 0; column < SIDE; column++) {
      const step = stepOf(rom, ram, column, row);
      if (step === 0 || step > steps) continue;
      at[step].push({ x: column * BLOCK + BLOCK / 2, y: row * BLOCK + BLOCK / 2 });
      x0 = Math.min(x0, column);
      x1 = Math.max(x1, column);
      y0 = Math.min(y0, row);
      y1 = Math.max(y1, row);
    }
  if (x1 < 0) return null;
  // Where a step has several blocks, the one nearest the road so far.
  const way: Place[] = [];
  let last = at.find((places) => places.length === 1)?.[0] ?? at.flat()[0];
  for (const places of at) {
    if (places.length === 0) continue;
    const far = (p: Place): number => (p.x - last.x) ** 2 + (p.y - last.y) ** 2;
    last = places.reduce((best, p) => (far(p) < far(best) ? p : best));
    way.push(last);
  }
  x0 = Math.max(0, x0 - 1);
  y0 = Math.max(0, y0 - 1);
  x1 = Math.min(SIDE - 1, x1 + 1);
  y1 = Math.min(SIDE - 1, y1 + 1);
  return { x: x0 * BLOCK, y: y0 * BLOCK, width: (x1 + 1 - x0) * BLOCK, height: (y1 + 1 - y0) * BLOCK, way };
}
