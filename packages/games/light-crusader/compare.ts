// What a choice changes, before it is made: a thing on a shop's counter, a piece on the Equip page, a
// thing in the bag, a mix of elements, a thing shown to a trader; and gear or life just gained. Pure:
// work RAM and the cartridge in, one table out (shared/comparetable.ts). The game itself shows no
// figure for any of it but the price.
//
// The rules, read in the cartridge's code and seen in play:
//  - Gear: strength is the sword's own number, defence the armour's and the gloves' together.
//  - A blow, a foe's or David's, takes strength less defence, and less again by where it lands: 5 from
//    the front, 4 and 2 at the sides, nothing from behind. Every sword is as quick and reaches as far.
//  - One Crystal blow in four freezes instead of hurting, one Holy Sword blow in four destroys a ghost,
//    a skeleton or a zombie and does nothing to anything else.
//  - A spell's harm goes by the same rule, with the spell's own strength.
//  - Buying puts nothing on. Nobody buys gear, and the shop never holds a piece that is owned.

import { s16, u16, u32 } from "../shared/bytes.ts";
import type { CompareRow, CompareTable } from "../shared/comparetable.ts";
import type { ListPlace } from "../shared/rowhelper.ts";
import type { RomNames } from "./panels.ts";
import {
  ACTIVE_SPELL,
  ELEMENTS,
  EQUIP_ARMOUR,
  EQUIP_GLOVES,
  EQUIP_SWORD,
  GAME_STATE,
  GOLD,
  HERO_BASE,
  HERO_HP,
  HERO_X,
  HERO_Y,
  ITEMS,
  ITEMS_LEN,
  MAX_HP_TENS,
  ROOM,
} from "./panels.ts";

export interface BriefNote {
  text: string;
  dir: number;
}
export interface LcCompare extends CompareTable {
  kind: "buy" | "near" | "shelf" | "sell" | "equip" | "bag" | "magic" | "found" | "life";
  /** The thing's number in the game's list. */
  id?: number;
  /** For the small box on one screen: the same in a few words, and where the choice stands in the picture. */
  brief: { name: string; notes: BriefNote[] }[];
  place?: ListPlace;
}

/** The enemy the tables count with: the stronger goblin, met from B1 to B6. */
export const GOBLIN = { life: 100, attack: 28, defence: 12 };
const FROM_THE_FRONT = 5;
/** Uses of an element that one stand, or one bought, gives; and the most that can be held. */
export const ELEMENT_USES = 10;
const MOST_USES = 99;

const SWORDS = 0x40;
const ARMOURS = 0x48;
const GLOVES = 0x50;
const GEAR_END = 0x58;
const CRYSTAL = 5;
const HOLY = 6;
/** Masks of the gear owned: swords, armour, gloves. */
const OWNED = 0xf134;
/** Bit 2: the game eats food by itself. */
const SETTINGS = 0xf004;
/** Bit 2: David is poisoned. */
const CONDITION = 0xd027;
/** The menu: the depth of the page open (12 a level), then for each level its page, its count and its cursor. */
const MENU = 0xec10;

export function harm(attack: number, defence: number, front: boolean): number {
  return Math.max(0, attack - defence - (front ? FROM_THE_FRONT : 0));
}
/** Blows that take `life`, 0 when they never do. `works` is the share of blows that hurt. */
export function blows(life: number, each: number, works = 1): number {
  return each > 0 ? Math.ceil(life / (each * works) - 1e-9) : 0;
}

// ---- What the cartridge says ----

export interface Shop {
  room: number;
  prices: Map<number, number>;
  /** The talk's place while the game waits for Yes or No, and once it was No or too dear. */
  asks: number;
  no: number;
}
export interface CompareFacts {
  attack: number[];
  armour: number[];
  gloves: number[];
  shops: Shop[];
  /** Each trader's talk at the choice of a thing; two bytes on, at the Yes or No. */
  traders: number[];
  pages: { bag: number; equip: number; magic: number; mix: number };
}

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!, (b) => Number.parseInt(b, 16));
/** Every even place in `from`..`to` that holds these bytes. */
function find(rom: Uint8Array, hex: string, from: number, to: number): number[] {
  const want = bytes(hex);
  const out: number[] = [];
  for (let at = from; at < to; at += 2) if (want.every((b, i) => rom[at + i] === b)) out.push(at);
  return out;
}

/** The shops' rooms, told apart by one thing only each of them sells. */
const SHOP_OF: [number, number][] = [
  [0x44, 0x16],
  [0x01, 0x17],
  [0x0b, 0x12],
  [0x07, 0x418],
];
const SHOP_NAME: Record<number, string> = {
  0x12: "in the tavern",
  0x16: "in the weapon shop",
  0x17: "in the magic shop",
  0x418: "on Floor B4",
};

