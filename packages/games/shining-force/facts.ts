// What Shining Force's own tables make of a choice: a promotion, a blow, a spell, a walk across the
// field, a shop's shelf, a chest. Pure. Every sum follows the game's routine (named as in the public
// disassembly SF1DISASM), read on the verified US cartridge; table addresses come from the game's own
// pointers at $203A8 to $203F4 and $1002C.

import { u16, u32 } from "../shared/bytes.ts";
import type { Combatant, Member, Tables } from "./panels.ts";

/** The records a new game starts from, 40 bytes a member; the growth curves and each member's growths. */
const START_RECORDS = 0x25154,
  CURVES = 0x26bf6,
  GROWTHS = 0x26c1a,
  PROMOTED_GROWTHS = 0x26cce;
const CLASS_DATA = 0x260bc,
  ITEM_DATA = 0x25916,
  SPELL_DATA = 0x26466;
/** 8 bytes each: an effect's element and power; a range's most and least distance, area and whom it takes. */
const EFFECTS = 0x20a04,
  RANGES = 0x23178;
/** The breath and laser an enemy may use in place of its blow: range, effect. */
const FOE_ACTIONS = 0x24006;
const SHOP_TABLE = 0x16f62,
  SHOPS = 24;
const TOWN_CHESTS = 0x139c6,
  FIELD_CHESTS = 0x1d68e,
  EXITS = 0x1002c;
const TOWN_COINS = [50, 70, 100, 200],
  FIELD_COINS = [50, 10, 20, 30, 40, 50, 60, 50, 60];
/** Bytes: the level each member was promoted at, 0 before. */
const PROMOTED_AT = 0xa16a;
const FORCE_RECORDS = 0x9c92,
  FOE_RECORDS = 0xc628,
  RECORD = 40;
const TERRAIN = 0xacc0;

/** Promotion is for the first fourteen classes, from level 10; an unpromoted member stops at level 20. */
export const PROMOTES_FROM = 10,
  PROMOTES_TO = 20,
  LAST_BASE_CLASS = 13;

/** The figures of a level or a promotion, in the growth tables' order. */
export const GROWS = ["Attack", "Defence", "Agility", "HP", "MP"] as const;
const RECORD_AT = [12, 13, 14, 19, 22];

/** CalculateGrowthPercent: how much of a growth is reached at a level, on one of four curves. */
export function growthPercent(rom: Uint8Array, growth: number, level: number): number {
  if (level > 20) return 100;
  let a = CURVES + u16(rom, CURVES + ((growth & 0xc0) >> 5));
  let [from, reached] = [1, 0];
  while (level > rom[a]) {
    from = rom[a++];
    reached = rom[a++];
  }
  return Math.trunc(((level - from) * (rom[a + 1] - reached)) / (rom[a] - from)) + reached;
}
const grown = (rom: Uint8Array, growth: number, level: number) => Math.trunc((growthPercent(rom, growth, level) * (growth & 0x3f)) / 100);

/** Promote and CalculateInitialStatValue: the base figures a promotion at `level` gives, whatever the member's are now. */
export function promotedAt(rom: Uint8Array, id: number, level: number): number[] {
  return RECORD_AT.map((at, i) =>
    Math.trunc(((rom[START_RECORDS + id * RECORD + at] + grown(rom, rom[GROWTHS + id * 6 + i], level)) * 85) / 100),
  );
}

export interface Promotion {
  id: number;
  level: number;
  /** The level the promotion is reckoned at: the member's own, 10 at the least. */
  at: number;
  /** Level 10 or more and alive: the priest will do it now. */
  ready: boolean;
  toClass: number;
  /** With the gear worn, in the order of GROWS. */
  now: number[];
  after: number[];
  /** The same promotion kept for level 20. */
  waited: number[];
  /** About where each road stands at level 20 of the new class. */
  later: number[];
  waitedLater: number[];
}

/** What the priest would make of each member who is still in a first class, those ready first. */
export function promotions(rom: Uint8Array, ram: Uint8Array, members: readonly Member[]): Promotion[] {
  return members
    .filter((m) => m.classId <= LAST_BASE_CLASS && !ram[PROMOTED_AT + m.id] && m.id < 27)
    .map((m) => {
      const base = FORCE_RECORDS + m.id * RECORD;
      const gear = [m.attack - ram[base + 12], m.defence - ram[base + 13], m.agility - ram[base + 14], 0, 0];
      const add = (list: number[], more: number[]) => list.map((n, i) => n + more[i]);
      const growth = RECORD_AT.map((_, i) => rom[PROMOTED_GROWTHS + m.id * 6 + i] & 0x3f);
      const at = Math.max(m.level, PROMOTES_FROM);
      const after = add(promotedAt(rom, m.id, at), gear);
      const waited = add(promotedAt(rom, m.id, PROMOTES_TO), gear);
      return {
        id: m.id,
        level: m.level,
        at,
        ready: m.level >= PROMOTES_FROM && m.hp > 0,
        toClass: m.classId + 16,
        now: [m.attack, m.defence, m.agility, m.maxHp, m.maxMp],
        after,
        waited,
        later: add(after, growth),
        waitedLater: add(waited, growth),
      };
    })
    .sort((a, b) => Number(b.ready) - Number(a.ready) || b.level - a.level || a.id - b.id);
}

