// What the cartridge says about choices that last: what a promotion makes of a member, now or
// later; what the blacksmith may forge for whom; and where everything lies that must be found.
// Pure. Where things are and what they mean: the public disassembly SF2DISASM (its level, church
// and blacksmith code), each table read in this ROM; the growth was compared with the game's own routine.
//
//   growth      $1EE004 points at a long per member: blocks of a class byte, five (curve, first,
//               last) triples (HP, MP, attack, defence, agility), then (level, spell) pairs; $FF
//               ends a list, $FE goes on with the first block's list
//   curves      $1EE000 points at six curves, two words (share so far, share of a level) a level
//   classes     $1EE00C points at five bytes a class: move, resistances (word), move type, prowess
//   promotion   $21046: six runs, a count and its bytes: classes, what they become, classes with a
//               second way, what that is, and the item it takes
//   blacksmith  $21EB6 the classes served (count first), $21F62 the classes of each kind of weapon,
//               $21F92 its four weapons, each with one chance in so many
//   finds       a map's header at +34 (chests) and +38 (places to search): x, y, flag, item

import { u16, u32 } from "../shared/bytes.ts";
import type { Member, SpellSlot } from "./decode.ts";
import { MAP_COUNT } from "./memory-map.ts";
import { critical, FIRST_PROMOTED, itemInfo, PROMOTION_LEVEL, tablesFit } from "./romdata.ts";

const CURVES = 0x1ee000;
const GROWTH = 0x1ee004;
const CLASSES = 0x1ee00c;
const PROMOTIONS = 0x21046;
const SMITH_CLASSES = 0x21eb6;
const SMITH_KINDS = 0x21f62;
const SMITH_WEAPONS = 0x21f92;
const MAP_DATA = 0x94b8a;

/** The five figures that grow, in the game's order. */
export type Five = [hp: number, mp: number, attack: number, defence: number, agility: number];

const LEVEL_CAP = 40;
/** From this level on a level gives one or two of each, and one more while behind the class's last figure. */
const STEADY = 30;
const MOST = 200;
/** Promoted classes count this many levels more for their spells. */
const EXTRA = 20;

/** Where a member's figures for a class begin (the byte after the class), or null. */
function growthOf(rom: Uint8Array, member: number, classIndex: number): number | null {
  let a = u32(rom, u32(rom, GROWTH) + member * 4);
  // A member has four classes at the most (their own, two promoted and one more).
  for (let i = 0; i < 4 && a + 20 < rom.length; i++) {
    if (rom[a] & 0x80) return null;
    if (rom[a] === classIndex) return a + 1;
    while (rom[a] < 0xfe) a++;
    a++;
  }
  return null;
}

/** How often two draws of 0 to 127 differ by d, for d from -127. */
const APART = Array.from({ length: 255 }, (_, i) => (128 - Math.abs(i - 127)) / 16384);

/** The chances of each value of a figure after one level. */
function levelUp(
  rom: Uint8Array,
  now: Map<number, number>,
  curve: number,
  first: number,
  last: number,
  level: number,
): Map<number, number> {
  let share = 256,
    each = 384;
  if (level < STEADY) {
    const a = u32(rom, CURVES) + ((curve & 7) - 1) * 116 + (level - 1) * 4;
    share = u16(rom, a);
    each = (last - first) * u16(rom, a + 2);
  }
  const due = first + (((last - first) * share + 128) >> 8);
  const gains = new Map<number, number>();
  APART.forEach((p, i) => {
    const g = (each + i - 127 + 128) >> 8;
    gains.set(g, (gains.get(g) ?? 0) + p);
  });
  const out = new Map<number, number>();
  for (const [v, p] of now)
    for (const [g, q] of gains) {
      const to = Math.min(MOST, v + g + (v + g < due ? 1 : 0));
      out.set(to, (out.get(to) ?? 0) + p * q);
    }
  return out;
}

/**
 * Averages already worked out, by everything they depend on: every event asks for the whole force again, and few
 * members change.
 */
const worked = new WeakMap<Uint8Array, Map<string, Five>>();
/** The most averages kept. A whole force needs under 300. */
const MOST_WORKED = 2000;

/** A member's figures after the levels from `from` to `to` in a class: the average, as the levels are partly luck. */
export function grown(rom: Uint8Array, member: number, classIndex: number, five: Five, from: number, to: number): Five {
  let known = worked.get(rom);
  if (!known) worked.set(rom, (known = new Map()));
  const key = `${member}|${classIndex}|${five.join()}|${from}|${to}`;
  let figures = known.get(key);
  if (!figures) {
    if (known.size >= MOST_WORKED) known.clear();
    known.set(key, (figures = averages(rom, member, classIndex, five, from, to)));
  }
  return [...figures];
}