/** The tables behind the comparisons, found by the code beside them (all four releases); null for anything else. */
export function readCompareFacts(rom: Uint8Array | null | undefined): CompareFacts | null {
  if (!rom || rom.length < 0x30000) return null;
  // lea the worn gear, lea the figures: they are counted from the second one's own place.
  const lea = find(rom, "41f8f0e043fa", 0x5000, 0x7000)[0];
  if (lea === undefined) return null;
  const figures = lea + 6 + s16(rom, lea + 6);
  const eight = (at: number) => [...rom.subarray(figures + at, figures + at + 8)];

  const shops: Shop[] = [];
  for (let at = 0x1b000; at < 0x1d000; at += 2) {
    if (rom[at] !== 4 || rom[at + 1] !== 0) continue;
    const prices = new Map<number, number>();
    let p = at + 4;
    while (rom[p] === 0x20 && prices.size < 20) {
      prices.set(rom[p + 1]!, u16(rom, p + 2));
      p += 4;
    }
    const room = SHOP_OF.find(([only]) => prices.has(only))?.[1];
    if (prices.size && u16(rom, p) === 0 && room !== undefined) shops.push({ room, prices, asks: p + 2, no: p + 2 + s16(rom, p + 2) });
  }
  const traders = find(rom, "000e442000ab00084600", 0x1b000, 0x1d000).map((at) => at + 4);
  const page = (after: string) => find(rom, after, 0x20000, 0x30000).map((at) => at - 6)[0];
  const [bag, equip, magic, mix] = [
    page("00300c410092670000520c410096"),
    page("00180c410094670000740c41008a"),
    page("0c410092670000640c410094670000740c410082"),
    page("00100c4100966700003e0c410092"),
  ];
  if (shops.length !== SHOP_OF.length || !traders.length || !bag || !equip || !magic || !mix) return null;
  return { attack: eight(0), armour: eight(8), gloves: eight(16), shops, traders, pages: { bag, equip, magic, mix } };
}

// ---- Goods ----

export interface Goods {
  /** Life it gives back, 255 at most. */
  life?: number;
  cures?: boolean;
  /** What the dungeon's traders pay, 0 when they will not have it. */
  pays: number;
  /** For things that do neither: what they do, said once. `bag`: the same at the moment of use. */
  does?: string;
  /** In two or three words, for a list. */
  short?: string;
  good?: number;
}
const food = (life: number, pays: number): Goods => ({ life, pays });
const cure: Goods = { cures: true, pays: 20 };
const GOODS: Record<number, Goods> = {
  0x05: cure,
  0x06: food(100, 50),
  0x07: { pays: 1501, does: "All four elements to 99 uses at once", short: "elements to 99", good: 1 },
  0x08: { pays: 2000, does: "Enemies do not see you for about three and a half minutes", short: "enemies blind", good: 1 },
  0x09: { pays: 250, does: "It only poisons you: the pad works the wrong way round", short: "poison", good: -1 },
  0x0a: food(60, 40),
  0x0b: food(100, 50),
  0x0c: food(60, 40),
  0x0d: { pays: 70, does: "Used, it breaks: a Broken Egg gives 10 life", short: "breaks" },
  0x0e: food(10, 10),
  0x0f: food(60, 40),
  0x10: food(60, 40),
  0x11: food(10, 10),
  0x12: food(10, 10),
  0x13: food(10, 10),
  0x14: food(10, 10),
  0x15: food(10, 10),
  0x16: food(30, 20),
  0x17: cure,
  0x18: cure,
  0x19: food(30, 20),
  0x1a: cure,
  0x1b: { pays: 250, does: "Of no use to you: buy it to sell it on", short: "to sell on" },
  0x1c: { pays: 0, does: "Brings you back with full life when you fall, once, by itself", short: "a second life", good: 1 },
  0x21: { pays: 0, does: "Saves the game where you stand, once", short: "saves anywhere", good: 1 },
};
export const goods = (id: number): Goods | null => GOODS[id] ?? null;

// ---- Reading the game ----

interface Now {
  ram: Uint8Array;
  facts: CompareFacts;
  names: RomNames;
  gold: number;
  life: number;
  most: number;
  poisoned: boolean;
}
const nameOf = (names: RomNames, id: number): string => names.items[id] || (id < GEAR_END && id >= SWORDS ? "This piece" : "This");
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The objects on the scene: their places in work RAM. */
function* scene(ram: Uint8Array): Generator<number> {
  let at = 0xd000;
  for (let i = 0; i < 160 && at < 0xe880; i++) {
    const size = u16(ram, at);
    if (!(size & 0x1fff)) return;
    if (size & 0x8000) yield at;
    at += size & 0x1fff;
  }
}

/** The talk under way that stands at one of these places in the cartridge. */
function talk(ram: Uint8Array, places: readonly number[]): number | null {
  for (const at of scene(ram)) if (places.includes(u32(ram, at + 0x16) & 0xffffff) && u16(ram, at + 0x12) >= 0xd000) return at;
  return null;
}

/** The things a shopkeeper offers here: `[number in the list, place on the scene]`. */
function onSale(ram: Uint8Array, shop: Shop): [number, number][] {
  const out: [number, number][] = [];
  for (const at of scene(ram)) {
    const owner = u16(ram, at + 0x3a);
    if (ram[at + 0x38] !== 0x20 || !ram[at + 0x20] || owner === at || owner < 0xd000 || at === HERO_BASE) continue;
    if (shop.prices.has(ram[at + 0x39]!)) out.push([ram[at + 0x39]!, at]);
  }
  return out;
}

const bagFull = (ram: Uint8Array) => ram.subarray(ITEMS, ITEMS + ITEMS_LEN).every(Boolean);

/** The small box keeps clear of the game's own window: at the foot of the picture, or under the status strip. */
const clearOf = (ram: Uint8Array, box: number): ListPlace => {
  const high = !box || u16(ram, box + 0x0e) - 128 < 112;
  return { row: { x: 8, y: high ? 220 : 26, width: 16, height: 2 }, list: { x: 0, y: 0, width: 320, height: 224 } };
};

