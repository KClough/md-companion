// The game's own figures for spells, fights, shops and supplies, worked out as its routines do. The
// tables are read from the cartridge being played; nothing of the game is kept here. Pure.
//
// Tables: names $CD430 (16 bytes each, the text from byte 1); kinds of thing $D66A0 (10 bytes each:
// the first of its things at +8) and each thing's name and price at $D6768; six classes of twenty
// spells, 6 bytes each (SPELLS): harm in the low 7 bits, reach in bits 8 to 10, bit 11 for one's own
// side and bit 12 for a foe; then the level less one with the kind of effect; then the power. People
// $CECF0 (6 bytes: name, picture, class, level), where they stand $CF1AC (24 bytes) and the places' doors
// $D1D00 (10 bytes). Layouts after https://github.com/Dayset/RoPSegaMD16 (docs/logic.md), then checked.
// Routines followed: harm $3B1EE, what may be cast $3C248, prices $2EA92.
//
// A person or a group is a record of 52 bytes from $FF02B4: kind +0 (1 a group, 4 a person), who +2, a
// group's members +$14, a person's class and level +$18, health +$1C, power +$1E, their most +$20 and
// +$22, the spell in use +$25, guard and strength in +$28, mood in +$2C, spells known +$2E. A group's
// foes are the group at its byte +$29.

import { u16 } from "../shared/bytes.ts";
import { PLACES } from "./land.ts";
import { FOOD, GOLD, WATER, X, Y } from "./panels.ts";

export const CLASSES = ["Foe", "Sorcerer", "Knight", "Archer", "Necromancer", "Enchanter", "Conjurer", "Priest", "Priest"];
const SPELLS = [0, 0xd6b6c, 0xd6bea, 0xd6c68, 0xd6ce6, 0xd6d64, 0xd6de2];
const PEOPLE = 0x2b4,
  SIZE = 0x34,
  LAST = 56;
const at = (i: number) => PEOPLE + i * SIZE;

const nameAt = (rom: Uint8Array, i: number) => {
  let s = "";
  for (let a = 0xcd431 + 16 * i; rom[a] && s.length < 15; a++) s += String.fromCharCode(rom[a]);
  return s.trim();
};
const kindBase = (rom: Uint8Array, kind: number) => u16(rom, 0xd66a0 + 10 * kind + 8);
const thing = (rom: Uint8Array, kind: number, n: number) => nameAt(rom, u16(rom, 0xd6768 + 4 * (kindBase(rom, kind) + n)));

export interface Spell {
  name: string;
  what: string;
  /** Harm, or the health given back, before anybody's strength or guard counts; 0 for neither. */
  base: number;
  heals: boolean;
  many: boolean;
  tier: number;
  cost: number;
  /** Guild towns that teach it. */
  sold: string[];
}

/** What a kind of effect does, in a few words. Kinds seen to act so in a fight, or read from the routine. */
function effect(code: number, own: boolean, reach: number): string {
  const far = reach ? ", reach " + reach : "";
  if (own && (code === 0x1c || code === 0x96)) return "Heals all near";
  if (code <= 0x18 || code === 0x200 || code === 0x201 || (code >= 0x39 && code <= 0x3b)) return "One foe" + far;
  if (code === 0x19) return "Along the ground";
  if (code >= 0x1a && code <= 0x1c) return "Blows" + far;
  if (code === 0x20) return "Beast strikes";
  if (code === 0x75) return "Helpers strike";
  if (code === 0x74) return "Calls helpers";
  if (code === 0x8c || code === 0x8d) return "Every foe";
  if (code === 0x8e || code === 0x91) return "Huge blow";
  if (code === 0x95 || code === 0x96 || code === 0x97) return "Rain on all foes";
  return (
    {
      0x800: "Heals a friend",
      0x858: "Pushes a foe back",
      0x859: "Throws a foe",
      0x85a: "Friend unharmed",
      0x85b: "Ends a shield",
      0x865: "Foe misses turns",
      0x866: "Friend hits more",
      0x86a: "Friend guarded",
      0x869: "Attack and guard",
      0x86b: "Frees a friend",
      0x873: "An illusion",
      0x87c: "Wakes the dead",
      0x87d: "Cuts top health",
      0x87e: "Weakens a foe",
      0x87f: "Lifts top health",
    }[code] ?? "One foe"
  );
}
const HARMLESS = new Set([0x74, 0x859, 0x85a, 0x85b, 0x865, 0x866, 0x869, 0x86a, 0x86b, 0x873, 0x87c, 0x87e, 0x87f]);

