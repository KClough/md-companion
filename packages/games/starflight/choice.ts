// The choice the player stands at in the starport, as a before-and-after table: a part or a weapon
// in Ship Configuration (buy, sell, repair, the vehicle's kit), a load at the Trade Depot, a new
// officer, a lesson or a post in Personnel. Pure: it reads work RAM and the ROM, and never writes.
//
// Which list is open comes from the 68000's stack: every list of the starport runs in one routine,
// so the return address of its caller names it, and the highlighted row is where the game keeps it.
// Prices, limits, damage and fuel are read from the cartridge's own tables and instructions
// (each address is named below); a ROM without them gets no table at all.

import { goalOf } from "./goal.ts";
import type { Goal } from "./goal.ts";
import { addressesOf, headerRevision, ramAddress, romAddress } from "./addresses.ts";
import { calls, waitingAt } from "./menus.ts";
import { ELEMENT_NAMES, fuelPrice } from "./core/ram/trade.ts";
import { FUEL_ELEMENT, RACE_NAMES, SKILLS } from "./core/ram/map-rev01.ts";
import { SYSTEM_NAMES } from "./core/ram/combat.ts";
import { FRAMES_PER_TENTH, fuelRule, reachOneWay } from "./core/session/planner.ts";
import { titleCase } from "../shared/sentencecase.ts";

export interface ChoiceRow {
  name: string;
  now: string;
  after: string;
  /** 1 better, -1 worse, 0 the same or neither. */
  better: 1 | 0 | -1;
  /** The row the game's own highlight is on, where the table has every row of its list. */
  on?: boolean;
  /** What larger letters leave out: 1 only the largest, 2 the middle size too. */
  drop?: 1 | 2;
}
/** One thing that could be chosen, against what is there now. */
export interface Comparison {
  title: string;
  /** The word on its button, where there are several to look at. */
  tag: string;
  /** What it costs or brings: "7,100 MU". */
  price: string;
  /** What that leaves: "35,300 left", or "3,900 short". */
  purse: string;
  short: boolean;
  heads: [now: string, after: string];
  /** What every row is a figure of, over their names. */
  about?: string;
  rows: ChoiceRow[];
  /** The one sentence that answers "is it better, and what does it cost?", and a line under it. */
  say: string;
  more: string;
  /** What the player can save for (goal.ts): only a part to buy that is not aboard. */
  goal?: string;
}
export type Room = "yard" | "people" | "depot";
export interface Choice {
  room: Room;
  /** Names the list and what it is about: another one is another choice. */
  id: string;
  options: Comparison[];
  /** The option the game's highlight is on. */
  pick: number;
}

const POD_ROOM = 50; // cubic metres a pod
const POD_PRICE = 500; // ROM $15AA8 (buying) and $161FC (selling)
const MOST_PODS = 16; // $15A9E
const FRAMES = 60; // a second, on a US console
const LESSON = 300; // $155E6
/** Shield or armour points of a class: at most 80 each, less by the wear of its system ($18760 by the hull, $18782 by the shields). */
const pointsAt = (efficiency: number, n: number): number => Math.floor((n * 10 * efficiency) / 100) * 8;
const PARTS = ["pods", "engines", "shields", "armor", "weapons"] as const;
export const POSTS = ["Science", "Navigator", "Engineer", "Comms", "Doctor"] as const;
const SKILL_WORDS = ["Science", "Navigation", "Engineering", "Comms", "Medicine"] as const;

export const mu = (n: number): string => n.toLocaleString("en-US");
const cubic = (tenths: number): string => (tenths / 10).toFixed(1);
const row = (name: string, now: number, after: number, show: (n: number) => string = mu, up: 1 | -1 | 0 = 1): ChoiceRow => ({
  name,
  now: show(now),
  after: show(after),
  better: (Math.sign(after - now) * up || 0) as 1 | 0 | -1,
});

// ---- what the cartridge says

export interface Weapon {
  name: string;
  buy: number;
  sell: number;
  /** Hit points a hit takes, at least and at most (they differ for the one that charges while Fire is held). */
  low: number;
  high: number;
  /** Fuel a shot takes, tenths of a cubic metre; one that charges takes it at every gap while Fire is held. */
  fuel: number;
  /** Frames between shots with Fire held. */
  reload: number;
  /** Frames to charge a full shot, or 0 for one that fires at once. */
  charge: number;
  /** The share of its damage it still does at the distance fights are fought. */
  far: number;
  /** The race it does nothing to, or for the one that charges: what its part-charged shots still take from them. */
  spared?: { race: number; hit: number };
}
export interface PortFacts {
  engines: { buy: number; sell: number }[];
  shields: { buy: number; sell: number }[];
  armor: { buy: number; sell: number }[];
  weapons: Weapon[];
  /** The terrain vehicle's kit: bought and sold at one price. */
  kit: { name: string; price: number }[];
  /** MU a point of efficiency, per system of the ship. */
  repair: number[];
  races: { name: string; rate: number; start: number[]; limit: number[] }[];
  items: { name: string; buy: number }[];
  /** Selling and buying shields mends their system for nothing: one of the things revision 01 changed ($15B1E, $16252). */
  shieldsMend: boolean;
}

