// What a choice changes, before it is made: the piece under the cursor at a shop's counter, a piece to
// sell, the Equip page, a piece just found in the labyrinth and a level just gained, as one table of
// figures now and after with the answer in a line. Pure: work RAM and the cartridge in, a view out;
// nothing is ever written.
//
// The rules are the cartridge's own (US/Europe, SHA-1 4E10C901...09EC), read in its code and held
// against play in test/compare.test.ts:
//   - an item's record is 8 bytes at $1224: kind (bits 0-2) with bit 3 for a blow at a whole group and
//     bit 7 for a curse, who can use it (bit 0 the hero, 1 Milo, 2 Pyra), its price, two effects;
//   - the recount at $17E6 adds up the bag. An effect with bit 7 counts only while the piece is worn,
//     any other from the bag; bit 6 makes it a percentage, the low five bits say of what;
//   - a blow does half the attack less half the defence of the one hit, a seventh or so either way
//     ($28B62 for the party, $29A3C for its foes);
//   - a shop buys at three quarters of the price ($203DC) and keeps a count of what no list holds.

import { u16, u32 } from "../shared/bytes.ts";
import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import type { ListPlace } from "../shared/rowhelper.ts";
import {
  DUNGEON_MODE,
  EXP_ADDR,
  FACING_ADDR,
  FLOOR_ADDR,
  GOLD_ADDR,
  HP_MAX_ADDR,
  LEVEL_ADDR,
  MP_MAX_ADDR,
  NAME_ADDR,
  PARTY_FLAGS,
  POS_X_ADDR,
  POS_Y_ADDR,
  SCENE_MODE,
  decodeName,
} from "./panels.ts";

export interface BriefNote {
  text: string;
  dir: number;
  /** Words that stand by themselves: no arrow. */
  word?: true;
}
export interface SitdCompare extends CompareTable {
  /** "idle": at a counter with no piece under the cursor. */
  kind: "buy" | "deal" | "order" | "sell" | "equip" | "found" | "level" | "idle";
  /** For the small box beside a list on one screen: who gains or loses what. */
  brief: { name: string; notes: BriefNote[] }[];
  /** The highlighted piece of the game's own list, in the console's picture. */
  place?: ListPlace;
}
type Offer = "buy" | "deal" | "order" | "found";

const ITEMS = 0x1224;
const ITEM_COUNT = 0x7f;
const EMPTY = 0x7f;
const WORN = 0x80;
const FIRST_NAMES = 0x69e4;
const LAST_NAMES = 0x6ddb;
const SPELL_NAMES = 0x74b2;
/** What the shops' own lists hold; any other piece is rare. */
const LISTED = 0x20008;
const LISTED_COUNT = 50;

const BAGS = 0x16ea;
const BAG_SIZE = 8;
const BASE_ATTACK = 0x16c0;
const BASE_SPEED = 0x16c6;
const BASE_LUCK = 0x16cc;
export const IQ = 0x16d2;
const DEFENSE = 0x1500;
const SPEED = 0x1512;
const LUCK = 0x1518;
/** The spells learnt, a level for each of 20 places (Milo's nine, then Pyra's), and which spell each place is ($2CEC). */
export const SPELLS = 0x171a;
const SPELL_COUNT = 20;
export const SPELL_IDS = 0x2cec;
/** Rare goods a shop was sold: a count of up to 15 a piece, two pieces a byte. */
const KEPT = 0x1664;

/** The list a counter shows: where its pieces are, the one under the cursor, how many. */
const LIST = 0x3a08;
const CURSOR = 0x3a0c;
const LIST_COUNT = 0x0942;
/** The choice made at a counter: whose, which piece, its place in the bag; and the shop's record. */
const CHOSEN_WHO = 0x3206;
const CHOSEN = 0x3208;
const CHOSEN_SLOT = 0x320a;
const SHOP = 0x3c00;
/** The Equip page: whose, the step, the line under the cursor, and whether the cursor is on the bag; its copy of the bag. */
const PAGE_WHO = 0x2f0e;
const PAGE_STEP = 0x3a14;
const PAGE_LINE = 0x3008;
const PAGE_IN_BAG = 0x3a1c;
const PAGE_BAG = 0x2f14;

const WEAPON = 0;
const HELM = 3;
const KINDS = ["Weapon", "Armor", "Shield", "Helm", "Item"];
const DEFAULT_NAMES = ["Hero", "Milo", "Pyra"];
/** The spells a foe casts for harm, by the place of their share in the recount ($2B37C on): Blaze, Freeze, Bolt, Blast, Burst. */
export const HARM_SPELLS = [0x0c, 0x0e, 0x0f, 0x02, 0x04];
/** What a piece casts when used in a battle, at no magic points ($2D268): the spell, its level; `all`: your own party is hit too. */
const CASTS: Record<number, { spell: number; level: number; all?: true }> = {
  0x05: { spell: 0x0c, level: 3 },
  0x06: { spell: 0x0f, level: 2 },
  0x07: { spell: 0x0f, level: 3 },
  0x08: { spell: 0x0c, level: 4, all: true },
  0x09: { spell: 0x10, level: 1 },
  0x0e: { spell: 0x0e, level: 3 },
  0x18: { spell: 0x0c, level: 3 },
  0x19: { spell: 0x0e, level: 3 },
  0x1a: { spell: 0x00, level: 3 },
  0x1c: { spell: 0x0c, level: 4, all: true },
};

/**
 * What a cursed piece does to its wearer in a battle, from the battle's own checks for each ($28A08,
 * $2885E, $288A8, $28938, $285C0, $285E2, $28C0C, $289C8, and $1565 for the two that act alone).
 * `bad`: it costs turns, blows, spells or hit points.
 */