// ---- A blow and a spell -------------------------------------------------------------------------

const ELEMENTS = ["fire", "ice", "lightning"];
const RESISTS = [100, 75, 50, 125];
/** A class's standing against an element: 0 none, 1 and 2 resist, 3 weak. */
const standing = (rom: Uint8Array, classId: number, element: number) => (u16(rom, CLASS_DATA + classId * 8 + 2) >> (2 * (element & 7))) & 3;
/** ApplyResistance: percent of the damage a class takes from an element (7 is none). */
export const taken = (rom: Uint8Array, classId: number, element: number) =>
  (element & 7) === 7 ? 100 : RESISTS[standing(rom, classId, element)];
/** Classes that never dodge ($21262's list). */
const NEVER_DODGE = [83, 91, 104];
/** DetermineEvade for a clear head: percent. Sleepers do not dodge. */
export const dodges = (rom: Uint8Array, classId: number, status: number) =>
  status & 2 || NEVER_DODGE.includes(classId) ? 0 : [3, 25, 50, 3][standing(rom, classId, 7)];

/** The land effect table's rows and the ground's kinds. */
const LAND_EFFECT = 0x265e6,
  GROUND = 0x269fe,
  UNITS = 0xa1b6;

/**
 * ApplyLandEffect as it stands: it reads the land effect of the slot numbered as the target's defence,
 * there or not, by that slot's square and class ($24608). A defence of 48 or more points into the walk
 * grid, which changes from turn to turn: null.
 */
export function landRead(rom: Uint8Array, ram: Uint8Array, slot: number): number | null {
  if (slot >= 48) return null;
  const at = UNITS + slot * 16;
  const there = ram[at] !== 0xff;
  const [x, y] = there ? [ram[at + 1], ram[at + 2]].map((n) => (n << 24) >> 24) : [-1, -1];
  const ground = ram[(TERRAIN + y * u16(ram, 0xbc52) + x) & 0xffff];
  const record = (ram[at] & 0x80 ? FOE_RECORDS : FORCE_RECORDS) + (ram[at] & 0x7f) * RECORD;
  const row = rom[CLASS_DATA + ram[(record + 10) & 0xffff] * 8];
  return rom[LAND_EFFECT + row * 16 + rom[GROUND + ground * 4]];
}

const recordOf = (u: Pick<Combatant, "enemy" | "entity">) => (u.enemy ? FOE_RECORDS : FORCE_RECORDS) + u.entity * RECORD;

export interface Reach {
  near: number;
  far: number;
  /** Squares around the target that are hit too. */
  area: number;
}
const reachOf = (rom: Uint8Array, range: number): Reach => ({
  far: rom[RANGES + range * 8],
  near: rom[RANGES + range * 8 + 1],
  area: rom[RANGES + range * 8 + 2] & 0x7f,
});

/** LoadRegularAttackData: the range and element of a unit's blow, from its weapon or else its class. */
export function blowOf(rom: Uint8Array, ram: Uint8Array, u: Combatant): Reach & { element: number } {
  const at = recordOf(u) + 26;
  let [range, effect] = [rom[CLASS_DATA + u.classId * 8 + 5], rom[CLASS_DATA + u.classId * 8 + 6]];
  for (let i = 3; i >= 0; i--) {
    const held = ram[at + i];
    if (held === 0xff || !(held & 0x80)) continue;
    const item = ITEM_DATA + (held & 0x3f) * 16;
    if (!(u16(rom, item + 4) & 0x100)) continue;
    [range, effect] = [rom[item + 12], rom[item + 13]];
    break;
  }
  if (range === 0xff) return { near: 1, far: 1, area: 0, element: 7 };
  return { ...reachOf(rom, range), element: effect === 0xff ? 7 : rom[EFFECTS + effect * 8 + 2] & 7 };
}

export interface SpellCast {
  name: string;
  level: number;
  cost: number;
  /** Enough magic points. */
  can: boolean;
  near: number;
  far: number;
  area: number;
  /** Damage or healing from the lowest to the highest roll. */
  does: [number, number];
  heals: boolean;
  /** The target's class is weak to it or resists it. */
  note: "" | "weak" | "resists";
}

