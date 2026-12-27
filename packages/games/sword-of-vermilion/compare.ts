// What a choice changes, before it is made: the thing under the cursor at a shop's counter, a thing to
// sell, a piece on the Equip page, goods and spells about to be used, an open chest, a night at the inn,
// the church's cures and a level just gained, as one table of figures now and after with the answer in a
// line. Pure: work RAM and the cartridge in, a view out; nothing is ever written.
//
// The rules are the cartridge's own (US/Europe), read in its code and held against the running game in
// test/compare.test.ts:
//   - a sword's figure is added to STR and a shield's or an armour's to AC while it is worn ($251C8);
//   - a hit of the sword takes STR from a foe, with every sword at the same reach and rhythm; an enemy's
//     hit takes its own figure less an eighth of AC, and at least 1 ($B5A8);
//   - spells have a price in MP ($2267E) and a figure ($226AC) that grows a little with INT ($1A250);
//   - shops keep a stock and its prices for each town ($21FB0, $220B0) and pay the same everywhere ($221B0).

import { bcd, playing } from "./panels.ts";
import type { Atlas, Foe } from "./atlas.ts";
import { readWorld } from "./world.ts";
import { u16, u32 } from "../shared/bytes.ts";
import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import type { ListPlace } from "../shared/rowhelper.ts";

export interface SovCompare extends CompareTable {
  /** "idle": at a counter with nothing under the cursor. */
  kind: "buy" | "sell" | "equip" | "use" | "cast" | "ready" | "drop" | "found" | "level" | "rest" | "church" | "idle";
  /** For the small box beside a list on one screen: the figures that change, or else the answer. */
  brief: { text: string; by: number }[];
  place?: ListPlace;
}

const [SWORD, SHIELD, ARMOUR] = [0, 1, 2];
const SLOTS = ["Sword", "Shield", "Armour"];
/** The kinds of thing a shop's lists and a chest hold. */
const [GOODS, KIT, BOOK] = [0, 1, 2];
/** Each kind's list: how many, then a word each. No list holds more than eight. */
const BAGS = [0xc442, 0xc482, 0xc462];
const FULL = 8;
const WORN = 0x8000;
const CURSED = 0x0200;
const KEPT = 0x0100;

const [KIMS, HP, MAX_HP, MAX_MP, MP] = [0xc620, 0xc62c, 0xc62e, 0xc630, 0xc632];
const [STR, AC, INT, DEX, LUK] = [0xc634, 0xc636, 0xc638, 0xc63a, 0xc63c];
const [LEVEL, POISONED, STRONG_POISON] = [0xc640, 0xc642, 0xc76c];
const [ON, READIED] = [0xc4d0, 0xc4d6];
const TOWN = 0xc40c;
const STATE = 0xc412;
const [OUTSIDE, IN_CAVE, LIGHT] = [0xc540, 0xc551, 0xc560];

/** The main menu: 5 while a choice of it runs, and which. */
const [MENU, CHOICE] = [0xc416, 0xc418];
const [TALK, ITEM, OPEN, MAGIC, EQUIP] = [0, 1, 3, 4, 5];
const [SHOP_STEP, ITEM_STEP, MAGIC_STEP, EQUIP_STEP, OPEN_STEP] = [0xc41e, 0xc420, 0xc424, 0xc426, 0xc42a];
const [SHOP_LINE, STOCK_COUNT, SHOP_KIND, STOCK] = [0xc4a0, 0xc4a2, 0xc4a6, 0xc4b4];
const [ITEM_LINE, BOOK_LINE, CHURCH_LINE] = [0xc440, 0xc460, 0xc500];
const [EQUIP_COUNT, EQUIP_SLOT, EQUIP_LINE, EQUIP_LIST] = [0xc4e0, 0xc4e4, 0xc4e6, 0xc4e8];
/** A chest or a thing on the ground ahead: opened, there, lying, something inside, then what it is. */
const [OPENED, CHEST, INSIDE, REWARD_KIND, REWARD] = [0xc56b, 0xc56c, 0xc56f, 0xc570, 0xc572];

const [FIGURES, STOCKS, PRICES, SALES, MP_COST, DAMAGE] = [0x251c8, 0x21fb0, 0x220b0, 0x221b0, 0x2267e, 0x226ac];
const [INN, LIFTING, CURING] = [0x21f08, 0x21f40, 0x21f78];
const SERVICE_TOWNS = 14;
/** Shops ask and pay in coded decimal. */
const price = (rom: Uint8Array, at: number) => bcd(u32(rom, at));

interface Piece {
  id: number;
  word: number;
  name: string;
  slot: number;
  value: number;
  cursed: boolean;
}
interface Book {
  id: number;
  word: number;
  name: string;
  mp: number;
}
interface Tables {
  goods: { id: number; name: string }[];
  kit: Piece[];
  books: Book[];
}

/** The swords and the armour that chests give with a curse. */
const CURSED_IDS = [0x0e, 0x0f, 0x38];
const BATTLE_BOOKS = 14;
const slotOf = (id: number) => (id < 0x14 ? SWORD : id < 0x28 ? SHIELD : ARMOUR);

const kept = new WeakMap<Uint8Array, Tables | null>();
/** The cartridge's goods, pieces and books; null for a cartridge that is not this one. */
export function tablesOf(rom: Uint8Array | null | undefined): Tables | null {
  if (!rom) return null;
  let t = kept.get(rom);
  if (t !== undefined) return t;
  t = null;
  // The first two swords' figures and the first two books' MP.
  if (rom.length >= 0xa0000 && u32(rom, FIGURES) === 0x001c0029 && u32(rom, MP_COST) === 0x00030009) {
    const world = readWorld(rom);
    t = {
      goods: world.items.map((name, id) => ({ id, name })),
      kit: world.equipment.map((name, id) => {
        const slot = slotOf(id);
        const cursed = CURSED_IDS.includes(id);
        return { id, name, slot, cursed, value: u16(rom, FIGURES + id * 2), word: (0x400 << slot) | (cursed ? CURSED : 0) | id };
      }),
      books: world.spells.map((name, id) => ({ id, name, word: (id < BATTLE_BOOKS ? 0x200 : 0) | id, mp: u16(rom, MP_COST + id * 2) })),
    };
  }
  kept.set(rom, t);
  return t;
}

const n = (value: number) => value.toLocaleString("en");
const kims = (ram: Uint8Array) => bcd(u32(ram, KIMS) & 0xffffff, 6);
const bag = (ram: Uint8Array, kind: number) =>
  Array.from({ length: Math.min(10, u16(ram, BAGS[kind]!)) }, (_, i) => u16(ram, BAGS[kind]! + 2 + i * 2));
const figure = (now: number, after: number): CompareCell => ({ now: n(now), after: n(after), dir: Math.sign(after - now) });
/** AC takes an eighth of itself off every hit. */
const blocks = (ac: number) => ac >> 3;

const pieceOf = (t: Tables, word: number): Piece | null => {
  const p = t.kit[word & 0xff];
  return p ? { ...p, word, cursed: (word & CURSED) !== 0 } : null;
};
const wornIn = (ram: Uint8Array, t: Tables, slot: number): Piece | null => {
  const word = u16(ram, ON + slot * 2);
  return word & WORN ? null : pieceOf(t, word);
};
const wornCurse = (ram: Uint8Array, t: Tables): Piece[] =>
  [SWORD, SHIELD, ARMOUR].flatMap((slot) => {
    const p = wornIn(ram, t, slot);
    return p?.cursed ? [p] : [];
  });
const sale = (rom: Uint8Array, kind: number, id: number) => price(rom, u32(rom, SALES + kind * 4) + id * 4);