function averages(rom: Uint8Array, member: number, classIndex: number, five: Five, from: number, to: number): Five {
  const a = growthOf(rom, member, classIndex);
  if (a === null) return [...five];
  return five.map((value, i) => {
    const [curve, first, last] = rom.subarray(a + i * 3, a + i * 3 + 3);
    if (!curve) return value;
    let now = new Map([[value, 1]]);
    for (let level = from; level < to; level++) now = levelUp(rom, now, curve, first, last, level);
    return [...now].reduce((n, [v, p]) => n + v * p, 0);
  }) as Five;
}

/** The spells a class teaches a member, with the class's own level for each. */
function lessons(rom: Uint8Array, member: number, classIndex: number): { level: number; spell: SpellSlot }[] {
  let a = growthOf(rom, member, classIndex);
  if (a === null) return [];
  a += 15;
  if (rom[a] === 0xfe) a = u32(rom, u32(rom, GROWTH) + member * 4) + 16;
  const out: { level: number; spell: SpellSlot }[] = [];
  for (; rom[a] < 0xfe; a += 2)
    out.push({
      level: rom[a] - (classIndex >= FIRST_PROMOTED ? EXTRA : 0),
      spell: { index: rom[a + 1] & 63, level: (rom[a + 1] >> 6) + 1 },
    });
  return out;
}

export interface ClassFacts {
  move: number;
  flies: boolean;
  critical: { one: number; more: number } | null;
  /** One chance in so many of a second attack, and of striking back. */
  twice: number;
  back: number;
}

export function classFacts(rom: Uint8Array, classIndex: number): ClassFacts {
  const a = u32(rom, CLASSES) + classIndex * 5;
  const prowess = rom[a + 4];
  const chance = (setting: number) => [32, 16, 8, 4][setting & 3];
  const type = rom[a + 3] >> 4;
  return {
    move: rom[a],
    flies: type === 5 || type === 6,
    critical: critical(rom, prowess),
    twice: chance(prowess >> 4),
    back: chance(prowess >> 6),
  };
}

/** The six runs of the church's list, from 0. */
function run(rom: Uint8Array, n: number): Uint8Array {
  let a = PROMOTIONS;
  for (; n > 0; n--) a += rom[a] + 1;
  return rom.subarray(a + 1, a + 1 + rom[a]);
}

/** What a class may become: the plain way, then the one that takes an item. */
export function waysUp(rom: Uint8Array, classIndex: number): { to: number; item: number | null }[] {
  if (!tablesFit(rom)) return [];
  const plain = run(rom, 0).indexOf(classIndex);
  if (plain < 0) return [];
  const out: { to: number; item: number | null }[] = [{ to: run(rom, 1)[plain], item: null }];
  const special = run(rom, 2).indexOf(classIndex);
  if (special >= 0) out.push({ to: run(rom, 3)[special], item: run(rom, 4)[special] });
  return out;
}

/** The class whose spells the priest wipes: it begins again with one of its own. */
const SORCERER = 18;
const FIRST_OF_SORCERER: SpellSlot = { index: 29, level: 1 };
/** The levels of the new class the page looks ahead to. */
export const LOOK_AHEAD = 20;

export interface Way {
  to: number;
  item: number | null;
  /** Who carries the item now; the Caravan holds it; or neither. */
  holder: number | null;
  stored: boolean;
  facts: ClassFacts;
  /** What is worn now that the new class cannot wear. */
  off: number[];
  /** Spells lost, and those to come up to LOOK_AHEAD with the new class's level. */
  forgets: boolean;
  spells: { level: number; spell: SpellSlot }[];
  /** At LOOK_AHEAD of the new class, promoted at each of `Promotion.at`. */
  later: Five[];
}

export interface Promotion {
  member: number;
  ready: boolean;
  /** Without gear. */
  now: Five;
  facts: ClassFacts;
  move: number;
  /** The levels to choose from: as soon as it may be, then waiting (none past the last level). */
  at: number[];
  /** The figures just before each of those. */
  before: Five[];
  ways: Way[];
}

const five = (m: Member): Five => [m.hpMax, m.mpMax, m.base.attack, m.base.defence, m.base.agility];
const rounded = (f: Five): Five => f.map(Math.round) as Five;

