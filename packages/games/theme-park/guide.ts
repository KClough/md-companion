// What the panels tell a player before money is spent, and what the park is about to do: every ride,
// shop, stall and member of staff the game offers, what the visitors inside want, and what comes next.
// All of it is worked out from work RAM by the cartridge's own sums.
import { s8, s16, s32, u16, u32 } from "../shared/bytes.ts";
import { inParkRecord, object } from "./park.ts";

const PARK = 0x1d7a;
const COMPANY = 0xc672;
/** The record at $1D04 (always $0B72 in this cartridge): months, talks and the last month's takings. */
const BOOK = 0xb72;
export const YEAR = 4800;
export const MONTH = 400;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// The screens of a park already running. Setup keeps the last park's record in memory, so its screens stay out.
const SCREENS = new Set([0, 0x14, 0x16, 0x1c, 0x23, 0x32, 0x36, 0x38, 0x3a, 0x3c, 0x3e, 0x42, 0x4a, 0x4c, 0x56]);
const inGame = (r: Uint8Array) => SCREENS.has(u16(r, 0x26)) && inParkRecord(r);

/** Name, research needed, the frame count of its animation, and whether it launches cars on a track. */
const RIDES: readonly (readonly [string, number, number, boolean?])[] = [
  ["Flight sim", 107, 3],
  ["Tree house", 0, 3],
  ["Pirate boat", 89, 1],
  ["Plane flyer", 22, 1],
  ["Maze", 8, 3],
  ["Ghost house", 0, 1],
  ["Spooky house", 82, 3],
  ["Tubing", 31, 4, true],
  ["Speedway", 72, 4, true],
  ["Roll coaster", 53, 3, true],
  ["Subride", 61, 1],
  ["Magic carpet", 71, 1],
  ["Big wheel", 61, 1],
  ["Merrygoround", 0, 1],
  ["Castle", 0, 1],
  ["Mars shuttle", 104, 1],
  ["Big dipper", 95, 3, true],
  ["Water splash", 116, 1],
  ["Monorail", 78, 3, true],
  ["Snakes ride", 15, 1],
  ["High tower", 56, 3],
  ["Clown ride", 38, 1],
  ["Cowboy acts", 53, 3],
  ["Clown acts", 25, 3],
  ["Dolphin acts", 97, 1],
  ["Medieval acts", 65, 3],
  ["Super spin", 48, 1],
  ["Observatory", 48, 3],
  ["Rocket ship", 38, 3],
  ["Worm hole", 89, 1],
  ["Octopus", 95, 1],
  ["Band", 100, 1],
  ["Star rocket", 120, 1],
  ["Barn dance", 45, 1],
  ["Buzzy bee", 78, 1],
];
/** The countries each ride is offered in, a bit for each ($6ACC4). */
const RIDE_LANDS = [
  0xffeec0fb, 0xfffff8ff, 0x7edffb, 0xfedfff, 0xff2008c3, 0xffffff, 0x7fffff, 0xffeb6fc7, 0x7edfff, 0xbec0ff, 0x2a4ec3, 0x3ff7ff, 0xffffff,
  0xffffff, 0xbfffff, 0x7e90fa, 0xff96b839, 0x6a47c6, 0xfff7ff, 0xe367c6, 0x7ff7ff, 0xfff7ff, 0xffffff, 0xfff7ff, 0xeb67c7, 0xffffff,
  0xffffff, 0xffffff, 0xffffff, 0xfdffff, 0xbfffff, 0xfeffff, 0xfff7fa, 0xfff7fb, 0xff5fbf,
];