export interface Tables {
  spells: Spell[][];
  rom: Uint8Array;
}
/** The tables of the cartridge being played, or null where they are not at their places. */
export function readTables(rom: Uint8Array | null): Tables | null {
  if (!rom || rom.length < 0x100000 || thing(rom, 14, 0) !== "Food" || !nameAt(rom, u16(rom, 0xcecf0 + 6))) return null;
  const spells = SPELLS.map((table, kind) =>
    Array.from({ length: kind ? 20 : 0 }, (_, n): Spell => {
      const a = table + 6 * n,
        w = u16(rom, a),
        code = u16(rom, a + 2) >> 4,
        own = (w & 0x800) !== 0;
      return {
        name: thing(rom, kind, n),
        what: effect(code, own, (w >> 8) & 7),
        base: code === 0x8e || code === 0x91 ? 70 : code === 0x97 ? 5 : HARMLESS.has(code) ? 0 : w & 127,
        heals: own && (code === 0x800 || code === 0x1c || code === 0x96),
        many: [0x1a, 0x1b, 0x1c, 0x95, 0x96, 0x97].includes(code),
        tier: u16(rom, a + 2) & 15,
        cost: u16(rom, a + 4),
        sold: [],
      };
    }),
  );
  for (let a = 0xcf1ac; a + 24 <= 0xd1d00; a += 24) {
    const kind = rom[0xcecf0 + 6 * u16(rom, a) + 4],
      first = rom[a + 14],
      count = rom[a + 15],
      door = 0xd1d00 + 10 * (u16(rom, a + 20) & 0x3ff);
    if (kind < 1 || kind > 6 || first >= 20 || !count) continue;
    const town = near(u16(rom, door), u16(rom, door + 2));
    if (town) for (const s of spells[kind].slice(first, first + count)) if (!s.sold.includes(town)) s.sold.push(town);
  }
  return { spells, rom };
}
/** This shop teaches nearly every spell, at twice the price: another town is named where there is one. */
const SELLS_ALL = "Magic B Us";
/** The nearest named place within a dozen squares. */
export function near(x: number, y: number, townsOnly = false): string {
  let best = "",
    least = 13;
  for (const p of PLACES) {
    const d = Math.max(Math.abs(p.x - x), Math.abs(p.y - y));
    if (d < least && (p.town || !townsOnly)) [best, least] = [p.name, d];
  }
  return best;
}

const kindOf = (ram: Uint8Array, a: number) => u16(ram, a + 0x18) & 15;
const levelOf = (ram: Uint8Array, a: number) => (u16(ram, a + 0x18) >> 4) & 15;
const moodOf = (ram: Uint8Array, a: number) => (u16(ram, a + 0x2c) >> 8) & 3;
/** The power a spell takes in the caster's present mood. */
export const costOf = (s: Spell, mood: number) => s.cost * (mood + 1) * 3;

/** What one hit of `base` takes from the record at `to`, thrown by the one at `from`. */
export function hit(ram: Uint8Array, from: number, to: number, base: number, fixed = false): number {
  if (fixed) return base;
  const kind = kindOf(ram, from);
  if (kind === 7 || kind === 8) return 2 * (levelOf(ram, from) + 1);
  if (kind === 9) return levelOf(ram, from) + 1;
  const strength = (u16(ram, from + 0x28) >> 6) & 31,
    guard = u16(ram, to + 0x28) >> 11;
  const n = base + ((base * strength) >> 5) - ((base * guard) >> 5) + ((base * moodOf(ram, from)) >> 4) - ((base * moodOf(ram, to)) >> 4);
  return Math.max(0, Math.trunc(n / 3) + 1);
}
const plain = (base: number) => Math.trunc(base / 3) + 1;