/** Everything a promotion would change for each member who has none yet. */
export function promotions(rom: Uint8Array, roster: readonly Member[], storage: readonly number[]): Promotion[] {
  if (!tablesFit(rom)) return [];
  return roster.flatMap((m): Promotion[] => {
    const ways = waysUp(rom, m.class);
    if (!ways.length) return [];
    const soon = Math.max(PROMOTION_LEVEL, m.level);
    const at = [soon, 30, LEVEL_CAP].filter((l, i) => i === 0 || l > soon + 2);
    const now = five(m);
    const before = at.map((l) => grown(rom, m.index, m.class, now, m.level, l));
    const known = (s: SpellSlot) => m.spells.some((k) => k.index === s.index && k.level >= s.level);
    return [
      {
        member: m.index,
        ready: m.level >= PROMOTION_LEVEL,
        now,
        facts: classFacts(rom, m.class),
        move: m.base.move,
        at,
        before: before.map(rounded),
        ways: ways.map(({ to, item }): Way => {
          const forgets = to === SORCERER;
          const taught = lessons(rom, m.index, to).filter((l) => l.level > 1 && l.level <= LOOK_AHEAD && (forgets || !known(l.spell)));
          return {
            to,
            item,
            holder: item === null ? null : (roster.find((q) => q.items.some((i) => i.index === item))?.index ?? null),
            stored: item !== null && storage.includes(item),
            facts: classFacts(rom, to),
            off: m.items.filter((i) => i.equipped && ((itemInfo(rom, i.index)?.classes ?? 0) >>> to) % 2 === 0).map((i) => i.index),
            forgets,
            spells: forgets ? [{ level: 1, spell: FIRST_OF_SORCERER }, ...taught] : taught,
            // The priest changes none of these figures; they grow by the new class from its level 1.
            later: before.map((f) => rounded(grown(rom, m.index, to, rounded(f), 1, LOOK_AHEAD))),
          };
        }),
      },
    ];
  });
}

// ---- The blacksmith ---------------------------------------------------------------------------------

export const MITHRIL = 123;
export const SMITH_PRICE = 5000;
/** Work RAM: the weapons ordered (four words, 0 none). */
const ORDERS = 0xf7a8;
/** The kinds a class with none of its own is given at random: swords, or axes. */
const EITHER = [0, 2];

export interface Forging {
  member: number;
  /** Each weapon it may become, the likeliest first, with its chance in percent. */
  weapons: { item: number; percent: number }[];
}

/** What a class's order may become. */
export function forgedFor(rom: Uint8Array, classIndex: number): Forging["weapons"] {
  if (!tablesFit(rom)) return [];
  const served = Array.from({ length: u16(rom, SMITH_CLASSES) }, (_, i) => u16(rom, SMITH_CLASSES + 2 + i * 2));
  if (!served.includes(classIndex)) return [];
  let kinds = EITHER;
  for (let kind = 0, a = SMITH_KINDS; kind < 8; kind++) {
    const n = u16(rom, a);
    for (let i = 0; i < n; i++) if (u16(rom, a + 2 + i * 2) === classIndex) kinds = [kind];
    a += 2 + n * 2;
  }
  const chance = new Map<number, number>();
  for (const kind of kinds) {
    let left = 1 / kinds.length;
    for (let i = 0; i < 4; i++) {
      const [one, item] = rom.subarray(SMITH_WEAPONS + kind * 8 + i * 2, SMITH_WEAPONS + kind * 8 + i * 2 + 2);
      const p = i === 3 ? left : left / one;
      left -= p;
      chance.set(item, (chance.get(item) ?? 0) + p);
    }
  }
  return [...chance].map(([item, p]) => ({ item, percent: Math.round(p * 100) })).sort((a, b) => b.percent - a.percent);
}

export interface Smith {
  /** Mithril carried, by whom, and in the Caravan. */
  carried: number[];
  stored: number;
  /** Weapons ordered and not yet handed over. */
  orders: number[];
  forgings: Forging[];
}

export const smithOrders = (ram: Uint8Array): number[] => [0, 1, 2, 3].map((i) => u16(ram, ORDERS + i * 2) & 127).filter((n) => n !== 0);

export function smith(rom: Uint8Array, roster: readonly Member[], storage: readonly number[], orders: number[]): Smith {
  return {
    carried: roster.flatMap((m) => m.items.filter((i) => i.index === MITHRIL).map(() => m.index)),
    stored: storage.filter((i) => i === MITHRIL).length,
    orders,
    forgings: roster.flatMap((m) => {
      const weapons = forgedFor(rom, m.class);
      return weapons.length ? [{ member: m.index, weapons }] : [];
    }),
  };
}

// ---- What lies about --------------------------------------------------------------------------------

export interface Find {
  map: number;
  x: number;
  y: number;
  flag: number;
  item: number;
  /** Seen on the map as a chest; otherwise a place to search. */
  chest: boolean;
}

let findsOf: { rom: Uint8Array; list: Find[] } | null = null;
/** Every chest and hidden place with a thing in it (gold and empty ones left out). Kept, as the cartridge does not change. */
export function finds(rom: Uint8Array): Find[] {
  if (findsOf?.rom === rom) return findsOf.list;
  const list: Find[] = [];
  if (tablesFit(rom))
    for (let map = 0; map < MAP_COUNT; map++) {
      const header = u32(rom, MAP_DATA + map * 4);
      if (header + 42 > rom.length) continue;
      for (const at of [34, 38]) {
        let a = u32(rom, header + at);
        for (let i = 0; i < 32 && a + 4 <= rom.length && u16(rom, a) !== 0xffff; i++, a += 4)
          if (rom[a + 3] < 127)
            list.push({ map, x: rom[a], y: rom[a + 1], flag: 128 + (rom[a + 2] & 127), item: rom[a + 3], chest: at === 34 });
      }
    }
  findsOf = { rom, list };
  return list;
}