/** effect_MagicAttack and EffectRoutine_Heal: each spell the caster knows that would change the target's hit points. */
export function spellsOn(rom: Uint8Array, ram: Uint8Array, names: readonly string[], from: Combatant, to: Combatant): SpellCast[] {
  const at = recordOf(from);
  const mp = ram[at + 23];
  const out: SpellCast[] = [];
  for (let i = 0; i < 4; i++) {
    const b = ram[at + 30 + i];
    if (b === 0xff) break;
    const index = b & 0x3f;
    let level = (b >> 6) + 1;
    const row = (l: number) => SPELL_DATA + (index * 4 + l - 1) * 4;
    // The strongest level there are points for; the lowest when there are for none.
    while (level > 1 && rom[row(level) + 2] > mp) level--;
    const [range, effect, cost] = rom.subarray(row(level), row(level) + 3);
    const [element, power] = [rom[EFFECTS + effect * 8 + 2], rom[EFFECTS + effect * 8 + 3]];
    const heals = index <= 1;
    const harms = index >= 9 && index <= 11;
    if (from.enemy === to.enemy ? !heals : !harms) continue;
    const low = Math.trunc((power * 80) / 100);
    const missing = to.maxHp - to.hp;
    const share = heals ? 100 : taken(rom, to.classId, element);
    const does: [number, number] = heals
      ? power === 0xff
        ? [missing, missing]
        : [Math.min(missing, low), Math.min(missing, power)]
      : [Math.trunc((low * share) / 100), Math.trunc((power * share) / 100)];
    out.push({
      name: names[index] ?? "Spell",
      level,
      cost,
      can: cost <= mp,
      ...reachOf(rom, range),
      does,
      heals,
      note: share > 100 ? "weak" : share < 100 ? "resists" : "",
    });
  }
  return out;
}

/** What a class is weak to and what it stands well, in the three elements the Force casts. */
export function elementWords(rom: Uint8Array, classId: number): { weak: string[]; resists: string[] } {
  const of = (want: (n: number) => boolean) => ELEMENTS.filter((_, i) => want(taken(rom, classId, i)));
  return { weak: of((n) => n > 100), resists: of((n) => n < 100) };
}

// ---- Who can go and strike where ----------------------------------------------------------------

/**
 * The squares a unit can stop on, as the game's movement grid ($202C0): its move to spend, each square at
 * the cost of its ground, no way through the other side, no stopping on anybody. ($208DE makes the same
 * grid with twice the move, for a foe that looks ahead: not where it can go.)
 */
export function walk(ram: Uint8Array, t: Tables, units: readonly Combatant[], u: Combatant, w: number, h: number): Uint8Array {
  const stops = new Uint8Array(w * h);
  const costs = t.moveCost![t.moveTypes![u.classId] ?? 1];
  const others = new Map(units.filter((o) => o.slot !== u.slot).map((o) => [o.y * w + o.x, o.enemy !== u.enemy]));
  const start = u.y * w + u.x;
  // Above a move of 9 the game counts no steps ($23772): any free square of ground it can stand on.
  if (u.move > 9) {
    for (let at = 0; at < stops.length; at++)
      if (ram[TERRAIN + at] && costs[t.terrainKinds![ram[TERRAIN + at]] ?? 0] !== 255 && !others.has(at)) stops[at] = 1;
    return stops;
  }
  const spent = new Int16Array(w * h).fill(-1);
  spent[start] = 0;
  // A bucket for each amount spent: the cheapest way to a square is found first.
  const buckets: number[][] = Array.from({ length: u.move + 1 }, () => []);
  buckets[0].push(start);
  for (let cost = 0; cost < buckets.length; cost++)
    for (const at of buckets[cost]) {
      if (spent[at] !== cost) continue;
      if (!others.has(at)) stops[at] = 1;
      const x = at % w;
      for (const next of [x ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) {
        if (next < 0 || next >= w * h || others.get(next)) continue;
        const ground = costs[t.terrainKinds![ram[TERRAIN + next]] ?? 0];
        if (ground === 255 || !ram[TERRAIN + next]) continue;
        const total = cost + ground;
        if (total >= buckets.length || (spent[next] >= 0 && spent[next] <= total)) continue;
        spent[next] = total;
        buckets[total].push(next);
      }
    }
  return stops;
}

/** Every range a unit could strike at: its blow, and for a foe also its breath and its spells that harm. */
export function strikes(rom: Uint8Array, ram: Uint8Array, u: Combatant): Reach[] {
  const out: Reach[] = [blowOf(rom, ram, u)];
  if (!u.enemy) return out;
  const action = rom[CLASS_DATA + u.classId * 8 + 1];
  if (action <= 10) out.push(reachOf(rom, rom[FOE_ACTIONS + action * 2]));
  // The last boss picks from a list of its own: the widest reach any spell has.
  if (action === 0x83) out.push({ near: 0, far: 3, area: 2 });
  const at = recordOf(u);
  if (action === 0x80)
    for (let i = 0; i < 4; i++) {
      const b = ram[at + 30 + i];
      if (b === 0xff) break;
      const row = SPELL_DATA + ((b & 0x3f) * 4 + (b >> 6)) * 4;
      if ((b & 0x3f) >= 9 && (b & 0x3f) <= 12) out.push(reachOf(rom, rom[row]));
    }
  if (action === 0x81 || action === 0x82) {
    const held = ram[at + 26 + action - 0x81];
    const use = held === 0xff ? 0xff : rom[ITEM_DATA + (held & 0x3f) * 16 + 8];
    if (use !== 0xff) out.push(reachOf(rom, use));
  }
  return out;
}

/** The squares a unit could strike after a walk. */
export function struck(stops: Uint8Array, reaches: readonly Reach[], w: number, h: number): Uint8Array {
  const hit = new Uint8Array(w * h);
  const steps: [number, number][] = [];
  const far = Math.max(...reaches.map((r) => r.far + r.area));
  for (let dy = -far; dy <= far; dy++)
    for (let dx = -far; dx <= far; dx++) {
      const d = Math.abs(dx) + Math.abs(dy);
      if (reaches.some((r) => d <= r.far + r.area && d >= Math.max(0, r.near - r.area))) steps.push([dx, dy]);
    }
  for (let at = 0; at < stops.length; at++) {
    if (!stops[at]) continue;
    const [x, y] = [at % w, Math.floor(at / w)];
    for (const [dx, dy] of steps) if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) hit[at + dy * w + dx] = 1;
  }
  return hit;
}

