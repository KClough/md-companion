// Aerobiz's work RAM, read for the panels. Pure. Addresses are 16-bit offsets into work RAM ($FF0000 +
// offset), each checked against the game's own screens or its code.

import { CITY_COUNT, MILES, PLANE_COUNT, mostFlights, quarter } from "./rules.ts";
import type { Flown, Outcome, Tables, World } from "./rules.ts";

/** Words: the quarter (1 = April 1963, four a year), the scenario's last one, the year, the level. */
export const TURN = 0x1000;
export const LAST_TURN = 0x1002;
export const YEAR = 0x1004;
export const LEVEL = 0x1006;
/** 22 cities of 12 bytes: event, a slot's fee in $10K a quarter, ..., the travellers it draws. */
export const CITIES = 0x1054;
/** Four records of 12 bytes: this year's sales, profit (both $10K) and passengers (thousands), a long each. */
export const YEAR_TOTALS = 0x115c;
/** Last quarter's fees of each airline, 6 bytes: its slots, its branch offices. */
export const FEES = 0x1282;
/** 22 cities of 20 bytes: +2 slots in all, +3 taken, then a pair of bytes an airline: slots held, slots flown. */
export const SLOTS = 0xbe64;
/** Each airline's hotels, 10 of 8 bytes: 0 when open, the city, its size, ..., sales and costs last quarter. */
export const HOTELS = 0xbc78;
/** Per city, six bytes: the first word is how many set out from it. */
export const SET_OUT = 0xc3e4;
/** Each airline's fleet, 20 models of two words: planes owned, planes on no route. */
export const FLEET = 0xc5c8;
/** Each airline's orders, 5 of 4 words: model ($FF for none), how many, the quarters ordered and delivered. */
export const ORDERS = 0xc708;
/** Four airlines of $42 bytes. */
export const AIRLINES = 0xc7a8;
export const AIRLINE_SIZE = 0x42;
/** Each airline's 30 routes of 24 bytes; a slot whose first byte is $FF is empty. */
export const ROUTES = 0xc8b0;
export const ROUTE_SLOTS = 30;
/** The cities a winner links, and how many quarters under zero end an airline. */
export const CITIES_TO_WIN = 22;
export const QUARTERS_IN_RED = 4;

export interface Route extends Flown {
  planes: number;
  /** Last quarter, in $10K. */
  sales: number;
  cost: number;
  /** People carried on a flight last quarter, there and back (0 before its first quarter), and its seats. */
  carried: number;
  seats: number;
}
export interface Airline {
  name: string;
  human: boolean;
  home: number;
  cash: number;
  cities: number;
  /** Quarters in a row with less than nothing. */
  red: number;
  routes: Route[];
  fleet: { model: number; owned: number; spare: number }[];
  orders: { model: number; count: number; turn: number }[];
  /** Last quarter's money, in $10K, line by line as the game adds it up. */
  sales: number;
  hotelSales: number;
  flightCosts: number;
  repairs: number;
  adverts: number;
  service: number;
  slotFees: number;
  officeFees: number;
  hotelCosts: number;
  spent: number;
  profit: number;
  passengers: number;
}
export interface City {
  /** A slot's fee, in $10K a quarter. */
  fee: number;
  slots: number;
  taken: number;
  /** Slots each airline holds, and flies. */
  held: number[];
  flown: number[];
}
export interface Goal {
  linked: number;
  /** This year so far: passengers in thousands, profit in $10K; both 0 in the year's first quarter. */
  passengers: number;
  wanted: number;
  profit: number;
  /** Last quarter's passengers, in thousands. */
  lastPassengers: number;
}
export interface Company {
  turn: number;
  year: number;
  date: string;
  /** Quarters still to play after this one, and the last quarter's name. */
  left: number;
  last: string;
  /** The player's airline. */
  me: number;
  airlines: Airline[];
  cities: City[];
  goal: Goal;
  world: World;
}

const MONTHS = ["JAN", "APR", "JUL", "OCT"];
/** A quarter's name: 1 is APR 1963. */
export const dateOf = (turn: number): string => `${MONTHS[turn % 4]} ${1963 + Math.floor(turn / 4)}`;