export type Extra = "Salt" | "Ice" | "Fat" | "Water" | "Sugar" | "Caffeine";
interface ShopFacts {
  name: string;
  research: number;
  /** 1 sells food, 2 drink, 3 both, 4 a present to carry, 8 a game to play. */
  type: number;
  /** What one helping adds to how full of food and of drink a visitor is. */
  food: number;
  drink: number;
  extra?: Extra;
  /** A present or a prize: the bit a visitor who has one carries, who wants no second. */
  bit: number;
  /** A present: the price it came with. */
  usual: number;
  /** A stall: how much the game itself draws players. */
  pull?: number;
}
const meal = (name: string, research: number, type: number, food: number, drink: number, extra: Extra): ShopFacts => ({
  ...{ name, research, type, food, drink, extra, bit: 0, usual: 0 },
});
const present = (name: string, research: number, bit: number, usual: number): ShopFacts => ({
  ...{ name, research, type: 4, food: 0, drink: 0, bit, usual },
});
const stall = (name: string, research: number, bit: number, pull: number): ShopFacts => ({
  ...{ name, research, type: 8, food: 0, drink: 0, bit, usual: 0, pull },
});
const SHOPS: readonly ShopFacts[] = [
  meal("Mr. Walley", 0, 3, 2, 1, "Sugar"),
  meal("Fries", 6, 1, 3, -1, "Salt"),
  meal("Burger", 24, 1, 4, -1, "Fat"),
  meal("Steak house", 45, 1, 6, 0, "Fat"),
  meal("Pokey cola", 12, 2, 0, 4, "Ice"),
  meal("Saloon", 35, 2, -1, 4, "Water"),
  meal("Coffee shop", 0, 2, 0, 2, "Caffeine"),
  present("Toy land", 41, 2, 105),
  present("Balloon land", 0, 1, 15),
  present("Gift shop", 74, 4, 245),
  stall("Arcade", 80, 0x10, 90),
  present("Novelty shop", 18, 8, 100),
  stall("Coconut shy", 58, 0x20, 60),
  stall("Race track", 68, 0x40, 69),
  stall("Hook a duck", 0, 0x100, 20),
  stall("Gun shoot", 21, 0x80, 49),
  stall("Duck shoot", 30, 0x80, 59),
];
export const AMOUNTS = ["trace", "not much", "average", "a lot", "loads"];
const STAFF = ["Entertainer", "Mechanic", "Handyman", "Guard"];

export const rideName = (kind: number) => RIDES[kind]?.[0] ?? "Ride";
export const shopName = (kind: number) => SHOPS[kind]?.name ?? "Shop";

/** The date a count of the game's ticks falls on. The first park opens in January 1995. */
export function date(tick: number): string {
  return `${MONTHS[Math.floor((tick % YEAR) / MONTH)]} ${1995 + Math.floor(tick / YEAR)}`;
}

export interface Visitor {
  x: number;
  y: number;
  mood: number;
  money: number;
  food: number;
  drink: number;
  tired: number;
  rides: number;
  litter: number;
  /** Ticks since this visitor last got somewhere, while in a queue; 0 out of one. */
  queue: number;
  has: number;
}
/** The visitor whose object stands at `a`. */
export function visitorAt(r: Uint8Array, a: number): Visitor {
  return {
    x: r[a + 6],
    y: r[a + 8],
    mood: s16(r, a + 0x2a),
    money: u16(r, a + 0x7a),
    food: s8(r, a + 0x75),
    drink: s8(r, a + 0x7e),
    tired: s16(r, a + 0x5e),
    rides: r[a + 0x80],
    litter: r[a + 0x82],
    queue: r[a + 12] === 12 ? Math.max(0, u32(r, 0x1cfc) - u32(r, a + 0x3c)) : 0,
    has: u16(r, a + 0x78),
  };
}
function visitorsIn(r: Uint8Array): Visitor[] {
  const all: Visitor[] = [];
  for (let i = 1; i <= 203; i++) {
    const a = object(i);
    if (r[a + 4] === 2 && r[a + 0x7c] !== 255) all.push(visitorAt(r, a));
  }
  return all;
}