/** What a kind of shop has in this town, with its prices; nothing where no such shop stands. */
function stockOf(ram: Uint8Array, rom: Uint8Array, kind: number): { word: number; price: number }[] {
  const at = (u16(ram, TOWN) & 15) * 16 + kind * 4;
  const list = u32(rom, STOCKS + at);
  const count = u16(rom, list);
  // The last two towns have no item shop: their place in the table points at another list.
  if (count > FULL || (kind === GOODS && u16(ram, TOWN) > 13)) return [];
  return Array.from({ length: count }, (_, i) => ({ word: u16(rom, list + 2 + i * 2), price: price(rom, u32(rom, PRICES + at) + i * 4) }));
}

type Answer = Pick<SovCompare, "heads" | "rows" | "verdict" | "tone" | "notes" | "brief">;
const say = (verdict: string, tone = 0, notes: string[] = [], rows: CompareRow[] = [], heads: string[] = []): Answer => ({
  verdict,
  tone,
  notes,
  rows,
  heads,
  brief: [],
});
const view = (kind: SovCompare["kind"], title: string, sub: string, a: Answer, money: Partial<SovCompare> = {}): SovCompare => ({
  kind,
  title,
  sub,
  price: "",
  purse: "",
  short: false,
  layout: "one",
  ...a,
  ...money,
});
const cost = (ram: Uint8Array, amount: number) => {
  const left = kims(ram) - amount;
  return { price: `${n(amount)} kims`, purse: left < 0 ? `${n(-left)} short` : `${n(left)} left`, short: left < 0 };
};
/** The purse holds six figures. */
const gain = (ram: Uint8Array, amount: number) => ({
  price: `+${n(amount)} kims`,
  purse: `${n(Math.min(999999, kims(ram) + amount))} then`,
});

/** STR or AC with the piece worn in `slot` changed for `next`, and the answer in a line. */
function change(ram: Uint8Array, t: Tables, slot: number, next: Piece | null, from = wornIn(ram, t, slot)): Answer {
  const now = u16(ram, slot === SWORD ? STR : AC) - (wornIn(ram, t, slot)?.value ?? 0) + (from?.value ?? 0);
  const after = (now - (from?.value ?? 0) + (next?.value ?? 0)) & 0x7fff;
  const by = after - now;
  const heads = [from?.name ?? "None", next?.name ?? "None"];
  const most = (words: string, sign = by) => ({ words, tone: Math.sign(sign) });
  if (slot === SWORD) {
    const rows: CompareRow[] =
      from && next
        ? [{ label: "STR", what: "damage a hit", cells: [figure(now, after)] }]
        : [
            {
              label: "Damage",
              what: "a hit",
              cells: [{ now: from ? n(now) : "none", after: next ? n(after) : "none", dir: next ? 1 : from ? -1 : 0 }],
            },
            { label: "STR", cells: [figure(now, after)] },
          ];
    const { words, tone } = !next
      ? most(from ? "Without a sword you cannot strike" : "No sword to strike with", from ? -1 : 0)
      : !from
        ? most(`Lets you strike: ${n(after)} damage a hit`, 1)
        : by
          ? most(`${n(Math.abs(by))} ${by > 0 ? "more" : "less"} damage a hit`)
          : most("The same damage a hit");
    return { ...say(words, tone, [], rows, heads), brief: [{ text: next ? "STR" : "No sword", by }] };
  }
  const more = blocks(after) - blocks(now);
  const { words, tone } = more
    ? most(`Blocks ${n(Math.abs(more))} HP ${more > 0 ? "more" : "less"} of each hit`)
    : by
      ? most(`${n(Math.abs(by))} AC ${by > 0 ? "more" : "less"}, but it blocks the same of a hit`)
      : most("It blocks the same");
  const rows: CompareRow[] = [
    { label: "AC", cells: [figure(now, after)] },
    { label: "Blocks", what: "HP a hit", cells: [figure(blocks(now), blocks(after))] },
  ];
  return { ...say(words, tone, [], rows, heads), brief: [{ text: "AC", by }, ...(more ? [{ text: "Blocks", by: more }] : [])] };
}

const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);
const CRIMSON = 0x37;
const POISON_SHIELD = 0x23;
/** What a piece does beside its figure. */
function traits(p: Piece): string[] {
  return [
    ...(p.cursed ? ["Once worn it stays on, and no spell works, in a fight or out of it, until a church lifts the curse"] : []),
    ...(p.id === CRIMSON ? ["Gives 5 HP back with each step ahead outside and in caves"] : []),
    ...(p.id === POISON_SHIELD ? ["No enemy can poison you while you wear it"] : []),
  ];
}
const withCurse = (a: Answer, p: Piece): Answer =>
  p.cursed
    ? { ...a, verdict: `${a.verdict}, but cursed: no spell will work`, tone: -1, brief: [...a.brief, { text: "Cursed: no spells", by: 0 }] }
    : a;

/** A piece not yet yours: bought or found. */
function kitAnswer(ram: Uint8Array, rom: Uint8Array, t: Tables, p: Piece, ask?: number): Answer {
  const old = wornIn(ram, t, p.slot);
  const a = change(ram, t, p.slot, p);
  const pays = old ? sale(rom, KIT, old.id) : 0;
  const missing = ask === undefined ? 0 : ask - kims(ram);
  const notes = traits(p);
  if (p.cursed) notes.push(`Not worn, a shop pays ${n(sale(rom, KIT, p.id))} for it`);
  if (old?.cursed) notes.push(`Your ${old.name} is cursed: that must be lifted first`);
  else if (old && old.id !== p.id && pays && a.tone > 0 && !p.cursed)
    notes.push(
      missing > 0 && pays >= missing
        ? `Sell your ${old.name} first (${n(pays)}) and you can pay`
        : `Your ${old.name} then sells for ${n(pays)}`,
    );
  if (old?.id === p.id) return { ...a, verdict: "The same as you wear: a second adds nothing", tone: 0, notes, brief: [] };
  if (bag(ram, KIT).some((w) => (w & 0xff) === p.id))
    return { ...a, verdict: "You have one in the bag: a second adds nothing", tone: 0, notes, brief: [] };
  return p.cursed ? withCurse({ ...a, notes }, p) : { ...a, notes: [...notes, "It goes in the bag: wear it with Equip"] };
}

/** The best of these pieces for each place, where it beats what is worn. */
function best(ram: Uint8Array, t: Tables, pieces: Piece[]): Piece[] {
  return [SWORD, SHIELD, ARMOUR].flatMap((slot) => {
    const old = wornIn(ram, t, slot);
    if (old?.cursed) return [];
    const top = pieces.filter((p) => p.slot === slot && !p.cursed).sort((a, b) => b.value - a.value)[0];
    return top && top.value > (old?.value ?? 0) ? [top] : [];
  });
}