// ---- The tables ----

const row = (label: string, what: string, now: number | string, after: number | string, better: number): CompareRow => ({
  label,
  ...(what ? { what } : {}),
  cells: [{ now: String(now), after: String(after), dir: now === "" ? 0 : Math.sign(better) }],
});

const kindOf = (id: number) => (id >= GLOVES ? 2 : id >= ARMOURS ? 1 : 0);
const KIND = ["sword", "armour", "gloves"];
const WORN = [EQUIP_SWORD, EQUIP_ARMOUR, EQUIP_GLOVES];
const FIRST = [SWORDS, ARMOURS, GLOVES];
const worn = (ram: Uint8Array, kind: number) => FIRST[kind]! + ram[WORN[kind]!]!;
const ownedOf = (ram: Uint8Array, kind: number) =>
  [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => ram[OWNED + kind]! & (1 << i)).map((i) => FIRST[kind]! + i);
const figure = (f: CompareFacts, id: number) => [f.attack, f.armour, f.gloves][kindOf(id)]![id & 7]!;
/** The share of a sword's blows that hurt a living enemy. */
const works = (id: number) => (id === SWORDS + CRYSTAL || id === SWORDS + HOLY ? 0.75 : 1);

interface Change {
  rows: CompareRow[];
  /** 1 better, -1 worse, 0 the same. */
  dir: number;
  verdict: string;
  notes: string[];
  brief: BriefNote[];
}

/** `id` worn in place of the piece worn of its kind; alone when it is that piece. */
function gearChange(n: Now, id: number): Change {
  const kind = kindOf(id);
  const old = worn(n.ram, kind);
  const same = old === id;
  const was = <T>(v: T) => (same ? "" : v);
  if (kind === 0) {
    const [a, b] = [figure(n.facts, old), figure(n.facts, id)];
    const at = (attack: number, front: boolean) => harm(attack, GOBLIN.defence, front);
    const need = (sword: number, attack: number) => blows(GOBLIN.life, at(attack, true), works(sword));
    const [before, then] = [need(old, a), need(id, b)];
    const said = (sword: number, many: number) => `${works(sword) < 1 ? "about " : ""}${many}`;
    // As many blows, but some of them do no harm: neither better nor worse.
    const dir = Math.sign(before - then) || (works(id) === works(old) ? Math.sign(b - a) : 0);
    const special =
      id === SWORDS + CRYSTAL
        ? ["1 blow in 4 freezes for about 2 seconds, without harm"]
        : id === SWORDS + HOLY
          ? ["1 blow in 4 destroys ghosts and skeletons, and does nothing to most others"]
          : [];
    return {
      rows: [
        row("Attack", "", was(a), b, b - a),
        row("Harm, front", "a goblin", was(at(a, true)), at(b, true), b - a),
        row("Harm, back", "a goblin", was(at(a, false)), at(b, false), b - a),
        row("Blows to win", "a goblin", was(said(old, before)), said(id, then), before - then),
      ],
      dir: same ? 0 : dir,
      verdict: same
        ? "You wear this sword"
        : then < before
          ? `Beats a goblin in ${said(id, then)} blows, not ${before}`
          : then > before
            ? `Weaker than your ${nameOf(n.names, old)}: ${said(id, then)} blows for a goblin, not ${before}`
            : a === b
              ? `As good as your ${nameOf(n.names, old)}`
              : `${Math.abs(b - a)} ${b > a ? "more" : "less"} harm a blow, yet as many blows for a goblin`,
      notes: [
        ...special,
        "A blow takes attack less defence, 12 for a goblin of 100 life, and 5 less from the front",
        "All swords are equally quick and long",
      ],
      brief: [
        { text: `Attack ${b}`, dir: same ? 0 : Math.sign(b - a) },
        ...(special.length ? [{ text: id & 1 ? "1 in 4 freezes" : "1 in 4 slays undead", dir: 0 }] : []),
      ],
    };
  }
  const other = figure(n.facts, worn(n.ram, 3 - kind));
  const [a, b] = [figure(n.facts, old) + other, figure(n.facts, id) + other];
  const at = (defence: number, front: boolean) => harm(GOBLIN.attack, defence, front);
  const stand = (defence: number) => blows(n.most, at(defence, true));
  return {
    rows: [
      row("Defence", "", was(a), b, b - a),
      row("Life lost, front", "", was(at(a, true)), at(b, true), b - a),
      row("Life lost, back", "", was(at(a, false)), at(b, false), b - a),
      row("Blows you last", "", was(stand(a)), stand(b), stand(b) - stand(a)),
    ],
    dir: same ? 0 : Math.sign(b - a),
    verdict: same
      ? kind === 1
        ? "You wear this armour"
        : "You wear these"
      : b > a
        ? `Every blow takes ${b - a} less life`
        : b < a
          ? `Every blow takes ${a - b} more life than with your ${nameOf(n.names, old)}`
          : `The same defence as your ${nameOf(n.names, old)}: no change`,
    notes: [
      "Counted for a goblin's blows, strength 28: it takes that less your defence, and 5 less from the front",
      "Defence is armour and gloves together",
    ],
    brief: [{ text: `Defence ${b}`, dir: same ? 0 : Math.sign(b - a) }],
  };
}