export interface SpellRow {
  name: string;
  what: string;
  /** Harm a hit ("17"), "5 each" for many, "+25" for a cure, "" for neither. */
  harm: string;
  cost: number;
  level: number;
  known: boolean;
  /** Can be cast this moment; else `why` not. */
  now: boolean;
  why: string;
  sold: string;
}
export interface Caster {
  slot: number;
  name: string;
  kind: string;
  level: number;
  mood: string;
}
const MOODS = ["Wary", "Hold", "Advance", "Berserk"];
const nameOf = (t: Tables, ram: Uint8Array, a: number) => {
  const kind = kindOf(ram, a),
    own = nameAt(t.rom, u16(t.rom, 0xcecf0 + 6 * u16(ram, a + 2)));
  return u16(ram, a + 2) < 202 && own && !/^(Nobody|Man|Woman)$/.test(own) ? own : (CLASSES[kind] ?? CLASSES[0]);
};
/** The party's people: place in the party (0 to 5) and record. */
const party = (ram: Uint8Array) =>
  [0, 1, 2, 3, 4, 5].map((slot) => ({ slot, id: u16(ram, 0xe82 + 2 * slot) })).filter((p) => p.id && p.id < LAST);

export function casters(t: Tables, ram: Uint8Array): Caster[] {
  return party(ram).map(({ slot, id }) => {
    const a = at(id);
    return {
      slot,
      name: nameOf(t, ram, a),
      kind: CLASSES[kindOf(ram, a)] ?? "",
      level: levelOf(ram, a) + 1,
      mood: MOODS[moodOf(ram, a)],
    };
  });
}
const knows = (ram: Uint8Array, a: number, n: number) => n === 0 || ((ram[a + 46 + (n >> 3)] >> (n & 7)) & 1) === 1;
export function spellRows(t: Tables, ram: Uint8Array, slot: number): SpellRow[] {
  const id = u16(ram, 0xe82 + 2 * slot);
  if (!id || id >= LAST) return [];
  const a = at(id),
    power = u16(ram, a + 0x1e);
  return (t.spells[kindOf(ram, a)] ?? []).map((s, n) => {
    const cost = costOf(s, moodOf(ram, a)),
      known = knows(ram, a, n),
      level = n === 0 || s.tier <= levelOf(ram, a),
      now = known && level && (n === 0 || cost <= power);
    return {
      name: s.name,
      what: s.what,
      harm: s.base
        ? (s.heals ? "+" + s.base : String(s.base === 70 || (s.base === 5 && s.many) ? s.base : plain(s.base))) + (s.many ? " each" : "")
        : "",
      cost,
      level: s.tier + 1,
      known,
      now,
      why: now ? "" : !level ? "Level " + (s.tier + 1) : known ? "No power" : "",
      sold: (s.sold.find((town) => town !== SELLS_ALL) ?? s.sold[0]) || "",
    };
  });
}