type Point = { at: number; most: number; label: string; by: number };
/** Goods that give HP or MP back, and those that raise a figure for good ($1A996 on). */
const HEALS: Record<number, number> = { 0x00: 40, 0x1b: 100 };
const MAGICAL: Record<number, [number, number]> = { 0x1c: [10, 17], 0x20: [30, 45] };
const RAISES: Record<number, Point> = {
  0x26: { at: AC, most: 1500, label: "AC", by: 10 },
  0x27: { at: DEX, most: 2000, label: "DEX", by: 10 },
  0x28: { at: INT, most: 500, label: "INT", by: 10 },
  0x29: { at: MAX_MP, most: 600, label: "Max MP", by: 8 },
  0x2a: { at: STR, most: 1500, label: "STR", by: 10 },
  0x2b: { at: LUK, most: 700, label: "LUK", by: 10 },
};
const [CANDLE, LANTERN, BALM, DIGOT, WING, GNOME, MIRROR, POWDER, STICK, BROOCH] = [1, 2, 3, 0x0c, 0x1d, 0x1f, 0x1e, 0x21, 0x22, 0x24];
const DANEGELD = 0x29;
/** What the other goods do, in plain words. */
const PLAIN: Record<number, string> = {
  [CANDLE]: "Lights a dark cave until it burns out",
  [LANTERN]: "Lights a dark cave until you leave it",
  [BALM]: "Cures poison",
  0x04: "Wakes a sleeper in Keltwick",
  0x05: "It only breaks when used: sell it",
  0x06: "Of no use but to sell",
  0x07: "Only a firework",
  0x08: "An old man in Keltwick wants it",
  0x09: "An old woman in Helwig wants it",
  [DIGOT]: "Cures even the strongest poison",
  [WING]: "Takes you from the road back to the last town",
  [MIRROR]: "Shows the map of the land around you, as often as you like",
  [GNOME]: "Takes you out of a cave",
  [POWDER]: "You fall at once and wake in the church, all your kims kept",
  [STICK]: "Lifts the curse of what you wear, as often as you like",
  0x23: "Shows the whole world on the map",
  [BROOCH]: "Fewer fights on the road until the next town or cave",
};
const NOTES: Record<number, string> = {
  [CANDLE]: "A Lantern lasts until you leave the cave",
  [POWDER]: "A lost fight takes half your kims",
};
const KEYS = [0x11, 0x12, 0x13, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25];

function goodWords(id: number): string {
  if (HEALS[id]) return `Gives back ${HEALS[id]} HP when used`;
  const mp = MAGICAL[id];
  if (mp) return `Gives back ${mp[0]} to ${mp[1]} MP when used`;
  const raise = RAISES[id];
  if (raise) return `${raise.by} more ${raise.label} for good when used`;
  return PLAIN[id] ?? (KEYS.includes(id) ? "Opens a locked door" : "Part of your quest");
}
const DANEGELD_NOTE = "One time in four it takes 8 max HP as well";
/** The church's price for a cure here, against a balm's. */
function balmNote(ram: Uint8Array, rom: Uint8Array): string[] {
  const town = u16(ram, TOWN);
  return town < SERVICE_TOWNS ? [`The church's price for the cure here: ${n(price(rom, CURING + town * 4))} kims`] : [];
}
const goodNotes = (ram: Uint8Array, rom: Uint8Array, id: number) => [
  ...(NOTES[id] ? [NOTES[id]] : []),
  ...(id === DANEGELD ? [DANEGELD_NOTE] : []),
  ...(id === BALM ? balmNote(ram, rom) : []),
];

/** Goods not yet yours. */
function goodAnswer(ram: Uint8Array, rom: Uint8Array, id: number): Answer {
  const held = bag(ram, GOODS).filter((w) => (w & 0xff) === id).length;
  const have: CompareRow = { label: "In the bag", cells: [{ now: n(held), after: n(held + 1), dir: 0 }] };
  return say(goodWords(id), 0, goodNotes(ram, rom, id), [have], ["Now", "After"]);
}

const outdoors = (ram: Uint8Array) => ram[OUTSIDE] !== 0 && ram[IN_CAVE] === 0;
const inCave = (ram: Uint8Array) => ram[IN_CAVE] !== 0;
const NOW = ["Now", "After"];
const NOTHING_HERE = "Does nothing here";

/** HP or MP given back, or the warning that nothing is. */
function refill(ram: Uint8Array, label: "HP" | "MP", least: number, most: number, wasted = "it would be wasted"): Answer {
  const [now, max] = [u16(ram, label === "HP" ? HP : MP), u16(ram, label === "HP" ? MAX_HP : MAX_MP)];
  if (now >= max) return say(`You are at full ${label}: ${wasted}`, -1);
  const [low, high] = [Math.min(max, now + least), Math.min(max, now + most)];
  const span = (a: number, b: number) => (a === b ? n(a) : `${n(a)} to ${n(b)}`);
  const row = { label, cells: [{ now: n(now), after: span(low, high), dir: 1 }] };
  return say(`Gives back ${span(low - now, high - now)} ${label}`, 1, [], [row], NOW);
}

/** The poison's cure: `strong` when it works on any. */
function cure(ram: Uint8Array, strong: boolean, wasted: string): Answer {
  if (!u16(ram, POISONED)) return say(`You are not poisoned: ${wasted}`, -1);
  if (ram[STRONG_POISON] && !strong) return say(`This poison is too strong for it: ${wasted}`, -1);
  return say("Cures your poison", 1);
}

/** Goods in the bag, used now and here. */
function useAnswer(ram: Uint8Array, t: Tables, id: number): Answer {
  const wasted = "it would be wasted";
  if (HEALS[id]) return refill(ram, "HP", HEALS[id], HEALS[id]);
  const mp = MAGICAL[id];
  if (mp) return refill(ram, "MP", mp[0], mp[1]);
  const raise = RAISES[id];
  if (raise) {
    const now = u16(ram, raise.at);
    const after = Math.min(raise.most, now + raise.by);
    const row = { label: raise.label, cells: [figure(now, after)] };
    return say(`${n(after - now)} more ${raise.label} for good`, after > now ? 1 : -1, id === DANEGELD ? [DANEGELD_NOTE] : [], [row], NOW);
  }
  if (id === CANDLE || id === LANTERN) return inCave(ram) && !ram[LIGHT] ? say(PLAIN[id]!, 1) : say(`No dark cave to light: ${wasted}`, -1);
  if (id === BALM || id === DIGOT) return cure(ram, id === DIGOT, wasted);
  if (id === STICK) return wornCurse(ram, t).length ? lifted(ram, t) : say("Nothing you wear is cursed");
  const here = id === GNOME ? inCave(ram) : id === POWDER ? ram[OUTSIDE] !== 0 : [WING, MIRROR, BROOCH].includes(id) ? outdoors(ram) : true;
  return here ? say(goodWords(id), 0, NOTES[id] ? [NOTES[id]] : []) : say(NOTHING_HERE);
}

type Way = "bolt" | "bolts" | "touch" | "all" | "quake" | "still";
/** How each battle book's magic strikes, as its own code has it ($18A6A to $19F8C). */
const WAYS: Way[] = [
  "bolt",
  "bolts",
  "bolt",
  "touch",
  "all",
  "bolt",
  "touch",
  "bolts",
  "touch",
  "touch",
  "touch",
  "still",
  "still",
  "quake",
];
/** Books whose figure grows by a 256th of INT, not a 16th. */
const SLOW_GROWTH = [3, 6, 8, 9, 10, 13];
/** Books whose shots turn towards an enemy ($1A152). */
const SEEKING = [1, 8];
const QUAKE_FRAMES = 72;
const STILL_FRAMES: Record<number, number> = { 11: 200, 12: 500 };
const WHAT: Record<Way, string> = {
  bolt: "one bolt",
  bolts: "each of 8",
  touch: "each touch",
  all: "to every foe",
  quake: "to every foe",
  still: "",
};
const [ARIES, EXTRIOS, INAUDIOS, LUMINOS, SANGUA, SANGUIA, SANGUIO, TOXIOS, SANGUIOS] = [14, 15, 16, 17, 18, 19, 20, 21, 22];
const HEALING = [SANGUA, SANGUIA, SANGUIO, SANGUIOS, TOXIOS];
const HELD_STILL = (id: number) => `Holds every enemy still for ${Math.floor(STILL_FRAMES[id]! / 60)} seconds`;

