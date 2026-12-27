// The fight on the console's screen in figures: what each foe has left, what it can do, what a blow or a
// spell of each member takes off it and how many it stands, and whether running works; the foes met on
// this stretch of a floor; and the party's spells, learnt and still to learn. Pure: work RAM and the
// cartridge in, a view out; nothing is ever written.
//
// The rules are the cartridge's own (US/Europe, SHA-1 4E10C901...09EC), read in its code:
//   - a foe's record is 24 packed bytes at $34F1A, unpacked to $FF345C by the routine at $34000;
//   - the foes standing are eight records of 32 bytes at $FF34FC, their groups at $FF1259;
//   - a blow is half the attack less half the defence, then a seventh either way ($28B62, $29A3C);
//   - a spell of the party's does its power ($29672) in the share this foe takes, spread like a blow; a
//     foe's own is spread by a fifth and then taken in the member's share ($29E0E);
//   - running fails when a roll of 0 to 255 is below 64 times the count at $FF1288, and always from a set fight.

import { u16, u32 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { HARM_SPELLS, IQ, SPELLS, SPELL_IDS, bagOf, cartridgeTables, count, nameOf, names, party, spellName, wornOf } from "./compare.ts";
import { HP_ADDR, HP_MAX_ADDR, LEVEL_ADDR, MP_ADDR, PARTY_FLAGS, inDungeon } from "./panels.ts";

const UNPACK = 0x34000;
const UNPACKED = 0x345c;
const FOE_NAMES = 0x6ff1;
const FOE_COUNT = 126;
const POWERS = 0x29672;
const COSTS = 0x27480;

const FOES = 0x34fc;
const FOE_SIZE = 32;
const GROUPS = 0x1259;
const GROUP_COUNT = 0x334a;
const GROUP_SIZE = 10;
/** Set while a fight stands. */
const FIGHTING = 4;
/** Bit 0: the foes act first; bit 1: the party caught them, and may leave at will. */
const SURPRISE = 0x1284;
const NO_RUNNING = 0x1286;
const RUN = 0x1288;
const SPIRIT = 0x1609;
/** The party's figures for this fight, with what Quick and Boost add, and what ails each member. */
const NOW_ATTACK = 0x1554;
const NOW_DEFENSE = 0x155a;
const AILS = 0x1560;
const [SILENCED, MUDDLED, HELD] = [3, 5, 6];

/** What a blow or a spell takes, from the least to the most. */
export type Range = readonly [number, number];

export interface Foe {
  id: number;
  name: string;
  hp: number;
  attack: number;
  defense: number;
  exp: number;
  gold: number;
  /** Hit points it gets back each round. */
  regen: number;
  /** Seven of eight blows miss it and no spell harms it. */
  slips: boolean;
  /** The share of each harming spell it takes, in percent, in HARM_SPELLS' order. */
  shares: number[];
  /** Acts a round: always, and at most. */
  acts: Range;
  actions: number[];
}

const word = (b: Uint8Array, at: number) => u16(b, at);
const known = new WeakMap<Uint8Array, Map<number, Foe>>();
const titles = new WeakMap<Uint8Array, string[]>();

/** A foe's record, unpacked by the cartridge's own routine in a scratch processor. */
export function foeOf(rom: Uint8Array, id: number): Foe | null {
  if (id >= FOE_COUNT || !cartridgeTables(rom)) return null;
  let foes = known.get(rom);
  if (!foes) known.set(rom, (foes = new Map()));
  let foe = foes.get(id);
  if (foe) return foe;
  const { cpu, bytes, ok } = scratchCpu(rom);
  // It returns to an address nothing else uses.
  bytes.set([0x00, 0xff, 0xff, 0xe0], 0xf000);
  cpu.r[0] = id;
  cpu.r[15] = 0xfffff000 | 0;
  cpu.pc = UNPACK;
  let steps = 0;
  while ((cpu.pc & 0xffffff) !== 0xffffe0 && ok() && steps++ < 20000) cpu.step();
  if (!ok() || steps >= 20000) return null;
  let all = titles.get(rom);
  if (!all) titles.set(rom, (all = names(rom, FOE_NAMES, FOE_COUNT)));
  const r = bytes.subarray(UNPACKED, UNPACKED + 43);
  foe = {
    id,
    name: all[id]!.trim(),
    hp: word(r, 12),
    attack: word(r, 18),
    defense: word(r, 20),
    exp: word(r, 4),
    gold: word(r, 6),
    regen: r[10]!,
    slips: r[11] === 2,
    shares: [...r.subarray(22, 27)],
    acts: [1 + r[32]!, 1 + r[32]! + (r[33] ? 1 : 0)],
    actions: [...r.subarray(37, 43)].map((a) => a & 0x7f),
  };
  foes.set(id, foe);
  return foe;
}

/** A blow, or a spell of the party's, before what is left over is taken from someone. */
export function spread(harm: number, part = 38): Range {
  if (harm <= 0) return [0, 1];
  const by = (harm * part + 128) >> 8;
  return [Math.max(0, harm - by - 1), harm + by + 1];
}
export const blowOf = (attack: number, defense: number): Range => spread((attack >> 1) - (defense >> 1));
const percent = (n: number, share: number) => Math.floor((n * share + 50) / 100);
/** A foe's spell or breath on a member. */
const taken = (power: number, share: number): Range => {
  const [lo, hi] = spread(power, 51);
  return [percent(lo, share), percent(hi, share)];
};
/** How many it takes to fell one with these hit points: at the best and at the worst (Infinity when one may take nothing). */
export const toFell = (hp: number, [lo, hi]: Range): Range => [Math.max(1, Math.ceil(hp / hi)), lo > 0 ? Math.ceil(hp / lo) : Infinity];
export const rangeText = ([lo, hi]: Range) => (lo === hi ? `${lo}` : `${lo}-${hi}`);

type Reach = "one" | "group" | "all";
const REACH: Reach[] = ["one", "group", "all"];
/** Harm a foe does without a blow: its name, the spell whose share it is taken in, its power, whether it reaches everyone. */
const HARMS: Record<number, [string, number, number, boolean]> = {
  0x33: ["Fire breath", 0, 25, true],
  0x34: ["Fire breath", 0, 60, true],
  0x35: ["Fire breath", 0, 110, true],
  0x36: ["Ice breath", 1, 35, true],
  0x37: ["Ice breath", 1, 70, true],
  0x38: ["Ice breath", 1, 135, true],
  0x55: ["Wind", 3, 35, true],
  0x56: ["Wind", 3, 55, true],
  0x4b: ["A blast", 4, 90, true],
  0x59: ["Fire", 0, 62, false],
  0x5e: ["Ice", 1, 100, true],
  0x5f: ["Ice", 1, 50, true],
  0x61: ["Lightning", 2, 40, true],
  0x64: ["Lightning", 2, 40, true],
  0x63: ["Fire", 0, 22, true],
};
[
  [9, 11, 38, 57],
  [11, 14, 41, 73],
  [14, 24, 56],
  [8, 16, 40],
  [10, 18, 40],
].forEach((powers, which, all) => {
  const first = 1 + all.slice(0, which).reduce((n, p) => n + p.length, 0);
  // The first level reaches one member; Burst always reaches all.
  powers.forEach((power, i) => {
    HARMS[first + i] = [["Blaze", "Freeze", "Bolt", "Blast", "Burst"][which]! + ` ${i + 1}`, which, power, i > 0 || which === 4];
  });
});
/** What else a foe does, in a few words; an action not named here is a plain blow or does nothing. */
const DOES: Record<number, string> = {};
for (const [words, ...ids] of [
  ["double blow", 0x2c],
  ["harder blow", 0x2d, 0x4f],
  ["poison blow", 0x20, 0x21, 0x23],
  ["poison breath", 0x22],
  ["stunning blow", 0x24, 0x25],
  ["may stun all", 0x26, 0x27, 0x58],
  ["sleep blow", 0x28],
  ["may put all to sleep", 0x29, 0x2a],
  ["may hold all", 0x4d],
  ["Quick", 0x12, 0x13],
  ["Slow", 0x14, 0x15],
  ["Muddle", 0x16, 0x17],
  ["Sleep", 0x18, 0x19],
  ["Screen", 0x1a],
  ["Desoul, may fell at once", 0x1b, 0x5a, 0x5b],
  ["blow that may fell at once", 0x5c],
  ["heals 28", 0x1c, 0x50],
  ["heals 80", 0x1d, 0x51],
  ["heals in full", 0x1e, 0x52],
  ["revives its kind", 0x1f],
  ["guards", 0x39, 0x3a, 0x3b],
  ["may run away", 0x3f, 0x40],
  ["joint attack", 0x41, 0x42, 0x43],
  ["drains MP", 0x44, 0x45],
  ["calls for help", 0x46, 0x47, 0x48, 0x49, 0x4a, 0x4c],
] as [string, ...number[]][])
  for (const id of ids) DOES[id] = words;

/** Dark Sol's two ices, which do double until the spirit of the Fairy Fountain is awake ($29C22). */
const DOUBLED = [0x5e, 0x5f];

/** What it does besides plain blows, each once; the harm as this party takes it. */
function doesOf(foe: Foe, shares: number[][], awake: boolean): string[] {
  const out = foe.actions.flatMap((a) => {
    const harm = HARMS[a];
    if (harm) {
      const power = harm[2] * (DOUBLED.includes(a) && !awake ? 2 : 1);
      const each = shares.map((s) => taken(power, s[harm[1]]!));
      return [
        `${harm[0]} ${rangeText([Math.min(...each.map((r) => r[0])), Math.max(...each.map((r) => r[1]))])}${harm[3] ? " to all" : ""}`,
      ];
    }
    return DOES[a] ? [DOES[a]!] : [];
  });
  if (foe.acts[1] > 1)
    out.unshift(foe.acts[0] === foe.acts[1] ? `acts ${foe.acts[1]} times a round` : `may act ${foe.acts[1]} times a round`);
  if (foe.regen) out.push(`gets back ${foe.regen} a round`);
  return [...new Set(out)];
}

export interface Blow {
  harm: Range;
  /** Blows to fell the toughest one standing; the last is Infinity when a blow may do nothing. */
  fells: Range;
}
export interface Cast {
  who: string;
  spell: string;
  harm: Range;
  reach: Reach;
  mp: number;
  fells: Range;
}
export interface FoeGroup {
  name: string;
  /** Hit points of each one standing. */
  hp: number[];
  full: number;
  exp: number;
  gold: number;
  states: string[];
  slips: boolean;
  /** One a member, in the party's order; null for one who has fallen. */
  yours: (Blow | null)[];
  /** What its plain blow takes from each member. */
  its: (Range | null)[];
  does: string[];
  casts: Cast[];
  /** The spells it takes less from, with their share in tenths. */
  less: string[];
}
export interface FightMember {
  name: string;
  hp: number;
  mp: number;
  /** Blows a turn. */
  blows: number;
  group: boolean;
  states: string[];
}
export interface FightView {
  members: FightMember[];
  groups: FoeGroup[];
  /** The chance that running works now, in percent; 0 when it never does here. */
  run: number;
  /** Who acts first, when that is not a matter of speed. */
  first: "foes" | "you" | null;
}

const MEMBER_STATES: [number, string][] = [
  [HELD, "cannot act"],
  [MUDDLED, "muddled"],
  [SILENCED, "no spells"],
];
const FOE_STATES: [number, string][] = [
  [0x16, "cannot act"],
  [0x15, "muddled"],
  [0x14, "half its blows miss"],
  [0x13, "no spells"],
  [0x18, "on guard, harm halved"],
];

const live = (ram: Uint8Array, slot: number) => u16(ram, HP_ADDR + slot * 2);
const sharesOf = (ram: Uint8Array, rom: Uint8Array, slot: number) => count(ram, rom, slot, bagOf(ram, slot)).harm;
/** The spells a member has learnt, as places in the game's list: Milo's nine, then Pyra's eleven. */
const placesOf = (slot: number) => (slot === 1 ? [0, 9] : slot === 2 ? [9, 20] : [0, 0]) as [number, number];
const powerOf = (rom: Uint8Array, spell: number, level: number) => {
  const at = POWERS + spell * 8 + (level - 1) * 2;
  return { reach: REACH[rom[at]!] ?? "one", power: rom[at + 1]! };
};
const costOf = (rom: Uint8Array, spell: number, level: number) => rom[COSTS + spell * 4 + level - 1]!;

/** The spell of a member's that fells this group in the fewest casts, for the fewest magic points. */
function bestCast(ram: Uint8Array, rom: Uint8Array, slot: number, foe: Foe, hp: number): Cast | null {
  const mp = u16(ram, MP_ADDR + slot * 2);
  if (!live(ram, slot) || ram[AILS + slot * 16 + SILENCED] || foe.slips) return null;
  const [from, to] = placesOf(slot);
  let best: { cast: Cast; score: number[] } | null = null;
  for (let place = from; place < to; place++) {
    const spell = rom[SPELL_IDS + place]!;
    const element = HARM_SPELLS.indexOf(spell);
    for (let level = 1; element >= 0 && level <= Math.min(4, ram[SPELLS + place]!); level++) {
      const cost = costOf(rom, spell, level);
      const { reach, power } = powerOf(rom, spell, level);
      const mean = percent(power, foe.shares[element]!);
      if (cost > mp || mean <= 0) continue;
      const harm = spread(mean);
      const casts = Math.ceil(hp / mean);
      const score = [casts, casts * cost];
      if (best && (score[0]! - best.score[0]! || score[1]! - best.score[1]!) >= 0) continue;
      best = {
        cast: { who: nameOf(ram, slot), spell: `${spellName(rom, spell)} ${level}`, harm, reach, mp: cost, fells: toFell(hp, harm) },
        score,
      };
    }
  }
  return best?.cast ?? null;
}

/** The fight now, or null when none stands. */
export function fightView(ram: Uint8Array, rom: Uint8Array | null | undefined): FightView | null {
  if (!rom || !cartridgeTables(rom) || ram.length < 0x10000) return null;
  if (!(ram[PARTY_FLAGS]! & FIGHTING) || !inDungeon(ram)) return null;
  const slots = party(ram);
  const attack = (slot: number) => u16(ram, NOW_ATTACK + slot * 2);
  const defense = (slot: number) => u16(ram, NOW_DEFENSE + slot * 2);
  const figures = slots.map((slot) => count(ram, rom, slot, bagOf(ram, slot)));
  const groups: FoeGroup[] = [];
  for (let g = 0; g <= Math.min(2, u16(ram, GROUP_COUNT)); g++) {
    const id = ram[GROUPS + g * GROUP_SIZE]!;
    const foe = foeOf(rom, id);
    const standing = [0, 1, 2, 3, 4, 5, 6, 7]
      .map((i) => ram.subarray(FOES + i * FOE_SIZE, FOES + (i + 1) * FOE_SIZE))
      .filter((r) => r[0x0b] === g && r[0x1e] === id && u16(r, 0) > 0);
    if (!foe || !standing.length) continue;
    const hp = standing.map((r) => u16(r, 0));
    const most = Math.max(...hp);
    // Quick, Slow and the like change each one's own figures: the hardest hit and the best armour are told.
    const hits = Math.max(...standing.map((r) => u16(r, 6)));
    const armour = Math.max(...standing.map((r) => u16(r, 8)));
    const up = slots.filter((slot) => live(ram, slot));
    const same = foe.shares.every((s) => s === foe.shares[0]);
    const share = (s: number) => (s ? `${s / 10}/10` : "nothing");
    groups.push({
      name: foe.name,
      hp,
      full: foe.hp,
      exp: foe.exp,
      gold: foe.gold,
      states: FOE_STATES.flatMap(([at, words]) => {
        const many = standing.filter((r) => r[at]).length;
        return many ? [`${standing.length > 1 ? `${many} ` : ""}${words}`] : [];
      }),
      slips: foe.slips,
      yours: slots.map((slot) => {
        if (!live(ram, slot)) return null;
        const harm = foe.slips ? spread(260) : blowOf(attack(slot), armour);
        return { harm, fells: toFell(most, harm) };
      }),
      its: slots.map((slot) => (live(ram, slot) ? blowOf(hits, defense(slot)) : null)),
      does: doesOf(
        foe,
        up.map((slot) => sharesOf(ram, rom, slot)),
        (ram[SPIRIT]! & 1) !== 0,
      ),
      casts: slots.flatMap((slot) => bestCast(ram, rom, slot, foe, most) ?? []).sort((a, b) => a.fells[1] - b.fells[1]),
      less: foe.slips
        ? ["No spell harms it"]
        : same
          ? foe.shares[0]! < 100
            ? [`Spells do ${share(foe.shares[0]!)} of their harm to it`]
            : []
          : foe.shares.flatMap((s, i) => (s < 100 ? [`${spellName(rom, HARM_SPELLS[i]!)} ${share(s)}`] : [])),
    });
  }
  if (!groups.length) return null;
  const caught = (ram[SURPRISE]! & 2) !== 0;
  return {
    members: slots.map((slot, i) => ({
      name: nameOf(ram, slot),
      hp: live(ram, slot),
      mp: u16(ram, MP_ADDR + slot * 2),
      blows: figures[i]!.blows,
      group: wornOf(rom, bagOf(ram, slot), 0)?.group ?? false,
      states: live(ram, slot) ? MEMBER_STATES.flatMap(([at, words]) => (ram[AILS + slot * 16 + at] ? [words] : [])) : ["fallen"],
    })),
    groups,
    run: ram[NO_RUNNING] ? 0 : caught ? 100 : Math.max(0, 100 - 25 * ram[RUN]!),
    first: caught ? "you" : ram[SURPRISE]! & 1 ? "foes" : null,
  };
}

const SETS = 0x34290;
const SET_SIZE = 75;
const RATES = 0x5d44;
/** The floor as the cartridge has it, and where its fights are told. */
const PLAIN_MAP = 0x0c00;
const FLOOR_FIGHTS = 0x3a5c;

/** Which of the floor's sixteen kinds of fight comes at the party's square ($5C74): every open square counts, in runs. */
function zoneAt(ram: Uint8Array, rom: Uint8Array): number | null {
  const at = u32(ram, FLOOR_FIGHTS);
  if (at < 0x200 || at + 0x400 > rom.length) return null;
  const [x, y] = [ram[0x0010]!, ram[0x0011]!];
  const down = rom[at + 16] !== 0;
  let open = 0;
  const [px, py] = down ? [y, x] : [x, y];
  for (let row = 0; row <= py; row++)
    for (let i = 0; i < (row === py ? px : 32); i++) if (!(ram[PLAIN_MAP + (down ? i * 32 + row : row * 32 + i)]! & 0x40)) open++;
  let seen = 0;
  for (let p = at + 17; p < at + 0x400; p++) {
    if (rom[p]! & 0x80) seen += rom[p]! & 0x7f;
    else if (seen >= open) return rom[p]!;
    else seen++;
  }
  return null;
}

export interface Around {
  name: string;
  hp: number;
  /** Blows to fell one from full, for each member: at the best and at the worst. */
  fells: (Range | null)[];
  /** The most its blow takes from anyone. */
  takes: number;
  exp: number;
  gold: number;
}
export interface AroundView {
  members: string[];
  foes: Around[];
}

/** The foes that may come where the party stands; null out of the labyrinth. */
export function aroundView(ram: Uint8Array, rom: Uint8Array | null | undefined): AroundView | null {
  if (!rom || !cartridgeTables(rom) || ram.length < 0x10000 || !inDungeon(ram)) return null;
  const zone = zoneAt(ram, rom);
  const slots = party(ram);
  const view: AroundView = { members: slots.map((slot) => nameOf(ram, slot)), foes: [] };
  if (zone === null || !rom[RATES + (zone >> 4)]) return view;
  const set = SETS + rom[u32(ram, FLOOR_FIGHTS) + (zone & 15)]! * SET_SIZE;
  const ids: number[] = [];
  // Each entry stands for the rolls above the one before, up to its own.
  for (let i = 0, before = -1; i < 8 && before < 0xff; i++) {
    const upTo = rom[set + 3 + i * 9]!;
    if (upTo > before) ids.push(rom[set + 4 + i * 9]!);
    before = Math.max(before, upTo);
  }
  const mine = slots.map((slot) => ({ up: live(ram, slot) > 0, ...count(ram, rom, slot, bagOf(ram, slot)) }));
  for (const id of new Set(ids)) {
    const foe = foeOf(rom, id);
    if (!foe) continue;
    view.foes.push({
      name: foe.name,
      hp: foe.hp,
      fells: mine.map((m) => (m.up ? toFell(foe.hp, blowOf(m.attack, foe.defense)) : null)),
      takes: Math.max(0, ...mine.filter((m) => m.up).map((m) => blowOf(foe.attack, m.defense)[1])),
      exp: foe.exp,
      gold: foe.gold,
    });
  }
  return view;
}

export interface SpellRow {
  name: string;
  level: number;
  /** What it does, in figures where it has any. */
  what: string;
  harms: boolean;
  mp: number;
  learnt: boolean;
  /** Casts left of what is learnt; null before. */
  casts: number | null;
  /** When it is learnt, for one still to come: sure for level 1, about right above it. */
  when: string;
}
export interface CasterView {
  name: string;
  joined: boolean;
  level: number;
  mp: number;
  iq: number;
  spells: SpellRow[];
}

const LEARN = 0x2e04;
/** IQ gained a level, on the average, from the growth table at $2DD6: Milo's 40 and Pyra's 50, a ninth of it each time. */
const IQ_A_LEVEL = [0, 4.4, 5.5];
const TO: Record<Reach, string> = { one: "one foe", group: "a group", all: "all foes" };
/** What the spells without harm do, a line a level, from the code of each. */
const HELPS: Record<number, string[]> = {
  0x00: ["24-30 HP to one", "72-88 HP to one", "all HP of one", "all HP of all"],
  0x01: ["cures poison", "poison, stun, sleep"],
  0x03: ["defense, speed +1/2", "all: both +1/3"],
  0x05: ["no spells: a group", "no spells: all foes"],
  0x06: ["back with 1/3 HP", "back with all HP"],
  0x07: ["may fell one", "may fell a group"],
  0x08: ["maps what is near"],
  0x09: ["out to the open"],
  0x0a: ["fewer fights a while"],
  0x0b: ["defense, speed 1/2", "a group: both 2/3"],
  0x0d: ["may sleep a group", "may sleep all foes"],
  0x10: ["half its blows miss", "muddles a group"],
  0x11: ["one: attack x 2", "all: attack +1/2"],
  0x12: ["an item's figures"],
};

/** Milo's and Pyra's spells, every level of each, whether they have joined or not. */
export function spellsView(ram: Uint8Array, rom: Uint8Array | null | undefined): CasterView[] | null {
  if (!rom || !cartridgeTables(rom) || ram.length < 0x10000 || !u16(ram, HP_MAX_ADDR)) return null;
  const joined = party(ram);
  // Three lists, the hero's empty: when, which place, which level.
  const learning: { when: number; place: number; level: number }[][] = [[], [], []];
  for (let p = LEARN, who = 0; who < 3 && p < LEARN + 0x100; ) {
    const when = u16(rom, p);
    if (when === 0xffff) {
      who++;
      p += 2;
    } else {
      learning[who]!.push({ when, place: rom[p + 2]!, level: rom[p + 3]! });
      p += 4;
    }
  }
  return [1, 2].map((slot) => {
    const [from, to] = placesOf(slot);
    const mp = u16(ram, MP_ADDR + slot * 2);
    const level = u16(ram, LEVEL_ADDR + slot * 2);
    const iq = u16(ram, IQ + slot * 2);
    const spells: SpellRow[] = [];
    const places = Array.from({ length: to - from }, (_, i) => from + i);
    for (const place of places) {
      const spell = rom[SPELL_IDS + place]!;
      const element = HARM_SPELLS.indexOf(spell);
      const have = ram[SPELLS + place]!;
      for (let l = 1; l <= 4; l++) {
        const cost = costOf(rom, spell, l);
        const words = HELPS[spell]?.[l - 1];
        if (!cost || (element < 0 && !words)) break;
        const { reach, power } = powerOf(rom, spell, l);
        const at = learning[slot]!.find((e) => e.place === place && e.level === l);
        // Listed nowhere: a level no one learns.
        if (!at && l > have) break;
        const about = at ? level + Math.max(1, Math.ceil((at.when - iq) / IQ_A_LEVEL[slot]!)) : 0;
        spells.push({
          name: spellName(rom, spell),
          level: l,
          what: element >= 0 ? `${rangeText(spread(power))} ${TO[reach]}` : words!,
          harms: element >= 0,
          mp: cost,
          learnt: l <= have,
          casts: l <= have ? Math.floor(mp / cost) : null,
          when: l <= have || !at ? "" : `Level ${l === 1 ? at.when : about}`,
        });
      }
    }
    return { name: nameOf(ram, slot), joined: joined.includes(slot), level, mp, iq, spells };
  });
}
