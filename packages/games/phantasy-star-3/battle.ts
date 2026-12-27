// The battle under way in figures, before a command is given: what each member's blow would take from
// each kind of enemy and theirs from each member, what the enemies cast and shrug off, and, while the
// technique list is open, what each technique on it would do. Pure, from work RAM and the ROM.
//
// The rules are the cartridge's own (US addresses):
//   - an enemy's record is 30 bytes in the front row's table and 36 in the back row's (loaders at $D53E and
//     $D554): +$0A hit points, +$0C its technique (four times its number), +$0E at what strength, +$0F how
//     often (cast when a random byte is no higher, $10238), +$10 attack, +$12 defence, +$1C a bit for
//     each technique it withstands;
//   - blows as in compare.ts, with the battle's own additions at member +$6C (Fanbi) and +$6E (Shu);
//   - a technique's harm ($10E10) is 5, 3, 2 or 3 times its strength and up to half as much again,
//     whatever the defence; a quarter of that on an enemy whose bit 0 to 3 is set. Bits 10, 11 and 13 stop
//     Shiza, Deban and Forsa. The enemies' own ($11116) take the same from a member, with no resisting;
//   - an enemy object's byte +1: bit 0 its blows are stopped (Deban), bit 1 its techniques (Shiza);
//   - the technique list is up at routine $CC to $D8 ($E626): its four at $D2A8, the row at $D29C;
//   - running works when a random byte is under $D2E9 + $D2EA ($E8D4), and never while the first is 0.

import { u16, u32 } from "../shared/bytes.ts";
import { findPattern } from "../shining-force-2/text.ts";
import { membersOf, strengthOf, tablesOf, techniqueName, weapons, workOf } from "./compare.ts";
import type { Member, Tables } from "./compare.ts";
import { ENEMY_OBJECTS, ENEMY_SLOTS, HP_AT, HP_MAX_AT, nameAt, TP_AT, TP_MAX_AT, WINDOW_ROUTINE } from "./panels.ts";

/** A figure and its colour: 1 enough to fell, -1 a danger, 2 withstood, 0 neither. */
export interface Hit {
  text: string;
  tone: number;
}
export interface FoeKind {
  name: string;
  /** What each of them has left. */
  hp: number[];
  hpMax: number;
  /** What it casts, how often and what that does; empty for nothing. */
  casts: string;
  /** What it withstands. */
  shrugs: string;
}
export interface Fighter {
  name: string;
  hp: number;
  hpMax: number;
  tp: number;
  tpMax: number;
  poisoned: boolean;
  down: boolean;
  /** The one a command is being picked for. */
  on: boolean;
  /** For each kind of enemy, in their order. */
  deals: Hit[];
  takes: Hit[];
}
export interface TechniqueRow {
  name: string;
  tp: number;
  /** Whom it is for, or for a technique with no figure for each: what it does. */
  what: string;
  /** For each kind of enemy, or for each member; empty when `what` says it all. */
  cells: Hit[];
  on: boolean;
  /** Not enough technique points. */
  short: boolean;
}
export interface BattleView {
  foes: FoeKind[];
  fighters: Fighter[];
  run: string;
  list?: { who: string; tp: number; group: string; heads: string[]; rows: TechniqueRow[] };
}

const FRONT = { pattern: "43F9 ???????? 0246 00FF DC46 3A06 E94E", bytes: 30 };
const BACK = { pattern: "43F9 ???????? 0246 00FF DC46 DC46", bytes: 36 };
const known = new WeakMap<Uint8Array, { front: number; back: number } | null>();
/** Where this copy keeps its enemies' records; null for a copy whose code differs. */
function foeTables(rom: Uint8Array): { front: number; back: number } | null {
  let at = known.get(rom);
  if (at === undefined) {
    const [f, b] = [findPattern(rom, FRONT.pattern), findPattern(rom, BACK.pattern)];
    at = f < 0 || b < 0 ? null : { front: u32(rom, f + 2), back: u32(rom, b + 2) };
    known.set(rom, at);
  }
  return at;
}

const CASTERS = 0xbe;
const MEMBER = 0xd29a;
const ROW = 0xd29c;
const FOUR = 0xd2a8;
const RUN = 0xd2e9;
const RIMIT = 0xd2ea;
const SURPRISED = 0xd009;
const GROUPS = ["Melee", "Healing", "Time", "Order"];
/** The steps at which a member's command is being picked (whose turn, which command, its target, an item, whom to guard). */
const picksFor = (step: number) => step >= 0x2c && step <= 0x148;
const listOpen = (step: number) => step >= 0xc8 && step <= 0xd8;