function damageOf(ram: Uint8Array, rom: Uint8Array, id: number): number {
  const each = u16(rom, DAMAGE + id * 2) + (u16(ram, INT) >> (SLOW_GROWTH.includes(id) ? 8 : 4));
  return WAYS[id] === "quake" ? each * QUAKE_FRAMES : each;
}
/** HP a healing book gives; null for all of it. */
const healed = (ram: Uint8Array, id: number) =>
  id === SANGUA || id === SANGUIA ? (id === SANGUA ? 50 : 180) + (u16(ram, INT) >> 3) : null;

/** What a book's spell does, in a line. */
function bookWords(ram: Uint8Array, rom: Uint8Array, t: Tables, book: Book): string {
  const { id, mp } = book;
  if (id < BATTLE_BOOKS) {
    const way = WAYS[id]!;
    if (way === "still") return HELD_STILL(id);
    const damage = damageOf(ram, rom, id);
    if (way === "touch") return `${n(damage)} damage over and over while it touches an enemy`;
    if (way === "quake") return `${n(damage)} damage in all to every enemy`;
    const times = wornIn(ram, t, SWORD) ? Math.floor(damage / Math.max(1, u16(ram, STR))) : 0;
    const worth = times > 1 ? `does as much as ${n(times)} hits of your sword` : `does ${n(damage)} damage`;
    return way === "all" ? `It ${worth}, to every enemy` : `${way === "bolt" ? "Its bolt" : "Each of 8 bolts"} ${worth}`;
  }
  const heal = healed(ram, id);
  if (id === ARIES) return "Takes you from the road to a town you have been to";
  if (id === EXTRIOS) return "Takes you out of a cave";
  if (id === INAUDIOS) return "No chance fights on the road for 30 steps";
  if (id === LUMINOS) return "Lights a dark cave until you leave it";
  if (id === TOXIOS) return "Cures poison";
  return heal === null ? `Gives back all your HP for ${mp} MP` : `Gives back ${n(heal)} HP for ${mp} MP`;
}
const ELEMENTS = 0x226c8;
/** The bit of an enemy's record that turns this book's harm to an eighth; the quake asks nobody. */
const elementOf = (rom: Uint8Array, id: number) => (WAYS[id] === "quake" || WAYS[id] === "still" ? -1 : rom[ELEMENTS + id]!);
/** Counted over the cartridge's 84 kinds of enemy met on the way: none, 72, 19 and 24 resist each element. */
const RESIST_WORDS: Record<number, string> = {
  0: "No enemy resists it",
  1: "Most enemies resist it and take an eighth",
  2: "Some enemies resist it and take an eighth",
  3: "Some enemies resist it and take an eighth",
};
/** Only the first of this book's shots carries its element. */
const ARGENTOS = 8;
const resistWords = (rom: Uint8Array, id: number): string[] => {
  const words = id === ARGENTOS ? "Some enemies resist a small part of it" : RESIST_WORDS[elementOf(rom, id)];
  return words ? [words] : [];
};

/** The battle book readied, where it is another one. */
const readiedBeside = (ram: Uint8Array, t: Tables, book: Book): Book | null => {
  const word = u16(ram, READIED);
  return word & WORN || (word & 0xff) === book.id || book.id >= BATTLE_BOOKS ? null : (t.books[word & 0xff] ?? null);
};

/** A book's figures beside those of the one readied; damage only where the two strike alike. */
function bookRows(ram: Uint8Array, rom: Uint8Array, t: Tables, book: Book): Pick<Answer, "heads" | "rows"> {
  const old = readiedBeside(ram, t, book);
  const plain = (after: number, now?: number): CompareCell => ({ now: now === undefined ? "" : n(now), after: n(after), dir: 0 });
  const more = (after: number, now?: number): CompareCell => (now === undefined ? plain(after) : figure(now, after));
  const casts = (b: Book) => Math.floor(u16(ram, MAX_MP) / Math.max(1, b.mp));
  const way = WAYS[book.id];
  const rows: CompareRow[] = [];
  if (way && way !== "still")
    rows.push({
      label: "Damage",
      what: WHAT[way],
      cells: [more(damageOf(ram, rom, book.id), old && WAYS[old.id] === way ? damageOf(ram, rom, old.id) : undefined)],
    });
  rows.push({ label: "MP", what: "a cast", cells: [plain(book.mp, old?.mp)] });
  rows.push({ label: "Casts", what: "at full MP", cells: [more(casts(book), old ? casts(old) : undefined)] });
  return { rows, heads: old ? [old.name, book.name] : [] };
}
const bookSub = (id: number) => (id < BATTLE_BOOKS ? "Battle magic" : HEALING.includes(id) ? "Healing magic" : "Magic for the way");

function bookAnswer(ram: Uint8Array, rom: Uint8Array, t: Tables, book: Book): Answer {
  const most = u16(ram, MAX_MP);
  const words = bookWords(ram, rom, t, book);
  const way = WAYS[book.id];
  const notes = [
    ...(SEEKING.includes(book.id) ? ["It seeks out an enemy by itself"] : []),
    ...resistWords(rom, book.id),
    ...(way ? ["Ready it with Magic, then press A in a fight"] : []),
    ...(wornCurse(ram, t).length ? ["No spell works while you wear a cursed piece"] : []),
  ];
  const table = bookRows(ram, rom, t, book);
  if (book.mp > most)
    return { ...say(`You cannot cast it yet: ${book.mp} MP, and you have ${most} at most`, -1, [words, ...notes]), ...table };
  const old = readiedBeside(ram, t, book);
  if (old && way !== "still" && WAYS[old.id] === way) {
    const by = damageOf(ram, rom, book.id) - damageOf(ram, rom, old.id);
    const each = way === "touch" ? "a touch" : "a bolt";
    return {
      ...say(`${n(Math.abs(by))} ${by > 0 ? "more" : "less"} damage ${each} than ${old.name}`, Math.sign(by), [words, ...notes]),
      ...table,
    };
  }
  return { ...say(words, 1, notes), ...table };
}

/** Anything not yet yours, with what the bag and the purse say of it. */
function newThing(
  ram: Uint8Array,
  rom: Uint8Array,
  t: Tables,
  kind: number,
  word: number,
  ask?: number,
): { title: string; sub: string; a: Answer } {
  const id = word & 0xff;
  const book = kind === BOOK ? t.books[id] : undefined;
  const piece = kind === KIT ? pieceOf(t, word) : null;
  let a: Answer;
  let [title, sub] = [t.goods[id]?.name ?? "", "Goods"];
  if (book) {
    a = bookAnswer(ram, rom, t, book);
    [title, sub] = [book.name, bookSub(id)];
    if (bag(ram, BOOK).some((w) => (w & 0xff) === id)) a = { ...a, verdict: "You have this book: a second adds nothing", tone: 0 };
  } else if (piece) {
    a = kitAnswer(ram, rom, t, piece, ask);
    [title, sub] = [piece.name, SLOTS[piece.slot]!];
  } else a = goodAnswer(ram, rom, id);
  if (bag(ram, kind).length >= FULL)
    a = {
      ...a,
      verdict: `You hold ${FULL} already, and no more fit: ${ask === undefined ? "drop" : "sell"} one first`,
      tone: -1,
      brief: [],
      notes: [a.verdict, ...a.notes],
    };
  return { title, sub, a };
}

/** A thing found: `kind` 0 goods, 1 a piece, 2 a book, as the game counts them. */
export function foundView(ram: Uint8Array, rom: Uint8Array | null, kind: number, word: number): SovCompare {
  const { title, sub, a } = newThing(ram, rom!, tablesOf(rom)!, kind, word);
  return view("found", title, sub, a);
}

