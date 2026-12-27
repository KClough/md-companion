// Warriors of the Eternal Sun: where the party is and what is round it, read from one work-RAM
// snapshot and the cartridge. Pure. The addresses were found by watching the running game and reading its code.
//
// Below ground the game keeps one floor at a time: its number, its size, four bytes a square (the
// faces of that square, north, east, south, west, each as seen from the square next to it) and a
// word a square of what the party has found. Floors that share a sheet and its columns and rows
// are still different places, so a place is always named by the floor's number.
//
// Above ground there is one sheet of land, the castle in the middle of it. The map keeps it in
// squares of 48 pixels, six by six of the cells the game tests for walking.

import { u16 } from "../shared/bytes.ts";
import { DUNGEON_FACING, DUNGEON_X, DUNGEON_Y, PARTY, partyView } from "./panels.ts";
import { overhead } from "./wideview.ts";

export const FLOOR = 0xc600;
export const SHEET_WIDTH = 0xe22e;
export const SHEET_HEIGHT = 0xe230;
export const FACES = 0xe234;
export const FOUND = 0xcfde;
/** What stands on the floor: records of 16 bytes, 1 to 127. Kind in the low four bits, then the type, column x 4 + 1 and row x 4 + 1. */
export const THINGS = 0x94b0;
const WAY_OUT = 6;
/** Which land the party is in: 0 the castle, 1 the valley. */
export const LAND = 0x8f3d;
/** $FF while the party can walk; 0 while a menu or a shop is open. */
export const WALKING = 0x8f45;

export const SQUARE = 48;
export const LAND_SIDE = 128;
export const CELLS = SQUARE / 8;
/** The castle's own ground in squares, from the bounds the game tests ($BB1E): columns 49 to 74, rows 69 to 90. */
export const CASTLE = { x: 49, y: 69, w: 26, h: 22 };

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** A side of a square: open, wall, door, or a wall that lets the party through. */
export type Side = "o" | "w" | "d" | "h";

export interface OnFloor {
  kind: "floor";
  floor: number;
  w: number;
  h: number;
  x: number;
  y: number;
  facing: number;
}
export interface OnLand {
  kind: "land";
  land: number;
  /** The leader's square on the sheet of land, and its exact place in pixels. */
  x: number;
  y: number;
  px: number;
  py: number;
}
export type Where = OnFloor | OnLand;

/** Where the party stands, or null while the game shows neither a floor nor the land (a title, a load, a fade). */
export function whereIs(ram: Uint8Array): Where | null {
  if (!partyView(ram).length) return null;
  if (overhead(ram)) {
    const px = u16(ram, PARTY + 0x20);
    const py = u16(ram, PARTY + 0x22);
    const x = Math.floor((px + 12) / SQUARE);
    const y = Math.floor((py + 12) / SQUARE);
    if (!px || !py || x >= LAND_SIDE || y >= LAND_SIDE) return null;
    return { kind: "land", land: ram[LAND], x, y, px, py };
  }
  if (u16(ram, 0xc6ca) !== FACES) return null;
  const w = u16(ram, SHEET_WIDTH);
  const h = u16(ram, SHEET_HEIGHT);
  const x = u16(ram, DUNGEON_X) >> 3;
  const y = u16(ram, DUNGEON_Y) >> 3;
  if (x >= w || y >= h || FOUND + 2 * w * h > DUNGEON_X) return null;
  // The game marks the square under the party first of all.
  if (!(u16(ram, FOUND + 2 * (y * w + x)) & 16)) return null;
  return { kind: "floor", floor: u16(ram, FLOOR), w, h, x, y, facing: u16(ram, DUNGEON_FACING) & 3 };
}

export const placeKey = (at: Where): string => (at.kind === "land" ? "land" : String(at.floor));
export const cellOf = (at: Where): number => at.y * (at.kind === "land" ? LAND_SIDE : at.w) + at.x;

