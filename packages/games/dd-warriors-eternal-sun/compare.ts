// Before and after, at the moment of a choice: what a thing in a shop or a find would change for
// each of the party, by the cartridge's own rules (rules.ts). Pure: ROM and one work-RAM snapshot in.
//
// At a shop's counter the game keeps its stock at $FF1000 (32 item numbers) with the prices at
// $FF1020 (32 words), and what the party can sell at $FF1060 with the prices at $FF1080: the bags of
// the living, eight to a member. $FFA91C is the choice in the shop's menu (0 buy, 1 sell), $FFA3AE
// is $0500 while the hand is on the grid, and the hand's place is at $FFA3B4 and $FFA3B6: three cells
// a step from $90 across and from $E8 down, eight to a row. $FF10C4 is the party's gold in one sum.
// The record's own armour class (+$67) is only brought up to date when the game looks, so it is
// worked out here from the bag.
//
// A shop opens when the party steps into the square of its keeper: the list at $D3E4 (five words a
// place: top, bottom, left, right, and a word with the story's last step and the speaker's number)
// is searched with the party's place at $FF914C and $FF914E, and speakers 0 to 2 are the armour,
// weapon and magic shops ($D360). On its menu (Buy, Sell, Leave) $FFA3AE is 0 and the hand stands
// at $B8 down and at one of the three places across at $C4E8; leaving sets $FFA3AE to $0500 and the
// hand to 1 across ($C4AC).

import { u16, u32 } from "../shared/bytes.ts";
import { CLASS, CLASSES, HP, HP_MAX, LEVEL, MEMBERS, NAME, PARTY, RECORD_BYTES } from "./panels.ts";
import { Class, Kind, RING_OF_PROTECTION, rules } from "./rules.ts";
import type { Attack, Rules } from "./rules.ts";

export const BAG = 0x2c;
export const BAG_SLOTS = 8;
export const HANDS = 0x1e;
export const PREPARED = 0x34;
export const PREPARED_SLOTS = 30;
const STRENGTH = 0x52;
const DEXTERITY = 0x55;
const STORY = 0x8f3e;
const SPEAKS = 0x8f44;
const WALKING = 0x8f45;
const STOCK = 0x1000;
const PRICES = 0x1020;
const SELLING = 0x1060;
const SELL_PRICES = 0x1080;
const PARTY_GOLD = 0x10c4;
const MENU_CHOICE = 0xa91c;
const ON_GRID = 0xa3ae;
const HAND_X = 0xa3b4;
const HAND_Y = 0xa3b6;
const PLACE_X = 0x914c;
const PLACE_Y = 0x914e;
const SPEAKERS = 0xd3e4;

export interface Member {
  /** Which of the four records, 0 to 3. */
  slot: number;
  name: string;
  cls: number;
  level: number;
  alive: boolean;
  strength: number;
  dexterity: number;
  bag: number[];
  hands: number[];
  prepared: number[];
}

/** The party's records as the rules need them; a record with no name, class or hit points to have is left out. */
export function members(ram: Uint8Array): Member[] {
  const out: Member[] = [];
  for (let i = 0; i < MEMBERS; i++) {
    const at = PARTY + i * RECORD_BYTES;
    const cls = ram[at + CLASS] & 7;
    let name = "";
    for (let k = 0; k < 16 && ram[at + NAME + k] >= 32 && ram[at + NAME + k] < 127; k++) name += String.fromCharCode(ram[at + NAME + k]);
    name = name.trim();
    if (!name || !CLASSES[cls] || !ram[at + HP_MAX]) continue;
    out.push({
      slot: i,
      name,
      cls,
      level: ram[at + LEVEL] & 15,
      alive: ram[at + HP] > 0,
      strength: ram[at + STRENGTH],
      dexterity: ram[at + DEXTERITY],
      bag: Array.from(ram.subarray(at + BAG, at + BAG + BAG_SLOTS)),
      hands: [ram[at + HANDS], ram[at + HANDS + 1]],
      prepared: Array.from(ram.subarray(at + PREPARED, at + PREPARED + PREPARED_SLOTS)).filter(Boolean),
    });
  }
  return out;
}