const sum = (list: number[]) => list.reduce((x, y) => x + y, 0);

/** The game is under way: a quarter within a scenario, its year, and four airlines with a player among them. */
export function inGame(ram: Uint8Array): boolean {
  const w = (a: number) => (ram[a]! << 8) | ram[a + 1]!;
  const turn = w(TURN);
  const last = w(LAST_TURN);
  if ((last !== 128 && last !== 208) || turn < 1 || turn > last || w(YEAR) !== 1963 + Math.floor(turn / 4) || w(LEVEL) > 5) return false;
  let people = 0;
  for (let n = 0; n < 4; n++) {
    const a = AIRLINES + n * AIRLINE_SIZE;
    if (w(a) > 1 || w(a + 2) >= CITY_COUNT || w(a + 0x3e) !== 0xff) return false;
    people += w(a);
  }
  return people > 0;
}

/** The whole company, or null outside a game. `whose`: the airline whose turn it is, when several people play. */
export function readCompany(ram: Uint8Array, t: Tables, whose = -1): Company | null {
  if (!inGame(ram)) return null;
  const w = (a: number) => (ram[a]! << 8) | ram[a + 1]!;
  const s = (a: number) => (w(a) << 16) >> 16;
  const l = (a: number) => (w(a) << 16) | w(a + 2);
  const each = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
  const turn = w(TURN);
  const hotelsOf = (n: number) => each(10, (i) => HOTELS + (n * 10 + i) * 8).filter((h) => ram[h] === 0);
  const airlines = each(4, (n): Airline => {
    const a = AIRLINES + n * AIRLINE_SIZE;
    let name = "";
    for (let p = w(a + 0x40); ram[p] && name.length < 8; p++) name += String.fromCharCode(ram[p]!);
    const routes: Route[] = [];
    for (let i = 0; i < ROUTE_SLOTS; i++) {
      const r = ROUTES + (n * ROUTE_SLOTS + i) * 24;
      const [from, to, model, planes, , flights] = ram.subarray(r, r + 6) as unknown as [number, number, number, number, number, number];
      if (from >= CITY_COUNT || to >= CITY_COUNT || model >= PLANE_COUNT) continue;
      const seats = t.planes[model]!.seats * 2 * Math.max(1, flights / 7);
      const last = { sales: w(r + 0x0c), carried: w(r + 0x0e), cost: w(r + 0x10) };
      routes.push({ airline: n, from, to, model, planes, flights, fare: w(r + 6), seats: Math.floor(seats), ...last });
    }
    const hotels = hotelsOf(n);
    const money = {
      sales: l(a + 0x1a),
      hotelSales: sum(hotels.map((h) => w(h + 4))),
      flightCosts: l(a + 0x1e),
      repairs: w(a + 0x32) * 10,
      adverts: w(a + 0x34) * 10,
      service: w(a + 0x36) * 10,
      slotFees: w(FEES + n * 6),
      officeFees: w(FEES + n * 6 + 2),
      hotelCosts: sum(hotels.map((h) => w(h + 6))),
    };
    const { sales, hotelSales, ...costs } = money;
    const spent = sum(Object.values(costs));
    return {
      name,
      human: w(a) === 1,
      home: w(a + 2),
      cities: w(a + 4),
      cash: l(a + 8),
      red: Math.max(0, -s(a + 0x38)),
      routes,
      fleet: each(PLANE_COUNT, (m) => {
        const f = FLEET + n * 80 + m * 4;
        return { model: m, owned: w(f), spare: w(f + 2) };
      }).filter((f) => f.owned > 0),
      orders: each(5, (i) => ORDERS + n * 40 + i * 8)
        .filter((o) => w(o) < PLANE_COUNT && w(o + 2) > 0)
        .map((o) => ({ model: w(o), count: w(o + 2), turn: w(o + 6) })),
      ...money,
      spent,
      profit: sales + hotelSales - spent,
      passengers: l(a + 0x22),
    };
  });
  const me = airlines[whose]?.human ? whose : airlines.findIndex((a) => a.human);
  // The totals are last year's until the new year's first quarter has been added up.
  const counted = (turn + 3) % 4;
  const year = YEAR_TOTALS + me * 12;
  return {
    turn,
    year: w(YEAR),
    date: dateOf(turn),
    left: w(LAST_TURN) - turn,
    last: dateOf(w(LAST_TURN)),
    me,
    airlines,
    cities: each(CITY_COUNT, (c) => {
      const a = SLOTS + c * 20;
      return {
        fee: w(CITIES + c * 12 + 2),
        slots: ram[a + 2]!,
        taken: ram[a + 3]!,
        held: each(4, (n) => ram[a + 4 + n * 2]!),
        flown: each(4, (n) => ram[a + 5 + n * 2]!),
      };
    }),
    goal: {
      linked: airlines[me]!.cities,
      passengers: counted ? l(year + 8) : 0,
      wanted: 2000 + 500 * w(LEVEL),
      profit: counted ? l(year + 4) : 0,
      lastPassengers: Math.floor(airlines[me]!.passengers / 1000),
    },
    world: {
      fares: s(0x1194),
      service: s(0x1196),
      adverts: s(0x1198),
      trade: w(0x119a),
      appeal: s(0x119c),
      fuel: w(0x119e),
      levels: each(4, (n) => {
        const a = AIRLINES + n * AIRLINE_SIZE;
        return { adverts: s(a + 0x14), service: s(a + 0x16) };
      }),
      draw: each(CITY_COUNT, (c) => w(CITIES + c * 12 + 10)),
      setOut: each(CITY_COUNT, (c) => w(SET_OUT + c * 6)),
      event: each(CITY_COUNT, (c) => w(CITIES + c * 12)),
      hotels: each(4, (n) => hotelsOf(n).map((h) => ram[h + 1]!)),
      campaign: each(4, (n) => (ram[0x12b1 + n * 4] === 0xff ? null : ram[0x12b0 + n * 4]!)),
      campaignCities: l(0x12d4),
      campaignPairs: each(4, (n) => {
        const a = 0x12c4 + n * 4;
        return (
          [
            [a, a + 1],
            [a + 2, a + 3],
          ] as const
        )
          .map(([x, y]): [number, number] => [ram[x]!, ram[y]!])
          .filter(([x]) => x !== 0xff);
      }),
    },
  };
}