const lifeAfter = (n: Now, gives: number) => Math.min(n.most, n.life + (n.poisoned ? gives >> 1 : gives));

/** What a thing does if it is used now. */
function useChange(n: Now, id: number, buying: boolean): Change | null {
  const g = GOODS[id];
  if (!g) return null;
  if (g.life) {
    const then = lifeAfter(n, g.life);
    const lost = g.life - (then - n.life);
    const by = Math.max(10, n.most - g.life);
    const byItself = n.ram[SETTINGS]! & 4 && !n.poisoned ? [`The game eats it by itself at ${by} life or less`] : [];
    return {
      rows: [row("Life", `of ${n.most}`, n.life, then, then - n.life)],
      dir: then > n.life ? 1 : 0,
      verdict:
        then === n.life
          ? buying
            ? `${g.life} life, for later: you lack none now`
            : "You lack no life: it stays in the bag"
          : n.poisoned
            ? `${then - n.life} life: poison halves what food gives`
            : lost
              ? `${then - n.life} life, and ${lost} of its ${g.life} are wasted now`
              : `${then - n.life} life, none of it wasted`,
      notes: byItself,
      brief: [{ text: `Life ${then}`, dir: then > n.life ? 1 : 0 }],
    };
  }
  if (g.cures)
    return {
      rows: [],
      dir: n.poisoned ? 1 : 0,
      verdict: n.poisoned ? "Ends the poison" : buying ? "Ends poison, and nothing else" : "You are not poisoned: it stays in the bag",
      notes: ["It gives no life", "Poison turns the pad round and halves what food gives"],
      brief: [{ text: "ends poison", dir: n.poisoned ? 1 : 0 }],
    };
  const rows =
    id === 7
      ? [0, 1, 2, 3].map((i) =>
          row(`Uses of ${nameOf(n.names, i + 1)}`, "", n.ram[ELEMENTS + i]!, MOST_USES, MOST_USES - n.ram[ELEMENTS + i]!),
        )
      : [];
  return { rows, dir: g.good ?? 0, verdict: g.does!, notes: [], brief: [{ text: g.short!, dir: g.good ?? 0 }] };
}

const money = (n: number) => `${n} GP`;

/** The same help for less money, here or in another shop. */
function cheaper(n: Now, shop: Shop, id: number): string[] {
  const g = GOODS[id];
  const price = shop.prices.get(id)!;
  let best: { id: number; price: number; shop: Shop } | null = null;
  for (const s of n.facts.shops)
    for (const [other, asked] of s.prices) {
      const o = GOODS[other];
      const alike = other === id || (g?.life ? o?.life === g.life : g?.cures ? o?.cures : false);
      if (alike && asked < price && (!best || asked < best.price || (asked === best.price && s === shop)))
        best = { id: other, price: asked, shop: s };
    }
  if (!best) return [];
  const where = best.shop === shop ? "here" : SHOP_NAME[best.shop.room]!;
  return [
    best.id === id ? `Only ${money(best.price)} ${where}` : `${nameOf(n.names, best.id)} does the same for ${money(best.price)} ${where}`,
  ];
}

/** A thing on the counter, bought. */
function offer(n: Now, shop: Shop, id: number, kind: "buy" | "near", price: number, box: number): LcCompare {
  const { ram, gold } = n;
  const element = id <= 4;
  const gear = id >= SWORDS;
  const held = element ? ram[ELEMENTS + id - 1]! : 0;
  const refused = element ? held >= MOST_USES && "Full: 99 uses" : !gear && bagFull(ram) && "Bag full";
  const short = !!refused || price > gold;
  const then = Math.min(MOST_USES, held + ELEMENT_USES);
  let change: Change | null;
  if (element) {
    const spell = u16(ram, ACTIVE_SPELL) & 15;
    const uses = [0, 1, 2, 3].map((i) => ram[ELEMENTS + i]!);
    const casts = (own: number) => Math.min(...uses.map((u, i) => (spell & (1 << i) ? (i === id - 1 ? own : u) : MOST_USES)));
    change = {
      rows: [
        row(`Uses of ${nameOf(n.names, id)}`, "99 at most", held, then, then - held),
        ...(spell & (1 << (id - 1))
          ? [row("Casts left", n.names.spells[spell] || "your spell", casts(held), casts(then), casts(then) - casts(held))]
          : []),
      ],
      dir: Math.sign(then - held),
      verdict: `${count(then - held, "more use")} for ${money(price)}`,
      notes: ["A cast takes one use of every element in it"],
      brief: [{ text: `${then} uses`, dir: Math.sign(then - held) }],
    };
  } else change = gear ? gearChange(n, id) : useChange(n, id, true);
  change ??= { rows: [], dir: 0, verdict: money(price), notes: [], brief: [] };
  const notes = [...change.notes];
  let { verdict, dir } = change;
  if (gear) {
    const better = ownedOf(ram, kindOf(id)).filter(
      (o) => o !== worn(ram, kindOf(id)) && figure(n.facts, o) * works(o) >= figure(n.facts, id) * works(id),
    );
    if (better.length && dir > 0) {
      verdict = `Not needed: your own ${nameOf(n.names, better.at(-1)!)} is as good`;
      dir = -1;
    }
    notes.unshift("Bought, it is not worn: put it on under Start, Equip");
  } else notes.unshift(...cheaper(n, shop, id));
  const pays = GOODS[id]?.pays ?? 0;
  if (pays > price) {
    notes.push(`A trader on Floor B3 pays ${money(pays)} for it, ${pays - price} more than it costs here`);
    if (id !== 9) dir = 1;
  }
  return {
    kind,
    id,
    title: nameOf(n.names, id),
    sub: gear ? `${KIND[kindOf(id)]}, you wear ${nameOf(n.names, worn(ram, kindOf(id)))}` : element ? "element" : "",
    price: money(price),
    purse: refused || (short ? `${money(price - gold)} short` : `${money(gold - price)} left`),
    short,
    layout: "one",
    heads: change.rows.length && change.rows[0]!.cells[0]!.now !== "" ? ["Now", "After"] : [],
    rows: change.rows,
    verdict,
    tone: dir,
    notes,
    brief: [
      {
        name: nameOf(n.names, id),
        notes: [
          ...change.brief,
          ...(refused ? [{ text: refused, dir: -1 }] : short ? [{ text: `${price - gold} GP short`, dir: -1 }] : []),
        ],
      },
    ],
    place: clearOf(ram, box),
  };
}