// Revision 01's addresses; `where` moves them. HITS and SHOTS are addresses of `move.w #value,d0`.
const TABLES = { engines: 0x18bfa, shields: 0x18c0e, armor: 0x18c22 } as const;
const SELLS = { engines: 0x18bbe, shields: 0x18bd2, armor: 0x18be6 } as const;
const WEAPON_BUY = 0x18c36;
const WEAPON_SELL = 0x18c56;
const WEAPON_NAMES = [0x18c76, 0x18c7e] as const;
const KIT_NAMES = [0x18d89, 0x18d92] as const;
const KIT_PRICES = 0x18e06;
/** `lea prices,a0`: the prices of a repair are one of the things revision 01 changed, so its own code says where they are. */
const REPAIR_LEA = 0x149e0;
const RACE_RATE = 0x18b8b;
const RACE_START = 0x18b90;
const RACE_LIMIT = 0x18ba9;
const ITEM_NAMES = 0x76614;
const ITEM_PRICES = 0x1905e;
/** Per weapon, in the shop's order: what a hit takes ($11AAC on), at least and at most, and the fuel of a shot ($107B6 on). */
const HITS = [
  [0x11b1a, 0x11b1a],
  [0x11b32, 0x11b32],
  [0x11b52, 0x11b52],
  [0x11b1a, 0x11b72],
  [0x11b72, 0x11b72],
  [0x11b3a, 0x11b3a],
  [0x11b5a, 0x11b5a],
  [0x11b7a, 0x11b7a],
] as const;
/** Before most of those stands `cmpi.w #race,($9CA4).w`: that race takes nothing from the shot ($11B0A on). */
const SPARES = -0x10;
const COMPARE_RACE = 0x0c78;
/** What the charging weapon's fourth step takes, which has no such test ($11B5A). */
const PART_CHARGED = 0x11b5a;
const SHOTS = [0x107d8, 0x10804, 0x10830, 0x108e0, 0x1085c, 0x10888, 0x108b4, 0x1090c] as const;
const MOVE_TO_D0 = 0x303c;
/** Per weapon, `move.w #frames,($B482).w`: the gap between shots, set when the weapon is chosen ($11F62 on). */
const RELOADS = [0x11f68, 0x11f76, 0x11f84, 0x11fbc, 0x11f92, 0x11fa0, 0x11fae, 0x11fca] as const;
const MOVE_TO_RAM = 0x31fc;
/** The weapon that charges: `move.w #frames,$14(a1)`, run at each of the five steps to a full shot ($111EE). */
const CHARGES = 3;
const CHARGE_STEP = 0x111f8;
const MOVE_TO_RECORD = 0x337c;
/**
 * How much of its damage a weapon still does 48 pixels away, where the nearest ship stood half the time in two
 * fights: measured in a made-up fight, all of it for the rest. Only three shots of ours fly at once, and the Buzz
 * Bombs are slow; the Twin-Beam is never moved on ($111D6) and gone after six frames ($10DA0).
 */
const FAR: Readonly<Record<number, number>> = { 2: 0.35, 6: 0 };

const known = new WeakMap<Uint8Array, PortFacts | null>();

/** The shops' tables, or null for a ROM that does not hold them where they should be. */
export function portFacts(rom: Uint8Array): PortFacts | null {
  let f = known.get(rom);
  if (f === undefined) known.set(rom, (f = readFacts(rom)));
  return f;
}

function readFacts(rom: Uint8Array): PortFacts | null {
  const revision = headerRevision(rom);
  if (!revision || rom.length < 0x100000) return null;
  const where = (a: number) => romAddress(revision, a);
  const b = (a: number) => rom[a];
  const w = (a: number) => (rom[a] << 8) | rom[a + 1];
  const l = (a: number) => w(a) * 65536 + w(a + 2);
  const longs = (a: number, n: number) => Array.from({ length: n }, (_, i) => l(where(a) + 4 * i));
  const bytes = (a: number, n: number) => Array.from({ length: n }, (_, i) => b(where(a) + i));
  /** Capitals up to a $FF, or to a last letter with its top bit set; the shop's lists pad them and add "MU". */
  const words = (at: number) => {
    let s = "";
    for (let i = at; i < at + 32 && rom[i] !== 0xff; i++) {
      s += String.fromCharCode(rom[i] & 0x7f);
      if (rom[i] & 0x80) break;
    }
    return titleCase(s.replace(/\s+MU$/, "").trim());
  };
  const classes = (part: keyof typeof TABLES) => {
    const sell = longs(SELLS[part], 5);
    return longs(TABLES[part], 5).map((buy, i) => ({ buy, sell: sell[i] }));
  };
  const said = [...HITS.flat(), ...SHOTS].map(where);
  if (said.some((a) => a < 0 || w(a) !== MOVE_TO_D0)) return null;
  if (RELOADS.map(where).some((a) => a < 0 || w(a) !== MOVE_TO_RAM || !w(a + 2)) || w(where(CHARGE_STEP)) !== MOVE_TO_RECORD) return null;
  const value = (a: number) => w(where(a) + 2);
  const spared = (i: number) => {
    const at = where(HITS[i][1]) + SPARES;
    return w(at) === COMPARE_RACE ? { spared: { race: w(at + 2), hit: i === CHARGES ? value(PART_CHARGED) : 0 } } : {};
  };
  const named = ([at, text]: readonly [number, number], n: number) => bytes(at, n).map((o) => words(where(text) + o));
  const wBuy = longs(WEAPON_BUY, 8),
    wSell = longs(WEAPON_SELL, 8),
    names = named(WEAPON_NAMES, 8);
  const prices = longs(KIT_PRICES, 9);
  const facts: PortFacts = {
    engines: classes("engines"),
    shields: classes("shields"),
    armor: classes("armor"),
    weapons: names.map((name, i) => ({
      name,
      buy: wBuy[i],
      sell: wSell[i],
      low: value(HITS[i][0]),
      high: value(HITS[i][1]),
      fuel: value(SHOTS[i]),
      reload: value(RELOADS[i]),
      charge: i === CHARGES ? 5 * (value(CHARGE_STEP) + 1) : 0,
      far: FAR[i] ?? 1,
      ...spared(i),
    })),
    kit: named(KIT_NAMES, 9).map((name, i) => ({ name, price: prices[i] })),
    repair: Array.from({ length: 6 }, (_, i) => w(l(where(REPAIR_LEA) + 2) + 2 * i)),
    races: RACE_NAMES.map((name, i) => ({
      name,
      rate: b(where(RACE_RATE) + i),
      start: bytes(RACE_START + 5 * i, 5),
      limit: bytes(RACE_LIMIT + 5 * i, 5),
    })),
    items: Array.from({ length: 17 }, (_, i) => ({ name: words(l(where(ITEM_NAMES) + 4 * i)), buy: w(where(ITEM_PRICES) + 2 * i) })),
    shieldsMend: revision === "01",
  };
  // Every class dearer than the last, and worth less sold than bought: else these are not the tables.
  const rising = [facts.engines, facts.shields, facts.armor].every((t) =>
    t.every((x, i) => x.sell > 0 && x.sell < x.buy && (!i || x.buy > t[i - 1].buy)),
  );
  return rising && facts.repair.every((n) => n > 0 && n < 5000) ? facts : null;
}

// ---- what the ship and the hold are now

export interface PortNow {
  mu: number;
  /** Tenths of a cubic metre. */
  fuel: number;
  used: number;
  pods: number;
  engines: number;
  shields: number;
  armor: number;
  /** One bit a weapon, in the shop's order. */
  weapons: number;
  /** One bit a piece of kit, from the first. */
  kit: number;
  /** What the shields come back to; the points of the moment are 0 while they are lowered. */
  shieldPoints: number;
  armorPoints: number;
  systems: number[];
  items: number[];
  /** The fuel's price today, MU per cubic metre. */
  fuelPrice: number;
}
/** The classes last fitted, for a slot emptied by selling: the part a new one is really compared with. */
export interface Had {
  engines: number;
  shields: number;
  armor: number;
  /** The points they still had. */
  shieldPoints?: number;
  armorPoints?: number;
}