export interface Figure {
  label: string;
  now: string;
  after: string;
  /** True for better, false for worse, null for the same or for what cannot be weighed. */
  better: boolean | null;
}
export interface CardRow {
  name: string;
  /** Said beside or in place of figures: it cannot be used, changes nothing, or reaches further. */
  note: string;
  figures: Figure[];
}
export interface Card {
  kind: "buy" | "sell" | "found";
  /** The shop's own name, or "" for a find and for a shop that cannot be told. */
  place: string;
  item: string;
  /** In gold; null for a find. */
  price: number | null;
  gold: number | null;
  rows: CardRow[];
  /** The plain answer, then anything worth knowing beside it. */
  lines: string[];
}

/** Said once on a card that shows an armour class. */
export const LOWER_IS_BETTER = "A lower AC is harder to hit.";
const FAR = "Hits from a distance";

const range = (a: Attack) => `${a.least}-${a.most}`;
const signed = (n: number) => (n >= 0 ? "+" : "") + n;
const middle = (a: Attack) => a.least + a.most;
/** The weapon a member fights with: the first hand that holds one. */
const held = (r: Rules, m: Member) => m.hands.find((h) => r.isWeapon(h)) ?? 0;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const better = (after: number, now: number) => (after === now ? null : after > now);

interface Gain {
  row: CardRow;
  /** How much better, in the item's own measure; 0 for none, below 0 for harm. */
  by: number;
  say: string;
}

/** A member's armour class and what the weapon in hand does, with a given bag. */
function standing(r: Rules, m: Member, bag: number[]) {
  const have = held(r, m);
  return { ac: r.armourClass(m.cls, m.dexterity, bag), blow: have ? r.attack(m.strength, have, bag) : null };
}

/**
 * One member's row for a thing they might carry. A weapon is set against the weapon in hand; a suit,
 * a shield or a worn thing against the bag without it. `bag` is the member's bag before the thing.
 */
function rowFor(r: Rules, m: Member, bag: number[], id: number): Gain {
  const it = r.item(id);
  const row: CardRow = { name: m.name, note: "", figures: [] };
  if (!r.mayUse(id, m.cls)) {
    // The magic shop leaves its warning out for a thief of level 10 ($C88A); nobody has seen him use
    // what he buys there, so the card keeps to the rule that says who may.
    return { row: { ...row, note: "Cannot use it" }, by: 0, say: "" };
  }
  if (it.dice[0]) {
    const have = held(r, m);
    const after = r.attack(m.strength, id, bag);
    if (!have) {
      row.note = it.ranged ? FAR : "";
      row.figures.push(
        { label: "To hit", now: "-", after: signed(after.add), better: true },
        { label: "Damage", now: "-", after: range(after), better: true },
      );
      return { row, by: middle(after), say: `damage ${range(after)}` };
    }
    const now = r.attack(m.strength, have, bag);
    if (r.item(have).ranged !== it.ranged) {
      // One reaches across the field and the other does not: the figures are shown, and nothing is called better.
      row.note = it.ranged ? FAR : "For the hand";
      if (after.add !== now.add) row.figures.push({ label: "To hit", now: signed(now.add), after: signed(after.add), better: null });
      if (after.least !== now.least || after.most !== now.most)
        row.figures.push({ label: "Damage", now: range(now), after: range(after), better: null });
      return { row, by: 0, say: "" };
    }
    if (have === id || (after.add === now.add && after.least === now.least && after.most === now.most))
      return { row: { ...row, note: `Same as ${r.item(have).name}` }, by: 0, say: "" };
    // Only what changes is shown, so that a row stays on its line.
    if (after.add !== now.add)
      row.figures.push({ label: "To hit", now: signed(now.add), after: signed(after.add), better: better(after.add, now.add) });
    if (after.least !== now.least || after.most !== now.most)
      row.figures.push({ label: "Damage", now: range(now), after: range(after), better: better(middle(after), middle(now)) });
    return {
      row,
      by: middle(after) - middle(now) + 2 * (after.add - now.add),
      say: middle(after) !== middle(now) ? `damage ${range(now)} to ${range(after)}` : `to hit ${signed(now.add)} to ${signed(after.add)}`,
    };
  }
  if (it.kind !== Kind.armour && it.kind !== Kind.shield && it.kind !== Kind.worn)
    return { row: { ...row, note: "Can use it" }, by: 0, say: "" };
  const now = standing(r, m, bag);
  const after = standing(r, m, [...bag, id]);
  const says: string[] = [];
  let by = 0;
  if (after.ac !== now.ac) {
    row.figures.push({ label: "AC", now: String(now.ac), after: String(after.ac), better: after.ac < now.ac });
    says.push(`AC ${now.ac} to ${after.ac}`);
    by += now.ac - after.ac;
  }
  if (now.blow && after.blow) {
    if (after.blow.add !== now.blow.add) {
      row.figures.push({
        label: "To hit",
        now: signed(now.blow.add),
        after: signed(after.blow.add),
        better: after.blow.add > now.blow.add,
      });
      says.push(`to hit ${signed(now.blow.add)} to ${signed(after.blow.add)}`);
      by += after.blow.add - now.blow.add;
    }
    if (middle(after.blow) !== middle(now.blow)) {
      row.figures.push({ label: "Damage", now: range(now.blow), after: range(after.blow), better: middle(after.blow) > middle(now.blow) });
      by += (middle(after.blow) - middle(now.blow)) / 2;
    }
  }
  // A worn thing with nothing to measure (a ring against fire) still does its own work.
  if (!row.figures.length) return { row: { ...row, note: it.kind === Kind.worn ? "Can use it" : "No change" }, by: 0, say: "" };
  return { row, by, say: says[0] ?? "more damage" };
}

