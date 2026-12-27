// Might and Magic II: the before-and-after table that comes up by itself wherever something is chosen
// that changes the party: gear in the blacksmith's lists, at Equip, Remove, Discard, Use and Trade;
// spells at a guild or temple; a level at the training ground; a cure at the temple. Pure (no Node, no
// browser); it reads work RAM and the player's own ROM and never writes.
//
// Read in the game's own code (US/Europe revision 01), and the arithmetic run on the machine:
// - Equip (ROM $D7B2, $D296, $D4E0): six worn places. The class bit, the alignment (two bits of the item's
//   flags, by the table at $BFBFA, against record +$6E) and the "never worn" mark $F0 are asked first.
//   One weapon, none with two hands beside a shield, one missile weapon, one shield, armour and helm.
//   A weapon sets +$51 (damage) and +$52 (its bonus), a missile weapon +$53 and +$54; shield, armour and
//   helm add power and bonus to +$24; what else an item raises goes to the statistic at +$15 and to its
//   base at +$6F for the first six. A cursed thing (flags $FF) is not put on: trying sets the member's cursed bit.
// - The armour class shown (+$29) is +$24 and the bonus for Speed (+$18), a negative one left out ($CF60).
//   The party a new game starts with shows one more until the first thing is worn or taken off.
// - A statistic's bonus ($DECE): -3 and one for each entry of the table at $BF82A under it.
// - Prices ($17ED8): the table's; with a bonus twice that and 1000 for each point over the first; half for a
//   buyer with the Merchant skill. The smith pays half, or a quarter without a Merchant.
// - Which menu is open is not kept in a variable: the game's menus wait inside each other, so the return
//   addresses on the 68000's stack in work RAM say which one waits, and the word it points to is the row.

import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import { u16, u32 } from "../shared/bytes.ts";
import type { Foe, Item, Odds, Tables } from "./foes.ts";
import { PARTY, RECORD_BYTES, bonusOf, skillsIn } from "./panels.ts";
import type { MemberView } from "./panels.ts";
import { healingPrice, alignmentPrice, levelGain, trainingPrice } from "./prices.ts";
import type { PriceTables } from "./prices.ts";
import { casterOf, learnable, spellAt, spellTag } from "./spells.ts";

const RESISTED = ["Magic", "Fire", "Electricity", "Cold", "Energy", "Sleep", "Poison", "Acid"].map((s) => `${s} resistance`);
export const STAT_NAMES = ["Might", "Intellect", "Personality", "Speed", "Accuracy", "Luck", ...RESISTED, "Thievery"];
const JOBS = ["Knight", "Paladin", "Archer", "Cleric", "Sorcerer", "Robber", "Ninja", "Barbarian"];
const ALIGNMENTS = ["Good", "Neutral", "Evil"];
/** Item flags' top two bits to an alignment (ROM $BFBFA). */
const ALIGN_TABLE = 0xbfbfa;
const CURSED = 0xff;
const MERCHANT = 10;
const TOWNS = 5;

/** A member as the equip code sees one. */
export interface Wearer {
  name: string;
  job: number;
  alignment: number;
  worn: { id: number; flags: number }[];
  pack: { id: number; flags: number }[];
  die: number;
  plus: number;
  shotDie: number;
  shotPlus: number;
  /** Armour class from what is worn, and the one the game shows. */
  gear: number;
  shown: number;
  /** The 15 statistics now and the first six at their base. */
  stats: number[];
  base: number[];
  gold: number;
  merchant: boolean;
  level: number;
  cursed: boolean;
}

export function wearers(ram: Uint8Array, party: MemberView[]): Wearer[] {
  return party.map((m, i) => {
    const r = PARTY + i * RECORD_BYTES;
    const six = (ids: number, flags: number) => Array.from({ length: 6 }, (_, k) => ({ id: ram[r + ids + k], flags: ram[r + flags + k] }));
    return {
      name: m.name,
      job: ram[r + 0x14],
      alignment: ram[r + 0x6e],
      worn: six(0x2d, 0x39),
      pack: six(0x3f, 0x4b),
      die: ram[r + 0x51],
      plus: ram[r + 0x52],
      shotDie: ram[r + 0x53],
      shotPlus: ram[r + 0x54],
      gear: ram[r + 0x24],
      shown: ram[r + 0x29],
      stats: Array.from(ram.subarray(r + 0x15, r + 0x24)),
      base: Array.from(ram.subarray(r + 0x6f, r + 0x75)),
      gold: m.gold,
      merchant: skillsIn(ram[r + 0x55]).includes(MERCHANT),
      level: ram[r + 0x75],
      cursed: (ram[r + 0x2b] & 0x81) === 1,
    };
  });
}