export type WantId = "hungry" | "thirsty" | "stuffed" | "toilet" | "bored" | "queue" | "tired" | "poor" | "litter" | "unhappy";
export interface Want {
  id: WantId;
  count: number;
  /** Where the visitors who want it stand, as squares of the plot. */
  at: number[];
}
/** The conditions under which the game itself puts a thought over a visitor's head ($4D43C). */
export function wants(all: readonly Visitor[], rides: number, unhappy: number): Want[] {
  const tests: [WantId, (v: Visitor) => boolean][] = [
    ["hungry", (v) => v.food < 1],
    ["thirsty", (v) => v.drink < 1],
    ["stuffed", (v) => v.food > 8 || v.drink > 8],
    ["toilet", (v) => v.food > 5 || v.drink > 5],
    ["bored", (v) => (rides > 0 && v.rides >= rides) || (rides > 3 && v.rides >= (rides * 3) >> 2)],
    ["queue", (v) => v.queue > 3000],
    ["tired", (v) => v.tired > 7000],
    ["poor", (v) => v.money < 400],
    ["litter", (v) => v.litter > 8],
    ["unhappy", (v) => v.mood < unhappy],
  ];
  return tests
    .map(([id, test]) => {
      const who = all.filter(test);
      return { id, count: who.length, at: who.map((v) => v.y * 48 + v.x) };
    })
    .filter((w) => w.count)
    .sort((a, b) => b.count - a.count);
}

/** The sums behind a day's visitors, read once so a page can ask about any ticket price ($19FA0). */
export interface Gate {
  ticket: number;
  /** What the rides and shops are worth to a visitor. */
  pull: number;
  rate: number;
  seats: number;
  bus: number;
  rides: number;
  land: [number, number, number];
  dropped: number;
}
/** By country: how well parks with few, some and many rides do there ($6FDDE). */
const LANDS: readonly (readonly [number, number, number])[] = [
  [500, 3000, 4000],
  [500, 2500, 4000],
  [8500, 12000, 20000],
  [100, 100, 2500],
  [2, 5, 1000],
  [15, 100, 3000],
  [500, 2500, 3500],
  [500, 2500, 4500],
  [1000, 2500, 5000],
  [2500, 4000, 7500],
  [750, 2800, 5000],
  [550, 1500, 3000],
  [700, 2500, 3500],
  [650, 3000, 10000],
  [400, 2500, 6000],
  [1, 2, 500],
  [600, 2800, 5000],
  [100, 750, 2500],
  [1000, 2500, 8000],
  [10000, 15000, 30000],
  [10, 500, 1000],
  [1000, 3000, 7500],
  [300, 500, 3000],
  [150, 350, 1000],
];
const gate = (r: Uint8Array): Gate => ({
  ticket: u16(r, PARK + 0x22),
  pull: u32(r, PARK + 0x8e) + (u32(r, PARK + 0x10e) >>> 1),
  rate: u16(r, PARK + 6),
  seats: r[PARK] + s8(r, PARK + 0x26),
  bus: r[PARK],
  rides: r[PARK + 0x86],
  land: [...(LANDS[s8(r, COMPANY + 5)] ?? LANDS[11])] as [number, number, number],
  dropped: u16(r, BOOK + 0x6fa),
});
/** The highest ticket at which nobody on the way stays at home. */
export const fairTicket = (g: Gate, more = 0) => ((g.pull + more) * g.rate) >>> 7;
/** Visitors one bus brings, as the game shows them; each stands for four who pay. */
export function busload(g: Gate, ticket = g.ticket): number {
  const fair = fairTicket(g);
  if (g.pull <= 3 || !fair) return 0;
  let n = g.seats - Math.trunc(((ticket - fair) * g.seats) / fair);
  const [need, plus, of] = g.rides < 8 ? [g.land[0], 200, 700] : g.rides < 16 ? [g.land[1], 1000, 4000] : [g.land[2], 2000, 7000];
  const full = g.rides < 8 ? 500 : g.rides < 16 ? 3000 : 5000;
  if (need < full) n = Math.trunc((n * (need + plus)) / of);
  n = Math.min(n, g.bus) - g.dropped;
  n = Math.trunc(n / 4) + (n % 4 ? 1 : 0);
  if (n > 2) n = (n >> 1) + (n & 1);
  return Math.max(0, n);
}
/** The dearest ticket that still fills the bus as full as a cheap one, and the one that takes the most. */
export function ticketAdvice(g: Gate): { full: number; most: number } {
  const best = busload(g, Math.max(0, fairTicket(g) >> 1));
  let full = 0;
  let most = 0;
  for (let t = 0; t <= Math.min(2500, 2 * fairTicket(g)); t += 2) {
    const n = busload(g, t);
    if (n >= best) full = t;
    if (n * t >= busload(g, most) * most) most = t;
  }
  return { full, most };
}

