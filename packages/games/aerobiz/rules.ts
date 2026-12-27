// How Aerobiz works a quarter out, from its own code and tables: the places and
// planes in the cartridge, what a route's flights cost, how many people want to fly it, and what it
// takes. The whole sum is repeated here step for step, with the game's own rounding, so that a change
// can be shown before it is made. Pure.

/** ROM: the 20 planes, 18 bytes each: name pointer, seats, range, price, first and last year built, fuel, upkeep. */
export const PLANES = 0x58eb2;
export const PLANE_COUNT = 20;
/** ROM: 22 pointers to the cities' names, and 22 to the short ones on a route's card. */
export const CITY_NAMES = 0x58ce8;
export const CITY_SHORT_NAMES = 0x58c90;
export const CITY_COUNT = 22;
/** ROM: distance (6.25 miles a unit) and usual fare between two cities, a word each, 22 a row. */
export const DISTANCES = 0x584d4;
export const FARES = 0x5889c;
/** ROM: what opening a route costs, for each $10K of the two cities' slot fees. */
export const OPENING = 0x58eb0;
export const CONCORDE = 19;
export const MILES = 6.25;

export interface PlaneModel {
  name: string;
  seats: number;
  /** In the game's units of 6.25 miles. */
  range: number;
  /** In $10K. */
  price: number;
  first: number;
  last: number;
  fuel: number;
  upkeep: number;
}
export interface Tables {
  planes: PlaneModel[];
  cities: string[];
  shortNames: string[];
  distance: number[][];
  fare: number[][];
  opening: number;
}

/** The game's tables, or null when this ROM does not hold them there (another cartridge). */
export function readTables(rom: Uint8Array | null): Tables | null {
  if (!rom || rom.length < PLANES + PLANE_COUNT * 18) return null;
  const w = (a: number) => (rom[a]! << 8) | rom[a + 1]!;
  const word = (pointer: number, most: number) => {
    let s = "";
    for (let a = w(pointer) * 65536 + w(pointer + 2); a < rom.length && rom[a] && s.length < most; a++) s += String.fromCharCode(rom[a]!);
    return s;
  };
  const list = (at: number) => Array.from({ length: CITY_COUNT }, (_, c) => word(at + c * 4, 16));
  const grid = (at: number) =>
    Array.from({ length: CITY_COUNT }, (_, a) => Array.from({ length: CITY_COUNT }, (_, b) => w(at + a * 2 * CITY_COUNT + b * 2)));
  const planes = Array.from({ length: PLANE_COUNT }, (_, i) => {
    const a = PLANES + i * 18;
    const [seats, range, price, first, last, fuel, upkeep] = [4, 6, 8, 10, 12, 14, 16].map((n) => w(a + n)) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return { name: word(a, 12), seats, range, price, first, last, fuel, upkeep };
  });
  const cities = list(CITY_NAMES);
  const known =
    planes.every((p) => /^[A-Z][A-Z0-9-]{1,11}$/.test(p.name) && p.seats >= 100 && p.first > 1900 && p.last >= p.first) &&
    cities.every((c) => /^[A-Z][A-Za-z. ]{2,}$/.test(c));
  if (!known) return null;
  return { planes, cities, shortNames: list(CITY_SHORT_NAMES), distance: grid(DISTANCES), fare: grid(FARES), opening: w(OPENING) };
}

/** The game's a x b / c: word in, word out, 0 for c = 0. */
export const share = (a: number, b: number, c: number): number =>
  c & 0xffff ? Math.floor(((a & 0xffff) * (b & 0xffff)) / (c & 0xffff)) & 0xffff : 0;

/** What a route's flights cost in a quarter, in $10K. */
export function flightCost(plane: PlaneModel, distance: number, flights: number, fuelPrice: number): number {
  const fifth = Math.floor(plane.range / 5);
  const each = share(plane.fuel + Math.floor((fifth * plane.fuel) / (fifth + distance)), fuelPrice, 100);
  return share(distance, each * flights, 100);
}

/** The most flights a week that many planes can make on a route. */
export function mostFlights(model: number, distance: number, planes: number): number {
  const ten = model === CONCORDE ? Math.floor(6000 / distance) + 61 : Math.floor(7470 / distance) + 24;
  return Math.min(0x7f, Math.floor(ten / 10) * planes);
}

/** One route as the sum needs it. */
export interface Flown {
  airline: number;
  from: number;
  to: number;
  model: number;
  flights: number;
  fare: number;
}
/** What the sum reads from work RAM. */
export interface World {
  /** The price of fuel in percent; how much fares, service and adverts count; the start of every route's appeal; the trade in percent. */
  fuel: number;
  fares: number;
  service: number;
  adverts: number;
  appeal: number;
  trade: number;
  /** Each airline's advert and service levels. */
  levels: { adverts: number; service: number }[];
  /** Per city: how many it draws, how many set out from it, and its event (0 for none). */
  draw: number[];
  setOut: number[];
  event: number[];
  /** Hotels of each airline, as city numbers. */
  hotels: number[][];
  /** Each airline's advert campaign: its kind, or null for none; the cities advertised; the pairs of cities. */
  campaign: (number | null)[];
  campaignCities: number;
  campaignPairs: [number, number][][];
}

export interface Outcome {
  /** People wanting each flight (there and back), and those carried on it. */
  wish: number;
  carried: number;
  /** Seats on a flight, there and back. */
  seats: number;
  sales: number;
  cost: number;
}