const clamp = (n: number) => Math.max(0, Math.min(255, n));
const plusOf = (flags: number) => (flags === CURSED ? 0 : flags & 63);
const CURSE = "Cursed: it cannot be worn, and whoever tries is cursed and misses most blows.";

type Place = "hand" | "missile" | "shield" | "armour" | "helm" | "";
const placeOf = (item: Item): Place => {
  if (item.kind === "weapon" || item.kind === "two-handed weapon") return "hand";
  if (item.kind === "missile weapon") return "missile";
  return item.kind === "other" ? "" : item.kind;
};

/** The member after putting an item on (`way` 1) or taking it off (-1). */
function change(w: Wearer, item: Item, flags: number, way: 1 | -1): Wearer {
  const plus = plusOf(flags);
  const out: Wearer = { ...w, stats: w.stats.slice(), base: w.base.slice(), worn: w.worn.slice() };
  const place = placeOf(item);
  if (place === "hand") [out.die, out.plus] = way > 0 ? [item.power, plus] : [0, 0];
  else if (place === "missile") [out.shotDie, out.shotPlus] = way > 0 ? [item.power, plus] : [0, 0];
  else if (place) out.gear = clamp(out.gear + way * (item.power + plus));
  if (item.amount) {
    const by = way * (item.amount + plus);
    if (item.stat === 15) out.gear = clamp(out.gear + by);
    else out.stats[item.stat] = clamp(out.stats[item.stat] + by);
    if (item.stat < 6) out.base[item.stat] = clamp(out.base[item.stat] + by);
  }
  const at = out.worn.findIndex((x) => (way > 0 ? x.id === 0 : x.id === item.index));
  if (at >= 0) out.worn[at] = way > 0 ? { id: item.index, flags } : { id: 0, flags: 0 };
  return out;
}

export interface Fit {
  /** Why not, or "" when the member can wear it. */
  no: string;
  /** What has to come off first. */
  off: string[];
  after: Wearer;
}

/** The article a name takes. */
const a = (word: string) => (/^[AEIOU]/.test(word) ? `an ${word}` : `a ${word}`);

/** What wearing an item does to a member: what bars it, what must come off, and the member after. */
export function fit(tables: Tables, alignments: number[], w: Wearer, index: number, flags: number): Fit {
  const item = tables.items[index];
  const no = (why: string): Fit => ({ no: why, off: [], after: w });
  if (!item || !index) return no("nothing");
  if (item.barred & (0x80 >> w.job)) return no(`not for ${a(JOBS[w.job] ?? "this class")}`);
  if (!item.wearable) return no("not worn, only carried");
  if (flags === CURSED) return no("cursed");
  const side = flags >> 6;
  if (side && alignments[side] !== w.alignment) return no(`only for ${ALIGNMENTS[alignments[side]!] ?? "another alignment"}`);
  const place = placeOf(item);
  const clash = w.worn.filter(({ id }) => {
    const other = tables.items[id];
    if (!id || !other) return false;
    const there = placeOf(other);
    if (place && there === place) return true;
    return (item.kind === "two-handed weapon" && there === "shield") || (place === "shield" && other.kind === "two-handed weapon");
  });
  let after = w;
  for (const x of clash) after = change(after, tables.items[x.id]!, x.flags, -1);
  if (!after.worn.some((x) => x.id === 0)) return no("wears six things already");
  return { no: "", off: clash.map((x) => tables.items[x.id]!.name), after: change(after, item, flags, 1) };
}

/** Class by class (ROM $BFC0A, $BFC02): the levels for one blow more, and for one point more of skill. */
const BLOWS = [4, 4, 5, 7, 10, 5, 5, 4];
const SKILL = [1, 1, 1, 3, 4, 2, 2, 1];
const ARCHER = 2;
export const blowsOf = (w: Wearer): number => Math.floor(w.level / BLOWS[w.job]!) + 1;

/**
 * What one blow or shot does, least to most ($1E934): the weapon's die, its bonus and the one for Might.
 * An Archer's shot is not the bow's die but the hand weapon's, and 1 to the Archer's level.
 */
export function blow(w: Wearer, shot = false): [number, number] {
  const archer = shot && w.job === ARCHER;
  const die = shot && !archer ? w.shotDie : w.die;
  const add = (shot ? w.shotPlus : w.plus) + bonusOf(w.base[0]!);
  const extra = archer ? Math.min(100, w.level) : 0;
  let least = 255;
  let most = 0;
  for (let n = (die ? 1 : 0) + (extra ? 1 : 0); n <= die + extra; n++) {
    // The game keeps the sum in a byte and takes a sum under nothing for 1.
    const sum = n + add < 0 ? 1 : n + add;
    least = Math.min(least, sum);
    most = Math.max(most, sum);
  }
  return [least, most];
}