/** The square next to a square, over the sheet's edge if need be: the game's floors join up there. */
export function beside(w: number, h: number, cell: number, d: number): number {
  const x = ((cell % w) + DX[d] + w) % w;
  const y = (Math.floor(cell / w) + DY[d] + h) % h;
  return y * w + x;
}

/** What the party meets going from a square in direction `d` (0 north, 1 east, 2 south, 3 west): the near face of the square beyond, as the game's step tests it. */
export function sideOf(ram: Uint8Array, w: number, h: number, cell: number, d: number): Side {
  const face = ram[FACES + 4 * beside(w, h, cell, d) + ((d + 2) & 3)];
  return face === 0 ? "o" : face === 7 ? "d" : face > 7 ? "h" : "w";
}

/** The squares that lead off this floor. */
export function waysOut(ram: Uint8Array, w: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < 128; i++) {
    const at = THINGS + 16 * i;
    if ((ram[at] & 15) === WAY_OUT) out.push((ram[at + 3] >> 2) * w + (ram[at + 2] >> 2));
  }
  return out;
}

/** Every square the party could walk to from where it stands, with its four sides. Rooms of other floors on the same sheet are not reached, so they are never in it. */
export function wholeFloor(ram: Uint8Array, at: OnFloor): Map<number, string> {
  const out = new Map<number, string>();
  const ends = new Set(waysOut(ram, at.w));
  const next = [cellOf(at)];
  while (next.length) {
    const cell = next.pop()!;
    if (out.has(cell)) continue;
    let sides = "";
    for (let d = 0; d < 4; d++) {
      const side = sideOf(ram, at.w, at.h, cell, d);
      sides += side;
      const to = beside(at.w, at.h, cell, d);
      if (side !== "w" && !ends.has(to)) next.push(to);
    }
    out.set(cell, sides);
  }
  return out;
}

const STAIRS = 0x104ec;
const STAIRS_COUNT = 40;
/** The floors with stairs that come out on a square of land or right beside it, from the cartridge's own table. */
export function stairsBy(rom: Uint8Array, x: number, y: number): number[] {
  const out = new Set<number>();
  for (let at = STAIRS; at < STAIRS + 8 * STAIRS_COUNT; at += 8) {
    const dx = Math.floor((u16(rom, at) + 12) / SQUARE) - x;
    const dy = Math.floor((u16(rom, at + 2) + 12) / SQUARE) - y;
    // Two entries of nothing part the lists.
    if (u16(rom, at) && Math.abs(dx) + Math.abs(dy) <= 1) out.add(rom[at + 5]);
  }
  return [...out];
}

const blocked = (rom: Uint8Array, x: number, y: number): number => {
  const part = u16(rom, 0x6fbea + 2 * (Math.floor(y / 24) * 32 + Math.floor(x / 24)));
  const block = u16(rom, 0x78d18 + 128 * part + 16 * Math.floor((y % 24) / 3) + 2 * Math.floor((x % 24) / 3));
  return u16(rom, 0x703ea + 18 * block + 6 * (y % 3) + 2 * (x % 3)) >> 15;
};

/** The ground of one square of land: 36 marks row by row, "." to walk on and "#" not. Read from the cartridge's own land, the table the game fills its walking test from. */
export function groundOf(rom: Uint8Array, x: number, y: number): string {
  let out = "";
  for (let r = 0; r < CELLS; r++) for (let c = 0; c < CELLS; c++) out += blocked(rom, x * CELLS + c, y * CELLS + r) ? "#" : ".";
  return out;
}

const ITEMS = 0x3e58c;
const ITEM_NAMES = 0x4fad2;
/** An item's name, read from the player's own cartridge. */
export function itemName(rom: Uint8Array | null, type: number): string {
  if (!rom || type < 1 || type > 255) return "something";
  let at = ITEM_NAMES + u16(rom, ITEM_NAMES + 2 * rom[ITEMS + 16 * (type - 1) + 1]);
  let name = "";
  while (rom[at] >= 32 && rom[at] < 127 && name.length < 30) name += String.fromCharCode(rom[at++]);
  return name ? name[0] + name.slice(1).toLowerCase() : "something";
}