/** A shop with nothing near: all that lies on its counters. */
function shelf(n: Now, shop: Shop, things: number[]): LcCompare {
  const { gold } = n;
  const change = new Map(things.map((id) => [id, id >= SWORDS ? gearChange(n, id) : null]));
  const says = (id: number): string => {
    if (id <= 4) return `${ELEMENT_USES} uses`;
    const gear = change.get(id);
    if (gear)
      return `${gear.rows[0]!.label} ${gear.rows[0]!.cells[0]!.now || "is"} ${gear.rows[0]!.cells[0]!.now ? "to " : ""}${gear.rows[0]!.cells[0]!.after}`;
    const g = GOODS[id];
    return g?.life ? `${g.life} life` : g?.cures ? "ends poison" : (g?.short ?? "");
  };
  // The best of the gear for its money, else the most life for its money.
  const gear = things.filter((id) => (change.get(id)?.dir ?? 0) > 0).sort((a, b) => shop.prices.get(a)! - shop.prices.get(b)!);
  const per = (id: number) => (GOODS[id]?.life ?? 0) / shop.prices.get(id)!;
  const eat = things.filter((id) => per(id) > 0).sort((a, b) => per(b) - per(a));
  const lower = things.filter((id) => n.facts.shops.some((s) => s !== shop && (s.prices.get(id) ?? 0) > shop.prices.get(id)!));
  const can = gear.filter((id) => shop.prices.get(id)! <= gold);
  const verdict = can.length
    ? `You can afford the ${nameOf(n.names, can.at(-1)!)}: ${says(can.at(-1)!).replace(/^./, (c) => c.toLowerCase())}`
    : gear.length
      ? `${money(shop.prices.get(gear[0]!)! - gold)} short of the first better piece, ${nameOf(n.names, gear[0]!)}`
      : lower.length
        ? `Cheaper here than in town: ${lower.map((id) => nameOf(n.names, id)).join(", ")}`
        : eat.length > 1
          ? `${nameOf(n.names, eat[0]!)} gives the most life for its price`
          : "Go up to a thing to compare it";
  return {
    kind: "shelf",
    title: "On sale here",
    sub: "Red: more than you have",
    price: "",
    purse: money(gold),
    short: false,
    layout: "many",
    heads: ["Price"],
    rows: things.map((id) => ({
      label: nameOf(n.names, id),
      what: says(id),
      cells: [{ now: "", after: money(shop.prices.get(id)!), dir: shop.prices.get(id)! > gold ? -1 : 0 }],
    })),
    verdict,
    tone: can.length ? 1 : 0,
    notes: [],
    brief: [],
  };
}

/** A thing shown to a trader of the dungeon. */
function sale(n: Now, id: number, box: number): LcCompare {
  const g = GOODS[id];
  const pays = g?.pays ?? 0;
  const asked = n.facts.shops
    .flatMap((s) => (s.prices.has(id) ? [{ price: s.prices.get(id)!, room: s.room }] : []))
    .sort((a, b) => a.price - b.price)[0];
  const gain = !!asked && pays > asked.price;
  const gone = g?.life
    ? `You give up ${g.life} life`
    : g?.cures
      ? "You give up a cure for poison"
      : id === 0x1b || id === 9
        ? "Sell it: it is of no other use"
        : "";
  return {
    kind: "sell",
    id,
    title: nameOf(n.names, id),
    sub: "sold to the trader",
    price: pays ? `+${money(pays)}` : "",
    purse: pays ? `${money(Math.min(0xffff, n.gold + pays))} after` : "Not bought",
    short: !pays,
    layout: "one",
    heads: pays ? ["Now", "After"] : [],
    rows: pays ? [row("Gold", "", n.gold, Math.min(0xffff, n.gold + pays), 1)] : [],
    verdict: pays ? gone || g?.does || money(pays) : "The trader does not want this",
    tone: !pays ? -1 : gain ? 1 : 0,
    notes: [...(asked ? [`${gain ? "It costs only" : "To buy one again costs"} ${money(asked.price)} ${SHOP_NAME[asked.room]}`] : [])],
    brief: [{ name: nameOf(n.names, id), notes: [{ text: pays ? `+${money(pays)}` : "not bought", dir: pays ? 1 : -1 }] }],
    place: clearOf(n.ram, box),
  };
}