/** How often in a hundred one blow hits an armour class. `bless`: what the spell adds in this fight. */
export function chance(w: Wearer, armour: number, shot = false, bless = 0): number {
  const roll = w.cursed ? 3 : Math.min(250, Math.floor(w.level / SKILL[w.job]!) + 25);
  // A byte in the game: a sum under nothing comes out near 255 and hits, as it does there.
  const add = ((shot ? w.shotPlus : w.plus) + bonusOf(w.base[4]!) + bless) & 255;
  let hits = 0;
  for (let n = 1; n <= roll; n++) {
    const sum = add + n;
    if (sum > 255 || (sum > 10 && sum < 128 && sum >= armour)) hits++;
  }
  // 5 rolls in a hundred always hit and 3 always miss.
  return Math.round(5 + (92 * hits) / roll);
}
/** The armour class the shop's odds are worked out against. */
const PLAIN_ARMOUR = 10;
export const armourOf = (w: Wearer): number => clamp(w.gear + Math.max(0, bonusOf(w.stats[3]!)));

const range = ([lo, hi]: [number, number]) => (lo === hi ? String(lo) : `${lo}-${hi}`);

interface Figure {
  head: string;
  text(w: Wearer): string;
  worth(w: Wearer): number;
}
const DAMAGE: Figure = { head: "Damage", text: (w) => range(blow(w)), worth: (w) => blow(w)[0] + blow(w)[1] };
const SHOT: Figure = {
  head: "Shooting",
  text: (w) => (w.shotDie ? range(blow(w, true)) : "none"),
  worth: (w) => (w.shotDie ? blow(w, true)[0] + blow(w, true)[1] : -1),
};
const ARMOUR: Figure = { head: "Armour class", text: (w) => String(armourOf(w)), worth: armourOf };
const aimFigure = (shot: boolean): Figure => {
  const worth = (w: Wearer) => chance(w, PLAIN_ARMOUR, shot);
  return { head: `Hits AC ${PLAIN_ARMOUR}`, text: (w) => `${worth(w)}%`, worth };
};
const AIM = aimFigure(false);
const AIM_SHOT = aimFigure(true);
const STAT_FIGURES: Figure[] = STAT_NAMES.map((head, i) => ({
  head,
  text: (w) => String(w.stats[i]),
  worth: (w) => w.stats[i]!,
}));

/** What an item is, in a few words: "One hand, damage 1-8, Luck +15". */
export function itemWords(item: Item, plus: number): string {
  const what: Record<Item["kind"], string> = {
    weapon: "One hand",
    "two-handed weapon": "Two hands",
    "missile weapon": "Shoots",
    shield: "Shield",
    armour: "Body",
    helm: "Helm",
    other: item.wearable ? "Worn" : "Carried",
  };
  const parts = [what[item.kind]];
  if (item.kind.endsWith("weapon")) parts.push(`damage ${1 + plus}-${item.power + plus}`);
  else if (item.kind !== "other") parts.push(`armour class ${item.power + plus}`);
  if (item.amount) parts.push(`${item.stat === 15 ? "Armour class" : STAT_NAMES[item.stat]} +${item.amount + plus}`);
  return parts.join(", ");
}

/** What using an item does, or "". */
export function useWords(item: Item, names: string[] | null): string {
  if (!item.use) return "";
  if (item.use & 0x80) return `Use it: casts ${names?.[(item.use & 0x7f) - 1] ?? "a spell"}.`;
  const what = ["hit points", "Might", "Speed", "Accuracy", "alignment", "level", "spell level", "spell points"][(item.use >> 4) & 7]!;
  return `Use it: changes ${what} by ${item.use & 15}.`;
}

// ---- the counters, read from the ROM ----

const SHOP = 0xbf9a6;
const SPECIALS_PLUS = 0xd2;
const SPECIALS_DAY30 = 0x12c;
const GUILD = [0xbf723, 0xbf737] as const;
const TEMPLE = [0xbf6ee, 0xbf702] as const;

export interface Counters {
  alignments: number[];
  /** What the blacksmith of a town sells in a list (1 weapons, 2 specials, 3 armour, 4 other things) on a day. */
  stock(town: number, list: number, day: number): { id: number; plus: number }[];
  /** The spells for sale in a town, by their number in the ROM's list of 96, with their prices. */
  spells(town: number, temple: boolean): { id: number; price: number }[];
}

