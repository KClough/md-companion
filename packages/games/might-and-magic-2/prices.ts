// Might and Magic II: what the temples and training grounds charge, read from the game's own
// price routines before the party walks in. Pure (no Node, no browser).
//
// Found by disassembling the routines and checked by running them on the machine with set-up memory
// (the figures below are what they returned):
// - Training (ROM $18E14): the member's level plus one, times 50, times a word of the table at
//   ROM $BF7D4 for the town (area 0 to 4: 1, 5, 2, 3, 2). Free when record byte +$0E is not 0.
// - The experience a level needs ($18C20): two rows of nine longs at $BF78C for levels 2 to 10 (Paladin,
//   Archer, Sorcerer and Ninja the second), and steps in the code after that.
// - What a level gives ($1934C, $191B6): hit points by class ($BF7DE) times the town's word at $BF7D4 over the
//   one at $BF7EE, rounded up but for Cleric, Robber and Ninja, and the bonus for Endurance. A caster's spell
//   level is half the level (less 6 for Paladin and Archer), rounded up; a new one brings up to four spells
//   and sets the spell points to it times 3 and the bonus for Intellect or Personality.
// - Restore Condition (ROM $1B304): by the condition byte (+$2B): 1000 when it is $FF, 100 when
//   it is $80 or more, 10 for any other condition, and for a good member 10 only when hit points
//   are below the most (0 when well). Then times record byte +$75 when that is not 0, then times
//   the town's word of the same table.
// - Restore Alignment (ROM $1B278): 100 when the alignment bytes +$12 and +$6E differ, else 0,
//   times +$75 when not 0, times the town's word.
// - The Donation (ROM $1B3E6): a long of the table at ROM $BF6DA for the town (100, 500, 200,
//   300, 200), the same figures the town board gives.

import { bonusOf } from "./panels.ts";
import type { MemberView } from "./panels.ts";
import { casterOf } from "./spells.ts";

export const TRAIN_TABLE = 0xbf7d4;
export const DONATION_TABLE = 0xbf6da;
const NEED_TABLE = 0xbf78c;
const HITS_TABLE = 0xbf7de;
const DIVIDE_TABLE = 0xbf7ee;
const LEARN_TABLE = 0xbf74b;
const TOWNS = 5;

export interface PriceTables {
  /** The town's multiplier for training and healing (area 0 to 4). */
  scale: number[];
  /** The town's donation. */
  donation: number[];
  /** What a level's hit points are divided by in the town, and what each class has of them. */
  divide: number[];
  hits: number[];
  /** The experience for levels 2 to 10, a row for each of the two kinds of class. */
  need: number[][];
  /** The spells that come with each spell level, sorcerer's then cleric's, 0 to 47 in their list. */
  learns: number[][][];
}

const w16 = (rom: Uint8Array, at: number) => (rom[at] << 8) | rom[at + 1];
const w32 = (rom: Uint8Array, at: number) => (w16(rom, at) * 65536 + w16(rom, at + 2)) >>> 0;

/** The two five-entry tables, or null for a ROM whose entries are not the ones read (a zero multiplier). */
export function readPriceTables(rom: Uint8Array): PriceTables | null {
  if (rom.length < DONATION_TABLE + 4 * TOWNS || rom.length < TRAIN_TABLE + 2 * TOWNS) return null;
  const scale: number[] = [];
  const donation: number[] = [];
  for (let i = 0; i < TOWNS; i++) {
    scale.push(w16(rom, TRAIN_TABLE + 2 * i));
    donation.push(w32(rom, DONATION_TABLE + 4 * i));
  }
  if (scale.some((n) => n < 1 || n > 100) || donation.some((n) => n < 1 || n > 100000)) return null;
  const words = (at: number, n: number) => Array.from({ length: n }, (_, i) => w16(rom, at + 2 * i));
  const need = [0, 1].map((row) => Array.from({ length: 9 }, (_, i) => w32(rom, NEED_TABLE + 36 * row + 4 * i)));
  const learns = [0, 1].map((list) =>
    Array.from({ length: 9 }, (_, l) =>
      Array.from(rom.subarray(LEARN_TABLE + 32 * list + 4 * l, LEARN_TABLE + 32 * list + 4 * l + 4))
        .filter((b) => b < 0x80)
        .map((b) => b % 48),
    ),
  );
  return { scale, donation, divide: words(DIVIDE_TABLE, TOWNS), hits: words(HITS_TABLE, 8), need, learns };
}

type Payer = Pick<MemberView, "level" | "hp" | "hpMax" | "conditionByte" | "alignment" | "alignmentBorn" | "noFee" | "priceFactor">;