/** The rows and the sentence that says who gains most. `bags` are the bags without the thing, one a member. */
function compared(r: Rules, party: Member[], bags: number[][], id: number): { rows: CardRow[]; answer: string; more: string[] } {
  const it = r.item(id);
  const gains = party.map((m, i) => ({ m, ...rowFor(r, m, bags[i], id) })).filter((g) => g.m.alive);
  const rows = gains.map((g) => g.row);
  const more = rows.some((row) => row.figures.some((f) => f.label === "AC")) ? [LOWER_IS_BETTER] : [];
  const can = gains.filter((g) => g.row.note !== "Cannot use it").map((g) => g.m.name);
  const best = gains.filter((g) => g.by > 0).sort((a, b) => b.by - a.by)[0];
  if (best) {
    const alike = gains.filter((g) => g.by === best.by).map((g) => g.m.name);
    return { rows, more, answer: alike.length > 1 ? `${list(alike)} gain alike.` : `Best for ${best.m.name}: ${best.say}.` };
  }
  // Only a thing that works by being carried can harm: a weaker weapon is simply left in the bag.
  if (it.kind === Kind.worn && gains.some((g) => g.by < 0)) return { rows, more, answer: "It harms whoever carries it." };
  if (it.ranged && rows.some((row) => row.note === FAR)) return { rows, more, answer: `It hits from a distance. ${list(can)} can use it.` };
  const measured = it.kind === Kind.armour || it.kind === Kind.shield || it.dice[0] > 0 || rows.some((row) => row.figures.length > 0);
  if (measured) return { rows, more, answer: "Nobody gains from it." };
  return { rows, more, answer: can.length ? `${list(can)} can use it.` : "Nobody here can use it." };
}

/** The shop whose list holds this stock in this order at these prices (0 armour, 1 weapons, 2 magic), or -1. */
function shopOf(r: Rules, story: number, stock: { id: number; price: number }[]): number {
  for (let shop = 0; shop < 3; shop++) {
    const all = r.shopList(shop, story);
    let at = 0;
    const fits = stock.every((s) => {
      while (at < all.length && (all[at].id !== s.id || all[at].price !== s.price)) at++;
      return at++ < all.length;
    });
    if (fits) return shop;
  }
  return -1;
}

/** The shops that would pay exactly these prices for these things: what their lists say, and nothing for the rest. */
function shopsPaying(r: Rules, story: number, selling: { id: number; price: number }[]): number[] {
  return [0, 1, 2].filter((shop) => {
    const all = r.shopList(shop, story);
    return selling.every((s) => (all.find((a) => a.id === s.id)?.sell ?? 0) === s.price);
  });
}