function buyView(ram: Uint8Array, rom: Uint8Array, t: Tables, kind: number, word: number, ask: number): SovCompare {
  const { title, sub, a } = newThing(ram, rom, t, kind, word, ask);
  return view("buy", title, sub, a, cost(ram, ask));
}

/** What giving a thing up means: sold, or dropped for good. */
function sellView(ram: Uint8Array, rom: Uint8Array, t: Tables, kind: number, word: number, drop = false): SovCompare {
  const id = word & 0xff;
  const pays = sale(rom, kind, id);
  const money = drop ? {} : gain(ram, pays);
  const as = drop ? "drop" : "sell";
  const last = drop ? [`Gone for good: a shop pays ${n(pays)} for it`] : [];
  const here = drop ? undefined : stockOf(ram, rom, kind).find((s) => (s.word & 0xff) === id);
  const again = here ? [`This shop asks ${n(here.price)} for one`] : [];
  if (kind === KIT) {
    const p = pieceOf(t, word)!;
    const sub = SLOTS[p.slot]!;
    const old = wornIn(ram, t, p.slot);
    if (word & WORN) {
      if (p.cursed)
        return view(
          as,
          p.name,
          sub,
          say("The shop will not take it: worn and cursed", -1, ["A church lifts the curse, then it can be sold"]),
        );
      return view(as, p.name, sub, { ...change(ram, t, p.slot, null), notes: again }, money);
    }
    if (p.cursed) return view(as, p.name, sub, say("Cursed: better sold than worn", 1), money);
    const c = change(ram, t, p.slot, p);
    if (p.value > (old?.value ?? 0))
      return view(
        as,
        p.name,
        sub,
        { ...c, verdict: `It is better than what you wear: ${lower(c.verdict)}`, tone: -1, brief: [], notes: again },
        money,
      );
    return view(as, p.name, sub, say("You do not wear it: you lose nothing by it", 0, again), money);
  }
  if (kind === BOOK) {
    const book = t.books[id]!;
    const twice = bag(ram, BOOK).filter((w) => (w & 0xff) === id).length > 1;
    const a = twice ? say("You keep the other one") : say("You lose this spell", -1, [bookWords(ram, rom, t, book), ...again, ...last]);
    return view(as, book.name, bookSub(id), a, money);
  }
  const name = t.goods[id]?.name ?? "";
  if (word & KEPT)
    return view(
      as,
      name,
      "Goods",
      say(drop ? "It cannot be dropped: your quest needs it" : "The shop will not take it: your quest needs it", -1),
    );
  return view(as, name, "Goods", say(goodWords(id), 0, [...again, ...last]), money);
}

/** What a book does in a few words, for a list of them. */
function shortWords(ram: Uint8Array, rom: Uint8Array, id: number): string {
  if (id < BATTLE_BOOKS) {
    const way = WAYS[id]!;
    if (way === "still") return `stops foes ${Math.floor(STILL_FRAMES[id]! / 60)} seconds`;
    const damage = n(damageOf(ram, rom, id));
    return way === "bolt"
      ? `bolt of ${damage}`
      : way === "bolts"
        ? `8 bolts of ${damage}`
        : way === "touch"
          ? `${damage} a touch`
          : `${damage} to all`;
  }
  const plain: Record<number, string> = {
    [ARIES]: "to a town",
    [EXTRIOS]: "out of a cave",
    [INAUDIOS]: "no fights, 30 steps",
    [LUMINOS]: "lights a cave",
    [TOXIOS]: "cures poison",
  };
  const heal = healed(ram, id);
  return plain[id] ?? (heal === null ? "all HP" : `${n(heal)} HP back`);
}
/** Every book of this shop at once. */
const bookList = (ram: Uint8Array, rom: Uint8Array, t: Tables, stock: { word: number; price: number }[]): CompareRow[] =>
  stock.map((s) => {
    const book = t.books[s.word & 0xff]!;
    const have = bag(ram, BOOK).some((w) => (w & 0xff) === book.id);
    return {
      label: book.name,
      what: have ? "you have it" : `${n(s.price)} kims`,
      cells: [
        { now: "", after: n(book.mp), dir: 0 },
        { now: "", after: shortWords(ram, rom, book.id), dir: 0 },
      ],
    };
  });

const box = (row: number, count: number, x: number, width: number): ListPlace => ({
  row: { x: x + 8, y: 28 + 16 * row, width: width - 16, height: 16 },
  list: { x, y: 16, width, height: 16 * count + 24 },
});
/** The place of a shop's stock, and of any list of what the hero holds. */
const stockPlace = (row: number, count: number) => box(row, count, 80, 208);
const bagPlace = (row: number, count: number) => box(row, count, 120, 176);

const SHOPS = ["Goods", "Weapons and armour", "Magic"];
/** At the counter with nothing under the cursor: the purse, and what here beats all that is worn or held. */
function idle(ram: Uint8Array, rom: Uint8Array, t: Tables, kind: number): SovCompare {
  const stock = stockOf(ram, rom, kind);
  const top =
    kind === KIT
      ? best(
          ram,
          t,
          stock.map((s) => pieceOf(t, s.word)!),
        )
      : [];
  const mine = bag(ram, KIT)
    .flatMap((w) => pieceOf(t, w) ?? [])
    .filter((p) => !p.cursed);
  const better = top.filter((p) => !mine.some((m) => m.slot === p.slot && m.value >= p.value));
  const have = kims(ram);
  if (kind === BOOK && stock.length)
    return view(
      "idle",
      SHOPS[kind]!,
      "",
      { ...say("Pick one to see it beside what you have"), rows: bookList(ram, rom, t, stock), heads: ["MP", "Does"] },
      { price: `${n(have)} kims`, layout: "many" },
    );
  const asked = (p: Piece) => stock.find((s) => (s.word & 0xff) === p.id)!.price;
  const rows = better.map((p): CompareRow => {
    const row = change(ram, t, p.slot, p).rows.find((r) => r.what)!;
    return { label: p.name, what: `${n(asked(p))} kims`, cells: row.cells };
  });
  const can = better.filter((p) => asked(p) <= have);
  const verdict =
    kind !== KIT
      ? "Pick something to see what it does"
      : !rows.length
        ? "Nothing here beats what you have"
        : !can.length
          ? `The best here, but you cannot pay for ${rows.length > 1 ? "any" : "it"} yet`
          : can.length < rows.length
            ? `The best here: you can pay for ${can.map((p) => p.name).join(" or ")}`
            : better.reduce((sum, p) => sum + asked(p), 0) > have
              ? "The best here for you, but you cannot pay for all"
              : "The best here for you";
  const notes = rows.length ? ["Each alone: damage a hit for a sword, HP blocked a hit for the rest"] : [];
  return view("idle", SHOPS[kind]!, "", say(verdict, can.length ? 1 : 0, notes, rows, rows.length ? NOW : []), {
    price: `${n(have)} kims`,
  });
}

/** The keeper of Malaga's item shop, until he has had his way ($1B4A4, $1BA44): another conversation than any other shop's. */
const [MALAGA, THEFT_STEPS, ROBBED, REPAID] = [7, [0x2d, 0x34], 0xc755, 0xc757];
const theft = (ram: Uint8Array): SovCompare =>
  view(
    "idle",
    "Beware",
    "",
    say("He takes every sword and every kim you have, whatever you buy", -1, [
      "Spend your kims elsewhere first: armour and books are safe",
      "It leads to a better sword, much later in the story",
    ]),
    { price: `${n(kims(ram))} kims` },
  );