export interface Foe {
  id: number;
  name: string;
  level: number;
  health: number;
  maxHealth: number;
  power: number;
  /** What the caster's plain blow takes from them, and theirs from the caster. */
  blow: number;
  theirs: number;
  /** The combat master and his like: nothing harms them. */
  safe: boolean;
}
export interface Fight {
  by: Caster & { health: number; maxHealth: number; power: number };
  foes: Foe[];
  /** The caster's best spells against the foe looked at. */
  on: number;
  best: { name: string; harm: number; many: boolean; all: boolean; cost: number; casts: number }[];
}
/** The group fought against now, or -1. */
export function foesOf(ram: Uint8Array): number {
  const leader = at(u16(ram, 0x2b2));
  if (!(u16(ram, 0x10e) & 1) || leader + SIZE > 0xe82) return -1;
  const g = ram[leader + 0x29];
  return g < LAST && (u16(ram, at(g)) & 15) === 1 ? g : -1;
}
export function fight(t: Tables, ram: Uint8Array, slot: number, wanted: number): Fight | null {
  const group = foesOf(ram);
  const mine = party(ram).filter((p) => u16(ram, at(p.id) + 0x1c) > 0);
  if (group < 0 || !mine.length) return null;
  const acting = u16(ram, 0xeaa);
  const by = mine.find((p) => p.slot === slot) ?? mine.find((p) => p.id === acting) ?? mine[0];
  const a = at(by.id),
    book = t.spells[kindOf(ram, a)] ?? [];
  const foes: Foe[] = [];
  for (let i = 0; i < 6; i++) {
    const id = u16(ram, at(group) + 0x14 + 2 * i),
      f = at(id);
    if (!id || id >= LAST || (u16(ram, f) & 15) !== 4 || u16(ram, f + 0x2c) & 0x2000) continue;
    const spell = t.spells[kindOf(ram, f)]?.[ram[f + 0x25] % 20];
    foes.push({
      id,
      name: nameOf(t, ram, f),
      level: levelOf(ram, f) + 1,
      health: Math.min(u16(ram, f + 0x1c), 999),
      maxHealth: u16(ram, f + 0x20),
      power: u16(ram, f + 0x1e),
      blow: hit(ram, a, f, book[0]?.base ?? 0),
      theirs: hit(ram, f, a, spell && !spell.heals ? spell.base : 0),
      safe: u16(ram, f + 2) === 77 || u16(ram, at(group) + 2) === 77,
    });
  }
  if (!foes.length) return null;
  const on = foes.find((f) => f.id === wanted) ?? foes[0];
  const power = u16(ram, a + 0x1e);
  const best = book
    .map((s, n) => ({ s, n, cost: costOf(s, moodOf(ram, a)) }))
    .filter(({ s, n, cost }) => s.base && !s.heals && knows(ram, a, n) && (n === 0 || (cost <= power && s.tier <= levelOf(ram, a))))
    .map(({ s, cost }) => {
      const harm = hit(ram, a, at(on.id), s.base, s.base === 70 || (s.base === 5 && s.what.startsWith("Rain")));
      return { name: s.name, harm, many: s.many, all: s.what === "Every foe", cost, casts: harm ? Math.ceil(on.health / harm) : 0 };
    })
    .sort((p, q) => q.harm - p.harm || p.cost - q.cost)
    .slice(0, 5);
  const [who] = casters(t, ram).filter((c) => c.slot === by.slot);
  return {
    by: { ...who, health: u16(ram, a + 0x1c), maxHealth: u16(ram, a + 0x20), power },
    foes,
    on: on.id,
    best,
  };
}

/** The town a merchant's prices go by (their record's word +$20), as the table at $1B298 counts them. */
const TOWNS: Record<number, string> = {
  2: "Mind",
  3: "Division",
  4: "Speed",
  5: "Blood",
  6: "Kaos",
  7: "Perfection",
  8: "Necropolis",
  10: "Cathedral",
  14: "Doggania",
  15: "Richi",
  17: "Thieves Haven",
  20: "Protectors",
  26: "Magicnia",
  27: "Shard",
  28: "Sparta",
  29: "Mesa",
  30: "Oxbridge",
  31: "Fenopolis",
};
/** What the merchant spoken with asks for a thing. Selling brings half of it. */
export function price(rom: Uint8Array, ram: Uint8Array, kind: number, n: number): number {
  const raw = u16(rom, 0xd676a + 4 * (kindBase(rom, kind) + n));
  let v = raw > 100 ? (raw - 96) * 100 : raw > 20 ? (raw - 16) * 5 : raw;
  const who = u16(ram, 0x2a0),
    known = who < LAST;
  const town = known ? u16(ram, at(who) + 0x20) : 35,
    liking = known ? ((u16(ram, at(who) + 0x22) << 16) >> 16) - 50 : 0;
  if (known && (town === 32 || (u16(ram, 0xe92) & 0x3ff) === 367)) v *= 2;
  const cap = (p: number) => Math.min(9000, Math.max(2, p));
  v = cap(v - Math.trunc((liking * v) / 140));
  if (kind === 14 && rom[0x1b298 + 2 * town] === n) v = cap(Math.trunc(v / 2));
  if (kind === 14 && rom[0x1b299 + 2 * town] === n) v = cap(v * 2);
  return v;
}
const wantedIn = (rom: Uint8Array, n: number) =>
  Object.entries(TOWNS)
    .filter(([id]) => rom[0x1b299 + 2 * Number(id)] === n)
    .map(([, name]) => name);