export interface RideOffer {
  kind: number;
  name: string;
  cost: number;
  fun: number;
  holds: number;
  /** Turns before it blows up with nobody to mend it. */
  turns: number;
  fair: number;
  owned: number;
}
/** Turns until the wear reaches twice the ride's own figure ($50CF4, $514F4). */
export function turnsLeft(kind: number, strength: number, wear: number, runs: number, long: number): number {
  const [, , frames, track] = RIDES[kind] ?? ["", 0, 1];
  let n = 0;
  while (wear < 2 * strength && n < 999) {
    n++;
    wear += track ? (7 - frames) >> 1 : 7 - frames + (long >> 8) + Math.floor((runs + n) / 6);
  }
  return n;
}
const rideRow = (kind: number) => 0x58c + 14 * kind;
function rideOffer(r: Uint8Array, kind: number, g: Gate, owned: number): RideOffer {
  const a = rideRow(kind);
  const fun = r[a + 7];
  return {
    kind,
    name: rideName(kind),
    cost: u32(r, a),
    fun,
    holds: u16(r, a + 4),
    turns: turnsLeft(kind, r[a + 6], 0, 0, u16(r, a + 8)),
    fair: fairTicket(g, Math.trunc(fun / (owned + 1))),
    owned,
  };
}

export interface ShopOffer {
  kind: number;
  name: string;
  cost: number;
  stock: number;
  price: number;
  /** What a sale or a game earns on average, all four people of a visitor counted. */
  earns: number;
  food: number;
  drink: number;
  extra: { name: Extra; amount: number } | null;
  /** A stall's chance in 100, and the chance at which it stops earning. */
  chance: number;
  even: number;
  pull: number | null;
}
/** The game rolls 0 to 127 against this. */
const roll = (chance: number) => Math.floor((chance * 128) / 100) / 128;
export const earns = (s: Pick<ShopOffer, "pull" | "stock" | "chance">, price: number, people: number, chance = s.chance) =>
  Math.round(people * (s.pull === null ? price - s.stock : price - roll(chance) * s.stock));
function shopOffer(r: Uint8Array, kind: number, people: number): ShopOffer {
  const a = 0xa90 + 12 * kind;
  const f = SHOPS[kind];
  const pull = f.pull ?? null;
  const [stock, price, chance] = [u16(r, a + 4), u16(r, a + 6), r[a + 8]];
  let even = 0;
  while (even < 100 && price - roll(even) * stock > 0) even++;
  return {
    kind,
    name: f.name,
    cost: u32(r, a),
    stock,
    price,
    earns: earns({ pull, stock, chance }, price, people),
    food: f.food,
    drink: f.drink,
    extra: f.extra ? { name: f.extra, amount: r[a + 9] } : null,
    chance,
    even,
    pull,
  };
}
/** Would this visitor buy, or play, at this price? The game's own sum for someone passing the door ($1A428). */
export function wouldBuy(v: Visitor, s: ShopOffer, price: number, bear: number, sold = 0): boolean {
  const f = SHOPS[s.kind];
  if (v.money <= price || v.has & f.bit) return false;
  if (f.type === 8)
    return Math.floor(v.money / 12) + Math.trunc(v.mood / 8) - 2 * price + (s.chance - 10) * 32 + (s.stock >> 3) + 2 * f.pull! > 0;
  const over = 2 * (Math.floor((price * 100) / s.stock) - bear - 100);
  if (f.type === 4) return (v.money >> 3) + Math.trunc(v.mood / 16) - over - (f.usual >> 1) + 50 > 0;
  if (!(v.food < 9 && f.type & 1) && !(v.drink < 9 && f.type & 2)) return false;
  const fill = 32 * (f.food + f.drink - v.food - v.drink);
  return Math.trunc(v.mood / 16) + (sold >> 8) + fill + (v.money >> 3) - price - over > 0;
}
/** What a price does to the mood of whoever pays it: nothing at a quarter over cost ($1A98A, $1AD74). */
export function priceMood(s: ShopOffer, price: number): number {
  return s.pull === null ? -Math.trunc((Math.floor((price * 100) / s.stock) - 125) / (SHOPS[s.kind].type === 4 ? 16 : 4)) : 0;
}