// ---- Shops, chests and ways out -----------------------------------------------------------------

/** What a shop sells, from the game's own table; nothing for a number it does not have. */
export function shopStock(rom: Uint8Array, shop: number): number[] {
  if (shop >= SHOPS) return [];
  const out: number[] = [];
  const list = SHOP_TABLE + SHOPS * 2;
  for (let a = list + u16(rom, SHOP_TABLE + shop * 2) + 1; rom[a] !== 0xff && out.length < 24; a++) out.push(rom[a]);
  return [...new Set(out)];
}

export interface Chest {
  x: number;
  y: number;
  /** An item's number, or coins. */
  item: number | null;
  coins: number;
  open: boolean;
}

/** The chests of the town map in memory: its chest blocks in reading order, and the chapter's list of what they hold. */
export function townChests(rom: Uint8Array, ram: Uint8Array): Chest[] {
  const [columns, rows, chapter] = [ram[0xf800], ram[0xf801], ram[0x9c00]];
  if (!columns || columns * rows > 4096 || chapter < 1 || chapter > 8) return [];
  const list = u32(rom, TOWN_CHESTS + (chapter - 1) * 4) + u16(ram, 0xf8e0);
  const out: Chest[] = [];
  let n = 0;
  for (let i = 0; i < columns * rows; i++) {
    const block = u16(ram, 0x52ea + i * 2) & 0x3ff;
    if (block > 1) continue;
    const holds = rom[list + n++];
    if (holds === 0x3f || holds === 0xff) continue;
    out.push({
      x: i % columns,
      y: Math.floor(i / columns),
      item: holds & 0x80 ? null : holds,
      coins: holds & 0x80 ? TOWN_COINS[holds & 3] : 0,
      open: block === 1,
    });
  }
  // More than a town ever holds: these words are not a town's blocks.
  return out.length > 16 ? [] : out;
}

/** The chests of the battlefield, 32 to a chapter; the story bit of the same number says which are open. */
export function fieldChests(rom: Uint8Array, ram: Uint8Array): Chest[] {
  const out: Chest[] = [];
  for (let i = 0; i < 32; i++) {
    const [region, x, y, holds] = rom.subarray(FIELD_CHESTS + (ram[0x9c00] - 1) * 128 + i * 4);
    if (region !== ram[0x9c01] || (!x && !y) || holds === 0x3f) continue;
    out.push({
      x,
      y,
      item: holds < 0x40 ? holds : null,
      coins: FIELD_COINS[holds - 0x40] ?? 0,
      open: (ram[0x9c4e + (i >> 3)] & (1 << (i & 7))) !== 0,
    });
  }
  return out;
}

/** The squares of the battlefield where the leader walks off it. */
export function waysOut(rom: Uint8Array, ram: Uint8Array): [number, number][] {
  const out: [number, number][] = [];
  const list = u32(rom, u32(rom, EXITS) + (ram[0x9c00] - 1) * 4);
  for (let a = list; rom[a] < 0x80 && a < list + 400; a += 4) if (rom[a] === ram[0x9c01]) out.push([rom[a + 1], rom[a + 2]]);
  return out;
}
