// What the Map page shows: where Sonic is on the table, which Chaos Emeralds are still there and how many rings are left.
// The emeralds' places come from the cartridge, whether each was taken from the player's own record.
import { s16, u16 } from "../shared/bytes.ts";
import { MODE, TABLE, TABLES } from "./table.ts";
import { RINGS, RING_COUNT } from "./sprites.ts";

/** Whose turn it is, and the players' records of 76 bytes. */
const PLAYER = 0x5736;
const PLAYERS = 0x5758;
const RECORD = 76;
const X = 0x26;
const Y = 0x28;
/** A long word for each emerald, set once it is taken ($DC29C), and their number. */
const TAKEN = 0x32;
const TAKEN_COUNT = 0x47;
/** How many each table wants before its guardian can be reached: a byte a table. */
const WANTED = 0xc0702;
/** Each table's list of things, 20 bytes each: kind, slot, number, place ($E6240, $E4DD0, $F10C2, $E9DC0). */
const LISTS = [
  { at: 0xc39b0, count: 173 },
  { at: 0xc1f02, count: 211 },
  { at: 0xc6298, count: 158 },
  { at: 0xc4b40, count: 186 },
] as const;
const EMERALD = 6;

export interface Emerald {
  x: number;
  y: number;
}

/** The places of a table's emeralds, by their number. */
export function emeralds(rom: Uint8Array, table: number): Emerald[] {
  const list = LISTS[table];
  const found: Emerald[] = [];
  if (!list) return found;
  for (let i = 0, at = list.at; i < list.count; i++, at += 20)
    if (rom[at] === EMERALD) found[u16(rom, at + 2)] = { x: s16(rom, at + 4), y: s16(rom, at + 6) };
  return found;
}

export interface Status {
  table: number;
  name: string;
  emeralds: { x: number; y: number; taken: boolean }[];
  taken: number;
  /** Null while something else than the table is played: a bonus stage or the multi-ball stage. */
  sonic: { x: number; y: number } | null;
  /** The rings still on the table, x and y in turn, and how many it began with. Null as above. */
  rings: number[] | null;
  ringsAtFirst: number;
}

/** Null outside a game. */
export function status(ram: Uint8Array, rom: Uint8Array): Status | null {
  const mode = u16(ram, MODE);
  const table = u16(ram, TABLE);
  const player = PLAYERS + (u16(ram, PLAYER) & 3) * RECORD;
  if (mode === 0 || mode > 6 || table >= TABLES.length) return null;
  const all = emeralds(rom, table);
  if (all.length !== rom[WANTED + table]) return null;
  const marks = all.map((place, i) => ({
    ...place,
    taken: u16(ram, player + TAKEN + i * 4) !== 0 || u16(ram, player + TAKEN + i * 4 + 2) !== 0,
  }));
  const onTable = mode <= 2;
  const rings: number[] = [];
  const count = Math.min(ram[RING_COUNT], 81);
  for (let i = 0; onTable && i < count; i++) {
    const at = RINGS + i * 8;
    if (ram[at + 6] === 0) rings.push(u16(ram, at + 2), u16(ram, at + 4) - 8);
  }
  return {
    table,
    name: TABLES[table],
    emeralds: marks,
    taken: Math.min(ram[player + TAKEN_COUNT], marks.length),
    sonic: onTable ? { x: u16(ram, player + X), y: u16(ram, player + Y) } : null,
    rings: onTable ? rings : null,
    ringsAtFirst: count,
  };
}