/** What `share` of 256 can be added to `low` by chance. */
const range = (low: number, share: number) => ({ low, high: low + Math.floor((low * share) / 256) });
type Range = ReturnType<typeof range>;
const words = ({ low, high }: Range) => (low === high ? `${low}` : `${low}-${high}`);
/** A chance in 256 in plain words: "1 in 5", the shortest that is no more than an eighth out. */
export function odds(chance: number): string {
  const p = chance / 256;
  if (p > 0.95) return "always";
  for (let of = 2; of <= 10; of++) {
    const n = Math.round(p * of);
    if (n > 0 && n < of && Math.abs(n / of - p) <= 0.12 * Math.min(p, 1 - p) + 0.002) return `${n} in ${of}`;
  }
  return `${Math.max(1, Math.round(p * 20))} in 20`;
}

interface Foe {
  at: number;
  hp: number;
  attack: number;
  defence: number;
  bits: number;
}

export function battleView(ram: Uint8Array, rom: Uint8Array | null | undefined): BattleView | null {
  const t = tablesOf(rom);
  const tables = rom && foeTables(rom);
  if (!t || !rom || !tables) return null;
  const members = membersOf(ram, rom, t);
  if (!members.length) return null;
  const kinds = new Map<number, Foe & { left: number[]; names: number; stopped: number }>();
  for (let n = 0; n < ENEMY_SLOTS; n++) {
    const o = ENEMY_OBJECTS + n * 0x40;
    if (!(ram[o]! & 0x80)) continue;
    const at = u32(ram, o + 0x3c);
    // An attack's own object stands in the same table: only a record of the two tables is an enemy.
    const front = at >= tables.front && at < tables.back;
    if (front ? (at - tables.front) % FRONT.bytes : at < tables.back || (at - tables.back) % BACK.bytes || at + BACK.bytes > rom.length)
      continue;
    const hp = Math.max(0, (u16(ram, o + 0x32) << 16) >> 16);
    const kind = kinds.get(at) ?? {
      at,
      hp: 0,
      attack: u16(rom, at + 0x10),
      defence: u16(rom, at + 0x12),
      bits: u16(rom, at + 0x1c),
      left: [],
      names: u32(ram, o + 0x34),
      stopped: 3,
    };
    kind.left.push(hp);
    if (hp) kind.stopped &= ram[o + 1]!;
    kind.hp = Math.max(kind.hp, hp);
    kinds.set(at, kind);
  }
  if (!kinds.size) return null;
  const foes = [...kinds.values()];
  const step = u16(ram, WINDOW_ROUTINE);
  const tpOf = (m: Member) => (m.id & CASTERS ? u16(ram, m.base + TP_AT) : 0);
  const view: BattleView = {
    foes: foes.map((k) => ({
      name: nameAt(rom, k.names, 12, t.japanese) || "Enemy",
      hp: k.left,
      hpMax: Math.max(u16(rom, k.at + 0x0a), ...k.left),
      casts: castsOf(rom, t, k.at, (k.stopped & 2) !== 0),
      shrugs: shrugsOf(rom, t, k),
    })),
    fighters: members.map((m) => {
      const hp = u16(ram, m.base + HP_AT);
      const down = hp === 0;
      return {
        name: m.name,
        hp,
        hpMax: u16(ram, m.base + HP_MAX_AT),
        tp: tpOf(m),
        tpMax: m.id & CASTERS ? u16(ram, m.base + TP_MAX_AT) : 0,
        poisoned: (ram[m.base + 1]! & 0x40) !== 0,
        down,
        on: picksFor(step) && ram[MEMBER] === m.index,
        deals: foes.map((k) => (down ? NONE : dealt(ram, m, k))),
        takes: foes.map((k) => (down || !k.hp ? NONE : k.stopped & 1 ? { text: "stopped", tone: 2 } : taken(ram, m, k, hp))),
      };
    }),
    run: runs(ram),
  };
  const caster = members[ram[MEMBER]!];
  if (listOpen(step) && caster && caster.id & CASTERS) view.list = listView(ram, rom, t, members, caster, view.foes, foes, tpOf(caster));
  return view;
}

const NONE: Hit = { text: "-", tone: 2 };
const verdict = (r: Range, foe: Foe): Hit => ({ text: words(r), tone: foe.hp && r.low >= foe.hp ? 1 : 0 });

/** One round of the member's blows, all weapons at one enemy. */
function dealt(ram: Uint8Array, m: Member, foe: Foe): Hit {
  const held = weapons(m.worn);
  if (!held.length || !foe.hp) return NONE;
  const more = u16(ram, m.base + 0x6c);
  const own = m.damage - u16(ram, m.base + 0x5c) + 30;
  const all = held.map((w) =>
    w.shot ? range(w.attack + more, 31) : range(Math.floor((own * (w.attack + more)) / (foe.defence + 30)), 63),
  );
  return verdict(
    all.reduce((a, b) => ({ low: a.low + b.low, high: a.high + b.high })),
    foe,
  );
}

/** One blow of the enemy's. */
function taken(ram: Uint8Array, m: Member, foe: Foe, hp: number): Hit {
  const r = range(Math.floor((foe.attack * (foe.attack + 30)) / (m.defence + u16(ram, m.base + 0x6e) + 30)), 63);
  return { text: words(r), tone: r.high >= hp ? -1 : 0 };
}