const [ASKED, STOCK_LIST, STOCK_YES, SELL_LIST, SELL_TYPED, SELL_YES, SHOP_LAST] = [0x06, 0x0c, 0x0d, 0x13, 0x14, 0x15, 0x17];
const INN_STEPS = [0x1c, 0x1d, 0x1e];
const [CHURCH_MENU, LIFT_STEPS, CURE_STEPS] = [0x22, [0x25, 0x26, 0x27], [0x28, 0x29, 0x2a]];

function talk(ram: Uint8Array, rom: Uint8Array, t: Tables): SovCompare | null {
  const step = u16(ram, SHOP_STEP);
  const town = u16(ram, TOWN);
  if (town === MALAGA && step >= THEFT_STEPS[0]! && step <= THEFT_STEPS[1]! && !ram[ROBBED] && !ram[REPAID]) return theft(ram);
  if (step >= ASKED && step <= SHOP_LAST) {
    const kind = u16(ram, SHOP_KIND);
    if (kind > BOOK) return null;
    const line = u16(ram, SHOP_LINE);
    if (step === STOCK_LIST || step === STOCK_YES) {
      const count = u16(ram, STOCK_COUNT);
      const thing = stockOf(ram, rom, kind)[line];
      const word = u16(ram, STOCK + line * 2);
      if (!thing || line >= count || thing.word !== word) return null;
      return { ...buyView(ram, rom, t, kind, word, thing.price), place: stockPlace(line, count) };
    }
    if (step === SELL_LIST || step === SELL_TYPED || step === SELL_YES) {
      const held = bag(ram, kind);
      return line < held.length ? { ...sellView(ram, rom, t, kind, held[line]!), place: bagPlace(line, held.length) } : null;
    }
    return idle(ram, rom, t, kind);
  }
  if (town >= SERVICE_TOWNS) return null;
  // The second town's inn has a price of its own until its story is done.
  if (INN_STEPS.includes(step) && !(town === 2 && !ram[0xc77c])) return rest(ram, rom, town);
  const line = step === CHURCH_MENU ? u16(ram, CHURCH_LINE) : LIFT_STEPS.includes(step) ? 0 : CURE_STEPS.includes(step) ? 1 : -1;
  if (line === 0) return lift(ram, rom, t, town);
  if (line === 1) return balm(ram, rom, town);
  return null;
}

function rest(ram: Uint8Array, rom: Uint8Array, town: number): SovCompare {
  const rows = (
    [
      ["HP", HP, MAX_HP],
      ["MP", MP, MAX_MP],
    ] as const
  ).map(([label, now, most]) => ({
    label,
    cells: [figure(u16(ram, now), u16(ram, most))],
  }));
  const gains = rows.some((r) => r.cells[0]!.dir > 0);
  const notes = u16(ram, POISONED) ? ["A night does not cure poison: the church does"] : [];
  const a = gains ? say("All your HP and MP back", 1, notes, rows, NOW) : say("You are rested already: nothing to gain", 0, notes);
  return view("rest", "A night at the inn", "", a, cost(ram, price(rom, INN + town * 4)));
}

/** STR and AC with the curses gone. The cartridge takes an empty place for a cursed one and adds 256 STR for it ($1CE20). */
function lifted(ram: Uint8Array, t: Tables): Answer {
  const cursed = wornCurse(ram, t);
  const empty = [SWORD, SHIELD, ARMOUR].filter((slot) => !wornIn(ram, t, slot)).length;
  const loss = (sword: boolean) => cursed.filter((p) => (p.slot === SWORD) === sword).reduce((sum, p) => sum + p.value, 0);
  const [str, ac] = [u16(ram, STR), u16(ram, AC)];
  const [strAfter, acAfter] = [(str - loss(true) + 256 * empty) & 0xffff, (ac - loss(false)) & 0xffff];
  const sword = cursed.some((p) => p.slot === SWORD);
  // The figure is the game's; what an empty place adds is no reason to seek it, so no green arrow.
  const strCell = figure(str, strAfter);
  const rows: CompareRow[] = [
    ...(sword ? [{ label: "Damage", what: "a hit", cells: [{ now: n(str), after: "none", dir: -1 }] }] : []),
    ...(strAfter !== str ? [{ label: "STR", cells: [{ ...strCell, dir: Math.min(0, strCell.dir) }] }] : []),
    ...(acAfter !== ac ? [{ label: "AC", cells: [figure(ac, acAfter)] }] : []),
  ];
  const many = cursed.length > 1;
  const off = `${cursed.map((p) => p.name).join(" and ")} ${many ? "come" : "comes"} off`;
  const again = "our spells work again";
  const bagged = many ? "They stay in your bag, still cursed: sell them" : "It stays in your bag, still cursed: sell it";
  return sword
    ? say(`${off}: you cannot strike until you wear a sword`, 0, [`Y${again}`, bagged], rows, NOW)
    : say(`${off} and y${again}`, 1, [bagged], rows, NOW);
}

function lift(ram: Uint8Array, rom: Uint8Array, t: Tables, town: number): SovCompare {
  if (!wornCurse(ram, t).length) return view("church", "Lift the curse", "", say("Nothing you wear is cursed"));
  return view("church", "Lift the curse", "", lifted(ram, t), cost(ram, price(rom, LIFTING + town * 4)));
}
function balm(ram: Uint8Array, rom: Uint8Array, town: number): SovCompare {
  if (!u16(ram, POISONED)) return view("church", "Cure the poison", "", say("You are not poisoned"));
  return view("church", "Cure the poison", "", cure(ram, false, "the kims would be lost"), cost(ram, price(rom, CURING + town * 4)));
}

const [ITEM_DROP, ITEM_DROP_YES, ITEM_USE] = [5, 6, 9];
function items(ram: Uint8Array, rom: Uint8Array, t: Tables): SovCompare | null {
  const step = u16(ram, ITEM_STEP);
  const [held, line] = [bag(ram, GOODS), u16(ram, ITEM_LINE)];
  const word = held[line];
  if (word === undefined || ![ITEM_DROP, ITEM_DROP_YES, ITEM_USE].includes(step)) return null;
  const place = bagPlace(line, held.length);
  if (step !== ITEM_USE) return { ...sellView(ram, rom, t, GOODS, word, true), place };
  return { ...view("use", t.goods[word & 0xff]?.name ?? "", "Use now", useAnswer(ram, t, word & 0xff)), place };
}

const [BOOK_DROP, BOOK_DROP_YES, CAST, READY, READY_YES] = [4, 5, 7, 13, 14];
function magic(ram: Uint8Array, rom: Uint8Array, t: Tables): SovCompare | null {
  const step = u16(ram, MAGIC_STEP);
  const [held, line] = [bag(ram, BOOK), u16(ram, BOOK_LINE)];
  const book = held[line] === undefined ? undefined : t.books[held[line]! & 0xff];
  if (!book || ![BOOK_DROP, BOOK_DROP_YES, CAST, READY, READY_YES].includes(step)) return null;
  const place = bagPlace(line, held.length);
  if (step === BOOK_DROP || step === BOOK_DROP_YES) return { ...sellView(ram, rom, t, BOOK, held[line]!, true), place };
  if (step === CAST) return { ...view("cast", book.name, bookSub(book.id), castAnswer(ram, rom, t, book)), place };
  const a =
    book.id >= BATTLE_BOOKS
      ? say("Not for a fight: choose Cast", 0, [bookWords(ram, rom, t, book)])
      : held[line]! & WORN
        ? { ...bookAnswer(ram, rom, t, book), verdict: "Ready now", tone: 0 }
        : bookAnswer(ram, rom, t, book);
  return { ...view("ready", book.name, bookSub(book.id), a), place };
}