/** What the training ground charges for the member's next level in town `area`. */
export function trainingPrice(t: PriceTables, area: number, m: Payer): number {
  if (m.noFee) return 0;
  return t.scale[area] * (Math.min(m.level, 254) + 1) * 50;
}

/** The experience in all that a level needs. */
export function experienceFor(t: PriceTables, job: number, level: number): number {
  const row = t.need[[1, 2, 4, 6].includes(job) ? 1 : 0]!;
  let n = row[Math.min(level, 10) - 2] ?? 0;
  const past = (from: number, most: number, step: number) => {
    n += step * Math.max(0, Math.min(most, level - from + 1));
  };
  past(11, 3, 192000);
  past(14, 2, 384000);
  past(16, 5, 768000);
  past(21, 10, 1536000);
  past(31, 20, 3072000);
  past(51, 25, 1638400);
  past(76, 255, 6144000);
  return n;
}

export interface LevelGain {
  /** The experience still missing (0: ready to train). */
  short: number;
  hp: number;
  /** The spell level and the spell points after it (as they are when it brings no new spell level). */
  spellLevel: number;
  spMax: number;
  /** The spells it teaches that the member lacks, 0 to 47 in the member's list. */
  learns: number[];
}

/** What the next level needs and gives in a town. */
export function levelGain(t: PriceTables, area: number, m: MemberView): LevelGain {
  const next = Math.min(m.level + 1, 255);
  const all = t.scale[area]! * (t.hits[m.jobNumber] ?? 0);
  const part = all / t.divide[area]!;
  const hp = ([3, 5, 6].includes(m.jobNumber) ? Math.floor(part) : Math.ceil(part)) + Math.max(0, bonusOf(m.endurance));
  const out: LevelGain = {
    short: Math.max(0, experienceFor(t, m.jobNumber, next) - m.experience),
    hp,
    spellLevel: m.spellLevel,
    spMax: m.spMax,
    learns: [],
  };
  const list = casterOf(m.jobNumber)?.list;
  if (!list) return out;
  const late = m.jobNumber === 1 || m.jobNumber === 2;
  const reached = Math.floor((next - (late ? 6 : 0) + 1) / 2);
  if (reached < 1 || reached > 9 || reached <= m.spellLevel) return out;
  const spellLevel = late ? Math.min(7, reached) : reached;
  const learns = (t.learns[list === "cleric" ? 1 : 0]![spellLevel - 1] ?? []).filter((i) => !m.spells.includes(i));
  return { ...out, spellLevel, spMax: (Math.max(0, bonusOf(list === "cleric" ? m.personality : m.intellect)) + 3) * spellLevel, learns };
}

/** What the temple charges to restore the member's condition (0 when nothing needs it). */
export function healingPrice(t: PriceTables, area: number, m: Payer): number {
  let base: number;
  if (m.conditionByte === 0xff) base = 1000;
  else if (m.conditionByte >= 0x80) base = 100;
  else if (m.conditionByte === 0) base = m.hp === m.hpMax ? 0 : 10;
  else base = 10;
  return base ? base * (m.priceFactor || 1) * t.scale[area] : 0;
}

/** What the temple charges to restore the member's alignment (0 when it is as it should be). */
export function alignmentPrice(t: PriceTables, area: number, m: Payer): number {
  return m.alignment === m.alignmentBorn ? 0 : 100 * (m.priceFactor || 1) * t.scale[area];
}

export interface PriceLine {
  name: string;
  /** The words for each charge, "" for none. */
  training: string;
  healing: string;
  alignment: string;
}

export interface PriceView {
  /** The temple's donation in this town. */
  donation: number;
  lines: PriceLine[];
  /** Said once under the lines. */
  note: string;
}

const gold = (n: number) => `${n} gold`;

/** The prices for each member in a town; null when the area is not one of the five towns. */
export function priceView(t: PriceTables, area: number, party: MemberView[]): PriceView | null {
  if (area < 0 || area >= TOWNS) return null;
  return {
    donation: t.donation[area],
    lines: party.map((m) => {
      const heal = healingPrice(t, area, m);
      const align = alignmentPrice(t, area, m);
      return {
        name: m.name,
        training: m.noFee ? "free" : gold(trainingPrice(t, area, m)),
        healing: heal ? gold(heal) : "none needed",
        alignment: align ? gold(align) : "none needed",
      };
    }),
    note: "Training is the fee once a member has the experience for a level. The game's own price routines, read from this ROM.",
  };
}