/** The stock in memory, or null when what lies there is no shop's stock. */
function stockIn(r: Rules, ram: Uint8Array): { id: number; price: number }[] | null {
  const stock: { id: number; price: number }[] = [];
  for (let i = 0; i < 32 && ram[STOCK + i]; i++) stock.push({ id: ram[STOCK + i], price: u16(ram, PRICES + 2 * i) });
  if (!stock.length || stock.some((s) => !r.known(s.id) || !s.price)) return null;
  for (let i = stock.length; i < 32; i++) if (ram[STOCK + i]) return null;
  return stock;
}

/** What the shop adds at the next level that brings anything, said only when its stock today is what the lists foretell. */
function coming(r: Rules, party: Member[], shop: number, story: number, stock: { id: number }[]): string {
  const counted = party.filter((m) => shop !== 2 || m.cls === Class.magicUser || m.cls === Class.elf);
  const level = r.shopLevel(story, Math.max(1, ...counted.map((m) => m.level)));
  const all = r.shopList(shop, story).filter((s) => s.story <= story);
  const now = all.filter((s) => s.level <= level);
  if (now.length !== stock.length || now.some((s, i) => s.id !== stock[i].id)) return "";
  const next = Math.min(...all.filter((s) => s.level > level).map((s) => s.level));
  if (!Number.isFinite(next)) return "";
  const adds = all.filter((s) => s.level === next).map((s) => `${r.item(s.id).name} ${s.price}`);
  return `${shop === 2 ? "When a magic-user or elf reaches" : "When someone reaches"} level ${next}, this shop adds ${list(adds)}.`;
}

/** The hand's square on a shop's grid, or -1 when it is not on it. */
function handAt(ram: Uint8Array): number {
  if (ram[SPEAKS] !== 0xff || ram[WALKING] !== 0 || u16(ram, ON_GRID) !== 0x0500) return -1;
  const x = u16(ram, HAND_X) - 0x90;
  const y = u16(ram, HAND_Y) - 0xe8;
  if (x < 0 || y < 0 || x % 24 || y % 24 || x / 24 > 7 || y / 24 > 3) return -1;
  return (y / 24) * 8 + x / 24;
}

/** The speaker whose square the party stands in (0 armour, 1 weapons, 2 magic, more for the others), or -1. */
function speakerAt(rom: Uint8Array, ram: Uint8Array): number {
  const r16 = (a: number) => (rom[a] << 8) | rom[a + 1];
  const x = u16(ram, PLACE_X);
  const y = u16(ram, PLACE_Y);
  for (let a = SPEAKERS; a < SPEAKERS + 10 * 64 && r16(a); a += 10) {
    if (y < r16(a) || y > r16(a + 2) || x < r16(a + 4) || x > r16(a + 6)) continue;
    // The game takes the first square that fits, and nobody speaks once the story has gone past them.
    return rom[a + 8] < ram[STORY] ? -1 : rom[a + 9];
  }
  return -1;
}

/** The shop the party is in (0 armour, 1 weapons, 2 magic) from its first word to Leave, or -1. */
export function shopIn(rom: Uint8Array, ram: Uint8Array): number {
  if (ram[SPEAKS] !== 0xff || ram[WALKING] !== 0) return -1;
  if (u16(ram, ON_GRID) === 0x0500 && u16(ram, HAND_X) === 1) return -1;
  const who = speakerAt(rom, ram);
  return who >= 0 && who <= 2 ? who : -1;
}

export interface Offer {
  item: string;
  price: number;
  /** The party's gold is enough for it. */
  pays: boolean;
  /** Who would be better off with it, by the same rule as the card; none for a thing that is not measured. */
  gains: string[];
  /** Whether it is a thing the card measures (a weapon, armour, a shield, a worn thing). */
  measured: boolean;
}
export interface Front {
  place: string;
  gold: number;
  offers: Offer[];
  /** What the shop adds later, or "". */
  later: string;
}

/**
 * What a shop sells today, from the keeper's first word, before Buy is opened: the stock is worked
 * out from the shop's list as the game does at Buy. Null anywhere else.
 */