/** How a route draws travellers: 100 is plain, less for a dear fare. */
export function appealOf(t: Tables, w: World, r: Flown): number {
  const usual = t.fare[r.from]![r.to]! * (r.model === CONCORDE ? 2 : 1);
  const level = w.levels[r.airline]!;
  let a =
    w.appeal +
    Math.trunc(((100 - share(r.fare, 100, usual)) * w.fares) / 100) +
    Math.trunc((w.service * (level.service - 50)) / 200) +
    Math.trunc((w.adverts * (level.adverts - 50)) / 200);
  a = Math.max(1, a);
  if (r.fare > usual) a = Math.max(1, a - share(a, share(r.fare - usual, 100, usual), 100));
  return a;
}

/** Each pair of cities' travellers a day, in the game's hundreds, for a set of routes ("from,to", the lower number first). */
export function travellers(w: World, routes: Flown[], appeal: number[]): Map<string, number> {
  const best = Array.from({ length: CITY_COUNT }, () => new Array<number>(CITY_COUNT).fill(0));
  const joined = Array.from({ length: CITY_COUNT }, () => new Set<number>());
  for (const [i, { from, to }] of routes.entries()) {
    best[from]![to] = best[to]![from] = Math.max(best[from]![to]!, appeal[i]!);
    joined[from]!.add(to);
    joined[to]!.add(from);
  }
  const links = joined.map((s) => [...s].sort((a, b) => a - b));
  const pulls = links.map((s, c) => s.reduce((n, k) => (n + share(w.draw[k]!, best[c]![k]!, 100)) & 0xffff, 0));
  const around = links.map((s) => s.reduce((n, k) => n + pulls[k]!, 0));
  const pool = new Map<string, number>();
  const add = (a: number, b: number, n: number) => {
    const key = pairKey(a, b);
    pool.set(key, ((pool.get(key) ?? 0) + n) & 0xffff);
  };
  const stay = [...w.setOut];
  const change = new Array<number>(CITY_COUNT).fill(0);
  for (const [c, s] of links.entries()) {
    if (!s.length) continue;
    // The game takes the first city's column here, whatever the pair.
    const rest = s.reduce((n, k) => n + pulls[k]! - share(w.draw[c]!, best[c]![0]!, 100), 0);
    if (rest <= 0) continue;
    stay[c] = share(rest, w.setOut[c]!, around[c]! + rest);
    const on = w.setOut[c]! - stay[c]!;
    for (const k of s) {
      const n = share(pulls[k]!, on, around[c]!);
      change[k]! += n;
      add(c, k, n);
    }
  }
  for (const [c, s] of links.entries()) for (const k of s) add(c, k, Math.max(1, share(pulls[k]!, stay[c]! + change[c]!, around[c]!)));
  for (const [key, n] of pool) if (n) pool.set(key, share(n, w.trade + 100, 200));
  return pool;
}
const pairKey = (a: number, b: number) => `${Math.min(a, b)},${Math.max(a, b)}`;

/** What a city's event does to its routes, by the event's number (the two cities' numbers joined bit by bit). */
function afterEvent(n: number, event: number): number {
  if (event === 1 || event === 7) return n + (n >> 1);
  if (event === 2) return n + Math.floor(n / 10);
  if (event === 3) return n - Math.floor(n / 5);
  if (event === 10) return n - Math.floor(n / 10);
  if (event === 11 || event === 12) return Math.floor(n / 10);
  return n;
}

/** The quarter's result for each of `routes`, by the game's own sum. */
export function quarter(t: Tables, w: World, routes: Flown[]): Outcome[] {
  const appeal = routes.map((r) => appealOf(t, w, r));
  const pool = travellers(w, routes, appeal);
  return routes.map((r, i) => {
    const plane = t.planes[r.model]!;
    const key = pairKey(r.from, r.to);
    const people = afterEvent(pool.get(key) ?? 0, (w.event[r.from]! | w.event[r.to]!) & 0xff);
    const rivals = routes.reduce((n, o, k) => (pairKey(o.from, o.to) === key ? n + appeal[k]! : n), 0);
    const hotels = w.hotels[r.airline]!.filter((c) => c === r.from || c === r.to).length * 15;
    let day = Math.max(1, share(share(people, appeal[i]! + hotels, rivals), appeal[i]!, 100));
    const campaign = w.campaign[r.airline]!;
    if (campaign !== null) {
      if ((w.campaignCities >> r.from) & 1 || (w.campaignCities >> r.to) & 1) day *= 2;
      for (const [a, pairs] of w.campaignPairs.entries())
        if (pairs.some(([x, y]) => pairKey(x, y) === key)) day = a === r.airline ? day * 3 : (day + 1) >> 1;
      if (campaign === 3) day *= 2;
    }
    const wish = share(day, 100, 7);
    const seats = plane.seats * 2;
    const room = r.flights > 7 ? Math.floor((seats * r.flights) / 7) : seats;
    const carried = Math.max(1, Math.min(wish, room, r.flights * seats));
    const sales = Math.max(1, share(r.fare * 12, carried * Math.min(7, r.flights), 10000));
    return { wish, carried, seats: room, sales, cost: flightCost(plane, t.distance[r.from]![r.to]!, r.flights, w.fuel) };
  });
}