export function readCounters(rom: Uint8Array): Counters {
  // A price byte: five bits, and three that each make it larger.
  const gold = (b: number) => (b & 31) * (b & 32 ? 10 : 1) * (b & 64 ? 100 : 1) * (b & 128 ? 1000 : 1);
  return {
    alignments: Array.from(rom.subarray(ALIGN_TABLE, ALIGN_TABLE + 4)),
    stock(town, list, day) {
      const at = town * 6;
      const from = { 1: 0, 2: 0x5a, 3: 0x1e, 4: 0x3c }[list];
      if (from === undefined || town < 0 || town >= TOWNS) return [];
      const rem = day % 30;
      const special = rem === 29 ? rom[SHOP + SPECIALS_DAY30 + Math.floor(day / 30)]! : rom[SHOP + SPECIALS_PLUS + rem]!;
      return Array.from({ length: 6 }, (_, i) => {
        const plus =
          list === 1
            ? rom[SHOP + 0xf0 + at + i]!
            : list === 3
              ? rom[SHOP + 0x10e + at + i]!
              : list === 2
                ? special
                : town === 1
                  ? (({ 2: 5, 4: 2 } as Record<number, number>)[i] ?? 0)
                  : 0;
        return { id: rom[SHOP + from + at + i]!, plus };
      });
    },
    spells(town, temple) {
      const [ids, prices] = temple ? TEMPLE : GUILD;
      if (town < 0 || town >= TOWNS) return [];
      return Array.from({ length: temple ? 3 : 4 }, (_, i) => ({ id: rom[ids + town * 4 + i]!, price: gold(rom[prices + town * 4 + i]!) }))
        .filter((s) => s.id < 0x80)
        .map((s) => ({ ...s, id: temple ? s.id - 0x30 + 48 : s.id }));
    },
  };
}

/** What the smith asks for an item, or pays for it (`sell`). */
export function smithPrice(value: number, plus: number, merchant: boolean, sell = false): number {
  let price = plus ? value * 2 + 1000 * (plus - 1) : value;
  if (sell) return Math.floor(price / (merchant ? 2 : 4));
  if (merchant) price = Math.floor(price / 2);
  return price;
}

// ---- which menu waits ----

export type Focus =
  | { at: "smith"; member: number; mode: number; row: number }
  | { at: "training"; member: number; row: number }
  | { at: "temple"; member: number; row: number }
  | { at: "guild"; member: number; row: number }
  | { at: "sheet"; member: number; slot: number; from: "pack" | "worn"; to: number; doing: string };

const long = (ram: Uint8Array, at: number) => u32(ram, at);
/** The row a waiting menu's cursor is on, and its column, from the return address of its call at `x`. */
const cursor = (ram: Uint8Array, x: number) => ({ row: u16(ram, long(ram, x + 4) & 0xfffe), column: long(ram, x + 8) });

/** What the game waits for the player to choose, or null. `known` is what it was before, for the messages in between. */
export function focusOf(ram: Uint8Array, members: number, known: Focus | null): Focus | null {
  const inPlace = long(ram, 0xcb0e) === 0x71ae && long(ram, 0xcaca) === 0x23d54;
  if (inPlace) {
    const member = Math.min(ram[0xcd38]!, members - 1);
    const place = long(ram, 0xcac2);
    if (place === 0x17460) {
      const mode = u16(ram, 0xcd2a);
      // On the smith's own menu the thing looked at last stays up.
      if (mode < 1 || mode > 6) return known?.at === "smith" ? { ...known, member } : null;
      const same = known?.at === "smith" && known.mode === mode ? known : null;
      const c = long(ram, 0xca86) === 0x18a50 ? cursor(ram, 0xca86) : null;
      // On the menu beside the list (the next buyer, gather gold) the item stays the one looked at last.
      const row = c && c.column === 15 && c.row >= 20 && c.row <= 25 ? c.row - 20 : (same?.row ?? 0);
      return { at: "smith", member, mode, row };
    }
    const [at, x, wait] =
      place === 0x17448
        ? (["training", 0xca86, 0x1978e] as const)
        : place === 0x17454
          ? (["temple", 0xca82, 0x1bab2] as const)
          : place === 0x1745a
            ? (["guild", 0xca7a, 0x19f12] as const)
            : ([null, 0, 0] as const);
    if (!at) return null;
    const c = long(ram, x) === wait ? cursor(ram, x) : null;
    const same = known?.at === at ? known : null;
    return { at, member, row: c ? (c.column === 15 ? c.row - 20 : -1) : (same?.row ?? -1) };
  }
  if (long(ram, 0xcb0e) !== 0x721e || long(ram, 0xc8a2) !== 0x6616) return null;
  const slotAt = (x: number) => cursor(ram, x).row - 17;
  const sheet = (member: number, slot: number, from: "pack" | "worn", doing: string, to = -1): Focus | null =>
    member < members && slot >= 0 && slot < 6 ? { at: "sheet", member, slot, from, doing, to } : null;
  if (long(ram, 0xc040) === 0x623e) {
    // Trade: which item, then to whom.
    if (long(ram, 0xbe4e) === 0xbdd2) return sheet(long(ram, 0xbe28), slotAt(0xbe4e), "pack", "Trade");
    if (long(ram, 0xbe5e) === 0xbe12 && long(ram, 0xbe18) === 0xc64e && known?.at === "sheet") {
      const to = cursor(ram, 0xbe18).row - (15 - Math.floor((members + 1) / 2));
      return { ...known, to: to >= 0 && to < members ? to : -1 };
    }
    return null;
  }
  const waits = long(ram, 0xc028);
  const doing = { 0x5fe2: "Discard", 0x60cc: "Equip", 0x61b6: "Remove" }[waits];
  if (!doing) return null;
  return sheet(long(ram, 0xc006), slotAt(0xc028), doing === "Remove" ? "worn" : "pack", doing);
}