export function shopFront(rom: Uint8Array, ram: Uint8Array): Front | null {
  const shop = shopIn(rom, ram);
  const party = members(ram);
  if (shop < 0 || !party.length) return null;
  const r = rules(rom);
  const story = ram[STORY];
  const gold = u32(ram, PARTY_GOLD);
  const counted = party.filter((m) => shop !== 2 || m.cls === Class.magicUser || m.cls === Class.elf);
  const level = r.shopLevel(story, Math.max(1, ...counted.map((m) => m.level)));
  const stock = r.shopList(shop, story).filter((s) => s.story <= story && s.level <= level && r.known(s.id));
  const offers = stock.map((s): Offer => {
    const it = r.item(s.id);
    const gains = party.filter((m) => m.alive && rowFor(r, m, m.bag, s.id).by > 0).map((m) => m.name);
    const measured = it.dice[0] > 0 || it.kind === Kind.armour || it.kind === Kind.shield || it.kind === Kind.worn;
    return { item: it.name, price: s.price, pays: s.price <= gold, gains, measured };
  });
  return { place: r.shopTitle(shop), gold, offers, later: coming(r, party, shop, story, stock) };
}

/**
 * The card for the thing under the hand at a shop's counter, buying or selling; null anywhere else,
 * and whenever what is in memory is not a shop's stock or the party's own bags.
 */
export function shopCard(rom: Uint8Array, ram: Uint8Array): Card | null {
  const at = handAt(ram);
  if (at < 0) return null;
  const r = rules(rom);
  const party = members(ram);
  if (!party.length) return null;
  const story = ram[STORY];
  const gold = u32(ram, PARTY_GOLD);

  if (ram[MENU_CHOICE] === 0) {
    const stock = stockIn(r, ram);
    const shop = stock ? shopOf(r, story, stock) : -1;
    const offer = stock?.[at];
    if (!stock || shop < 0 || !offer) return null;
    const { rows, answer, more } = compared(
      r,
      party,
      party.map((m) => m.bag),
      offer.id,
    );
    const cost =
      offer.price > gold
        ? `It costs ${offer.price} gold: ${offer.price - gold} more than you have.`
        : `It costs ${offer.price} of your ${gold} gold.`;
    const later = coming(r, party, shop, story, stock);
    return {
      kind: "buy",
      place: r.shopTitle(shop),
      item: r.item(offer.id).name,
      price: offer.price,
      gold,
      rows,
      lines: [`${answer} ${cost}`, ...more, ...(later ? [later] : [])],
    };
  }
  if (ram[MENU_CHOICE] !== 1) return null;
  // Selling: the grid is the bags of the living, in the party's order, and the prices are one shop's own.
  const living = party.filter((m) => m.alive);
  const selling: { id: number; price: number }[] = [];
  for (let i = 0; i < 32; i++) {
    const id = ram[SELLING + i];
    if (id !== (living[i >> 3]?.bag[i & 7] ?? 0)) return null;
    if (id) selling.push({ id, price: u16(ram, SELL_PRICES + 2 * i) });
    else if (u16(ram, SELL_PRICES + 2 * i)) return null;
  }
  if (selling.some((s) => !r.known(s.id))) return null;
  const shops = shopsPaying(r, story, selling);
  if (!shops.length) return null;
  // Buy may never have been opened here, and the stock in memory may be another shop's: it only settles a tie.
  const stock = stockIn(r, ram);
  const stocked = stock ? shopOf(r, story, stock) : -1;
  const shop = shops.length === 1 ? shops[0] : shops.includes(stocked) ? stocked : -1;
  const who = living[at >> 3];
  const id = ram[SELLING + at];
  if (!who || !id) return null;
  const price = u16(ram, SELL_PRICES + 2 * at);
  const it = r.item(id);
  const row: CardRow = { name: who.name, note: "", figures: [] };
  const lines: string[] = [];
  let loss = "";
  if (it.kind === Kind.armour || it.kind === Kind.shield || it.kind === Kind.worn) {
    const left = who.bag.filter((_, slot) => slot !== (at & 7));
    // What it gives now is what it would give back: the same row as for a find, read the other way.
    const gain = rowFor(r, who, left, id).row;
    row.figures = gain.figures.map((f) => ({ ...f, now: f.after, after: f.now, better: f.better === null ? null : !f.better }));
    row.note = row.figures.length ? "" : "No change";
    const ac = row.figures.find((f) => f.label === "AC");
    if (ac) {
      loss = ` AC ${ac.now} to ${ac.after}.`;
      lines.push(LOWER_IS_BETTER);
    }
  } else if (who.hands.includes(id)) {
    // The game empties the hand when the thing held is sold, though a second one stays in the bag.
    row.note = "In hand now";
    loss = " It is in hand now.";
    if (held(r, who) === id) {
      // What the hand does now, and nothing after: the hand is left empty.
      const now = r.attack(who.strength, id, who.bag);
      row.figures.push(
        { label: "To hit", now: signed(now.add), after: "-", better: false },
        { label: "Damage", now: range(now), after: "-", better: false },
      );
      loss = ` ${who.name} is left with no weapon in hand.`;
    }
  } else row.note = "Not in hand";
  lines.unshift(price ? `${who.name} gets ${price} gold for it.${loss}` : "This shop does not buy it.");
  if (who.slot !== at >> 3) lines.push("With a member down the game does not always take the thing it shows.");
  return { kind: "sell", place: shop < 0 ? "" : r.shopTitle(shop), item: it.name, price, gold, rows: [row], lines };
}