const ALONE = "In battle its wearer acts alone and takes no orders";
const CURSES: Record<number, { says: string; bad: boolean }> = {
  0x09: { says: ALONE, bad: true },
  0x0f: { says: "About half of its blows fail", bad: true },
  0x1b: { says: "Each hit hurts its wielder too, a fifth as much", bad: true },
  0x1c: { says: "Each hit hurts one of your party too, a fifth as much", bad: true },
  0x28: { says: "Some hits tangle up the one who wields it", bad: true },
  0x2d: { says: "In battle its wearer loses every turn", bad: true },
  0x3a: { says: "At times it takes its wearer's turn to strike a weak foe", bad: false },
  0x4f: { says: "Some of its wearer's spells fail", bad: true },
  0x56: { says: "Most of its wearer's blows fail", bad: true },
  0x64: { says: ALONE, bad: true },
};
/** The material that makes only cursed pieces, and what the orders counter makes of it ($20058: four for each member). */
export const DARK_BLOCK = 0x69;
const DARK_ORDERS = 0x20058;
const DARK_ONLY = "A DARK BLOCK makes only cursed pieces";
const darkPrices = (rom: Uint8Array): string => {
  const prices = [...rom.subarray(DARK_ORDERS, DARK_ORDERS + 12)].map((id) => itemOf(rom, id)!.price);
  return `${Math.min(...prices)} to ${Math.max(...prices)} gold`;
};

interface Item {
  id: number;
  name: string;
  kind: number;
  group: boolean;
  cursed: boolean;
  /** Bit 0 the hero, 1 Milo, 2 Pyra. */
  who: number;
  price: number;
  effects: { code: number; value: number }[];
}
interface Tables {
  items: Item[];
  spells: string[];
  listed: Set<number>;
}

/** Names are kept as a length (itself counted) and letters in the game's own codes, 0 a space. */
export function names(rom: Uint8Array, at: number, many: number): string[] {
  const out: string[] = [];
  for (let p = at; out.length < many; p += Math.max(1, rom[p]!)) {
    let name = "";
    for (const c of rom.subarray(p + 1, p + rom[p]!)) {
      if (c >= 0x01 && c <= 0x0a) name += String(c - 1);
      else if (c >= 0x25 && c <= 0x3e) name += String.fromCharCode(65 + c - 0x25);
      else name += c === 0x3f ? "'" : c === 0x43 ? "-" : " ";
    }
    out.push(name);
  }
  return out;
}

const kept = new WeakMap<Uint8Array, Tables | null>();
/** The cartridge's items, spells and shop goods; null for a cartridge that is not this one. */
export function cartridgeTables(rom: Uint8Array | null | undefined): Tables | null {
  if (!rom) return null;
  let t = kept.get(rom);
  if (t !== undefined) return t;
  t = null;
  // The first record and the first two names' lengths: a knife all three can use, 100 gold, attack 5.
  const first = [0x10, 0x07, 0x00, 0x64, 0x80, 0x05];
  if (first.every((b, i) => rom[ITEMS + i] === b) && rom[FIRST_NAMES] === 8 && rom[LAST_NAMES] === 6) {
    const heads = names(rom, FIRST_NAMES, ITEM_COUNT);
    const tails = names(rom, LAST_NAMES, ITEM_COUNT);
    t = {
      items: heads.map((head, id) => {
        const r = rom.subarray(ITEMS + id * 8, ITEMS + id * 8 + 8);
        return {
          id,
          name: `${head}${tails[id]}`.trim(),
          kind: r[0]! & 7,
          group: (r[0]! & 8) !== 0,
          cursed: (r[0]! & 0x80) !== 0,
          who: r[1]! & 7,
          price: u16(r, 2),
          effects: [
            { code: r[4]!, value: r[5]! },
            { code: r[6]!, value: r[7]! },
          ],
        };
      }),
      spells: names(rom, SPELL_NAMES, 0x13),
      listed: new Set(rom.subarray(LISTED, LISTED + LISTED_COUNT)),
    };
  }
  kept.set(rom, t);
  return t;
}
export const itemOf = (rom: Uint8Array | null | undefined, id: number): Item | null => cartridgeTables(rom)?.items[id & 0x7f] ?? null;

/** A member's figures with a bag as given. */
export interface Figures {
  attack: number;
  defense: number;
  speed: number;
  luck: number;
  /** A blow lands double when a roll of 0 to 255 is not above it. */
  critical: number;
  blows: number;
  /** The share of a spell's harm taken, in percent: the first five are HARM_SPELLS'. */
  harm: number[];
}

const share = (value: number, percent: number) => Math.floor((value * percent + 50) / 100);

/** The cartridge's own recount ($17E6) with this bag in the member's hands. */
export function count(ram: Uint8Array, rom: Uint8Array, slot: number, bag: readonly number[]): Figures {
  const at = (base: number) => u16(ram, base + slot * 2);
  const level = at(LEVEL_ADDR);
  const grown = slot === 0 ? level >> 2 : slot === 1 ? (level * 5) >> 4 : level >> 1;
  const plain = [at(BASE_ATTACK), (at(BASE_SPEED) >> 1) + grown, at(BASE_SPEED), at(BASE_LUCK)];
  const percent = [100, 100, 100, 100];
  let critical = 8;
  let blows = 1;
  const harm = [100, 100, 100, 100, 100, 75, 75, 75, 75, 75, 100, 100];
  // The last place first: the order the shares are rounded in.
  for (const b of [...bag].reverse()) {
    const item = (b & 0x7f) === EMPTY ? null : itemOf(rom, b);
    for (const { code, value } of item?.effects ?? []) {
      if (code & 0x80 && !(b & WORN)) continue;
      const part = (code & 0x40) !== 0;
      const what = code & 0x1f;
      const spells = (...which: number[]) => {
        for (const i of which) harm[i] = part ? Math.min(share(harm[i]!, value), 255) : (harm[i]! + value) & 255;
      };
      if (what < 4) {
        if (part) percent[what] = share(percent[what]!, value);
        else plain[what]! += value;
      } else if (what < 6) spells(0, 10);
      else if (what === 9) spells(10, 11);
      else if (what < 0x0f) spells(what - 4);
      else if (what === 0x0f) spells(0, 1, 2, 3, 4);
      else if (what === 0x10) critical = part ? share(critical, value) : critical + value;
      else if (what === 0x11) blows += value;
    }
  }
  const [attack, defense, speed, luck] = plain.map((n, i) => share(n, percent[i]!)) as [number, number, number, number];
  return { attack, defense, speed, luck, critical, blows, harm };
}