// ---- the tables ----

/** What the table can ask of the player's ROM and party. */
export interface GearSource {
  tables: Tables;
  counters: Counters;
  prices: PriceTables | null;
  spellNames: string[] | null;
  party: MemberView[];
  ram: Uint8Array;
  town: number;
  day: number;
  /** Bonuses and curses the game keeps to itself are told (a choice made with a tap on the table). */
  told: boolean;
}

export interface MmCompare extends CompareTable {
  /** The tab's name while the table is up. */
  tab: string;
  /** True when a tap would tell, or hide, what the game keeps to itself about the item. */
  secret: boolean;
}

const gold = (n: number) => `${n} gold`;
const blank = (tab: string, title: string, rest: Partial<MmCompare>): MmCompare => ({
  tab,
  title,
  sub: "",
  price: "",
  purse: "",
  short: false,
  layout: "many",
  heads: [],
  rows: [],
  verdict: "",
  tone: 0,
  notes: [],
  secret: false,
  ...rest,
});

/** The rows for an item: each member's figures now and with it. `marked`: the member who would wear it. */
export function itemRows(
  tables: Tables,
  alignments: number[],
  who: Wearer[],
  index: number,
  flags: number,
  marked: number,
  removing = false,
): { heads: string[]; rows: CompareRow[]; fits: Fit[]; notes: string[] } {
  const item = tables.items[index]!;
  const fits = who.map((w, i) =>
    removing && i === marked ? { no: "", off: [], after: change(w, item, flags, -1) } : fit(tables, alignments, w, index, flags),
  );
  const place = placeOf(item);
  const first = place === "hand" ? [DAMAGE] : place === "missile" ? [SHOT] : place ? [ARMOUR] : [];
  const others = [DAMAGE, place === "missile" ? AIM_SHOT : AIM, ARMOUR, ...STAT_FIGURES, SHOT].filter((f) => !first.includes(f));
  const moves = (f: Figure) => fits.some((x, i) => !x.no && f.text(who[i]!) !== f.text(x.after));
  const changing = others.filter(moves);
  // Two columns of figures fit beside the names in large letters; the rest is said under the table.
  const shown = [...first, ...changing].slice(0, 2);
  const rows = who.map((w, i): CompareRow => {
    const { no, after } = fits[i]!;
    const cells = shown.map((f): CompareCell => {
      // The game's own number stands on the left; at the start of a game it is one more than its rule gives.
      const now = f === ARMOUR ? String(w.shown) : f.text(w);
      if (no) return { now: "", after: "no", dir: 0 };
      return { now, after: f.text(after), dir: Math.sign(f.worth(after) - f.worth(w)) };
    });
    return { label: w.name, cells, on: i === marked };
  });
  // Members with the same thing to say share a line.
  const said = new Map<string, string[]>();
  const say = (words: string, name: string) => said.set(words, [...(said.get(words) ?? []), name]);
  who.forEach((w, i) => {
    const { no, off, after } = fits[i]!;
    if (no && item.wearable) say(no.startsWith("not for") ? "cannot use it" : no, w.name);
    if (!no && off.length) say(`takes off ${off.join(", ")}`, w.name);
    if (!no)
      for (const f of changing.filter((f) => !shown.includes(f) && !STAT_FIGURES.includes(f)))
        say(`${f.head.toLowerCase()} ${f.text(w)} to ${f.text(after)}`, w.name);
  });
  const notes = [...said].map(([words, names]) => `${names.join(", ")}: ${words}.`);
  return { heads: shown.map((f) => f.head), rows, fits, notes };
}