export interface StaffOffer {
  kind: number;
  name: string;
  hire: number;
  wage: number;
  have: number;
}
export interface RideNow {
  x: number;
  y: number;
  kind: number;
  wear: number;
  /** The wear at which it blows up. */
  end: number;
  left: number;
  /** A mechanic is on the way or at work. */
  mending: boolean;
}
export type Talk = { who: "staff" | "suppliers"; offer: number; asked: number } | null;
export interface NextThing {
  name: string;
  what: "ride" | "shop";
  /** What still has to be spent on research. */
  need: number;
}
export type Menu = { list: "rides" | "shops" | "staff"; kinds: number[]; on: number; set: boolean } | null;

/** What the buying menu, the quick choices or a shop's own page has under the hand. */
function menuNow(r: Uint8Array): Menu {
  const screen = u16(r, 0x26);
  const list = screen === 0x36 ? "rides" : screen === 0x3a ? "shops" : screen === 0x3c ? "staff" : null;
  // $C048: fourteen bytes an entry, the kind at +10; $1A36 is the entry in the middle.
  if (list) {
    const kinds = Array.from({ length: Math.min(r[0x220e], 35) }, (_, i) => r[0x7dc + 14 * i + 10]);
    return kinds.length && r[0x1a36] < kinds.length ? { list, kinds, on: kinds[r[0x1a36]], set: false } : null;
  }
  if (screen === 0x16 || screen === 0x23) {
    const a = object(u16(r, 0x1ccc));
    const kind = u16(r, a + 0x76);
    return u16(r, 0x1ccc) <= 203 && r[a + 4] === 10 && SHOPS[kind] ? { list: "shops", kinds: [], on: kind, set: true } : null;
  }
  // $418DE: the quick choices keep the same facts at $1AE, and the hand's column and row at $2BB6, $2BBC.
  if (screen || r[0xcda4] !== 1 || r[0xcdb6] !== 3 || u16(r, 0x211c)) return null;
  const quick = ({ 1: "rides", 2: "shops", 4: "staff" } as const)[r[0x1ac] as 1 | 2 | 4];
  if (!quick) return null;
  const kinds: number[] = [];
  for (let i = 0; i < 35 && u16(r, 0x1ae + 14 * i); i++) kinds.push(r[0x1b8 + 14 * i]);
  const at = r[0x2bbc] * 4 + r[0x2bb6];
  return at < kinds.length ? { list: quick, kinds, on: kinds[at], set: false } : null;
}