const purse = (have: number, change: number): Pick<Comparison, "purse" | "short"> =>
  have + change < 0 ? { purse: `${mu(-have - change)} short`, short: true } : { purse: `${mu(have + change)} left`, short: false };
const least = (r: ChoiceRow, drop: 1 | 2 = 2): ChoiceRow => ({ ...r, drop });
/** Where the sum above has nothing to add up. */
const NO_SALE = { purse: "", short: false } as const;
const NONE = "None";
const classWord = (n: number) => (n ? `Class ${n}` : NONE);

/** How far this fuel goes one way with engines of a class; the tesseract aboard halves what they take ($A71A). */
export function rangeOf(engineClass: number, fuelTenths: number, items: readonly number[] = []): number {
  if (!engineClass) return 0;
  return Math.round(reachOneWay((fuelTenths / 10) * (items[10] === 1 ? 2 : 1), fuelRule(engineClass, null)));
}

/** A class of engines, shields or armour against what is fitted (or what was, before it was sold). */
export function compareClass(f: PortFacts, now: PortNow, part: "engines" | "shields" | "armor", to: number, had: Had): Comparison {
  const fitted = now[part],
    was = fitted || had[part],
    back = fitted ? f[part][fitted - 1].sell : 0,
    cost = f[part][to - 1].buy - back,
    same = was === to;
  const rows: ChoiceRow[] = [];
  let say: string,
    more: string,
    // Nothing to say about the same class again, unless a new one would have more points.
    plain = same;
  if (part === "engines") {
    const tank = now.fuel >= 10 ? now.fuel : 100;
    const a = rangeOf(was, tank, now.items),
      b = rangeOf(to, tank, now.items);
    rows.push(row("Range, squares", a, b), least({ name: "Speed", now: "Same", after: "Same", better: 0 }));
    say = !was
      ? `${b} map squares on ${cubic(tank)} fuel`
      : `${capital(against(FRAMES_PER_TENTH[was], FRAMES_PER_TENTH[to], "range"))} on the same fuel`;
    more = `Range is one way, on ${cubic(tank)} fuel.${fitted ? "" : " Mass changes nothing in flight."}`;
  } else {
    const shields = part === "shields",
      wear = shields ? (f.shieldsMend ? 100 : now.systems[4]) : now.systems[0];
    const a = fitted
        ? shields
          ? now.shieldPoints
          : now.armorPoints
        : ((shields ? had.shieldPoints : had.armorPoints) ?? pointsAt(wear, was)),
      b = pointsAt(wear, to),
      whole = pointsAt(100, to);
    rows.push(row(shields ? "Shield points" : "Armor points", a, b));
    if (b < whole) {
      // Armor is worked out once, when it is bought; the repair of the shields works theirs out again ($1887E).
      say = shields
        ? `${b} points now, ${whole} once the shields are repaired`
        : `Repair the hull first: ${whole} points then, ${b} if you buy now`;
      more = shields
        ? `Their system is at ${wear}%: its repair costs ${mu((100 - wear) * f.repair[4])} MU.`
        : `The hull is at ${wear}%: its repair costs ${mu((100 - wear) * f.repair[0])} MU.`;
      plain = false;
    } else {
      plain = same && b <= a;
      say = same
        ? `The class you ${fitted ? "have" : "sold"}, but new: ${mu(b - a)} points more`
        : b === a
          ? "As many points as yours has now"
          : `Takes ${mu(Math.abs(b - a))} ${b < a ? "less" : "more"} damage before ${shields ? "the armor does" : "the ship's systems do"}`;
      more = shields ? "All classes grow back at the same pace." : "The extra weight changes nothing in flight.";
    }
  }
  if (plain) say = fitted ? "This is the class you have" : "The same as the one you sold";
  rows.push(least(row("Sells back for", was ? f[part][was - 1].sell : 0, f[part][to - 1].sell)));
  return {
    title: `${part === "engines" ? "Engines" : part === "shields" ? "Shields" : "Armor"}: class ${to}`,
    tag: String(to),
    price: !fitted ? `${mu(cost)} MU` : cost < 0 ? `Brings ${mu(-cost)} MU after selling yours` : `${mu(cost)} MU after selling yours`,
    ...purse(now.mu, -cost),
    heads: [fitted || !was ? classWord(was) : `Sold: class ${was}`, classWord(to)],
    rows,
    say,
    more: fitted ? `Sell class ${fitted} first: ${mu(back)} MU back. ${more}` : more,
    ...(to > fitted ? { goal: `${part}:${to}` } : {}),
  };
}

export function comparePod(now: PortNow): Comparison {
  const full = now.pods >= MOST_PODS,
    pods = full ? now.pods : now.pods + 1;
  return {
    title: "Cargo pod",
    tag: "Pod",
    price: full ? "No more to buy" : `${mu(POD_PRICE)} MU`,
    ...(full ? NO_SALE : purse(now.mu, -POD_PRICE)),
    heads: ["Now", full ? "Full" : "One more"],
    rows: [
      least(row("Pods", now.pods, pods)),
      least(row("Hold takes", now.pods * POD_ROOM, pods * POD_ROOM), 1),
      row("Room left", now.pods * POD_ROOM * 10 - now.used, pods * POD_ROOM * 10 - now.used, cubic),
    ],
    say: full ? `No ship takes more than ${MOST_PODS} pods` : `Room for ${POD_ROOM} more`,
    more: `A pod sells back for the full ${POD_PRICE}. It slows nothing.`,
    ...(full ? {} : { goal: `pods:${pods}` }),
  };
}

/** Shots a second with Fire held: full ones, for the weapon that charges. */
const rate = (x: Weapon): number => FRAMES / (x.charge || x.reload);
/** Damage a second with Fire held and every shot hitting: what a fight showed for each of the eight. */
export const perSecond = (x: Weapon): number => x.high * rate(x);
/** The same from a distance. */
export const fromAfar = (x: Weapon): number => perSecond(x) * x.far;
/** Fuel a second, tenths: one shot's worth at every gap, charging or not. */
const burns = (x: Weapon): number => (x.fuel * FRAMES) / x.reload;
export const perFuel = (x: Weapon): number => (perSecond(x) * 10) / burns(x);
/** Fuel a second from a distance: fewer shots leave where the last ones are still on their way. */
const spent = (x: Weapon): number => burns(x) * (x.far || 1);
/** The best aboard: from a distance first, for a player cannot choose to be close. */
const best = (f: PortFacts, owned: number): Weapon | null =>
  f.weapons
    .filter((_, i) => owned & (1 << i))
    .sort((a, b) => fromAfar(b) - fromAfar(a) || perSecond(b) - perSecond(a) || burns(a) - burns(b))[0] ?? null;