/** The Equip page: the piece under the cursor, or what is owned of its kind on an empty square. */
function equip(n: Now, cursor: number): LcCompare {
  const kind = Math.min(2, cursor >> 3);
  const id = FIRST[kind]! + (cursor & 7);
  const own = ownedOf(n.ram, kind);
  const base = { price: "", purse: "", short: false };
  const place: ListPlace = {
    row: { x: 96 + 24 * (cursor & 7), y: 72 + 24 * kind, width: 16, height: 16 },
    list: { x: 32, y: 64, width: 256, height: 80 },
  };
  if (!own.includes(id)) {
    const on = worn(n.ram, kind);
    const best = [...own].sort((a, b) => figure(n.facts, b) * works(b) - figure(n.facts, a) * works(a))[0] ?? on;
    const up = figure(n.facts, best) * works(best) > figure(n.facts, on) * works(on);
    return {
      ...base,
      kind: "equip",
      title: ["Your swords", "Your armour", "Your gloves"][kind]!,
      sub: "Nothing in this square yet",
      layout: "many",
      heads: [kind ? "Defence" : "Attack"],
      rows: own.map((o) => ({
        label: nameOf(n.names, o),
        ...(o === on ? { what: "worn", on: true } : {}),
        cells: [{ now: "", after: String(figure(n.facts, o)), dir: 0 }],
      })),
      verdict: up ? `Better than what you wear: ${nameOf(n.names, best)}` : "You wear the best you have",
      tone: up ? 1 : 0,
      notes: [],
      brief: [],
    };
  }
  const change = gearChange(n, id);
  const same = id === worn(n.ram, kind);
  return {
    ...base,
    kind: "equip",
    id,
    title: nameOf(n.names, id),
    sub: same ? "worn now" : `instead of ${nameOf(n.names, worn(n.ram, kind))}`,
    layout: "one",
    heads: same ? [] : ["Now", "After"],
    rows: change.rows,
    verdict: change.verdict,
    tone: change.dir,
    notes: change.notes,
    brief: [{ name: nameOf(n.names, id), notes: [...change.brief, ...(same ? [{ text: "worn", dir: 0 }] : [])] }],
    place,
  };
}

/** The Inventory page: the thing under the cursor, used. Null for an empty square and for things not known here. */
function bag(n: Now, cursor: number): LcCompare | null {
  const id = cursor < ITEMS_LEN ? n.ram[ITEMS + cursor]! : 0;
  const change = id ? useChange(n, id, false) : null;
  if (!change) return null;
  return {
    kind: "bag",
    id,
    title: nameOf(n.names, id),
    sub: "used now",
    price: "",
    purse: "",
    short: false,
    layout: "one",
    heads: change.rows.length ? ["Now", "After"] : [],
    rows: change.rows,
    verdict: change.verdict,
    tone: change.dir,
    notes: change.notes,
    brief: [{ name: nameOf(n.names, id), notes: change.brief }],
    place: {
      row: { x: 16 + 24 * (cursor % 12), y: 56 + 24 * Math.floor(cursor / 12), width: 16, height: 16 },
      list: { x: 16, y: 56, width: 288, height: 96 },
    },
  };
}

// ---- Spells ----

/** Each mix of the elements (1 Air, 2 Fire, 4 Earth, 8 Water): its strength where it strikes, or what it does. */
const SPELLS: { strength?: number; pieces?: number; does?: string }[] = [
  {},
  { strength: 26 },
  { strength: 30 },
  { strength: 28 },
  { does: "5 life off every enemy that stands in the room, whatever its defence" },
  { strength: 35 },
  { strength: 28 },
  { strength: 34, pieces: 6 },
  { does: "Gives 10 life back" },
  { does: "Freezes an enemy for about 2 seconds, without harm" },
  { does: "Ends poison" },
  { strength: 34, pieces: 6 },
  { does: "A ball circles David. It does enemies no harm" },
  { does: "Destroys skeletons near David" },
  { does: "Takes the next few blows for you" },
  { does: "5 life off every enemy in the room, about three times" },
];

const casts = (ram: Uint8Array, mask: number) =>
  mask ? Math.min(...[0, 1, 2, 3].filter((i) => mask & (1 << i)).map((i) => ram[ELEMENTS + i]!)) : 0;

/** What a mix does, in the few words a row has room for. */
const SHORT: Record<number, string> = {
  4: "5 off all in room",
  8: "10 life back",
  9: "freezes an enemy",
  10: "ends poison",
  12: "circles, no harm",
  13: "ends skeletons",
  14: "takes blows",
  15: "5 off all, 3 times",
};

export interface MagicView {
  elements: { name: string; uses: number }[];
  /** The mix now chosen, 0 for none. */
  chosen: number;
  /** Life the sword takes off a goblin from the front. */
  sword: number;
  /** All fifteen, those of one element first. */
  mixes: { mask: number; name: string; does: string; casts: number; tried: boolean }[];
}

const MIXES = Array.from({ length: 15 }, (_, i) => i + 1).sort((a, b) => bitCount(a) - bitCount(b) || a - b);
function bitCount(mask: number): number {
  return [1, 2, 4, 8].filter((bit) => mask & bit).length;
}