export function guide(r: Uint8Array) {
  if (!inGame(r)) return null;
  const now = u32(r, 0x1cfc);
  const people = Math.trunc((u16(r, 0x30) * 4) / Math.max(1, u16(r, 0x1994)));
  const all = visitorsIn(r);
  const g = gate(r);
  const owned = new Map<number, number>();
  const rides: RideNow[] = [];
  const staffHave = [0, 0, 0, 0];
  const shops: { x: number; y: number; kind: number }[] = [];
  for (let i = 1; i <= 203; i++) {
    const a = object(i);
    const kind = u16(r, a + 0x76);
    if (r[a + 4] === 8) staffHave[r[a + 0x51]]++;
    else if (r[a + 4] === 10) shops.push({ x: r[a + 6], y: r[a + 8], kind });
    else if (r[a + 4] === 4 && RIDES[kind]) {
      owned.set(kind, (owned.get(kind) ?? 0) + 1);
      const strength = r[rideRow(kind) + 6];
      const door = u16(r, a + 0x48);
      const wear = u16(r, a + 0x1e);
      rides.push({
        ...{ x: r[a + 6], y: r[a + 8], kind, wear, end: 2 * strength },
        left: turnsLeft(kind, strength, wear, u16(r, a + 0x84), u16(r, a + 0x24)),
        mending: door > 0 && door <= 203 && u16(r, object(door) + 0x4a) > 0,
      });
    }
  }
  const land = 1 << s8(r, COMPANY + 5);
  const rideOpen = (k: number) => !!(r[rideRow(k) + 10] & 1) && !!(RIDE_LANDS[k] & land);
  const shopOpen = (k: number) => !!(r[0xa9a + 12 * k] & 1);
  const spent = u32(r, 0x19a6);
  const need = (level: number) => Math.max(0, 85 * (8 * level + 1) - spent);
  const next: NextThing[] = [
    ...RIDES.flatMap(([name, level], k) =>
      level && !rideOpen(k) && RIDE_LANDS[k] & land ? [{ name, what: "ride" as const, need: need(level) }] : [],
    ),
    ...SHOPS.flatMap(({ name, research }, k) => (research && !shopOpen(k) ? [{ name, what: "shop" as const, need: need(research) }] : [])),
  ].sort((a, b) => a.need - b.need);
  const wages = staffHave.reduce((n, have, k) => n + have * u16(r, 0x2482 + 22 * k), 0);
  const loan = s32(r, COMPANY + 0x12);
  const rate = LOAN_RATES[s8(r, COMPANY + 5)] ?? LOAN_RATES[11];
  const interest = Math.trunc(Math.trunc((loan * rate) / 10000) / 12);
  const research = u32(r, 0x1c5e);
  const whole = now >= MONTH;
  const income = people * (whole ? u32(r, BOOK + 0x336) + u32(r, BOOK + 0x3ca) : u32(r, BOOK + 0x306) + u32(r, BOOK + 0x39a));
  const cash = s32(r, COMPANY + 10);
  const net = income - wages - interest - research;
  const talkNow = u16(r, 0x26);
  const lastWage = u32(r, PARK + 0xcc);
  const lastGoods = u32(r, PARK + 0xe8);
  return {
    now,
    people,
    menu: menuNow(r),
    gate: g,
    cash: cash - s32(r, COMPANY + 14),
    mood: { happy: s16(r, PARK + 2), unhappy: s16(r, PARK + 4), all: all.map((v) => v.mood) },
    /** How far over its cost, in hundredths, visitors bear a price. */
    bear: u16(r, PARK + 8),
    visitors: all,
    wants: wants(all, g.rides, s16(r, PARK + 4)),
    rides,
    shops,
    rideOffers: RIDES.flatMap((_, k) => (rideOpen(k) ? [rideOffer(r, k, g, owned.get(k) ?? 0)] : [])).sort((a, b) => a.cost - b.cost),
    shopOffers: SHOPS.flatMap((_, k) => (shopOpen(k) ? [shopOffer(r, k, people)] : [])).sort((a, b) => a.cost - b.cost),
    staff: STAFF.map(
      (name, kind): StaffOffer => ({
        ...{ kind, name, hire: u16(r, 0x2482 + 22 * kind), wage: u16(r, 0x2482 + 22 * kind), have: staffHave[kind] },
      }),
    ),
    research,
    next,
    money: {
      income,
      wages,
      interest,
      research,
      net,
      whole,
      dry: net < 0 ? date(now + Math.floor((Math.max(0, cash) / -net) * MONTH)) : null,
    },
    talk: (talkNow === 0x32 || talkNow === 0x4c
      ? { who: talkNow === 0x32 ? "staff" : "suppliers", offer: s32(r, 0x476), asked: s32(r, 0x1a38) }
      : null) as Talk,
    strike: r[BOOK + 0x6bc] > 0,
    noGoods: r[BOOK + 0x6bd] > 0,
    /** The first tick at which the game may call each kind of talks ($58D6C, $58E20). */
    talks: {
      staff: Math.max(3 * YEAR, lastWage + 2 * YEAR, lastGoods + YEAR),
      goods: Math.max(3 * YEAR, lastGoods + 2 * YEAR, lastWage + YEAR),
    },
  };
}
/** The year's interest on a loan, in hundredths of a percent, by country. */
const LOAN_RATES = [
  525, 350, 6500, 125, 75, 325, 350, 400, 4250, 5000, 2750, 475, 350, 1400, 1300, 10, 1750, 1500, 5000, 1000, 4500, 100, 750, 450,
];
export type Guide = ReturnType<typeof guide>;