const PART = [
  "",
  "",
  "half",
  "a third of",
  "a quarter of",
  "a fifth of",
  "a sixth of",
  "a seventh of",
  "an eighth of",
  "a ninth of",
  "a tenth of",
];
/** How much of something, against what there is: "half the fuel", "20% less fuel", "3 times the fuel". */
export function against(have: number, get: number, what: string): string {
  const r = get / have;
  if (Math.abs(r - 1) < 0.03) return `the same ${what}`;
  if (r > 0.55 && r < 1.9) return `${Math.round(Math.abs(r - 1) * 100)}% ${r > 1 ? "more" : "less"} ${what}`;
  if (r >= 1.9) {
    const n = r >= 10 ? Math.round(r) : Math.round(r * 10) / 10;
    return `${n === 2 ? "twice" : `${n} times`} the ${what}`;
  }
  const n = Math.round(1 / r);
  return n > 10 ? `less than a tenth of the ${what}` : `${Math.abs(1 / r - n) > 0.05 ? "about " : ""}${PART[n]} the ${what}`;
}
const are = (x: Weapon) => (x.name.endsWith("s") ? "are" : "is");
const one = (name: string) => `${/^[AEIOU]/.test(name) ? "An" : "A"} ${name}`;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function weaponRows(a: Weapon | null, b: Weapon | null): ChoiceRow[] {
  const line = (name: string, of: (x: Weapon) => number): ChoiceRow => {
    const [now, after] = [a, b].map((x) => (x ? of(x) : 0));
    return {
      name,
      now: a ? mu(Math.round(now)) : "-",
      after: b ? mu(Math.round(after)) : "-",
      better: Math.sign(Math.round(after) - Math.round(now)) as 1 | 0 | -1,
    };
  };
  const fuel = line("For 1 fuel", perFuel);
  return [least(line("A second close up", perSecond)), line("From a distance", fromAfar), a && b ? fuel : { ...fuel, better: 0 }];
}

/** What a weapon does close up, where that is more than from a distance. */
const closeUp = (x: Weapon) => (x.far < 1 ? `; ${Math.round(10 / x.far) / 10} times that close up` : "");
/** The fuel beside the damage, in words: one figure in the sentence is enough. */
function fuelWord(have: number, get: number): string {
  const r = get / have;
  if (Math.abs(r - 1) < 0.03) return "the same fuel";
  return `${r >= 3 || r <= 1 / 3 ? "much " : ""}${r > 1 ? "more" : "less"} fuel`;
}

export function compareWeapon(f: PortFacts, now: PortNow, i: number): Comparison {
  const x = f.weapons[i],
    old = best(f, now.weapons),
    shots = Math.round(rate(x) * 10) / 10,
    each = mu(Math.round(((burns(x) / rate(x)) * now.fuelPrice) / 10));
  let say: string;
  if (!x.far) say = `No damage from a distance; ${mu(Math.round(perSecond(x)))} a second close up`;
  else if (!old) say = `Your first weapon: ${mu(Math.round(fromAfar(x)))} damage a second${closeUp(x)}`;
  else if (!old.far) say = `${mu(Math.round(fromAfar(x)))} damage a second from a distance, yours none${closeUp(x)}`;
  else {
    const stronger = fromAfar(x) > fromAfar(old),
      // "But" where one side is paid for with the other: more damage for more fuel, or less for less.
      but = stronger === spent(x) > spent(old) ? ", but" : " and";
    say = `${capital(against(fromAfar(old), fromAfar(x), "damage a second"))}${but} ${fuelWord(spent(old), spent(x))}`;
    if (!stronger && x.high > old.high && rate(x) < rate(old)) say += ", slow to fire";
    // Not worth saying where it is the weaker one close up too.
    if (perSecond(x) > perSecond(old)) say += closeUp(x);
  }
  return {
    title: x.name,
    tag: x.name,
    price: `${mu(x.buy)} MU`,
    ...purse(now.mu, -x.buy),
    heads: [old?.name ?? NONE, "This one"],
    about: "Damage",
    rows: weaponRows(old, x),
    say,
    more: `${shots} ${x.charge ? "full shots" : "shots"} a second, ${each} MU of fuel each.${x.charge ? " Hold Fire to charge, let go to shoot." : ""}${old && !x.charge ? " You keep the others too." : ""}`,
    ...(now.weapons & (1 << i) ? {} : { goal: `weapons:${i}` }),
  };
}

/** Selling a part from the yard's Sell list: null where there is nothing of it to sell. */
export function compareSale(f: PortFacts, now: PortNow, part: (typeof PARTS)[number]): Comparison | null {
  const sale = (title: string, brings: number, cost: number, rows: ChoiceRow[], say: string, heads: [string, string]): Comparison => ({
    title,
    tag: title,
    price: `Brings ${mu(brings)} MU`,
    ...purse(now.mu, brings),
    heads,
    rows,
    say,
    more: cost > brings ? `The same again costs ${mu(cost)}: ${mu(cost - brings)} lost.` : "Buying it back costs the same.",
  });
  if (part === "pods") {
    const left = (now.pods - 1) * POD_ROOM * 10,
      can = now.pods > 1 && now.used <= left;
    return {
      ...sale(
        "Sell a cargo pod",
        can ? POD_PRICE : 0,
        can ? POD_PRICE : 0,
        [
          least(row("Pods", now.pods, can ? now.pods - 1 : now.pods), 1),
          row("Room left", now.pods * POD_ROOM * 10 - now.used, (can ? left : left + POD_ROOM * 10) - now.used, cubic),
        ],
        can ? `Room for ${POD_ROOM} less` : now.pods > 1 ? "The hold is too full to give one up" : "The last pod stays",
        ["Now", "One less"],
      ),
      ...(can ? {} : { price: "Not for sale now", ...NO_SALE, more: "" }),
    };
  }
  if (part === "weapons") return null; // its own list
  const c = now[part];
  if (!c) return null;
  const t = f[part][c - 1],
    word = part === "engines" ? "Engines" : part === "shields" ? "Shields" : "Armor";
  const rows =
    part === "engines"
      ? [row("Range, squares", rangeOf(c, now.fuel, now.items), 0)]
      : [row(part === "shields" ? "Shield points" : "Armor points", part === "shields" ? now.shieldPoints : now.armorPoints, 0)];
  return sale(`Sell ${word.toLowerCase()}: class ${c}`, t.sell, t.buy, rows, "Makes room for another class", [classWord(c), NONE]);
}

