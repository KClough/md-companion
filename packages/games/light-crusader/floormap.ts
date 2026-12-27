// Light Crusader's floor map: the rooms David has been in, joined where the game says they are.
//
// The game keeps a 16 by 16 grid of each floor in the cartridge and draws its own menu map from it
// (US $022070). A cell holds a room's number (6 bits, $3F for none), bit 7 for a way through its side
// towards x - 1 and bit 6 for one towards y - 1. Every one of those marks has a pair of doors behind
// it in the game's table of doors; secret doors, stairs and doors between places drawn apart have
// none, on the game's map or here. The rooms visited are bits in work RAM (US $01B5D0), from floor B1
// down; the castle and town are always shown. The map's stairs and teleporters are a short list a
// floor (US $0222AA), each shown once its room is seen, some only from a point in the story on.

import { s16, u32 } from "../shared/bytes.ts";

/** ROM: the address of the floors' grids (a word a floor, counted from itself). */
export const GRIDS_AT = 0x2803e;
/** Work RAM: rooms visited, eight bytes a floor, and how far the story is. */
export const VISITED = 0xf180;
export const STORY = 0xf040;
export const MAP_SIZE = 16;
const FLOORS = 7;
const NOWHERE = 0x3f;
/** The opening instructions of the routine that draws the marks, before the list it reads. */
const MARKS_CODE = [0x49, 0xfb, 0x00, 0x6e, 0xd8, 0xd4, 0x18, 0x1c, 0x67];
const MARKS_AFTER = 0x70;

export type MarkKind = "up" | "down" | "teleporter";
const KINDS: Record<number, MarkKind> = { 0x74: "up", 0x75: "down", 0x76: "teleporter" };

interface Mark {
  kind: MarkKind;
  x: number;
  y: number;
  /** Shown from this point of the story on. */
  from: number;
}
interface Floor {
  cells: Uint8Array;
  marks: Mark[];
}

export type ThingKind = "chest" | "opened" | "key" | "switch" | "lock" | "save" | "fountain";

export interface FloorMapView {
  floor: number;
  /** Row by row: the room's number plus one, 0 where there is nothing seen. */
  cells: number[];
  /** Ways through, a cell each: 1 towards x - 1, 2 towards y - 1. Only on the side of a seen room. */
  ways: number[];
  marks: { kind: MarkKind; x: number; y: number }[];
  /** David's room (plus one) and place, in cells; null in a room the game's map leaves out. */
  here: { room: number; x: number; y: number } | null;
  /** What stands in the rooms seen, in cells, once asked for. */
  things?: { kind: ThingKind; x: number; y: number }[];
  /** The way to the goal from door to door, in cells, once asked for. */
  path?: [number, number][];
}

function marksAt(rom: Uint8Array): number {
  let found = -1;
  for (let at = 0x21000; at < 0x23000; at += 2)
    if (MARKS_CODE.every((b, i) => rom[at + i] === b)) {
      if (found >= 0) return -1;
      found = at + MARKS_AFTER;
    }
  return found;
}

/** The floors as the cartridge has them, or null when this is not a cartridge that keeps them here. */
export function readFloors(rom: Uint8Array | null): Floor[] | null {
  if (!rom || rom.length < 0x200000) return null;
  const table = u32(rom, GRIDS_AT);
  const list = marksAt(rom);
  if (table < 0x200 || table > rom.length - 0x1000 || list < 0) return null;
  const floors: Floor[] = [];
  for (let f = 0; f < FLOORS; f++) {
    const at = table + f * 2 + s16(rom, table + f * 2);
    if (at < 0 || at + 256 > rom.length) return null;
    const cells = rom.slice(at, at + 256);
    const marks: Mark[] = [];
    let p = list + f * 2 + s16(rom, list + f * 2);
    for (let n = 0; n < 32 && rom[p] !== 0; n++) {
      const from = rom[p] & 0x80 ? rom[p + 1] : 0;
      if (rom[p] & 0x80) p += 2;
      const kind = KINDS[rom[p]];
      if (kind) marks.push({ kind, x: rom[p + 1] / 2, y: rom[p + 2] / 2, from });
      p += 3;
    }
    floors.push({ cells, marks });
  }
  return floors;
}

/** A place in a room as a place on its floor's map, in cells; the middle of the room for one below 0. Null when the map leaves the room out. */
export function placeOnFloor(floors: Floor[] | null, room: number, x: number, y: number): [number, number] | null {
  const cells = floors?.[room >> 8]?.cells;
  const own = cells ? [...cells].flatMap((c, i) => ((c & NOWHERE) === (room & 0xff) ? [i] : [])) : [];
  if (!own.length) return null;
  const xs = own.map((i) => i & 15),
    ys = own.map((i) => i >> 4);
  if (x >= 0) return [Math.min(...xs) + (x - 64) / 128, Math.min(...ys) + (y - 64) / 128];
  const mid = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length + 0.5;
  return [mid(xs), mid(ys)];
}

/** The map of the floor David is on. */
export function floorMap(floors: Floor[] | null, ram: Uint8Array, room: number, x: number, y: number): FloorMapView | null {
  const floor = floors?.[room >> 8];
  if (!floor) return null;
  const seen = (r: number) => r !== NOWHERE && (room < 0x100 || (ram[VISITED + (room >> 8) * 8 + (r >> 3)] & (1 << (r & 7))) !== 0);
  const at = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx > 15 || cy > 15 ? NOWHERE : floor.cells[cy * 16 + cx] & NOWHERE);
  const cells: number[] = [],
    ways: number[] = [];
  let left = 16,
    top = 16;
  for (let cy = 0; cy < 16; cy++)
    for (let cx = 0; cx < 16; cx++) {
      const r = at(cx, cy),
        c = floor.cells[cy * 16 + cx];
      cells.push(seen(r) ? r + 1 : 0);
      ways.push((c & 0x80 && (seen(r) || seen(at(cx - 1, cy))) ? 1 : 0) | (c & 0x40 && (seen(r) || seen(at(cx, cy - 1))) ? 2 : 0));
      if (r === (room & 0xff)) {
        left = Math.min(left, cx);
        top = Math.min(top, cy);
      }
    }
  return {
    floor: room >> 8,
    cells,
    ways,
    marks: floor.marks
      .filter((m) => ram[STORY] >= m.from && seen(at(Math.floor(m.x), Math.floor(m.y))))
      .map(({ kind, x: mx, y: my }) => ({ kind, x: mx, y: my })),
    // A cell is 128 across in the room's own measure, whose floor starts at 64.
    here: left < 16 ? { room: (room & 0xff) + 1, x: left + (x - 64) / 128, y: top + (y - 64) / 128 } : null,
  };
}