/** Who gains most by the item, in one line. */
function bestLine(who: Wearer[], fits: Fit[], item: Item): { verdict: string; tone: number } {
  const place = placeOf(item);
  const figure = place === "hand" ? DAMAGE : place === "missile" ? SHOT : ARMOUR;
  const can = fits.flatMap((f, i) => (f.no ? [] : [{ i, by: figure.worth(f.after) - figure.worth(who[i]!) }]));
  if (!can.length)
    return { verdict: item.wearable ? "Nobody in the party can wear it." : "Not worn: it works from the backpack.", tone: 0 };
  if (!place) return { verdict: `Can wear it: ${can.map((c) => who[c.i]!.name).join(", ")}.`, tone: 0 };
  const best = Math.max(...can.map((c) => c.by));
  if (can.length > 1 && best > 0 && can.every((c) => c.by === best)) return { verdict: "Everybody who can use it gains.", tone: 1 };
  if (best <= 0) return { verdict: "Nobody gains by it.", tone: -1 };
  return {
    verdict: `Gains most: ${can
      .filter((c) => c.by === best)
      .map((c) => who[c.i]!.name)
      .join(", ")}.`,
    tone: 1,
  };
}

function smithTable(s: GearSource, f: Extract<Focus, { at: "smith" }>, who: Wearer[]): MmCompare | null {
  const buyer = who[f.member]!;
  const selling = f.mode >= 5;
  const own = buyer.pack[f.row];
  const sold = selling ? null : s.counters.stock(s.town, f.mode, s.day)[f.row];
  const index = selling ? (own?.id ?? 0) : (sold?.id ?? 0);
  const item = s.tables.items[index];
  if (!item || !index) return null;
  const flags = selling ? (s.told ? own!.flags : 0) : sold!.plus;
  const plus = plusOf(flags);
  const { heads, rows, fits, notes: said } = itemRows(s.tables, s.counters.alignments, who, index, flags, f.member);
  const archer = item.kind === "missile weapon" && who.some((w) => w.job === ARCHER);
  const notes = [
    ...said,
    useWords(item, s.spellNames),
    archer ? "An Archer's shot takes its damage from the weapon in hand and the level, not from the bow." : "",
  ];
  const base = {
    title: item.name + (plus ? ` +${plus}` : ""),
    sub: itemWords(item, plus),
    heads,
    rows,
  };
  if (selling) {
    // The price the game shows holds the bonus already, so nothing is given away here.
    const real = plusOf(own!.flags);
    const price = f.mode === 5 ? smithPrice(item.value, real, buyer.merchant, true) : real ? 100 * real : 10;
    return blank("Shop", item.name, {
      ...base,
      price: f.mode === 5 ? `sells for ${gold(price)}` : `costs ${gold(price)}`,
      purse: `${buyer.name}: ${buyer.gold} to ${f.mode === 5 ? buyer.gold + price : buyer.gold - price}`,
      short: f.mode === 6 && price > buyer.gold,
      ...bestLine(who, fits, item),
      notes: [...notes, secretLine(s, own!.flags)].filter(Boolean),
      secret: true,
    });
  }
  const price = smithPrice(item.value, plus, buyer.merchant);
  const left = buyer.gold - price;
  const all = who.reduce((n, w) => n + w.gold, 0);
  const merchant = who.find((w) => w.merchant);
  const full = buyer.pack.every((p) => p.id !== 0);
  const { verdict, tone } = bestLine(who, fits, item);
  return blank("Shop", item.name, {
    ...base,
    price: gold(price),
    purse: left >= 0 ? `${buyer.name}: ${buyer.gold}, then ${left}` : `${buyer.name} has ${buyer.gold}`,
    short: left < 0,
    verdict: full ? `${buyer.name}'s backpack is full.` : verdict,
    tone: full ? -1 : tone,
    notes: [
      left < 0
        ? all >= price
          ? `${gold(-left)} short. The party has ${all} together: Gather Gold.`
          : `${gold(-left)} short, and the whole party has only ${all}.`
        : "",
      merchant && !buyer.merchant ? `${merchant.name} is a Merchant and pays half.` : "",
      ...notes,
    ].filter(Boolean),
  });
}

/** What the game keeps to itself about a thing carried, or how to have it told. */
function secretLine(s: GearSource, flags: number): string {
  if (!s.told) return "A bonus or a curse is not counted: the game keeps them secret. Tap here to have them told.";
  const side = flags === CURSED ? 0 : flags >> 6;
  return (
    (flags === CURSED ? CURSE : plusOf(flags) ? `Its bonus is +${plusOf(flags)}.` : "No bonus, no curse.") +
    (side ? ` Only for ${ALIGNMENTS[s.counters.alignments[side]!]}.` : "") +
    " Tap here to keep it secret."
  );
}

