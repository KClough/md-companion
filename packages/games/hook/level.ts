// A level as the game keeps it: two maps of 16 x 16 blocks in work RAM, a byte a block and a bit a block for the
// second half of the numbers, unpacked from the cartridge when a level begins. A level can have several rooms, which
// lie on the same map: each has its own part of it, its own start and its own list of things.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";

/** The level, from 0, and the room or the place a level goes on from. */
export const LEVEL = 0xdd72;
export const ROOM = 0xdd73;
/** The levels a game has. The next number holds the picture of the story's first scene. */
export const LEVELS = 11;
/** In front and behind: the blocks, their high bits, and the length of a row of each. */
const MAPS = [
  { blocks: 0, bits: 0xa0be, stride: 0x8f54, bitStride: 0x8f56 },
  { blocks: 0xb0be, bits: 0xcbbe, stride: 0x8f58, bitStride: 0x8f5a },
] as const;
/** The top left cell of each of the 512 blocks, with its colours and turns; the next cells are +1, +16 and +17 ($7B2A). */
const CELLS = 0xcf1e;
/** The room's part of the map, in pages of 256: where it ends across and down, and where it begins. */
const END_X = 0x8f72;
const BEGIN_X = 0x8f73;
const END_Y = 0x8f70;
const BEGIN_Y = 0x8f71;
/** The map behind repeats after so many pages, across and down. */
const REPEAT_X = 0x8f76;
const REPEAT_Y = 0x8f74;
/** How far down the map behind is moved in some rooms ($74E0). */
const LOWER = 0x98b8;
/** The place of the picture in front and behind ($73FC). */
export const CAMERA_X = 0x8f34;
export const CAMERA_Y = 0x8f38;
const BEHIND_X = 0x8f3c;
const BEHIND_Y = 0x8f40;
/** Not 0 where nothing is drawn behind. */
const NOTHING_BEHIND = 0xdd60;
/** The player's feet. */
export const PLAYER_X = 0x8ca6;
export const PLAYER_Y = 0x8da6;

/** Bit 1: the picture moves by itself, or stands, and never goes up or down ($7256). */
const HELD = 0x8072;

/** The levels made of rooms with doors between them: a room there is a place of its own. */
const CAVES = [8, 9];
/** Fights that close off a part of the room they are in, with the player never leaving it: a room's left end, a level's right end. */
const FIGHT_IN_CAVE = { level: 8, room: 13, left: 0 };
const FIGHT_IN_SHAFT = 7;

/** The routines this reads the same way as, where the known copy has them. */
export function sameCode(rom: Uint8Array): boolean {
  return (
    u32(rom, 0x7c5c) === 0x45f8cf1e &&
    u32(rom, 0x1b4ba) === 0x4bf8d51e &&
    u32(rom, 0x1a7ca) === 0x7000_1038 &&
    u32(rom, 0x1a86) === 0x5378dd7a
  );
}

export const levelNumber = (ram: Uint8Array): number => ram[LEVEL];
export const isCave = (ram: Uint8Array): boolean => CAVES.includes(ram[LEVEL]);

export interface Part {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** Where the room lies on the map, in pixels, or null when no level is in memory. */
export function room(ram: Uint8Array): Part | null {
  const across = u16(ram, MAPS[0].stride) * 16;
  const level = ram[LEVEL];
  // The last fight of a level has its own narrow part of the map, and the level beside it is still there.
  const inCave = level === FIGHT_IN_CAVE.level && ram[ROOM] === FIGHT_IN_CAVE.room;
  const left = !isCave(ram) ? 0 : inCave ? FIGHT_IN_CAVE.left : ram[BEGIN_X] * 256;
  const right = level === FIGHT_IN_SHAFT ? across : Math.min(ram[END_X] * 256, across);
  const top = ram[HELD] & 2 ? u16(ram, CAMERA_Y) & 0xff00 : ram[BEGIN_Y] * 256;
  const bottom = ram[END_Y] * 256;
  return across === 0 || level > LEVELS || right - left < 256 || bottom - top < 256 ? null : { left, right, top, bottom };
}

/** What the chip is given for a cell of the map in front (0) or behind (1), 0 outside it. */
export function levelCell(ram: Uint8Array, layer: number, x: number, y: number): number {
  const map = MAPS[layer];
  const stride = u16(ram, map.stride);
  if (layer === 1) {
    const pages = ram[REPEAT_X] || stride >> 4;
    x = ((x % (pages * 32)) + pages * 32) % (pages * 32);
    const high = (ram[REPEAT_Y] || 1) * 32;
    y = ((y % high) + high) % high;
  }
  const [bx, by] = [x >> 1, y >> 1];
  if (bx < 0 || by < 0 || bx >= stride) return 0;
  const at = map.blocks + by * stride + bx;
  if (at >= map.bits) return 0;
  const high = ram[map.bits + by * u16(ram, map.bitStride) + (bx >> 3)] & (1 << (bx & 7)) ? 256 : 0;
  const first = u16(ram, CELLS + (high | ram[at]) * 2);
  const right = (x & 1) ^ (first & 0x800 ? 1 : 0);
  const low = (y & 1) ^ (first & 0x1000 ? 1 : 0);
  return first + right + low * 16;
}

/** The places of both maps at the top left of the picture, and the heights the chip has for them. */
export function places(ram: Uint8Array): { x: [number, number]; y: [number, number]; high: [number, number] } {
  const [low, behind] = [u16(ram, CAMERA_Y), u16(ram, BEHIND_Y)];
  return { x: [u16(ram, CAMERA_X), u16(ram, BEHIND_X)], y: [low, behind - u16(ram, LOWER)], high: [low, behind] };
}

export const nothingBehind = (ram: Uint8Array): boolean => ram[NOTHING_BEHIND] !== 0;

/** The chip as a level sets it up: both planes 64 x 32, the status bar over the first five rows. */
export function chipReady({ vdp }: Genesis): boolean {
  const { reg } = vdp;
  return (reg[1] & 0x40) !== 0 && reg[16] === 1 && reg[2] === 0x30 && (reg[12] & 1) === 0 && reg[18] === 5;
}

/** Something of a level's list: its place, what it is, and two numbers of its own. */
export interface Thing {
  /** Its place in the list, which is also its mark in work RAM. */
  index: number;
  /** Where the entry lies in the cartridge. */
  entry: number;
  x: number;
  y: number;
  kind: number;
  flags: number;
  value: number;
}
const LISTS_OF_LEVEL = 0x2198c;
const LISTS = 0x21a0a;

/** Everything a room holds, from the cartridge ($1A7CA). The first entry of every list is an empty one. */
export function things(rom: Uint8Array, level: number, place: number): Thing[] {
  const list = rom[u32(rom, LISTS_OF_LEVEL + level * 4) + place];
  const found: Thing[] = [];
  for (let at = u32(rom, LISTS + list * 4), index = 0; u16(rom, at) !== 0 && index < 128; at += 8, index++) {
    const thing = { index, entry: at, x: u16(rom, at + 2), y: u16(rom, at), kind: rom[at + 4], flags: rom[at + 5], value: rom[at + 6] };
    if (thing.x < 0x8000) found.push(thing);
  }
  return found;
}
/** For each entry of the list: not 0 when the game has taken it out, and for good when it is used up. */
export const TAKEN = 0x8082;