export function compareWeaponSale(f: PortFacts, now: PortNow, i: number): Comparison {
  const x = f.weapons[i],
    old = best(f, now.weapons),
    left = best(f, now.weapons & ~(1 << i));
  return {
    title: `Sell: ${x.name}`,
    tag: x.name,
    price: `Brings ${mu(x.sell)} MU`,
    ...purse(now.mu, x.sell),
    heads: [old?.name ?? NONE, left?.name ?? NONE],
    about: "Damage",
    rows: weaponRows(old, left),
    say:
      !left || !old
        ? "Leaves the ship unarmed"
        : left === old
          ? `The ${left.name} ${are(left)} still your best`
          : `The ${left.name} ${are(left)} then your best${left.far ? `: ${against(fromAfar(old), fromAfar(left), "damage a second")}` : ", but only close up"}`,
    more: `The same again costs ${mu(x.buy)}: ${mu(x.buy - x.sell)} lost.`,
  };
}

/** What a piece of the vehicle's kit changes, where the cartridge says it in numbers; the rest go without a row. */
const KIT_ROWS: Readonly<Record<number, { row: ChoiceRow; say: string }>> = {
  3: { row: row("Vehicle's hold", 50, 100), say: "Carries twice the load a trip" }, // $6EFA, $6F0A
  4: { row: row("Speed on open ground", 100, 150, (n) => `${n}%`), say: "Half as fast again on open ground" }, // $9D24, $9E1C
  5: { row: row("Vehicle's armor", 224, 448), say: "Stands twice the damage" }, // $9362, $937E
  6: { row: row("Stun shots at once", 1, 3), say: "Three shots side by side" }, // $80F0
};
export function compareKit(f: PortFacts, now: PortNow, i: number, selling: boolean): Comparison {
  const x = f.kit[i],
    k = KIT_ROWS[i],
    turn = (r: ChoiceRow): ChoiceRow => (selling ? { ...r, now: r.after, after: r.now, better: (-r.better || 0) as 1 | 0 | -1 } : r);
  return {
    title: selling ? `Sell: ${x.name}` : x.name,
    tag: x.name,
    price: selling ? `Brings ${mu(x.price)} MU` : `${mu(x.price)} MU`,
    ...purse(now.mu, selling ? x.price : -x.price),
    heads: selling ? ["With", "Without"] : ["Now", "With it"],
    rows: k ? [turn(k.row)] : [],
    say: k && !selling ? k.say : selling ? "Brings what it cost" : "Sells back for all it costs",
    more: k && !selling ? "It sells back for all it costs." : "For the terrain vehicle.",
    ...(selling ? {} : { goal: `kit:${i}` }),
  };
}

export function compareRepair(f: PortFacts, now: PortNow, i: number): Comparison {
  const at = now.systems[i] ?? 100,
    cost = (100 - at) * f.repair[i];
  const rows = [row(SYSTEM_NAMES[i], at, 100, (n) => `${n}%`)];
  if (i === 4 && now.shields) rows.push(row("Shield points", now.shieldPoints, pointsAt(100, now.shields)));
  return {
    title: `Repair: ${SYSTEM_NAMES[i].toLowerCase()}`,
    tag: SYSTEM_NAMES[i],
    price: `${mu(cost)} MU`,
    ...purse(now.mu, -cost),
    heads: ["Now", "Repaired"],
    rows,
    say: at >= 100 ? "Nothing to repair" : `${100 - at}% to mend at ${mu(f.repair[i])} MU each`,
    more:
      i || at >= 100
        ? ""
        : now.armor
          ? `Armor already fitted stays at ${now.armorPoints} points. Buy armor after this repair, not before.`
          : "Buy armor after this repair, not before: a worn hull weakens it for good.",
  };
}

// ---- the crew

export function compareRace(f: PortFacts, i: number): Comparison {
  const r = f.races[i];
  const most = (k: number) => Math.max(...f.races.map((x) => Math.max(x.limit[k], x.start[k]))),
    top = (x: { start: number[]; limit: number[] }, k: number) => Math.max(x.limit[k], x.start[k]);
  const strong = SKILL_WORDS.filter((_, k) => r.rate && top(r, k) === most(k));
  return {
    title: r.name,
    tag: r.name,
    price: r.rate ? `${r.rate} points a lesson, ${LESSON} MU` : "Cannot be trained",
    purse: "",
    short: false,
    heads: ["Starts", "Limit"],
    rows: SKILL_WORDS.map((name, k) => ({
      name,
      now: String(r.start[k]),
      after: String(r.rate ? r.limit[k] : r.start[k]),
      better: !r.rate ? 0 : r.limit[k] === most(k) ? 1 : r.limit[k] <= 100 ? -1 : 0,
    })),
    say: !r.rate
      ? "Skilled from the start, but never learns more"
      : strong.length
        ? `Highest limit in ${list(strong)}`
        : `Good at everything, best at ${SKILL_WORDS[r.limit.indexOf(Math.max(...r.limit))]}`,
    more: "",
  };
}
const list = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Lessons from `at` to the limit, and what they cost: the last one is free when it would go past the limit ($155D8). */
export function lessons(at: number, rate: number, limit: number): { count: number; cost: number } {
  if (!rate || at >= limit) return { count: 0, cost: 0 };
  const paid = Math.floor((limit - at) / rate);
  return { count: Math.ceil((limit - at) / rate), cost: paid * LESSON };
}
export function compareLesson(f: PortFacts, have: number, race: number, skills: readonly number[], pick: number): Comparison {
  const r = f.races[race],
    // A lesson raises the marked skill alone.
    next = (k: number) => (k === pick ? Math.max(skills[k], Math.min(skills[k] + r.rate, r.limit[k])) : skills[k]),
    done = skills[pick] >= r.limit[pick],
    free = skills[pick] + r.rate > r.limit[pick],
    full = lessons(skills[pick], r.rate, r.limit[pick]);
  return {
    title: `Train: ${SKILL_WORDS[pick]}`,
    tag: "",
    price: done
      ? "No more lessons"
      : `${free ? "Free" : `${LESSON} MU`} for ${next(pick) - skills[pick]} ${next(pick) - skills[pick] === 1 ? "point" : "points"}`,
    ...(done ? NO_SALE : purse(have, free ? 0 : -LESSON)),
    heads: ["Now", "One lesson"],
    rows: SKILL_WORDS.map((name, k) => ({
      name,
      now: String(skills[k]),
      after: `${next(k)}/${r.limit[k]}`,
      better: Math.sign(next(k) - skills[k]) as 1 | 0 | -1,
      on: k === pick,
      ...(k === pick ? {} : { drop: 1 as const }),
    })),
    say: full.count
      ? `${full.count} ${full.count === 1 ? "lesson fills" : "lessons fill"} it: ${full.cost ? `${mu(full.cost)} MU` : "free"}`
      : `${one(r.name)} learns no more of this`,
    more: "Cancel takes every lesson back.",
  };
}