function sheetTable(s: GearSource, f: Extract<Focus, { at: "sheet" }>, who: Wearer[]): MmCompare | null {
  const owner = who[f.member]!;
  const thing = owner[f.from][f.slot];
  const item = thing ? s.tables.items[thing.id] : undefined;
  if (!thing || !thing.id || !item) return null;
  const worn = f.from === "worn";
  // What is worn has shown its bonus in the figures already.
  const flags = worn || s.told ? thing.flags : 0;
  const marked = f.to >= 0 ? f.to : f.member;
  const { heads, rows, fits, notes: said } = itemRows(s.tables, s.counters.alignments, who, thing.id, flags, marked, worn);
  const plus = plusOf(flags);
  const its = fits[marked]!;
  const whose = who[marked]!;
  const line = worn
    ? { verdict: `${owner.name} takes it off.`, tone: 0 }
    : its.no
      ? { verdict: item.wearable ? `${whose.name}: ${its.no}.` : "Not worn: it works from the backpack.", tone: item.wearable ? -1 : 0 }
      : bestLine(who, fits, item);
  return blank("Gear", "", {
    title: item.name + (plus ? ` +${plus}` : ""),
    sub: itemWords(item, plus),
    price: f.to >= 0 ? `to ${whose.name}` : f.doing,
    purse: `${owner.name} ${worn ? "wears" : "carries"} it`,
    heads,
    rows,
    ...line,
    notes: [...said, useWords(item, s.spellNames), worn ? "" : secretLine(s, thing.flags)].filter(Boolean),
    secret: !worn,
  });
}

/** Spells for sale: the game names them only by numbers, so the name, the price, who can learn each, and what each does. */
function spellTable(s: GearSource, f: Extract<Focus, { at: "temple" } | { at: "guild" }>, row: number): MmCompare {
  const temple = f.at === "temple";
  const buyer = s.party[f.member]!;
  const spells = s.counters.spells(s.town, temple);
  const rows = spells.map(({ id, price }, i): CompareRow => {
    const can = s.party.filter((m) => learnable(m, id) === "").map((m) => m.name);
    return {
      label: `${spellTag(id)} ${s.spellNames?.[id] ?? ""}`.trim(),
      cells: [
        { now: "", after: String(price), dir: price > buyer.gold ? -1 : 0, plain: true },
        { now: "", after: can.length > 1 ? `${can.length} members` : (can[0] ?? "nobody"), dir: 0 },
      ],
      on: i === row,
    };
  });
  const picked = spells[row];
  const words = (id: number) => `${s.spellNames?.[id] ?? spellTag(id)}: ${spellAt(id).does}`;
  return blank(temple ? "Temple" : "Guild", temple ? "Spells at the temple" : "Spells at the guild", {
    sub: temple ? "For clerics and paladins" : "For sorcerers and archers",
    purse: `${buyer.name} has ${buyer.gold}`,
    heads: ["Gold", "Can learn it"],
    rows,
    verdict: picked ? `${words(picked.id)}.` : "What they do:",
    notes: picked
      ? [
          learnable(buyer, picked.id) ||
            (picked.price > buyer.gold ? `${gold(picked.price - buyer.gold)} short` : `${buyer.name} can learn it`),
        ].map((x) => `${x}.`)
      : spells.map((x) => `${words(x.id)}.`),
  });
}

function templeTable(s: GearSource, f: Extract<Focus, { at: "temple" }>): MmCompare {
  if (f.row >= 3) return spellTable(s, f, f.row - 3);
  const t = s.prices!;
  const buyer = s.party[f.member]!;
  const given = Array.from({ length: TOWNS }, (_, i) => (s.ram[0xfe34]! >> i) & 1).reduce((n, b) => n + b, 0);
  const here = (s.ram[0xfe34]! >> s.town) & 1;
  const rows = s.party.map((m, i): CompareRow => {
    const cure = healingPrice(t, s.town, m);
    const align = alignmentPrice(t, s.town, m);
    return {
      label: m.name,
      ...(cure ? { what: `${m.condition === "Good" ? "" : `${m.condition}, `}${m.hp} of ${m.hpMax} hit points` } : {}),
      cells: [
        { now: "", after: cure ? String(cure) : "well", dir: cure > buyer.gold ? -1 : 0, plain: true },
        { now: "", after: align ? String(align) : "as born", dir: align > buyer.gold ? -1 : 0, plain: true },
      ],
      on: i === f.member,
    };
  });
  const gift = t.donation[s.town]!;
  return blank("Temple", "Temple", {
    sub: "What it costs in gold",
    price: "",
    purse: `${buyer.name} has ${buyer.gold}`,
    heads: ["Healing", "Realignment"],
    rows,
    verdict: `Donation: ${gold(gift)}. ${given} of 5 towns have had one${here ? ", this one too" : ""}.`,
    notes: [
      "One in ten brings a blessing; one in all five towns, a reward.",
      `Spells here: ${s.counters
        .spells(s.town, true)
        .map((x) => `${spellTag(x.id)} ${s.spellNames?.[x.id] ?? ""}, ${x.price}`)
        .join("; ")}.`,
    ],
  });
}