/** A spell cast from the menu, now and here. MP is taken before the game looks whether the spell can work. */
function castAnswer(ram: Uint8Array, rom: Uint8Array, t: Tables, book: Book): Answer {
  const { id, mp } = book;
  const have = u16(ram, MP);
  if (id < BATTLE_BOOKS) return say("Only for fights: choose Ready, then press A in a fight", 0, [bookWords(ram, rom, t, book)]);
  if (wornCurse(ram, t).length) return say("No spell works while you wear a cursed piece", -1, ["A church lifts the curse"]);
  if (mp > have) return say(`Not enough MP: it takes ${mp}, and you have ${have}`, -1);
  const lost = "the MP would be lost";
  const spent: CompareRow = { label: "MP", cells: [figure(have, have - mp)] };
  let a: Answer;
  if (id === TOXIOS) a = cure(ram, false, lost);
  else if (HEALING.includes(id)) {
    const heal = healed(ram, id) ?? 0xffff;
    a = refill(ram, "HP", heal, heal, lost);
  } else {
    const here = id === LUMINOS ? inCave(ram) && !ram[LIGHT] : id === EXTRIOS ? inCave(ram) : outdoors(ram);
    a = here ? say(bookWords(ram, rom, t, book), 1) : say(`Not here: ${lost}`, -1);
  }
  return { ...a, rows: [...a.rows, spent], heads: NOW };
}

const [PUT_ON_SLOT, PUT_ON, REMOVE_SLOT] = [2, 3, 5];
function equip(ram: Uint8Array, t: Tables): SovCompare | null {
  const step = u16(ram, EQUIP_STEP);
  const slot = u16(ram, EQUIP_SLOT);
  if (slot > ARMOUR) return null;
  const old = wornIn(ram, t, slot);
  const sub = SLOTS[slot]!;
  const stays = say(`The ${old?.name} you wear is cursed and stays on`, -1, ["A church lifts the curse"]);
  if (step === PUT_ON) {
    const [line, count] = [u16(ram, EQUIP_LINE), Math.min(FULL, u16(ram, EQUIP_COUNT))];
    const p = line < count ? pieceOf(t, u16(ram, EQUIP_LIST + line * 2)) : null;
    if (!p) return null;
    const a =
      old?.cursed && old.id !== p.id
        ? stays
        : old?.id === p.id
          ? say("You wear it now", 0, traits(p))
          : withCurse({ ...change(ram, t, slot, p), notes: traits(p) }, p);
    return { ...view("equip", p.name, sub, a), place: bagPlace(line, count) };
  }
  if (step === REMOVE_SLOT) {
    const a = !old ? say("Nothing worn here") : old.cursed ? stays : change(ram, t, slot, null);
    return view("equip", old ? `Take off ${old.name}` : sub, sub, a);
  }
  if (step !== PUT_ON_SLOT) return null;
  const mine = bag(ram, KIT).flatMap((w) => pieceOf(t, w) ?? []);
  const top = best(ram, t, mine).find((p) => p.slot === slot);
  const [any, cursed] = [mine.some((p) => p.slot === slot), mine.some((p) => p.slot === slot && p.cursed)];
  const a = old?.cursed
    ? stays
    : top
      ? { ...change(ram, t, slot, top), notes: [`${top.name} is the best in your bag`] }
      : say(
          old
            ? `You wear the best ${cursed ? "without a curse" : "you have"}`
            : cursed
              ? "Only a cursed one in your bag"
              : any
                ? "Nothing in your bag is better than none"
                : "You have none",
        );
  return view("equip", sub, old ? `Now ${old.name}` : "None worn", a);
}

/** What stands in an open chest, or lies on the ground, before it is taken. */
function chest(ram: Uint8Array, rom: Uint8Array): SovCompare | null {
  if (!ram[OUTSIDE] || !ram[CHEST] || !ram[OPENED] || !ram[INSIDE]) return null;
  // The lid is still going up.
  if (u16(ram, MENU) === 5 && u16(ram, CHOICE) === OPEN && u16(ram, OPEN_STEP) === 5) return null;
  const kind = u16(ram, REWARD_KIND);
  return kind <= BOOK ? foundView(ram, rom, kind, u16(ram, REWARD)) : null;
}

/** What the game asks right now, or null when it asks nothing of this kind. */
export function compareView(ram: Uint8Array, rom: Uint8Array | null | undefined): SovCompare | null {
  const t = tablesOf(rom);
  if (!t || !rom || !playing(ram)) return null;
  if (u16(ram, MENU) === 5) {
    const choice = u16(ram, CHOICE);
    const asked =
      choice === TALK
        ? talk(ram, rom, t)
        : choice === ITEM
          ? items(ram, rom, t)
          : choice === MAGIC
            ? magic(ram, rom, t)
            : choice === EQUIP
              ? equip(ram, t)
              : null;
    if (asked) return asked;
  }
  return chest(ram, rom);
}

/** Frames a gain stays up once the hero can walk again (it goes at once when he does). */
export const FREE_FRAMES = 480;
const GROWN: [string, number][] = [
  ["Max HP", MAX_HP],
  ["Max MP", MAX_MP],
  ["STR", STR],
  ["AC", AC],
  ["INT", INT],
  ["DEX", DEX],
  ["LUK", LUK],
];
interface Standing {
  level: number;
  figures: number[];
}

/** Watches for a thing given or found and a level gained; each shows until the hero walks on. */
export class GainWatch {
  private last: { place: string; menu: number; now: Standing; held: number[][] } | null = null;
  private from: Standing | null = null;
  private thing: { kind: number; word: number } | null = null;
  private until: number | null = null;

  /** Time jumped, or no game: what was seen before says nothing of now. */
  clear(): void {
    this.last = null;
    this.drop();
  }
  /** The player tapped the table of a level gained away. */
  levelSeen(): void {
    this.from = null;
  }
  private drop(): void {
    this.from = null;
    this.thing = null;
    this.until = null;
  }

  look(frame: number | undefined, ram: Uint8Array, rom: Uint8Array | null | undefined): SovCompare | null {
    const t = tablesOf(rom);
    if (!t || !rom || !playing(ram) || !u16(ram, MAX_HP)) {
      this.clear();
      return null;
    }
    const now: Standing = { level: u16(ram, LEVEL), figures: GROWN.map(([, at]) => u16(ram, at)) };
    const held = [GOODS, KIT, BOOK].map((kind) => bag(ram, kind).map((w) => w & 0xff));
    // The step in a town, the square outside, and the way he faces.
    const place = [0xc606, 0xc608, 0xc60c, 0xc556, 0xc662, 0xc664, 0xc666, 0xc668].map((a) => u16(ram, a)).join();
    const last = this.last;
    const menu = u16(ram, MENU);
    this.last = { place, menu, now, held };
    if (!last) return null;
    // He walks on; or, with a level on show, he opens the menu.
    if (last.place !== place || (this.from && menu && !last.menu)) this.drop();
    if (now.level > last.now.level) {
      this.from ??= last.now;
      this.thing = null;
      this.until = null;
    }
    const shopping = u16(ram, MENU) === 5 && u16(ram, CHOICE) === TALK && u16(ram, SHOP_STEP) >= ASKED && u16(ram, SHOP_STEP) <= SHOP_LAST;
    if (!shopping)
      held.forEach((ids, kind) => {
        const count = (list: number[], id: number) => list.filter((x) => x === id).length;
        const id = ids.find((x) => count(ids, x) > count(last.held[kind]!, x));
        if (id === undefined) return;
        this.drop();
        this.thing = { kind, word: bag(ram, kind).find((w) => (w & 0xff) === id)! };
      });
    if (!this.from && !this.thing) return null;
    if (frame !== undefined && !u16(ram, MENU) && ![0x0f, 0x10].includes(u16(ram, STATE))) {
      this.until ??= frame + FREE_FRAMES;
      if (frame > this.until) this.drop();
    }
    if (this.from) return levelView(this.from, now);
    const thing = this.thing;
    // Put on, sold, used or dropped: the choice is made.
    if (!thing || !bag(ram, thing.kind).includes(thing.word)) return null;
    // As it stood before it came: the bag holds it now.
    const before = ram.slice();
    const at = BAGS[thing.kind]!;
    const rest = bag(ram, thing.kind);
    rest.splice(rest.indexOf(thing.word), 1);
    before.set(
      [rest.length, ...rest].flatMap((w) => [w >> 8, w & 0xff]),
      at,
    );
    return foundView(before, rom, thing.kind, thing.word);
  }
}