/** The elements held and every mix of them, with `tried` the mixes cast so far, a bit each. */
export function magicView(ram: Uint8Array, facts: CompareFacts | null, names: RomNames, tried: number): MagicView | null {
  if (!facts) return null;
  const front = (strength: number) => harm(strength, GOBLIN.defence, true);
  return {
    elements: [0, 1, 2, 3].map((i) => ({ name: nameOf(names, i + 1), uses: ram[ELEMENTS + i]! })),
    chosen: u16(ram, ACTIVE_SPELL) & 15,
    sword: front(figure(facts, worn(ram, 0))),
    mixes: MIXES.map((mask) => {
      const { strength, pieces } = SPELLS[mask]!;
      return {
        mask,
        name: names.spells[mask] || "This mix",
        does: strength ? (pieces ? `${front(strength)} off, ${pieces} pieces` : `${front(strength)} life off`) : SHORT[mask]!,
        casts: casts(ram, mask),
        tried: (tried & (1 << mask)) !== 0,
      };
    }),
  };
}

/** Notices a cast: a use of every element in the chosen mix goes at once, and of no other. */
export class CastWatch {
  private last: number[] | null = null;
  clear(): void {
    this.last = null;
  }
  /** The mix just cast, or 0. */
  look(ram: Uint8Array): number {
    const now = [...ram.subarray(ELEMENTS, ELEMENTS + 4)];
    const last = this.last;
    this.last = u16(ram, GAME_STATE) === 0x12 ? now : null;
    const mask = u16(ram, ACTIVE_SPELL) & 15;
    return last && mask && now.every((n, i) => n === last[i]! - (mask & (1 << i) ? 1 : 0)) ? mask : 0;
  }
}

/** The spell `then` in place of the one chosen. */
function spell(n: Now, then: number, how: string, at: number): LcCompare {
  const now = u16(n.ram, ACTIVE_SPELL) & 15;
  const same = now === then;
  const name = (mask: number) => n.names.spells[mask] || (mask ? "This mix" : "No Magic");
  const [a, b] = [SPELLS[now]!, SPELLS[then]!];
  const compared = !same && now !== 0;
  const front = (s: number) => harm(s, GOBLIN.defence, true);
  const rows: CompareRow[] = [];
  const was = (v: number | undefined) => (compared ? (v ?? "none") : "");
  if (b.strength || (compared && a.strength)) {
    const [x, y] = [a.strength ?? 0, b.strength ?? 0];
    // Against a spell that does no harm neither is the better one: no arrow.
    const by = x && y ? y - x : 0;
    rows.push(row("Strength", "", was(a.strength), b.strength ?? "none", by));
    rows.push(
      row(
        "Harm, front",
        b.pieces ? "each of 6" : "a goblin",
        was(a.strength && front(a.strength)),
        b.strength ? front(b.strength) : "none",
        by,
      ),
    );
  }
  if (then === 8) rows.push(row("Life", `of ${n.most}`, n.life, lifeAfter(n, 10), lifeAfter(n, 10) - n.life));
  if (then)
    rows.push(row("Casts left", "", was(casts(n.ram, now)), casts(n.ram, then), compared ? casts(n.ram, then) - casts(n.ram, now) : 0));
  const sword = harm(figure(n.facts, worn(n.ram, 0)), GOBLIN.defence, true);
  const parts = [0, 1, 2, 3].filter((i) => then & (1 << i)).map((i) => `${nameOf(n.names, i + 1)} ${n.ram[ELEMENTS + i]}`);
  const verdict = !then
    ? "No spell is chosen"
    : b.strength
      ? `${b.pieces ? "6 pieces, each " : ""}${front(b.strength)} off a goblin from the front. Your sword: ${sword}`
      : b.does!;
  return {
    kind: "magic",
    title: name(then),
    sub: same ? "the spell chosen" : how,
    price: "",
    purse: "",
    short: false,
    layout: "one",
    heads: compared && rows.length ? [name(now), name(then)] : then === 8 ? ["Now", "After"] : [],
    rows,
    verdict,
    tone: 0,
    notes: then ? [`One use of each element a cast: ${parts.join(", ")}`] : [],
    brief: [
      {
        name: name(then),
        notes: [
          { text: b.strength ? `Strength ${b.strength}` : then ? "no harm" : "", dir: 0 },
          { text: then ? count(casts(n.ram, then), "cast") : "", dir: 0 },
        ].filter((x) => x.text),
      },
    ],
    place: { row: { x: 48 + 32 * Math.min(at, 3), y: 56, width: 16, height: 24 }, list: { x: 48, y: 40, width: 160, height: 110 } },
  };
}

// ---- What to show ----

const nowOf = (ram: Uint8Array, facts: CompareFacts, names: RomNames): Now => ({
  ram,
  facts,
  names,
  gold: u16(ram, GOLD),
  life: u16(ram, HERO_HP),
  most: ram[MAX_HP_TENS]! * 10,
  poisoned: (ram[CONDITION]! & 4) !== 0,
});

/** How near David has to stand to a thing on the counter. */
const NEAR = 40;