const TOWN_NAMES = ["Middlegate", "Atlantium", "Tundara", "Vulcania", "Sandsobar"];

function trainingTable(s: GearSource, f: Extract<Focus, { at: "training" }>): MmCompare {
  const t = s.prices!;
  const spells: string[] = [];
  const rows = s.party.map((m, i): CompareRow => {
    const g = levelGain(t, s.town, m);
    const cost = trainingPrice(t, s.town, m);
    if (g.spellLevel > m.spellLevel) {
      const offset = casterOf(m.jobNumber)?.list === "cleric" ? 48 : 0;
      const learns = g.learns.map((id) => s.spellNames?.[id + offset] ?? spellTag(id + offset));
      spells.push(
        `${m.name} comes to spell level ${g.spellLevel}, SP ${m.spMax} to ${g.spMax}${learns.length ? `, and learns ${learns.join(", ")}` : ""}.`,
      );
    }
    return {
      label: m.name,
      ...(m.conditionByte ? { what: `${m.condition}: to be cured first` } : {}),
      cells: [
        { now: "", after: g.short ? `${g.short} more` : "ready", dir: g.short ? 0 : 1, plain: true },
        { now: String(m.hpMax), after: String(m.hpMax + g.hp), dir: 1 },
        { now: "", after: String(cost), dir: cost > m.gold ? -1 : 0, plain: true },
      ],
      on: i === f.member,
    };
  });
  const m = s.party[f.member]!;
  const g = levelGain(t, s.town, m);
  const cost = trainingPrice(t, s.town, m);
  const verdict = g.short
    ? `${m.name} needs ${g.short} more experience.`
    : cost > m.gold
      ? `${m.name} is ${gold(cost - m.gold)} short.`
      : `${m.name} can train: ${m.gold} gold, then ${m.gold - cost}.`;
  const towns = TOWN_NAMES.flatMap((name, i) =>
    i === s.town ? [] : [`${name} +${levelGain(t, i, m).hp} (${trainingPrice(t, i, m)} gold)`],
  );
  return blank("Training", "Training", {
    sub: `${m.name}: level ${m.level} to ${m.level + 1}`,
    purse: `has ${m.gold} gold`,
    heads: ["Experience", "Hit points", "Gold"],
    rows,
    verdict,
    tone: g.short ? 0 : cost > m.gold ? -1 : 1,
    notes: [...spells, `Hit points elsewhere: ${towns.join(", ")}.`],
  });
}

/** The table for what the game waits for, or null when nothing is being chosen. */
export function compareView(s: GearSource, focus: Focus | null): MmCompare | null {
  if (!focus || focus.member >= s.party.length) return null;
  if (focus.at === "guild") return spellTable(s, focus, focus.row - 2);
  if (focus.at === "temple") return s.prices && s.town < TOWNS ? templeTable(s, focus) : null;
  if (focus.at === "training") return s.prices && s.town < TOWNS ? trainingTable(s, focus) : null;
  const who = wearers(s.ram, s.party);
  return focus.at === "smith" ? smithTable(s, focus, who) : sheetTable(s, focus, who);
}

/** What each member's blow, and shot, would do to a foe now. */
export function blowOdds(ram: Uint8Array, party: MemberView[], foe: Foe): Odds[] {
  const bless = ram[0xfe36]!;
  return wearers(ram, party).flatMap((w, i): Odds[] => {
    // Asleep, paralysed, unconscious or dead: no blow.
    if (party[i]!.conditionByte & 0xf0) return [];
    const n = blowsOf(w);
    const line = (shot: boolean): Odds => {
      const useless = !shot && !w.die && foe.bareSafe;
      return {
        name: w.name,
        what: `${n} ${shot ? (n > 1 ? "shots" : "shot") : n > 1 ? "blows" : "blow"}, ${range(blow(w, shot))}${n > 1 ? " each" : ""}`,
        chance: useless ? "bare hands do nothing" : `${chance(w, foe.ac, shot, bless)}%`,
        tone: useless ? -1 : 0,
      };
    };
    return [line(false), ...(w.shotDie ? [line(true)] : [])];
  });
}