export interface Officer {
  name: string;
  race: string;
  health: number;
  skills: number[];
}
export function comparePost(crew: readonly Officer[], posts: readonly number[], post: number, to: number): Comparison {
  const holder = crew[(posts[post] ?? 0) - 1] ?? null,
    man = crew[to],
    also = POSTS.filter((_, k) => k !== post && posts[k] === to + 1);
  const a = holder?.skills[post] ?? 0,
    b = man.skills[post];
  return {
    title: `${POSTS[post]}: ${man.name}`,
    tag: man.name,
    price: man.race,
    purse: "",
    short: false,
    heads: [holder?.name ?? "Nobody", man.name],
    rows: [row(SKILL_WORDS[post], a, b), row("Health", holder?.health ?? 0, man.health, (n) => `${n}%`)].map((r) =>
      holder ? r : { ...r, now: "-", better: 0 },
    ),
    say:
      holder === man
        ? "Holds this post now"
        : !holder
          ? "Nobody holds this post now"
          : b === a
            ? "Just as good here"
            : `${Math.abs(b - a)} ${b > a ? "better" : "worse"} at ${SKILL_WORDS[post].toLowerCase()}`,
    more: also.length ? `Also stands at ${list(also)}.` : "",
  };
}

// ---- the Trade Depot

export interface Goods {
  name: string;
  /** Tenths held of it (the depot's own count while a list is open). */
  held: number;
  price: number;
  /** The element's number, or null for a thing counted by its own size. */
  element: number | null;
  /** The found thing's number (17 of them), or null. */
  item: number | null;
  /** Hold room one takes, tenths, for things counted whole. */
  size: number;
}
/** What a found thing does while it is aboard, where the cartridge tests for it. */
const ITEM_DOES: Readonly<Record<number, string>> = {
  7: "While it is aboard your weapons do not arm.", // $CDA0
  9: "While it is aboard shields grow back twice as fast.", // $A366
  10: "While it is aboard every tank goes twice as far.", // $A71A
  12: "While it is aboard you see which race a ship is.", // $FE5E
};
/** The most of a load the depot lets the player take: what the purse pays for and what the hold takes ($174A8). */
export const mostToBuy = (now: PortNow, price: number): number =>
  Math.max(0, Math.min(9999, Math.floor((now.mu * 10) / price), now.pods * POD_ROOM * 10 - now.used));

/** A load bought or sold, `amount` in tenths (null: the most there can be). */
export function compareLoad(now: PortNow, g: Goods, selling: boolean, amount: number | null): Comparison {
  if (g.item !== null) {
    const sell = g.price >> 1,
      does = ITEM_DOES[g.item] ?? "";
    return {
      title: selling ? `Sell: ${g.name}` : g.name,
      tag: g.name,
      price: selling ? `Brings ${mu(sell)} MU` : `${mu(g.price)} MU`,
      ...purse(now.mu, selling ? sell : -g.price),
      heads: ["Now", "After"],
      rows: [{ name: "Aboard", now: selling ? "Yes" : "No", after: selling ? "No" : "Yes", better: 0 }],
      say: selling ? `Buying it back costs ${mu(g.price)} MU` : `Sells back for ${mu(sell)} MU, half its price`,
      more: does,
    };
  }
  const most = selling ? g.held : mostToBuy(now, g.price),
    n = Math.min(amount ?? most, most),
    worth = Math.floor((n * g.price) / 10),
    room = now.pods * POD_ROOM * 10 - now.used,
    takes = g.element === null ? Math.floor((n * g.size) / 10) : n;
  const after = { held: selling ? g.held - n : g.held + n, room: selling ? room + takes : room - takes };
  const fuel = g.element === FUEL_ELEMENT;
  const rows = [row("Held", g.held, after.held, cubic, 0), row("Room left", room, after.room, cubic, 0)];
  if (fuel && now.engines)
    rows.push(row("Range, squares", rangeOf(now.engines, g.held, now.items), rangeOf(now.engines, after.held, now.items)));
  return {
    title: `${selling ? "Sell" : "Buy"}: ${g.name}`,
    tag: g.name,
    price: `${mu(g.price)} MU ${g.element === null ? "each" : "a cubic metre"}`,
    ...purse(now.mu, selling ? worth : -worth),
    heads: ["Now", "After"],
    rows,
    say:
      amount === 0
        ? "Nothing yet"
        : !n
          ? selling
            ? "None aboard to sell"
            : room <= 0
              ? "The hold is full"
              : "Not enough MU for any"
          : `${cubic(n)}${g.element === null ? "" : n === 10 ? " cubic metre" : " cubic metres"} ${selling ? "bring" : "cost"}${n === 10 ? "s" : ""} ${mu(worth)} MU${amount === null ? (selling ? ", all of it" : ", the most you can take") : ""}`,
    more: fuel
      ? selling && after.held < 100
        ? "This is the ship's fuel: keep enough to fly."
        : now.fuelPrice < 2000
          ? `This is the ship's fuel. It goes up to ${now.fuelPrice < 1500 ? "1,500 MU on day 20 of month 2" : "2,000 MU on day 15 of month 5"}.`
          : "This is the ship's fuel."
      : g.element === null
        ? ""
        : "The depot buys and sells it at one price.",
  };
}

// ---- reading the choice out of the running game