export interface Shop {
  rows: { name: string; price: number; can: boolean; on: boolean }[];
  pick: string;
  gold: number;
  left: number;
  /** Figures before and after: a label, now, then. */
  lines: [string, string, string][];
  notes: string[];
}
/** Food and water a square, by the way of travelling (the fan guide's figures; the step routine agrees). */
const CRAFT = [
  "At sea: 1 food and 1 water a square.",
  "Near the shore: 1 food, 1 water a square. On deep water: 5 food, 20 water.",
  "On roads: 1 food, 1 water a square. Elsewhere: 3 food, 1 water.",
  "Over anything: 40 food and 40 water a square.",
];
export function shop(t: Tables, ram: Uint8Array, pace: Pace | null): Shop | null {
  const rom = t.rom,
    menu = 0xccdb8 + u16(ram, 0x1ea + 2 * ram[0xa7f8]);
  // The menu open says what it is by a letter in its heading: B for buying.
  if (rom[menu + 10] !== 0x42 || u16(ram, 0x2a0) >= LAST) return null;
  const kind = u16(ram, 0x2a8),
    first = u16(ram, 0x2aa),
    count = u16(ram, 0x2ac),
    row = ram[0xbb72],
    gold = u16(ram, GOLD);
  if (kind < 1 || kind > 16 || !count || count > 33) return null;
  const rows = Array.from({ length: count }, (_, i) => {
    const cost = price(rom, ram, kind, first + i);
    return { name: thing(rom, kind, first + i), price: cost, can: cost <= gold, on: i === row };
  });
  const it = rows[row] ?? rows[0],
    n = first + rows.indexOf(it);
  const lines: Shop["lines"] = [],
    notes: string[] = [];
  if (kind === 14 && n < 2) {
    const have = u16(ram, n ? WATER : FOOD),
      then = Math.min(30000, have + 100),
      use = pace && (n ? pace.water : pace.food);
    lines.push([it.name, String(have), String(then)]);
    if (use) lines.push(["Lasts", span(have / use), span(then / use)]);
  } else if (kind === 14) {
    const have = ram[0xc34a + n];
    lines.push(["You hold", String(have), String(have + 1)]);
    notes.push("Sells here for " + Math.trunc(it.price / 2) + ".");
    const towns = wantedIn(rom, n);
    if (towns.length) notes.push("Twice the price in " + towns.join(" and ") + ".");
  } else if (kind === 15) {
    notes.push(CRAFT[n] ?? "");
  } else if (kind === 16) {
    const who = party(ram)
      .map((p) => at(p.id))
      .filter((a) => u16(ram, a + 0x1c) > 0);
    const sum = (o: number) => who.reduce((s, a) => s + u16(ram, a + o), 0);
    if (n === 2) lines.push(["Party health", String(sum(0x1c)), String(sum(0x20))]);
    if (n === 3) lines.push(["Party power", String(sum(0x1e)), String(sum(0x22))]);
    if (n === 4) notes.push("Wakes the dead.");
  } else if (kind <= 6) {
    const s = t.spells[kind][n],
      mine = party(ram).find((p) => kindOf(ram, at(p.id)) === kind);
    notes.push(
      s.what +
        (s.base
          ? (s.heals ? ". Gives back " + s.base : ". Takes " + (s.base === 70 || (s.base === 5 && s.many) ? s.base : plain(s.base))) +
            (s.many ? " each time" : "")
          : "") +
        ".",
    );
    if (!mine) notes.push("None of yours is a" + (kind === 5 ? "n " : kind === 3 ? "n " : " ") + CLASSES[kind] + ".");
    else {
      const a = at(mine.id),
        who = nameOf(t, ram, a);
      notes.push("It uses " + costOf(s, moodOf(ram, a)) + " power.");
      if (knows(ram, a, n)) notes.push(who + " knows it already.");
      else
        notes.push(
          s.tier <= levelOf(ram, a)
            ? who + " can cast it at once."
            : who + " needs level " + (s.tier + 1) + " and has level " + (levelOf(ram, a) + 1) + ".",
        );
    }
  }
  return { rows, pick: it.name, gold, left: gold - it.price, lines, notes };
}
/** Trade goods held, and the towns that pay twice for each. */
export function goods(t: Tables, ram: Uint8Array): { name: string; n: number; towns: string }[] {
  const out = [];
  for (let n = 2; n < 25; n++)
    if (ram[0xc34a + n]) out.push({ name: thing(t.rom, 14, n), n: ram[0xc34a + n], towns: wantedIn(t.rom, n).join(", ") });
  return out;
}