function levelView(from: Standing, now: Standing): SovCompare {
  const by = (label: string) => {
    const i = GROWN.findIndex(([l]) => l === label);
    return now.figures[i]! - from.figures[i]!;
  };
  const rows = GROWN.map(([label], i) => ({ label, cells: [figure(from.figures[i]!, now.figures[i]!)] }));
  const more = blocks(now.figures[3]!) - blocks(from.figures[3]!);
  // A level cuts STR back to the game's most, a worn sword included.
  const told = (label: string, what: string) => `${n(Math.abs(by(label)))} ${by(label) < 0 ? "less" : "more"} ${what}`;
  const verdict = `${told("STR", "damage a hit")}, ${told("Max HP", "HP")}`;
  const notes = more ? [`Blocks ${n(Math.abs(more))} HP ${more > 0 ? "more" : "less"} of each hit`] : [];
  return view(
    "level",
    "Level gained",
    `Level ${from.level + 1} to ${now.level + 1}`,
    say(verdict, by("STR") < 0 ? 0 : 1, notes, rows, ["Before", "Now"]),
  );
}

const [BATTLE, FOE_KIND, FOES_LEFT, FOE_LIST, BOSS_KIND] = [[0x0f, 0x10], 0xc68a, 0xc682, 0xcc14, 0xc534];
const BOSS = [0x21, 0x22];
/** The great foes by the game's number ($C534): name, HP, harm of a hit, and where their HP stands ($B7C4). */
const BOSSES: [name: string, hp: number, hit: number, at: number[]][] = [
  ["Blue Dragon", 1000, 50, [0xcc14]],
  ["Grey Cyclops", 1500, 72, [0xcc14]],
  ["Blue Demon", 2800, 60, [0xcc1c, 0xcc20]],
  ["Demon of Asti's Cave", 3500, 100, [0xcc1c, 0xcc20]],
  ["Necromancer", 2500, 100, [0xcc14]],
  ["Dark Demon", 6500, 180, [0xcc14]],
  ["Blood Demon", 7000, 200, [0xcc14]],
  ["Gray Demon", 7000, 200, [0xcc14]],
  ["Gold Dragon", 5000, 390, [0xcc14]],
  ["Red Dragon", 5000, 470, [0xcc14]],
  ["Red Cyclops", 9999, 200, [0xcc14]],
  ["Red Demon", 7500, 180, [0xcc1c, 0xcc20]],
  ["Tsarkon", 5000, 120, [0xcc14]],
  ["Tsarkon's true form", 0, 140, []],
];

export interface FoeLine {
  name: string;
  hp: number;
  /** Hits of the sword to fell it from full; null without a sword. */
  hits: number | null;
  /** What its hit takes from you now. */
  takes: number;
  exp: number;
  kims: number;
}
export interface SpellLine {
  name: string;
  damage: number;
  what: string;
  mp: number;
  resisted: boolean;
  /** Fewer MP than it asks. */
  short: boolean;
  readied: boolean;
}
export interface FightView {
  /** A fight now, or the foes of this stretch of road or cave. */
  now: boolean;
  boss: boolean;
  foe: FoeLine | null;
  /** HP of each one still standing, and of how many. */
  standing: number[];
  spells: SpellLine[];
  around: FoeLine[];
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  cursed: boolean;
}

/** A foe's strength against yours, as the game reckons a hit either way. */
function foeLine(ram: Uint8Array, t: Tables, f: Pick<Foe, "name" | "hp" | "hit" | "exp" | "kims">): FoeLine {
  return {
    name: f.name,
    hp: f.hp,
    hits: wornIn(ram, t, SWORD) ? Math.ceil(f.hp / Math.max(1, u16(ram, STR))) : null,
    takes: Math.max(1, f.hit - blocks(u16(ram, AC))),
    exp: f.exp,
    kims: f.kims,
  };
}

export function fightView(ram: Uint8Array, rom: Uint8Array | null | undefined, atlas: Atlas): FightView | null {
  const t = tablesOf(rom);
  if (!t || !rom || !playing(ram)) return null;
  const state = u16(ram, STATE);
  const figures = {
    hp: u16(ram, HP),
    maxHp: u16(ram, MAX_HP),
    mp: u16(ram, MP),
    maxMp: u16(ram, MAX_MP),
    cursed: wornCurse(ram, t).length > 0,
  };
  const none = { boss: false, foe: null, standing: [], spells: [], around: [] };
  if (BOSS.includes(state)) {
    const [name, hp, hit, at] = BOSSES[u16(ram, BOSS_KIND)] ?? BOSSES[0]!;
    // Before its first frame the fight's figures are not set.
    const standing = at.map((p) => u16(ram, u16(ram, p + 2) + 0x28)).map((v) => (v > hp ? 0 : v));
    return { ...figures, ...none, now: true, boss: true, foe: foeLine(ram, t, { name, hp, hit, exp: 0, kims: 0 }), standing };
  }
  if (BATTLE.includes(state)) {
    const foe = atlas.foes[u16(ram, FOE_KIND)];
    if (!foe) return null;
    const standing: number[] = [];
    // Eight places, three records each; a foe stands while both marks and its HP last ($1A0A8).
    for (let i = 0, a = u16(ram, FOE_LIST + 2); i < 8; i++) {
      const hp = u16(ram, a + 0x28);
      if ((ram[a]! & 0xc0) === 0xc0 && hp > 0 && hp <= foe.hp) standing.push(hp);
      for (let k = 0; k < 3; k++) a = (a + ram[a + 1]!) & 0xffff;
    }
    const left = u16(ram, FOES_LEFT) + 1;
    const spells = bag(ram, BOOK).flatMap((word): SpellLine[] => {
      const book = t.books[word & 0xff];
      const way = book && book.id < BATTLE_BOOKS ? WAYS[book.id]! : "still";
      if (!book || way === "still") return [];
      const resisted = ((foe.resists >> elementOf(rom, book.id)) & 1) === 1 && way !== "quake" && book.id !== ARGENTOS;
      const damage = damageOf(ram, rom, book.id);
      return [
        {
          name: book.name,
          damage: resisted ? damage >> 3 : damage,
          what: WHAT[way],
          mp: book.mp,
          resisted,
          short: book.mp > figures.mp,
          readied: (word & WORN) !== 0,
        },
      ];
    });
    spells.sort((a, b) => b.damage - a.damage);
    return { ...figures, ...none, now: true, foe: foeLine(ram, t, foe), standing: standing.slice(0, Math.max(left, 0)), spells };
  }
  if (!ram[OUTSIDE]) return { ...figures, ...none, now: false };
  const ids = ram[IN_CAVE] ? atlas.caves[u16(ram, 0xc556)] : atlas.roads[u16(ram, 0xc668) * 16 + u16(ram, 0xc666)];
  return { ...figures, ...none, now: false, around: (ids ?? []).map((id) => foeLine(ram, t, atlas.foes[id]!)) };
}