const TIMES = [5, 3, 2, 3];
/** The enemies' own techniques start at the nineteenth: Foi, Zan, Gra, Tsu, Gires and Poison. */
const FOES_FIRST = 18;
function castsOf(rom: Uint8Array, t: Tables, at: number, stopped: boolean): string {
  const often = rom[at + 0x0f]!;
  const which = u16(rom, at + 0x0c) >> 2;
  const kind = which - FOES_FIRST;
  if (!often || kind < 0 || kind > 5) return "";
  const name = techniqueName(rom, t, which);
  if (stopped) return `${name} is stopped`;
  const L = rom[at + 0x0e]!;
  // Whom it reaches: 2 one member, 4 all of them.
  const all = rom[t.techniques + which * 16 + 9] === 4;
  const does = kind < 4 ? `${words(range(TIMES[kind]! * L, 127))}${all ? " to all" : ""}` : kind === 4 ? `heals ${2 * L}` : "";
  return `${name} ${odds(often + 1)}${does ? `: ${does}` : ""}`;
}

/** The techniques it withstands, by the bit for each. */
function shrugsOf(rom: Uint8Array, t: Tables, foe: Foe): string {
  const names = (from: number[]) => from.filter((i) => foe.bits & (1 << i)).map((i) => techniqueName(rom, t, i));
  const quarter = names([0, 1, 2, 3]);
  const none = names([10, 11, 13]);
  return [quarter.length ? `Resists ${quarter.join(" ")}` : "", none.length ? `Immune to ${none.join(" ")}` : ""]
    .filter(Boolean)
    .join(". ");
}

function runs(ram: Uint8Array, more = 0): string {
  // After surprising the enemies the chance is left at nothing, and the game refuses before it asks whom it surprised.
  const surprised = (ram[SURPRISED]! & 0x80) !== 0;
  if (!ram[RUN]) return surprised ? "Running fails this turn" : "No running from this one";
  if (surprised) return "Running works now";
  const chance = ram[RUN]! + ram[RIMIT]! + more;
  return chance > 243 ? "Running works now" : `Running works ${odds(chance)}`;
}

function listView(
  ram: Uint8Array,
  rom: Uint8Array,
  t: Tables,
  members: Member[],
  m: Member,
  shown: FoeKind[],
  foes: Foe[],
  tp: number,
): NonNullable<BattleView["list"]> {
  const group = (u16(ram, FOUR) >> 3) & 3;
  const row = u16(ram, ROW);
  const healing = group === 1;
  return {
    who: m.name,
    tp,
    group: GROUPS[group]!,
    heads: healing ? members.map((x) => x.name) : shown.map((f) => f.name),
    rows: [0, 1, 2, 3].map((i): TechniqueRow => {
      const index = group * 4 + i;
      const L = strengthOf(ram, m.index, index);
      const cost = rom[t.techniques + index * 16 + 0xa]!;
      const base = { name: techniqueName(rom, t, index), tp: cost, on: row === i, short: cost > tp };
      if (!L) return { ...base, what: "not known", cells: [] };
      const work = workOf(index, L);
      if (index < 4)
        return {
          ...base,
          what: work.what,
          cells: foes.map((foe): Hit => {
            if (!foe.hp) return NONE;
            const full = range(work.size, 127);
            if (!(foe.bits & (1 << index))) return verdict(full, foe);
            const less = { low: Math.max(1, full.low >> 2), high: Math.max(1, full.high >> 2) };
            const hit = verdict(less, foe);
            return hit.tone ? hit : { ...hit, tone: 2 };
          }),
        };
      if (healing)
        return {
          ...base,
          what: work.what,
          cells: members.map((x): Hit => {
            const state = ram[x.base + 1]!;
            const [hp, max] = [u16(ram, x.base + HP_AT), u16(ram, x.base + HP_MAX_AT)];
            const fallen = (state & 0x80) !== 0 || !hp;
            const sick = (state & 0x40) !== 0;
            if (index === 6) return fallen ? { text: odds(work.size), tone: 1 } : NONE;
            if (index === 7) return sick && !fallen ? { text: odds(work.size), tone: 1 } : NONE;
            if (fallen || sick) return NONE;
            const after = Math.min(max, hp + work.size);
            return after > hp ? { text: `to ${after}`, tone: 1 } : { text: "full", tone: 2 };
          }),
        };
      // Shiza, Deban and Forsa are for an enemy, and some withstand them.
      if (index === 10 || index === 11 || index === 13)
        return {
          ...base,
          what: work.what,
          cells: foes.map(
            (foe): Hit => (!foe.hp ? NONE : foe.bits & (1 << index) ? { text: "never", tone: 2 } : { text: odds(work.size), tone: 0 }),
          ),
        };
      if (index === 9) return { ...base, what: `then: ${runs(ram, 3 * L).toLowerCase()}`, cells: [] };
      if (index === 14) return { ...base, what: `the caster falls, all others heal: ${odds(work.size)}`, cells: [] };
      return { ...base, what: `${work.does} ${work.what}`, cells: [] };
    }),
  };
}