/** Which list is open, by the return address its caller left on the stack (revision 01). */
const LISTS = {
  buy: 0x15a0a,
  classes: 0x15e5c,
  weapons: 0x15ca6,
  sell: 0x1615e,
  sellWeapons: 0x162f4,
  kit: 0x16756,
  sellKit: 0x168fa,
  repair: 0x14924,
  race: 0x14d78,
  post: 0x152de,
  officer: 0x1537e,
} as const;
/** Three of those calls stand in stretches revision 01 changed: where they are in revision 00. */
const LISTS_00: Partial<Record<keyof typeof LISTS, number>> = { buy: 0x15988, sell: 0x160c8, sellWeapons: 0x1624c };
/** The button tables ($95A6) of the rooms that share one loop. */
const ROOMS: readonly [number, Room][] = [
  [0x144e4, "people"],
  [0x1486e, "yard"],
  [0x1488c, "yard"],
  [0x14afa, "depot"],
];
/** Work RAM, revision 01: what the lists work on, live while they are open (`prices`: the table a list of classes was opened with). */
const RAM = {
  mu: 0x9978,
  fuel: 0x9572,
  used: 0xb7c6,
  classes: 0x9998,
  kit: 0x99c6,
  systems: 0xba4d,
  armorPoints: 0x936a,
  shieldPoints: 0xb488,
  items: 0xae66,
  row: 0x9986,
  row2: 0x9988,
  listed: 0x99bc,
  total: 0x99a4,
  prices: 0x99b8,
  table: 0x95a6,
  crewCount: 0x99cb,
  skills: 0x99cc,
  health: 0x99e5,
  race: 0x99ea,
  names: 0x99ef,
  posts: 0x9992,
  officerRace: 0x95ce,
  officerSkills: 0x95ba,
  goods: 0x95d8,
  month: 0x943e,
  day: 0x943d,
} as const;
const ITEM_COUNT = 17;
const GOODS_SIZE = 0x52f2;

/** One reader a session: it remembers the class last fitted, and holds the table through the frames the game is busy. */
export class ChoiceReader {
  private readonly facts: PortFacts | null;
  private readonly at: Record<keyof typeof RAM, number>;
  private readonly lists: Map<number, keyof typeof LISTS>;
  private readonly rooms: Map<number, Room>;
  private had: Had = { engines: 0, shields: 0, armor: 0 };
  private last: Choice | null = null;
  private seen: PortNow | null = null;
  /** The game waits at a room's buttons with no list open: what was bought is bought, and Cancel cannot take it back. */
  settled = false;
  private readonly rom: Uint8Array;

  constructor(rom: Uint8Array) {
    this.rom = rom;
    this.facts = portFacts(rom);
    const revision = headerRevision(rom) ?? "01";
    this.at = Object.fromEntries(Object.entries(RAM).map(([k, a]) => [k, ramAddress(revision, a)])) as Record<keyof typeof RAM, number>;
    this.lists = new Map(
      (Object.keys(LISTS) as (keyof typeof LISTS)[]).map((k) => [(revision === "00" && LISTS_00[k]) || romAddress(revision, LISTS[k]), k]),
    );
    this.rooms = new Map(ROOMS.map(([a, r]) => [romAddress(revision, a), r]));
    // A list's return address must follow a call, or this is another build.
    const list = romAddress(revision, 0x15ea8);
    if ([...this.lists.keys()].some((a) => a < 0 || !calls(rom, a, list))) this.facts = null;
  }

  /** Time jumped (a state loaded, a rewind): what was seen before is not this game's past. */
  forget(): void {
    this.had = { engines: 0, shields: 0, armor: 0 };
    this.last = null;
  }

  /** The room of the starport the player is in, for the three that share a loop; null in a frame that cannot say. */
  room(ram: Uint8Array): Room | null {
    return this.rooms.get(u32(ram, this.at.table)) ?? null;
  }

  /** The choice on show, or null. `inRoom`: the game is in one of the starport's rooms. */
  read(ram: Uint8Array, inRoom: boolean): Choice | null {
    const f = this.facts;
    if (!f || ram.length < 0x10000) return null;
    this.seen = this.now(ram);
    this.settled = false;
    const c = this.at.classes;
    for (const [i, part] of (["engines", "shields", "armor"] as const).entries()) if (ram[c + i]) this.had[part] = ram[c + i];
    if (ram[c + 1]) this.had.shieldPoints = u16(ram, this.at.shieldPoints);
    if (ram[c + 2]) this.had.armorPoints = u16(ram, this.at.armorPoints);
    if (!inRoom) return (this.last = null);
    const wait = waitingAt(this.rom, ram);
    if (!wait) return this.last;
    const room = this.room(ram);
    return (this.last = room && this.choice(f, ram, room, wait));
  }

  /** What a marked part takes with the ship as it was last seen; null for no such part. */
  goal(id: string): Goal | null {
    return this.facts && this.seen && goalOf(this.facts, this.seen, id);
  }

  private now(ram: Uint8Array): PortNow {
    const a = this.at,
      c = a.classes;
    const bcd = (b: number) => (b >> 4) * 10 + (b & 15);
    return {
      mu: u32(ram, a.mu),
      fuel: u16(ram, a.fuel),
      used: u16(ram, a.used),
      pods: ram[c + 5],
      engines: ram[c],
      shields: ram[c + 1],
      armor: ram[c + 2],
      weapons: ram[c + 3],
      kit: u16(ram, a.kit) >> 7,
      shieldPoints: u16(ram, a.shieldPoints),
      armorPoints: u16(ram, a.armorPoints),
      systems: [...ram.subarray(a.systems, a.systems + 6)],
      items: Array.from({ length: ITEM_COUNT }, (_, i) => u16(ram, a.items + 2 * i)),
      fuelPrice: fuelPrice(bcd(ram[a.month]), bcd(ram[a.day])) ?? 1000,
    };
  }