/**
 * The card for a thing just picked up: who it suits. `by` is the record (0 to 3) of whoever picked
 * it up, when that is known. Null when nobody carries it.
 */
export function foundCard(rom: Uint8Array, ram: Uint8Array, id: number, by?: number): Card | null {
  const r = rules(rom);
  const party = members(ram);
  const finder = party.find((m) => m.slot === by && m.bag.includes(id)) ?? party.find((m) => m.bag.includes(id));
  if (!r.known(id) || !finder) return null;
  // The finder is compared as if they had it not; the others as they stand, should it be handed on.
  const bags = party.map((m) => (m === finder ? m.bag.filter((_, slot) => slot !== m.bag.indexOf(id)) : m.bag));
  const { rows, answer, more } = compared(r, party, bags, id);
  return {
    kind: "found",
    place: "",
    item: r.item(id).name,
    price: null,
    gold: null,
    rows,
    lines: [`${answer} ${finder.name} carries it.`, ...more],
  };
}

export interface Kit {
  name: string;
  /** Armour class by the rule, from the bag as it is. */
  ac: number;
  weapon: string;
  toHit: string;
  damage: string;
  /** Spells held now and how many the level allows; `holds` 0 for a class that casts none yet. */
  prepared: string[];
  holds: number;
  /** How many more spells the next level allows, by the game's tables; 0 for none. */
  nextSpells: number;
  /** Suits, shields and rings of protection in the bag beyond the one that counts. */
  spare: string[];
}

/** What each of the party fights and casts with now. */
export function kits(rom: Uint8Array, ram: Uint8Array): Kit[] {
  const r = rules(rom);
  return members(ram).map((m) => {
    const have = held(r, m);
    const a = have ? r.attack(m.strength, have, m.bag) : null;
    const ac = r.armourClass(m.cls, m.dexterity, m.bag);
    // Taken out one at a time, so that of two equal suits only the second is called spare.
    const spare: number[] = [];
    let bag = m.bag.slice();
    for (let slot = bag.length - 1; slot >= 0; slot--) {
      const id = bag[slot];
      if (!r.known(id)) continue;
      const kind = r.item(id).kind;
      if (kind !== Kind.armour && kind !== Kind.shield && id !== RING_OF_PROTECTION) continue;
      const without = bag.filter((_, i) => i !== slot);
      const same = r.armourClass(m.cls, m.dexterity, without) === ac && (!have || r.attack(m.strength, have, without).add === a?.add);
      if (!same) continue;
      spare.unshift(id);
      bag = without;
    }
    const sum = (level: number) => r.slots(m.cls, level).reduce((n, v) => n + v, 0);
    return {
      name: m.name,
      ac,
      weapon: have ? r.item(have).name : "",
      toHit: a ? signed(a.add) : "",
      damage: a ? range(a) : "",
      prepared: m.prepared.filter((id) => r.known(id) && r.item(id).kind === Kind.spell).map((id) => r.item(id).name),
      holds: sum(m.level),
      nextSpells: Math.max(0, sum(m.level + 1) - sum(m.level)),
      spare: spare.map((id) => r.item(id).name),
    };
  });
}
