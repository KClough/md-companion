// The names of swords, shields, armour and things carried as the copy in the machine writes them. The
// translations do not agree (one copy's "Flame Shield" is another's "Heat Shield"), and the player reads
// the name in the panel beside the same name on the game's screen. Read from the cartridge's own list at
// run time; a copy whose list is not in Latin letters gets our words, which follow the official English.

import { u16, u32 } from "../shared/bytes.ts";

const SWORDS = ["Asha's", "Khan's", "Shah's", "Cyrus's", "Caliph's", "Ishtar's", "Babel", "Legendary"];
const SHIELDS = ["Plain", "Flame", "Thunder", "Ice", "Steel", "Rainbow", "Magic", "Legend"];
const ARMOUR = ["Traveler's", "Warrior's", "Knight's", "Hero's", "Legendary", "Debug", "Debug", "Debug"];
const THINGS = [
  "Herb",
  "Medicine",
  "Magic Lamp",
  "Pepelogoo Egg",
  "Courage Crystal",
  "Key",
  "Bomb",
  "Bucket",
  "Water Bucket",
  "Gold Bar",
  "Statue 1",
  "Statue 2",
  "Statue 3",
  "Statue 4",
  "Statue 5",
  "Map",
  "Earth Medallion",
  "Moon Medallion",
  "Sun Medallion",
  "Wind Medallion",
  "Magic Carpet",
];

function ours(id: number): string {
  if (id < 8) return `${SWORDS[id]} Sword`;
  if (id < 16) return `${SHIELDS[id - 8]} Shield`;
  if (id < 24) return `${ARMOUR[id - 16]} Armor`;
  return THINGS[id - 0x1b] ?? `Item ${id}`;
}

/** Where every copy keeps the address of its lists, and where the official releases keep the English ones'. */
const LISTS = 0x7c014;
const ENGLISH_LISTS = 0x154f34;
/**
 * The routine that finds a text ($19F84). The official releases call one of their own on the way, which asks
 * for the language. The fan translations look each address up in a table of moved texts: old, new, to $FFFFFFFF.
 */
const FINDER = 0x19f84;
const isJump = (rom: Uint8Array, at: number, to: number) => u16(rom, at) === 0x4eb9 && u32(rom, at + 2) === to;
const MOVED = 0x160000;
/** Bytes $B4 to $B7 stand for a name out of one of four lists: people, gear, places, sundries. */
const NAMED = 0xb4;
const GEAR = 1;
const END = 0xff;

function movedTexts(rom: Uint8Array): Map<number, number> {
  const moved = new Map<number, number>();
  if (isJump(rom, FINDER, 0x171000))
    for (let at = MOVED; at + 8 <= rom.length && u32(rom, at) !== 0xffffffff; at += 8) moved.set(u32(rom, at), u32(rom, at + 4));
  return moved;
}

function text(rom: Uint8Array, moved: Map<number, number>, base: number, list: number, id: number, deep = 0): string | null {
  const names = base + u16(rom, base + 2 * list);
  const place = names + u16(rom, names + 2 * id);
  let at = moved.get(place) ?? place;
  let out = "";
  for (; at < rom.length && rom[at] !== END; at++) {
    const c = rom[at]!;
    if (c >= NAMED && c < NAMED + 4 && deep < 2) {
      const inner = text(rom, moved, base, c - NAMED, rom[++at]!, deep + 1);
      if (inner === null) return null;
      out += inner;
      // The French copy draws its "é" in the place of this mark.
    } else if (c === 0x7c) out += "é";
    else if (c === 0x20 || c === 0x27 || c === 0x2d || (c >= 0x30 && c < 0x7b)) out += String.fromCharCode(c);
    else return null;
    if (out.length > 32) return null;
  }
  return out.trim() || null;
}

const kept = new WeakMap<Uint8Array, Map<number, string>>();

/** The name of a piece or thing by the game's item number. */
export function itemName(rom: Uint8Array | null | undefined, id: number): string {
  if (!rom || rom.length < 0x160000) return ours(id);
  let names = kept.get(rom);
  if (!names) {
    const base = u32(rom, isJump(rom, FINDER + 10, 0x154f98) ? ENGLISH_LISTS : LISTS);
    const moved = movedTexts(rom);
    const read = Array.from({ length: 0x30 }, (_, i) => (base < rom.length - 0x1000 ? text(rom, moved, base, GEAR, i) : null));
    // All of the gear in Latin letters, or the list is written another way and a few would be read by chance.
    const latin = read.slice(0, 21).every((n) => n !== null && /[a-z]{3}/.test(n));
    names = new Map(read.map((n, i) => [i, latin && n ? n : ours(i)]));
    kept.set(rom, names);
  }
  return names.get(id) ?? ours(id);
}