/** What `wanted` would bring in a quarter with everything else as it stands; `instead` is the route it takes the place of. */
export function forecast(c: Company, t: Tables, wanted: Flown, instead: Route | null): Outcome {
  const others = c.airlines.flatMap((a) => a.routes).filter((r) => r !== instead && r.flights > 0 && r.fare > 0);
  return quarter(t, c.world, [...others, wanted]).pop()!;
}

/** The most flights a week `planes` planes and the slots free at both ends allow; `own`: the slots the route has already. */
export function flightsPossible(c: Company, t: Tables, route: Flown, planes: number, own: number): number {
  const free = (city: number) => c.cities[city]!.held[c.me]! - c.cities[city]!.flown[c.me]! + own;
  return Math.max(0, Math.min(mostFlights(route.model, t.distance[route.from]![route.to]!, planes), free(route.from), free(route.to)));
}

/** Money in the game's $10K units, in millions: "$29.1M", "$1,844M". */
export function money(tenK: number): string {
  const m = Math.abs(tenK) / 100;
  const text = m >= 99.95 ? Math.round(m).toLocaleString("en-US") : m.toFixed(1);
  return `${tenK < 0 ? "-" : ""}$${text}M`;
}
/** A small sum, as the game writes it: "$80K". */
export const thousands = (tenK: number): string => `${tenK < 0 ? "-" : ""}$${(Math.abs(tenK) * 10).toLocaleString("en-US")}K`;
export const signed = (tenK: number): string => `${tenK > 0 ? "+" : ""}${money(tenK)}`;
/** A distance or range as the game shows it: whole tens of miles. */
export const miles = (units: number): string => (Math.floor((units * MILES) / 10) * 10).toLocaleString("en-US");
/** Seats filled last quarter, in percent. */
export const full = (r: { carried: number; seats: number }): number => Math.round((100 * r.carried) / Math.max(1, r.seats));