/** What an hour of travelling takes. */
export interface Pace {
  food: number;
  water: number;
}
/** Measures how fast food and water go: what fell over the last hours of walking, by the game's clock ($FF0E16, 2400 a day). */
export class Supplies {
  private last: { food: number; water: number; clock: number; x: number; y: number } | null = null;
  private food = 0;
  private water = 0;
  private time = 0;
  observe(ram: Uint8Array): Pace | null {
    const now = { food: u16(ram, FOOD), water: u16(ram, WATER), clock: u16(ram, 0xe16), x: u16(ram, X), y: u16(ram, Y) };
    const was = this.last;
    if (was) {
      const time = (now.clock - was.clock + 2400) % 2400,
        food = was.food - now.food,
        water = was.water - now.water,
        far = Math.max(Math.abs(now.x - was.x), Math.abs(now.y - was.y));
      if (time > 60 || food < 0 || water < 0 || far > 40) this.last = now;
      else if (time) {
        this.last = now;
        if (food || water) {
          this.food += food;
          this.water += water;
          this.time += time;
          if (this.time > 100) {
            this.food /= 2;
            this.water /= 2;
            this.time /= 2;
          }
        }
      }
    } else this.last = now;
    return this.time < 5 ? null : { food: Math.round((this.food / this.time) * 100), water: Math.round((this.water / this.time) * 100) };
  }
}
/** Hours as a player says them. */
export function span(hours: number): string {
  const h = Math.floor(hours);
  if (h < 1) return "under an hour";
  const d = Math.floor(h / 24),
    s = (n: number, w: string) => n + " " + w + (n === 1 ? "" : "s");
  return d ? s(d, "day") + (h % 24 && d < 10 ? " " + s(h % 24, "hour") : "") : s(h, "hour");
}

/** The steps through the temple of Variation, as the cartridge's own scroll gives them (lines 507 to 510 of its text). */
export function variation(rom: Uint8Array): string[] {
  let all = "";
  for (let i = 507; i < 511; i++) {
    const line = 0xddbd8 + 10 * i,
      from = 0xe0a18 + u16(rom, line) * 0x10000 + u16(rom, line + 2);
    for (let k = 0; k < Math.min(40, u16(rom, line + 6)); k += 2) {
      const word = (u16(rom, from + k) & 0x3fff) - 1;
      if (word < 0) continue;
      const a = 0xd6eba + u16(rom, 0xdc0c2 + 2 * word),
        b = 0xd6eba + u16(rom, 0xdc0c4 + 2 * word);
      all += String.fromCharCode(...rom.subarray(a, Math.min(b, a + 20))) + " ";
    }
  }
  return [...all.matchAll(/([A-Z]{5,}) is "([^"]*)"/g)].map(
    (m) => m[1][0] + m[1].slice(1).toLowerCase() + ": " + m[2].replace(/\s+/g, " ").trim(),
  );
}