  private choice(f: PortFacts, ram: Uint8Array, room: Room, wait: { slot: number; ret: number }): Choice | null {
    const a = this.at,
      A = addressesOf(this.rom),
      now = this.now(ram),
      at = u16(ram, a.row);
    if (room === "depot") return this.load(ram, now, wait);
    if (wait.ret === A.rom.TRAIN_WAIT) {
      const race = ram[a.officerRace],
        skills = Array.from({ length: 5 }, (_, k) => u16(ram, a.officerSkills + 2 * k));
      return f.races[race]?.rate && at < 5 ? { room, id: "train", options: [compareLesson(f, now.mu, race, skills, at)], pick: 0 } : null;
    }
    // The innermost list on the stack, from where the game waits up.
    let list: keyof typeof LISTS | undefined;
    for (let s = wait.slot; s <= A.ram.STACK_TOP && !list; s += 2) list = this.lists.get(u32(ram, s));
    if (!list) {
      this.settled = true;
      return null;
    }
    const made = (options: (Comparison | null)[], pick: number, id: string = list!): Choice | null =>
      options[pick] ? { room, id, options: options as Comparison[], pick } : null;
    /** The rows of a list that leaves out what is not on offer. */
    const listed = Array.from({ length: Math.min(9, u16(ram, a.total) + 1) }, (_, i) => ram[a.listed + i]);
    const part = PARTS[at];
    switch (list) {
      case "buy":
        if (part === "pods") return made([comparePod(now)], 0, "buy:pods");
        if (part === "weapons") {
          const left = f.weapons.map((_, i) => i).filter((i) => !(now.weapons & (1 << i)));
          return left.length
            ? made(
                left.map((i) => compareWeapon(f, now, i)),
                0,
                "buy:weapons",
              )
            : null;
        }
        if (!part) return null;
        return made(
          f[part].map((_, i) => compareClass(f, now, part, i + 1, this.had)),
          Math.min(4, now[part] || this.had[part]),
          `buy:${part}`,
        );
      case "classes": {
        const table = u32(ram, a.prices);
        const which = (["engines", "shields", "armor"] as const).find((p) => romAddress(A.revision, TABLES[p]) === table);
        return which
          ? made(
              f[which].map((_, i) => compareClass(f, now, which, i + 1, this.had)),
              at,
              `class:${which}`,
            )
          : null;
      }
      case "weapons":
        return f.weapons[listed[at]]
          ? made(
              listed.filter((i) => f.weapons[i]).map((i) => compareWeapon(f, now, i)),
              at,
            )
          : null;
      case "sell":
        return part && part !== "weapons" ? made([compareSale(f, now, part)], 0, `sell:${part}`) : null;
      case "sellWeapons":
        return f.weapons[listed[at]]
          ? made(
              listed.filter((i) => f.weapons[i]).map((i) => compareWeaponSale(f, now, i)),
              at,
            )
          : null;
      case "kit":
      case "sellKit": {
        const rows = f.kit.map((_, i) => i).filter((i) => !!(now.kit & (1 << i)) === (list === "sellKit"));
        return made(
          rows.map((i) => compareKit(f, now, i, list === "sellKit")),
          at,
        );
      }
      case "repair":
        return made(
          f.repair.map((_, i) => compareRepair(f, now, i)),
          at,
        );
      case "race":
        return made(
          f.races.map((_, i) => compareRace(f, i)),
          at,
        );
      case "post":
      case "officer": {
        const crew = this.crew(ram),
          posts = [...ram.subarray(a.posts, a.posts + 5)],
          post = list === "post" ? at : u16(ram, a.row2);
        if (!crew.length || post > 4) return null;
        const options = crew.map((_, i) => comparePost(crew, posts, post, i));
        // With the posts listed: whoever is best at the one marked.
        const top = crew.reduce((b, c, i) => (c.skills[post] > crew[b].skills[post] ? i : b), 0);
        return made(options, list === "post" ? top : at, `post:${post}`);
      }
    }
  }

  private crew(ram: Uint8Array): Officer[] {
    const a = this.at;
    return Array.from({ length: Math.min(5, ram[a.crewCount]) }, (_, i) => ({
      name: titleCase(
        [...ram.subarray(a.names + 8 * i, a.names + 8 * i + 8)]
          .map((c) => (c >= 32 && c < 96 ? String.fromCharCode(c) : " "))
          .join("")
          .trim(),
      ),
      race: RACE_NAMES[ram[a.race + i]] ?? "",
      health: ram[a.health + i],
      skills: SKILLS.map((_, k) => ram[a.skills + 5 * i + k]),
    }));
  }

  private load(ram: Uint8Array, now: PortNow, wait: { slot: number; ret: number }): Choice | null {
    const a = this.at,
      A = addressesOf(this.rom),
      entry = wait.ret === A.rom.AMOUNT_LOOP_WAIT;
    // While it asks how much, the loop's caller (six bytes up the stack) tells buying from selling.
    const ret = entry ? u32(ram, wait.slot + 6) : wait.ret;
    const buying = A.rom.TRADE_BUY_WAITS.includes(ret) || (entry && ret === A.rom.AMOUNT_BUY_RETURN),
      selling = A.rom.TRADE_SELL_WAITS.includes(ret) || (entry && ret === A.rom.AMOUNT_SELL_RETURN);
    if (!buying && !selling) return null;
    const n = entry ? u16(ram, A.ram.AMOUNT_RECORD) : u16(ram, a.row2) + u16(ram, a.row),
      rec = a.goods + 14 * n,
      name = u32(ram, rec);
    if (n >= A.TRADE_RECORDS_MAX || name < 0x200 || name >= this.rom.length) return null;
    const kind = u16(ram, rec + 8),
      item = (kind & 0xc000) === 0x4000 ? kind & 0x3fff : null,
      element = kind < ELEMENT_NAMES.length ? kind : null;
    if (item !== null && item >= ITEM_COUNT) return null;
    const goods: Goods = {
      name: element !== null ? ELEMENT_NAMES[element] : item !== null ? this.facts!.items[item].name : romWords(this.rom, name),
      held: u16(ram, rec + 4),
      price: item !== null ? this.facts!.items[item].buy : u16(ram, rec + 6),
      element,
      item,
      size: kind & 0x8000 ? u16(this.rom, GOODS_SIZE_AT(A.revision) + 2 * (kind & 0x7fff)) : 10,
    };
    // A found thing with nothing in its row has just been bought or sold: the row stays, the offer is over.
    if (!goods.price || (item !== null && !goods.held)) return null;
    return {
      room: "depot",
      id: `${selling ? "sell" : "buy"}:${n}`,
      options: [compareLoad(now, goods, selling, entry ? u16(ram, A.ram.ENTRY_VALUE) : null)],
      pick: 0,
    };
  }
}

const GOODS_SIZE_AT = (revision: "00" | "01") => romAddress(revision, GOODS_SIZE);
const u16 = (m: Uint8Array, a: number) => (m[a] << 8) | m[a + 1];
const u32 = (m: Uint8Array, a: number) => u16(m, a) * 65536 + u16(m, a + 2);
function romWords(rom: Uint8Array, at: number): string {
  let s = "";
  for (let i = at; i < at + 24 && rom[i] !== 0xff; i++) {
    s += String.fromCharCode(rom[i] & 0x7f);
    if (rom[i] & 0x80) break;
  }
  return titleCase(s.trim());
}