export const bagOf = (ram: Uint8Array, slot: number, at = BAGS + slot * BAG_SIZE * 2): number[] =>
  Array.from({ length: BAG_SIZE }, (_, i) => ram[at + i * 2 + 1]!);
export const holds = (b: number) => (b & 0x7f) !== EMPTY;
/** The members in the party: the hero, and Milo and Pyra once they have joined. */
export const party = (ram: Uint8Array): number[] => [0, 1, 2].filter((slot) => slot === 0 || ram[PARTY_FLAGS]! & slot);
export const nameOf = (ram: Uint8Array, slot: number) => decodeName(ram, NAME_ADDR + slot * 5) || DEFAULT_NAMES[slot]!;
export const list = (words: string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : (words[0] ?? "");

/** The piece of a kind that is worn, of a bag. */
export const wornOf = (rom: Uint8Array, bag: readonly number[], kind: number): Item | null => {
  const b = bag.find((x) => x & WORN && holds(x) && itemOf(rom, x)?.kind === kind);
  return b === undefined ? null : itemOf(rom, b);
};
/** The bag once `id` is worn in place of what is worn of its kind; null to wear nothing there. */
export function putOn(rom: Uint8Array, bag: readonly number[], kind: number, id: number | null): number[] {
  const bare = bag.map((b) => (b & WORN && holds(b) && itemOf(rom, b)?.kind === kind ? b & 0x7f : b));
  if (id === null) return bare;
  const at = bare.indexOf(id);
  return at < 0 ? [...bare, id | WORN] : bare.map((b, i) => (i === at ? b | WORN : b));
}

/** What a change of bag does to a member. */
interface Change {
  slot: number;
  now: Figures;
  after: Figures;
  /** A blow reaches every foe of a group. */
  groupNow: boolean;
  groupAfter: boolean;
}
export const change = (ram: Uint8Array, rom: Uint8Array, slot: number, before: readonly number[], then: readonly number[]): Change => ({
  slot,
  now: count(ram, rom, slot, before),
  after: count(ram, rom, slot, then),
  groupNow: wornOf(rom, before, WEAPON)?.group ?? false,
  groupAfter: wornOf(rom, then, WEAPON)?.group ?? false,
});

const cell = (now: string, after: string, dir: number): CompareCell => ({ now, after, dir: Math.sign(dir) });
const figure = (now: number, after: number) => cell(String(now), String(after), after - now);
/** A blow's harm before the armour of the one hit, and what armour takes off a blow. */
const half = (n: number) => n >> 1;
const blow = (f: Figures) => (f.blows > 1 ? `${f.blows} x ${half(f.attack)}` : String(half(f.attack)));
const chance = (f: Figures) => Math.min(100, Math.round(((f.critical + 1) / 256) * 100));

const FACTOR = { attack: "Wpn factor", defense: "Amr factor" };
const HARM = "Damage";
const BLOCKS = "Blocks";
const BEFORE_ARMOR = "Damage is before the foe's armor";
/**
 * How much more harm a turn's blows do. More blows of a softer kind are neither better nor worse:
 * armour comes off each, so which does more is up to the foe.
 */
const moreHarm = (c: Change): number => {
  const each = half(c.after.attack) - half(c.now.attack);
  const blows = c.after.blows - c.now.blows;
  return each * blows < 0 ? 0 : half(c.after.attack) * c.after.blows - half(c.now.attack) * c.now.blows;
};
const harmCell = (c: Change) => cell(blow(c.now), blow(c.after), moreHarm(c));
/** Said where the number of blows changes. */
const perBlow = (c: Change) =>
  c.now.blows === c.after.blows
    ? ""
    : `Armor is taken off each blow${moreHarm(c) ? "" : `: ${c.after.blows > c.now.blows ? "weaker" : "stronger"} against strong foes`}`;
const spellHarm = (c: Change) => HARM_SPELLS.map((_, i) => [c.now.harm[i]!, c.after.harm[i]!] as const);

/** One member's table: the figures that matter to this kind, and any other that changes. */
function figureRows(rom: Uint8Array, c: Change, kind: number): CompareRow[] {
  const { now, after } = c;
  const rows: CompareRow[] = [];
  const row = (label: string, value: CompareCell) => rows.push({ label, cells: [value] });
  const strikes = () => {
    row(FACTOR.attack, figure(now.attack, after.attack));
    row(HARM, harmCell(c));
  };
  if (kind === WEAPON || now.attack !== after.attack || now.blows !== after.blows) strikes();
  if (c.groupNow !== c.groupAfter)
    row("Hits", cell(c.groupNow ? "A group" : "One foe", c.groupAfter ? "A group" : "One foe", c.groupAfter ? 1 : -1));
  if (now.critical !== after.critical) row("Critical", cell(`${chance(now)}%`, `${chance(after)}%`, after.critical - now.critical));
  if ((kind > WEAPON && kind <= HELM) || now.defense !== after.defense) {
    row(FACTOR.defense, figure(now.defense, after.defense));
    row(BLOCKS, figure(half(now.defense), half(after.defense)));
  }
  if (now.luck !== after.luck) row("Luck", figure(now.luck, after.luck));
  const shares = spellHarm(c);
  const less = ([a, b]: readonly [number, number]) => cell(`${a}%`, `${b}%`, a - b);
  if (shares.every(([a, b]) => a === shares[0]![0] && b === shares[0]![1])) {
    if (shares[0]![0] !== shares[0]![1]) row("Spell damage", less(shares[0]!));
  } else
    shares.forEach((s, i) => {
      if (s[0] !== s[1]) row(`${spellName(rom, HARM_SPELLS[i]!)} damage`, less(s));
    });
  return rows;
}
/** "BLAZE" to "Blaze", as the panel writes its own words. */
export const spellName = (rom: Uint8Array, spell: number) => {
  const name = cartridgeTables(rom)?.spells[spell] ?? "";
  return name.charAt(0) + name.slice(1).toLowerCase();
};

/** The answer in words, with the table's own numbers, and whether it is good news. */
function answer(c: Change): { text: string; tone: number } {
  const parts: { text: string; dir: number }[] = [];
  const harm = half(c.after.attack) - half(c.now.attack);
  const block = half(c.after.defense) - half(c.now.defense);
  const more = (n: number) => `${Math.abs(n)} ${n > 0 ? "more" : "less"}`;
  if (block) parts.push({ text: `blocks ${more(block)} a blow`, dir: Math.sign(block) });
  if (c.groupNow !== c.groupAfter)
    parts.push(c.groupAfter ? { text: "hits the whole group", dir: 1 } : { text: "hits one foe only", dir: -1 });
  if (c.now.blows !== c.after.blows) {
    const of = (f: Figures) => `${f.blows} ${f.blows > 1 ? "blows" : "blow"} of ${half(f.attack)}`;
    parts.push({ text: `${of(c.after)}, not ${c.now.blows} of ${half(c.now.attack)}`, dir: harmCell(c).dir });
  } else if (harm) parts.push({ text: `${more(harm)} damage a blow`, dir: Math.sign(harm) });
  if (!parts.length) {
    const shares = spellHarm(c).map(([a, b]) => a - b);
    if (shares.some(Boolean))
      parts.push({
        text: shares.some((n) => n < 0) ? "spells hurt more" : "spells hurt less",
        dir: Math.sign(shares.reduce((a, b) => a + b)),
      });
    else if (c.after.luck !== c.now.luck)
      parts.push({ text: `${more(c.after.luck - c.now.luck)} luck`, dir: Math.sign(c.after.luck - c.now.luck) });
  }
  if (!parts.length) return { text: "No better and no worse in a blow", tone: 0 };
  // Good and bad are set against each other; like joins like.
  const text = parts.reduce((said, p, i) => {
    if (!i) return p.text;
    const turn = parts[i - 1]!.dir !== p.dir && !(parts[i - 1]!.text.startsWith("hits the whole") || p.dir === 0);
    return `${said}, ${turn ? "but " : ""}${p.text}`;
  }, "");
  const good = parts.some((p) => p.dir > 0);
  const bad = parts.some((p) => p.dir < 0);
  return { text: text.charAt(0).toUpperCase() + text.slice(1), tone: good && bad ? 0 : good ? 1 : bad ? -1 : 0 };
}

/** A curse is part of the price: the answer names it, is no plain good news, and is bad where the curse does harm. */
const withCurse = (said: { text: string; tone: number }, item: Item) =>
  item.cursed && item.kind <= HELM
    ? { text: `${said.text}, ${said.tone > 0 ? "but" : "and"} cursed`, tone: CURSES[item.id]?.bad ? -1 : Math.min(0, said.tone) }
    : said;

/** What the figures do not show, from the piece's record; `table` when members share a table with no line for it. */
function traits(rom: Uint8Array, item: Item, table = false): string[] {
  const out: string[] = [];
  const curse = CURSES[item.id];
  if (curse) out.push(curse.says);
  if (item.cursed && item.kind <= HELM) out.push("Cursed: once worn it stays on until the Shrine or HOLY WATER frees you");
  if (table) {
    if (item.group) out.push("Each blow hits a whole group");
    for (const { code, value } of item.effects) {
      const what = code & 0x1f;
      if (what === 3) out.push(`Luck grows to ${value}%`);
      else if (what === 4 || what === 5) out.push(`Blaze does ${value}% of its damage`);
      else if (what === 6) out.push(`${spellName(rom, HARM_SPELLS[2]!)} does ${value}% of its damage`);
      else if (what === 0x0f) out.push(`Spells do ${value}% of their damage`);
      else if (what === 0x10 && !(code & 0x40)) out.push(`Critical blows: ${Math.round(((9 + value) / 256) * 100)}%`);
    }
  }
  const casts = CASTS[item.id];
  if (casts)
    out.push(
      `Used in a battle it casts ${spellName(rom, casts.spell)} ${casts.level} for no MP, ${casts.all ? "hits your own party too, and may crack" : "and it may crack"}`,
    );
  return out;
}
/** Effects that count without being worn. */
const fromBag = (item: Item) => item.kind > HELM && item.effects.some(({ code }) => code !== 0 && !(code & 0x80));

/** The small box's words for each member; `item` when it is one to put on. */
const brief = (ram: Uint8Array, changes: Change[], item?: Item): SitdCompare["brief"] =>
  changes.map((c) => {
    const notes: BriefNote[] = (
      [
        ["Wpn", c.after.attack - c.now.attack],
        ["Amr", c.after.defense - c.now.defense],
      ] as const
    ).flatMap(([text, n]) => (n ? [{ text: `${text} ${Math.abs(n)}`, dir: Math.sign(n) }] : []));
    if (c.now.blows !== c.after.blows) notes.push({ text: `${c.after.blows} ${c.after.blows > 1 ? "blows" : "blow"}`, dir: 0, word: true });
    const spells = Math.sign(spellHarm(c).reduce((n, [a, b]) => n + a - b, 0));
    if (!notes.length && spells) notes.push({ text: `spells hurt ${spells > 0 ? "less" : "more"}`, dir: spells, word: true });
    if (item?.cursed && item.kind <= HELM) notes.push({ text: "cursed", dir: -1, word: true });
    return { name: nameOf(ram, c.slot), notes };
  });

const sellsFor = (item: Item) => Math.floor((item.price * 3) / 4);
const keptOf = (ram: Uint8Array, id: number) => (id & 1 ? ram[KEPT + (id >> 1)]! & 15 : ram[KEPT + (id >> 1)]! >> 4);

/** A piece on offer or just found, for everyone in the party who can use it, or for `only` one of them. */
export function offer(ram: Uint8Array, rom: Uint8Array, id: number, kind: Offer, only?: number): SitdCompare {
  const t = cartridgeTables(rom)!;
  const item = t.items[id]!;
  const members = only === undefined ? party(ram) : [only];
  const gear = item.kind <= HELM;
  const bag = fromBag(item);
  const gold = u32(ram, GOLD_ADDR);
  const buys = kind !== "found";
  const what = `${KINDS[item.kind] ?? "Item"}${gear && !t.listed.has(id) ? ", a rare piece" : ""}`;
  const users = gear ? members.filter((slot) => item.who & (1 << slot)) : bag ? members : [];
  const others = gear ? members.filter((slot) => !users.includes(slot)) : [];
  const view: SitdCompare = {
    kind,
    title: item.name,
    sub: kind === "found" ? `Found: ${what}` : kind === "order" ? `Made to order: ${what}` : what,
    price: buys ? `${item.price} gold` : "",
    purse: !buys ? "" : gold >= item.price ? `${gold - item.price} left` : `${item.price - gold} short`,
    short: buys && gold < item.price,
    layout: "one",
    heads: [],
    rows: [],
    verdict: "",
    tone: 0,
    notes: [],
    brief: [],
  };
  const full = members.every((slot) => bagOf(ram, slot).every(holds));
  if (!gear && !bag) {
    const held = party(ram).reduce((n, slot) => n + bagOf(ram, slot).filter((b) => (b & 0x7f) === id).length, 0);
    return { ...view, verdict: `You hold ${held || "none"}`, notes: buys && full ? ["The bag is full: 8 of 8"] : [] };
  }
  const not = others.length ? `Not for ${list(others.map((slot) => nameOf(ram, slot)))}` : "";
  const resale = kind === "found" ? `${item.name} sells for ${sellsFor(item)}` : "";
  if (!users.length)
    return {
      ...view,
      verdict: members.length > 1 ? "No one here can use it" : `Not for ${nameOf(ram, members[0]!)}`,
      tone: -1,
      notes: [resale].filter(Boolean),
    };

  // What was just found is in someone's bag already: the figures before it are those without it.
  const without = (slot: number) => {
    const b = bagOf(ram, slot);
    const at = kind === "found" ? b.indexOf(id) : -1;
    return at < 0 ? b : b.toSpliced(at, 1);
  };
  const worn = new Map(users.map((slot) => [slot, gear ? wornOf(rom, without(slot), item.kind) : null]));
  const stuck = users.filter((slot) => worn.get(slot)?.cursed);
  const able = users.filter((slot) => !stuck.includes(slot));
  const changes = able.map((slot) => {
    const before = without(slot);
    return change(ram, rom, slot, before, gear ? putOn(rom, before, item.kind, id) : [...before, id]);
  });
  const stays = (slot: number) => `The ${worn.get(slot)!.name} worn is cursed and stays on`;
  const single = changes.length === 1 && !stuck.length;
  const common = [
    ...traits(rom, item, !single),
    bag ? "Works unworn, for the one who carries it" : "",
    kind === "order" && item.cursed ? `${DARK_ONLY}, for ${darkPrices(rom)}` : "",
    kind === "deal" ? `Only ${keptOf(ram, id) || 1} of these here` : "",
  ];
  const last = [
    not,
    resale,
    kind === "order"
      ? "It is ready on a later visit"
      : buys && full
        ? "The bag is full: 8 of 8"
        : buys && gear
          ? "It goes in the bag: put it on with Item, Equip"
          : "",
  ];
  if (!changes.length) return { ...view, verdict: stays(stuck[0]!), tone: -1, notes: [...common, ...last].filter(Boolean) };

  if (single) {
    const c = changes[0]!;
    const old = worn.get(c.slot);
    const same = old?.id === id;
    const said = withCurse(answer(c), item);
    const comesOff = old && !same && said.tone >= 0;
    return {
      ...view,
      sub: members.length > 1 ? `${view.sub} for ${nameOf(ram, c.slot)}` : view.sub,
      heads: gear ? [old?.name ?? "Nothing", item.name] : ["Now", "With it"],
      rows: figureRows(rom, c, item.kind),
      verdict: same ? "The same as the one worn" : said.text,
      tone: same ? 0 : said.tone,
      notes: [
        ...common,
        item.kind === WEAPON ? BEFORE_ARMOR : "",
        perBlow(c),
        comesOff ? `${old.name} comes off: a shop pays ${sellsFor(old)} for it` : "",
        comesOff && view.short && gold + sellsFor(old) >= item.price ? "Sold first, it would pay for this" : "",
        ...last,
      ].filter(Boolean),
      brief: brief(ram, changes, item),
    };
  }
  const armour = item.kind !== WEAPON;
  const most = Math.max(...changes.map((c) => gainOf(c, armour)));
  const best = changes.filter((c) => gainOf(c, armour) === most);
  const first = answer(best[0]!);
  const text = first.text.charAt(0).toLowerCase() + first.text.slice(1);
  // A shield or an armour that changes the blows too gets a column for them.
  const side = armour && changes.some((c) => c.now.attack !== c.after.attack);
  const alike = best.every((c) => answer(c).text === first.text);
  const who = best.length === party(ram).length ? "Everyone" : list(best.map((c) => nameOf(ram, c.slot)));
  const gains = alike ? text : `${text.split(",")[0]}, ${first.tone > 0 ? "and more" : "but less"} damage a blow`;
  const said = withCurse(
    most > 0 || first.tone > 0 ? { text: `${who}: ${gains}`, tone: first.tone } : { text: "No one gains by it", tone: most < 0 ? -1 : 0 },
    item,
  );
  return {
    ...view,
    layout: "many",
    heads: armour ? [FACTOR.defense, BLOCKS, ...(side ? [HARM] : [])] : [FACTOR.attack, HARM],
    rows: changes.map((c) => ({
      label: nameOf(ram, c.slot),
      cells: armour
        ? [figure(c.now.defense, c.after.defense), figure(half(c.now.defense), half(c.after.defense)), ...(side ? [harmCell(c)] : [])]
        : [figure(c.now.attack, c.after.attack), harmCell(c)],
    })),
    verdict: said.text,
    tone: said.tone,
    notes: [
      ...common,
      armour ? "" : BEFORE_ARMOR,
      changes.map(perBlow).find(Boolean) ?? "",
      ...stuck.map((slot) => `${nameOf(ram, slot)}: the ${worn.get(slot)!.name} worn is cursed and stays on`),
      ...last,
    ].filter(Boolean),
    brief: brief(ram, changes, item),
  };
}
/** What a member gains by a piece, for telling who gains most. */
const gainOf = (c: Change, armour: boolean) => (armour ? half(c.after.defense) - half(c.now.defense) : moreHarm(c));

/** A piece of someone's at the counter: the price given and what goes with it. */
function sale(ram: Uint8Array, rom: Uint8Array, slot: number, place: number): SitdCompare | null {
  const bag = bagOf(ram, slot);
  const b = bag[place];
  if (b === undefined || !holds(b)) return null;
  const item = itemOf(rom, b)!;
  const gain = sellsFor(item);
  const c = change(ram, rom, slot, bag, bag.toSpliced(place, 1));
  const worn = (b & WORN) !== 0;
  const view: SitdCompare = {
    kind: "sell",
    title: item.name,
    sub: `${KINDS[item.kind] ?? "Item"} of ${nameOf(ram, slot)}`,
    price: `+${gain} gold`,
    purse: `${u32(ram, GOLD_ADDR) + gain} then`,
    short: false,
    layout: "one",
    heads: [],
    rows: [],
    verdict: "Not worn: no figure changes",
    tone: 0,
    notes:
      item.kind <= HELM && !cartridgeTables(rom)!.listed.has(item.id)
        ? [`Rare: the ${item.kind === WEAPON ? "weapon shop" : "Armorer"} then has it under Deals, for ${item.price}`]
        : [`Bought again it costs ${item.price}`],
    brief: [],
  };
  if (worn && item.cursed)
    return { ...view, price: "", purse: "", verdict: "Cursed: no shop takes it while it is worn", tone: -1, notes: [] };
  if (!worn && !fromBag(item)) return view;
  const said = answer(c);
  return {
    ...view,
    heads: ["Now", "Without it"],
    rows: figureRows(rom, c, item.kind),
    verdict: said.text,
    tone: said.tone,
    notes: [perBlow(c), ...view.notes].filter(Boolean),
    brief: brief(ram, [c]),
  };
}

/** The Equip page: the line under the cursor against what is worn of that kind. */
function equipPage(ram: Uint8Array, rom: Uint8Array, kind: number): SitdCompare | null {
  const slot = u16(ram, PAGE_WHO);
  if (slot > 2 || ram[PAGE_STEP] !== kind) return null;
  // The page wears each piece for a moment to write its own figures: its copy of the bag is steady.
  const bag = bagOf(ram, slot, PAGE_BAG);
  const line = ram[PAGE_IN_BAG] ? u16(ram, PAGE_LINE) >> 1 : -1;
  const b = line >= 0 ? bag[line] : undefined;
  if (line >= 0 && (b === undefined || !holds(b))) return null;
  const item = b === undefined ? null : itemOf(rom, b)!;
  if (item && item.kind !== kind) return null;
  const old = wornOf(rom, bag, kind);
  const what = KINDS[kind]!;
  const view: SitdCompare = {
    kind: "equip",
    title: item?.name ?? "Nothing",
    sub: what,
    price: nameOf(ram, slot),
    purse: "",
    short: false,
    layout: "one",
    heads: [old?.name ?? "Nothing", item?.name ?? "Nothing"],
    rows: [],
    verdict: "",
    tone: 0,
    notes: [...(item ? traits(rom, item) : []), kind === WEAPON ? BEFORE_ARMOR : ""].filter(Boolean),
    brief: [],
    place: {
      row: item ? { x: 142, y: 16 + line * 24, width: 96, height: 24 } : { x: 18, y: 178, width: 108, height: 36 },
      list: item ? { x: 130, y: 8, width: 116, height: 208 } : { x: 18, y: 178, width: 108, height: 36 },
    },
  };
  if (old?.cursed && old.id !== item?.id) return { ...view, verdict: `The ${old.name} worn is cursed and stays on`, tone: -1, notes: [] };
  if (!item && !old) {
    const some = bag.some((x) => holds(x) && itemOf(rom, x)!.kind === kind && itemOf(rom, x)!.who & (1 << slot));
    return { ...view, heads: [], verdict: `No ${what.toLowerCase()} ${some ? "worn" : "to put on"}` };
  }
  const c = change(ram, rom, slot, bag, putOn(rom, bag, kind, item?.id ?? null));
  const said = !item ? answer(c) : item.id === old?.id ? { text: "Worn now", tone: 0 } : withCurse(answer(c), item);
  return {
    ...view,
    rows: figureRows(rom, c, kind),
    verdict: said.text,
    tone: said.tone,
    notes: [...view.notes, perBlow(c)].filter(Boolean),
    brief: brief(ram, [c], item ?? undefined),
  };
}

/** Where a call returns to, by the depth it is made at: a counter and the Equip page always run at the same one. */
const STEP = 0xffdc;
const INNER = 0xffd8;
const DEEPER = 0xffd4;
const TOWN = 0xffe4;
const IN_TOWN = 0xcaf8;
/** The shop's own code ($2007A to $20146), and inside it the lists of Buy, Deals and the single bargain. */
const SHOP_CODE = [0x2007a, 0x20146] as const;
const LISTS: Record<number, Offer> = { 0x20186: "buy", 0x201f0: "deal", 0x20220: "deal" };
const LIST_OPEN = 0x23056;
/** From the piece picked to the last question about it. */
const PICKED: Record<number, Offer> = { 0x2018c: "buy", 0x201f4: "deal", 0x20224: "deal" };
/** Bought, or turned down: nothing is on offer any more. */
const PICKED_DONE = [0x202e2, 0x202f6];
const ORDER = 0x204ae;
const ORDER_ASKED = [0x20598, 0x2059c];
const SELLING = 0x203c4;
const SELL_PICK = 0x23102;
const SELL_BAG = 0xff98;
const SELL_BAG_OPEN = 0x1d946;
const SELL_ASKED = [0x20402, 0x20406, 0x2041e, 0x20424, 0x20428];
const EQUIP_STEPS = [0x193f2, 0x193fa, 0x19400, 0x19406];

/** What the game asks right now, or null away from a counter and the Equip page. */
export function compareView(ram: Uint8Array, rom: Uint8Array | null | undefined): SitdCompare | null {
  if (!rom || !cartridgeTables(rom) || ram.length < 0x10000) return null;
  const inner = u32(ram, INNER);
  const step = EQUIP_STEPS.indexOf(inner);
  if (step >= 0) return equipPage(ram, rom, step);
  const at = u32(ram, STEP);
  if (u32(ram, TOWN) !== IN_TOWN || at < SHOP_CODE[0] || at > SHOP_CODE[1]) return null;
  return counter(ram, rom, inner) ?? idle(ram, rom);
}

function counter(ram: Uint8Array, rom: Uint8Array, inner: number): SitdCompare | null {
  const deeper = u32(ram, DEEPER);
  const chosen = u16(ram, CHOSEN);
  if (LISTS[inner] && deeper === LIST_OPEN) {
    const [cursor, many] = [u16(ram, CURSOR), ram[LIST_COUNT]!];
    const id = ram[(u32(ram, LIST) & 0xffff) + cursor]! & 0x7f;
    if (cursor >= many || many > 7 || id >= ITEM_COUNT) return null;
    return {
      ...offer(ram, rom, id, LISTS[inner]!),
      place: { row: { x: 50 + 24 * cursor, y: 100, width: 24, height: 36 }, list: { x: 48, y: 100, width: 24 * many + 4, height: 36 } },
    };
  }
  if (PICKED[inner] && !PICKED_DONE.includes(deeper) && chosen < ITEM_COUNT) return offer(ram, rom, chosen, PICKED[inner]!);
  const who = u16(ram, CHOSEN_WHO);
  if (inner === ORDER && ORDER_ASKED.includes(deeper) && chosen < ITEM_COUNT && who < 3) return offer(ram, rom, chosen, "order", who);
  if (inner === SELLING && deeper === SELL_PICK && u32(ram, SELL_BAG) === SELL_BAG_OPEN) {
    const owner = u32(ram, SELL_BAG + 4);
    return owner < 3 ? sale(ram, rom, owner, u16(ram, LIST) >> 1) : null;
  }
  if (SELL_ASKED.includes(inner) && who < 3) return sale(ram, rom, who, u16(ram, CHOSEN_SLOT));
  return null;
}

const SHOP_NAMES = ["Weapons", "Armorer", "Alkemist", "Orders"];
const ORDERS = 3;
/**
 * At the counter with nothing under the cursor: the money, so that the panel stays while the player is
 * in the shop; at the orders counter with a DARK BLOCK in a bag, what it would be made into.
 */
function idle(ram: Uint8Array, rom: Uint8Array): SitdCompare {
  const shop = rom[u32(ram, SHOP)] ?? -1;
  const dark = shop === ORDERS && party(ram).some((slot) => bagOf(ram, slot).includes(DARK_BLOCK));
  return {
    kind: "idle",
    title: SHOP_NAMES[shop] ?? "Shop",
    sub: "",
    price: `${u32(ram, GOLD_ADDR)} gold`,
    purse: "",
    short: false,
    layout: "one",
    heads: [],
    rows: [],
    verdict: dark ? DARK_ONLY : "Pick a piece to compare it",
    tone: dark ? -1 : 0,
    notes: dark ? [`They cost ${darkPrices(rom)}`] : ["A shop pays three quarters of a piece's price"],
    brief: [],
  };
}

/** Frames a gain stays up once the party can walk again (it goes at once when it does). */
export const FREE_FRAMES = 480;
/** What stands at TOWN in the labyrinth while the party can walk, and with a menu open there (a battle has $2EF2). */
const FREE_WALK = [0x2efc, 0x2ee6];

interface Standing {
  level: number;
  exp: number;
  figures: number[];
  spells: number[];
}
const LEVEL_LABELS = ["Hit points", "Magic points", "Attack", "Defense", "Speed", "Luck", "IQ"];
function standing(ram: Uint8Array, slot: number): Standing {
  const at = (base: number) => u16(ram, base + slot * 2);
  return {
    level: at(LEVEL_ADDR),
    exp: u32(ram, EXP_ADDR + slot * 4),
    figures: [HP_MAX_ADDR, MP_MAX_ADDR, BASE_ATTACK, DEFENSE, SPEED, LUCK, IQ].map(at),
    // Milo's nine places, then Pyra's eleven.
    spells: slot === 0 ? [] : Array.from({ length: SPELL_COUNT }, (_, i) => (i < 9 === (slot === 1) ? ram[SPELLS + i]! : 0)),
  };
}

/** Watches the labyrinth for a piece found and a level gained; each shows until the party walks on. */
export class GainWatch {
  private last: { place: string; members: Map<number, Standing>; held: number[] } | null = null;
  private levels = new Map<number, Standing>();
  private piece: number | null = null;
  private until: number | null = null;

  /** Time jumped, or another place: what was seen before says nothing of now. */
  clear(): void {
    this.last = null;
    this.drop();
  }
  private drop(): void {
    this.levels.clear();
    this.piece = null;
    this.until = null;
  }

  look(frame: number | undefined, ram: Uint8Array, rom: Uint8Array | null | undefined): SitdCompare | null {
    const t = cartridgeTables(rom);
    if (!t || !rom || ram.length < 0x10000 || u16(ram, SCENE_MODE) !== DUNGEON_MODE || !u16(ram, HP_MAX_ADDR)) {
      this.clear();
      return null;
    }
    const members = new Map(party(ram).map((slot) => [slot, standing(ram, slot)]));
    const held = new Array<number>(0x80).fill(0);
    for (const slot of members.keys()) for (const b of bagOf(ram, slot)) held[b & 0x7f]!++;
    const place = [FLOOR_ADDR, POS_X_ADDR, POS_Y_ADDR, FACING_ADDR].map((a) => ram[a]).join();
    const last = this.last;
    this.last = { place, members, held };
    if (!last || last.members.size !== members.size) return null;
    if (last.place !== place) this.drop();
    for (const [slot, now] of members) {
      const before = last.members.get(slot);
      if (!before || now.level <= before.level || before.level === 0 || now.exp < before.exp) continue;
      if (!this.levels.has(slot)) this.levels.set(slot, before);
      this.piece = null;
      this.until = null;
    }
    const gained = held.findIndex((n, id) => id < ITEM_COUNT && n > last.held[id]! && (t.items[id]!.kind <= HELM || fromBag(t.items[id]!)));
    if (gained >= 0) {
      this.drop();
      this.piece = gained;
    }
    if (!this.levels.size && this.piece === null) return null;
    if (frame !== undefined && FREE_WALK.includes(u32(ram, TOWN))) {
      this.until ??= frame + FREE_FRAMES;
      if (frame > this.until) this.drop();
    }
    if (this.levels.size) return levelView(ram, rom, this.levels, members);
    // Put on, given to the shop or thrown away: the choice is made.
    if (this.piece === null || !party(ram).some((slot) => bagOf(ram, slot).includes(this.piece!))) return null;
    return offer(ram, rom, this.piece, "found");
  }
}

function levelView(ram: Uint8Array, rom: Uint8Array, from: Map<number, Standing>, now: Map<number, Standing>): SitdCompare {
  const slots = [...from.keys()].sort();
  const pairs = slots.map((slot) => ({ name: nameOf(ram, slot), before: from.get(slot)!, after: now.get(slot)! }));
  const base = { kind: "level" as const, price: "", purse: "", short: false, tone: 1, brief: [] };
  const learnt = pairs.flatMap(({ name, before, after }) => {
    const spells = after.spells.flatMap((n, i) => (n > before.spells[i]! ? [`${spellName(rom, rom[SPELL_IDS + i]!)} ${n}`] : []));
    return spells.length ? [`${name} learnt ${list(spells)}`] : [];
  });
  const row = ({ before, after }: (typeof pairs)[number], i: number) => figure(before.figures[i]!, after.figures[i]!);
  if (pairs.length === 1) {
    const one = pairs[0]!;
    const up = half(one.after.figures[2]!) - half(one.before.figures[2]!);
    return {
      ...base,
      title: one.name,
      sub: `Level ${one.before.level} to ${one.after.level}`,
      layout: "one",
      heads: ["Before", "Now"],
      rows: LEVEL_LABELS.flatMap((label, i) => (one.before.figures[i] || one.after.figures[i] ? [{ label, cells: [row(one, i)] }] : [])),
      verdict: learnt[0] ?? (up > 0 ? `${up} more damage a blow, ${gap(one, 0)} more hit points` : `${gap(one, 0)} more hit points`),
      notes: ["As on the Status page"],
    };
  }
  return {
    ...base,
    title: "Levels gained",
    sub: pairs.map(({ name, before, after }) => `${name} ${before.level} to ${after.level}`).join(", "),
    layout: "many",
    heads: [0, 1, 2, 3].map((i) => LEVEL_LABELS[i]!),
    rows: pairs.map((p) => ({ label: p.name, cells: [0, 1, 2, 3].map((i) => row(p, i)) })),
    verdict: learnt.length ? learnt.join(", ") : `${list(pairs.map((p) => p.name))} grew stronger`,
    notes: ["As on the Status page"],
  };
}
const gap = ({ before, after }: { before: Standing; after: Standing }, i: number) => after.figures[i]! - before.figures[i]!;