/** The choice the game has open now, or null. The game must be in play or in its menu. */
export function compareView(ram: Uint8Array, facts: CompareFacts | null, names: RomNames): LcCompare | null {
  if (!facts) return null;
  const n = nowOf(ram, facts, names);
  const state = u16(ram, GAME_STATE);
  if (state === 0x1a) {
    const depth = u16(ram, MENU + 2);
    if (depth === 0 || depth > 36) return null;
    const page = u32(ram, MENU + 4 + depth) & 0xffffff;
    const cursor = u16(ram, MENU + 10 + depth);
    const { pages } = facts;
    if (page === pages.equip) return equip(n, cursor);
    if (page === pages.bag) return bag(n, cursor);
    const chosen = u16(ram, ACTIVE_SPELL) & 15;
    if (page === pages.magic) {
      if (cursor > 3 || !ram[ELEMENTS + cursor]) return spell(n, chosen, "", 3);
      const out = chosen & (1 << cursor);
      return spell(n, chosen ^ (1 << cursor), `with ${nameOf(names, cursor + 1)} ${out ? "taken out" : "put in"}`, cursor);
    }
    if (page === pages.mix) return spell(n, cursor & 15, "from the list", 3);
    return null;
  }
  if (state !== 0x12) return null;

  const trader = talk(
    ram,
    facts.traders.flatMap((at) => [at, at + 2]),
  );
  if (trader !== null) {
    const box = u16(ram, trader + 0x14);
    const asked = facts.traders.includes((u32(ram, trader + 0x16) & 0xffffff) - 2);
    const slot = asked ? ram[trader + 0x2d]! : box >= 0xd000 ? ram[box + 0x1a]! : 0xff;
    const id = slot < ITEMS_LEN ? ram[ITEMS + slot]! : 0;
    return id ? sale(n, id, box) : null;
  }

  const shop = facts.shops.find((s) => s.room === u16(ram, ROOM));
  if (!shop) return null;
  const things = onSale(ram, shop);
  const asking = talk(ram, [shop.asks, shop.no]);
  if (asking !== null) {
    const thing = things.find(([, at]) => at === u16(ram, asking + 0x0e));
    const price = u16(ram, asking + 0x10);
    if (thing && price === shop.prices.get(thing[0])) return offer(n, shop, thing[0], "buy", price, u16(ram, asking + 0x14));
  }
  const far = ([, at]: [number, number]) =>
    Math.max(Math.abs(u16(ram, at + 0x0a) - u16(ram, HERO_X)), Math.abs(u16(ram, at + 0x0e) - u16(ram, HERO_Y)));
  const near = things.filter((t) => far(t) <= NEAR).sort((a, b) => far(a) - far(b))[0];
  if (near) return offer(n, shop, near[0], "near", shop.prices.get(near[0])!, 0);
  const all = [...shop.prices.keys()].filter((id) => things.some(([there]) => there === id));
  return all.length ? shelf(n, shop, all) : null;
}

/** Frames a gain stays, about eight seconds. */
const STAYS = 480;

/** Gear or life gained in play: shown for a while, until the next room, the menu or a tap. */
export class GainWatch {
  private last: { gear: number[]; lives: number } | null = null;
  private shown: { id: number; from: number; room: number; until: number } | null = null;

  /** Time jumped: what was seen before says nothing of now. */
  clear(): void {
    this.last = null;
    this.shown = null;
  }
  putAway(): void {
    this.shown = null;
  }

  look(frame: number | undefined, ram: Uint8Array, facts: CompareFacts | null, names: RomNames): LcCompare | null {
    if (!facts || u16(ram, GAME_STATE) !== 0x12) {
      if (u16(ram, GAME_STATE) !== 0x1a) this.last = null;
      this.shown = null;
      return null;
    }
    const now = { gear: [0, 1, 2].map((k) => ram[OWNED + k]!), lives: ram[MAX_HP_TENS]! * 10 };
    const last = this.last;
    this.last = now;
    const room = u16(ram, ROOM);
    const at = frame ?? 0;
    if (last) {
      const kind = now.gear.findIndex((mask, k) => mask & ~last.gear[k]! & 0xff);
      const id = kind < 0 ? 0 : FIRST[kind]! + Math.log2(now.gear[kind]! & ~last.gear[kind]! & -(now.gear[kind]! & ~last.gear[kind]!));
      if (id || now.lives > last.lives) this.shown = { id, from: last.lives, room, until: at + STAYS };
    }
    const s = this.shown;
    if (!s) return null;
    if (at > s.until || at < s.until - STAYS || s.room !== room) {
      this.shown = null;
      return null;
    }
    const n = nowOf(ram, facts, names);
    const base = { price: "", purse: "", short: false, layout: "one" as const, brief: [] };
    if (!s.id) {
      const front = harm(GOBLIN.attack, figure(facts, worn(ram, 1)) + figure(facts, worn(ram, 2)), true);
      return {
        ...base,
        kind: "life",
        title: "More life",
        sub: "for good",
        heads: ["Before", "Now"],
        rows: [
          row("Most life", "", s.from, now.lives, now.lives - s.from),
          row(
            "Blows you last",
            "a goblin, front",
            blows(s.from, front),
            blows(now.lives, front),
            blows(now.lives, front) - blows(s.from, front),
          ),
        ],
        verdict: `Up to ${now.lives} life now, not ${s.from}`,
        tone: 1,
        notes: [],
      };
    }
    const kind = kindOf(s.id);
    if (worn(ram, kind) === s.id) return null;
    const change = gearChange(n, s.id);
    return {
      ...base,
      kind: "found",
      id: s.id,
      title: nameOf(names, s.id),
      sub: `yours, you wear ${nameOf(names, worn(ram, kind))}`,
      heads: ["Now", "After"],
      rows: change.rows,
      verdict: change.verdict,
      tone: change.dir,
      notes: ["Put it on under Start, Equip", ...change.notes],
    };
  }
}
