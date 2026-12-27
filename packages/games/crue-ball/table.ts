// The table as the game keeps it in work RAM: two maps of 47 by 158 cells, a list that says for each line of the table
// which line of the maps stands there (a level swaps whole strips), the camera, and the 48 things on the table.
import { s16, u16, u32 } from "../shared/bytes.ts";

/** The table's size in pixels. The console shows 320 of the 376 across: the lane the ball is shot up lies past them. */
export const WIDTH = 376;
export const HEIGHT = 800;
/** Lines of the table on the console's screen; the display with the score stands under them. */
export const TABLE_LINES = 200;

const CELLS = 47;
const ROWS = 158;
/** Plane A's map and plane B's. */
const MAPS = [0x0600, 0x4004] as const;
/** For each line of the table, how many lines further down its line of the maps is. */
const SWAPS = 0x9fa0;
/** The camera's height. */
export const CAMERA = 0x859c;
/** The scroll the next interrupt gives the chip: across and down, a word for each plane. */
export const ACROSS = 0x8264;
export const DOWN = 0x8268;

/** What the game is doing, a number that is a multiple of 4: $34 the ball is in play. */
export const DOING = 0x83fe;
/** 0 to 9. */
export const LEVEL = 0x8438;
/** Not 0: another picture is up (a bonus stage), or the way there and back. */
export const AWAY = 0xb48c;
/** The ball's record: an address in work RAM. */
export const BALL = 0x83ba;

/** 48 things of 74 bytes. */
export const THINGS = 0x8d9e;
export const THING = 0x4a;
export const COUNT = 48;
/** The kinds: a pointer each. How many of a kind there are now, and how many went since the ball came into play. */
const KINDS = 0x56538;
export const ALIVE = 0xb4a9;
export const HITS = 0xb569;

/** The cartridge whose code and lists this file describes (US and Europe). */
export function sameCode(rom: Uint8Array): boolean {
  return rom.length === 0x80000 && u32(rom, 0x681f0) === 0xe648c0fc && u32(rom, 0x67bc8) === 0x4df90006 && u32(rom, KINDS + 4) === 0x5564c;
}

/** The entry of an 8-pixel cell of the table; layer 0 is plane A. */
export function entry(ram: Uint8Array, layer: number, x: number, y: number): number {
  // The chip's plane goes on for a few lines past the table's foot, behind the score.
  if (x < 0 || y < 0 || x >= CELLS || y * 8 >= HEIGHT + 32) return 0;
  const row = (y * 8 + u16(ram, SWAPS + y * 16)) >> 3;
  return row < ROWS ? u16(ram, MAPS[layer] + (row * CELLS + x) * 2) : 0;
}

/** A number that changes when a strip of the table or a cell of it changes. */
export function tableStamp(ram: Uint8Array): number {
  let h = 0;
  for (let y = 0; y < HEIGHT; y += 8) h = (Math.imul(h, 31) + u16(ram, SWAPS + y * 2)) | 0;
  for (const map of MAPS) for (let at = map; at < map + CELLS * ROWS * 2; at += 2) h = (Math.imul(h, 31) + u16(ram, at)) | 0;
  return h;
}

export interface Thing {
  /** Where its record starts. */
  at: number;
  kind: number;
  x: number;
  y: number;
}

/** What is on the table. Out of the camera's reach a thing sleeps: it stands where it was. */
export function things(ram: Uint8Array): Thing[] {
  const found: Thing[] = [];
  for (let i = 0, at = THINGS; i < COUNT; i++, at += THING)
    if (ram[at + 0x45] !== 0xff) found.push({ at, kind: ram[at + 0x44], x: s16(ram, at + 0x14), y: s16(ram, at + 0x18) });
  return found;
}

const BALLS = new Set([1, 2, 3, 0x18, 0x19]);

/** The ball in play, or null: between two balls, on the title screen. */
export function ball(ram: Uint8Array): { x: number; y: number } | null {
  const at = u32(ram, BALL) & 0xffff;
  if ((at - THINGS) % THING !== 0 || at < THINGS || at >= THINGS + COUNT * THING) return null;
  if (ram[at + 0x45] === 0xff || !BALLS.has(ram[at + 0x44])) return null;
  const place = { x: s16(ram, at + 0x14), y: s16(ram, at + 0x18) };
  // Between two balls its record waits at 0, 0.
  return place.x === 0 && place.y === 0 ? null : place;
}

/** The ball has fallen out at the foot: the game is clearing the table away for the next one. */
export const lost = ({ x, y }: { x: number; y: number }): boolean => x < 320 && y >= 0x30c;

export const kindRecord = (rom: Uint8Array, kind: number): number => u32(rom, KINDS + kind * 4);

/** One sprite of a thing: its place on the table, and size and attribute as the chip has them. */
export type Put = (x: number, y: number, size: number, attr: number) => void;

/** The tiles of the things begin here in video memory. */
const FIRST_TILE = 0x3c0;

/** The sprites of a record's picture `frame`, as the routine at $67B48 lays them out. Some lists are in work RAM (the bricks still standing). */
export function pieces(rom: Uint8Array, ram: Uint8Array, record: number, frame: number, x: number, y: number, put: Put): void {
  if (record <= 0 || record + 10 > rom.length) return;
  const picture = u32(rom, record) + frame * 16;
  if (picture + 6 > rom.length) return;
  const list = u32(rom, picture + 2);
  const from = list >= 0xff0000 ? ram : rom;
  let at = list >= 0xff0000 ? list & 0xffff : list;
  if (at + 2 > from.length) return;
  const count = u16(from, at) + 1;
  if (count > 80 || at + 2 + count * 8 > from.length) return;
  at += 2;
  for (let i = 0; i < count; i++, at += 8)
    put(
      x - rom[record + 8] + s16(from, at + 6),
      y - rom[record + 9] + s16(from, at),
      from[at + 2] & 15,
      (u16(from, at + 4) + FIRST_TILE) & 0xffff,
    );
}
