// Before and after in Aerobiz: the choice the player is looking at, read from the words on the screen
// (screen.ts), against how things stand (work RAM), worked out by the game's own rules (rules.ts).
// A route on its card (opened, changed or looked at), a plane in its maker's shop, slots asked of a
// city. Pure.

import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import { flightsPossible, forecast, miles, money, signed, thousands } from "./panels.ts";
import type { Company } from "./panels.ts";
import { CONCORDE, MILES, mostFlights } from "./rules.ts";
import type { Flown, Outcome, Tables } from "./rules.ts";
import type { ScreenText } from "./screen.ts";

export interface AerobizCompare extends CompareTable {
  kind: "route" | "plane" | "slots";
}

/** `up`: 1 when more is better, -1 when less is, 0 when neither. */
const row = (label: string, now: number | null, after: number, text: (n: number) => string, up: number): CompareRow => {
  const cell: CompareCell = {
    now: now === null ? "" : text(now),
    after: text(after),
    dir: now === null ? 0 : Math.sign(after - now) * up,
  };
  return { label, cells: [cell] };
};
const count = (n: number) => n.toLocaleString("en-US");
const some = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const BY_THE_GAME = "A quarter by the game's own sums, if nothing else changes.";

/** A route's card on the screen: its cities, planes and fare, and what is being picked beside it. */
export interface Card {
  from: number;
  to: number;
  planes: number;
  fare: number | null;
  fresh: boolean;
  flights: number | null;
  model: number | null;
  /** The left-hand column of the game's own before-and-after page. */
  before: { model: number; planes: number; flights: number; fare: number } | null;
}

export function readCard(screen: ScreenText, t: Tables): Card | null {
  // "x2     TOKYO-SINGAPOR", with the fare four rows up and "-new-" three rows up.
  const y = screen.small.findIndex((s) => /^ {5}x\s?\d+ +\S.*-\S/.test(s));
  if (y < 4) return null;
  const [, planes, cities] = /x\s?(\d+) +(\S.*)$/.exec(screen.small[y]!)!;
  let ends: [number, number] | null = null;
  for (const [a, from] of t.shortNames.entries()) {
    if (!cities!.startsWith(`${from}-`)) continue;
    const to = t.shortNames.indexOf(cities!.slice(from.length + 1).trim());
    if (to >= 0) ends = [a, to];
  }
  if (!ends) return null;
  const fare = /^ {9}\$(\d+)/.exec(screen.small[y - 4]!);
  const tall = screen.tall.map((s) => s.padEnd(32));
  const box = tall.map((s) => /(\d+)FT/.exec(s)).find(Boolean);
  // The game's own before-and-after page has the card at its foot: how the route was on the left, the
  // choices so far on the right. The route's record already holds each choice once it is confirmed.
  const page = y > 20;
  const modelNamed = (name: string) => t.planes.findIndex((p) => p.name === name.trim());
  const left = (r: number) => Number(/(\d+)\s*$/.exec(tall[r]!.slice(2, 12))?.[1] ?? 0);
  const before = page ? { model: modelNamed(tall[3]!.slice(2, 12)), planes: left(5), flights: left(7), fare: left(9) } : null;
  const after = page ? /^\s*(\d+)/.exec(tall[7]!.slice(20, 25)) : null;
  let model = page ? modelNamed(tall[3]!.slice(20)) : -1;
  // The plane being picked shows its seats and, two rows on, its range.
  for (let r = 0; r + 2 < y; r++) {
    const seats = /^ {8,}(\d{3})$/.exec(screen.small[r]!);
    const range = /^ {7,9}(\d{4}) /.exec(`${screen.small[r + 2]!} `);
    if (!seats || !range) continue;
    const found = t.planes.findIndex((p) => p.seats === Number(seats[1]) && Math.abs(p.range * MILES - Number(range[1])) < 10);
    if (found >= 0) model = found;
  }
  return {
    from: ends[0],
    to: ends[1],
    planes: Number(planes),
    fare: fare ? Number(fare[1]) : null,
    fresh: screen.small[y - 3]!.includes("-new-"),
    flights: box ? Number(box[1]) : after ? Number(after[1]) : null,
    model: model >= 0 ? model : null,
    before: before && before.model >= 0 && before.flights && before.fare ? before : null,
  };
}

/** To the tenth of a million the table prints, so that a gain is the difference of the figures beside it. */
const shown = (tenK: number) => Math.round(tenK / 10) * 10;
const profitOf = (o: Outcome) => o.sales - o.cost;

function routeCompare(card: Card, c: Company, t: Tables): AerobizCompare | null {
  const mine = c.airlines[c.me]!;
  const { from, to, fresh } = card;
  // While a route is being opened its record already holds what has been picked so far.
  const route = mine.routes.find((r) => (r.from === from && r.to === to) || (r.from === to && r.to === from)) ?? null;
  const now = !fresh && route?.flights && route.fare ? route : null;
  const model = card.model ?? route?.model ?? null;
  const distance = t.distance[from]![to]!;
  if (model === null || distance > t.planes[model]!.range) return null;
  const plane = t.planes[model]!;
  const planes = Math.max(1, card.planes);
  const usual = t.fare[from]![to]! * (model === CONCORDE ? 2 : 1);
  const plan: Flown = { airline: c.me, from, to, model, flights: 1, fare: card.fare ?? usual };
  const possible = flightsPossible(c, t, plan, planes, now?.flights ?? 0);
  if (now) plan.flights = Math.max(1, Math.min(card.flights ?? now.flights, possible));
  else plan.flights = Math.max(1, card.flights ?? (route?.flights || possible));
  const start = card.before ?? now;
  const changed =
    !!start && (start.model !== model || start.planes !== card.planes || start.flights !== plan.flights || start.fare !== plan.fare);
  const old: Flown | null = changed ? { airline: c.me, from, to, model: start.model, flights: start.flights, fare: start.fare } : null;
  const after = forecast(c, t, plan, route);
  const was = old ? forecast(c, t, old, route) : null;
  const slotsFree = flightsPossible(c, t, plan, 100, now?.flights ?? 0);
  const need = Math.ceil(plan.flights / Math.max(1, mostFlights(model, distance, 1)));
  const profit = profitOf(after);
  const gain = was ? shown(profit) - shown(profitOf(was)) : profit;
  const opening = fresh ? (c.cities[from]!.fee + c.cities[to]!.fee) * t.opening : 0;
  const short = opening > mine.cash;
  const pays = Math.ceil(opening / Math.max(1, profit));
  const verdict = short
    ? "Not enough cash to open it."
    : was
      ? gain
        ? `${signed(gain)} a quarter.`
        : "No change to your profit."
      : profit <= 0
        ? `Loses ${money(-profit)} a quarter.`
        : fresh
          ? `Earns its price back in ${some(pays, "quarter")}.`
          : `Earns ${money(profit)} a quarter.`;
  return {
    kind: "route",
    title: `${t.cities[from]} - ${t.cities[to]}`,
    sub: `${planes} ${plane.name}, ${miles(distance)} miles`,
    price: fresh ? `Opens for ${money(opening)}` : "",
    purse: fresh ? `Cash ${money(mine.cash)}` : "",
    short,
    layout: "one",
    heads: old ? ["Now", "After"] : [],
    // Before and after, what stays the same leaves its room to the answer.
    rows: [
      row("Flights a week", old?.flights ?? null, plan.flights, count, 0),
      row("Fare", old?.fare ?? null, plan.fare, (n) => `$${count(n)}`, 0),
      // Fewer people is no loss while every seat still has a taker.
      row("Want each flight", was?.wish ?? null, after.wish, count, after.wish < after.seats || (was && was.wish < was.seats) ? 1 : 0),
      row("Seats each flight", was?.seats ?? null, after.seats, count, 1),
      row("Sales", was?.sales ?? null, after.sales, money, 1),
      row("Flight costs", was?.cost ?? null, after.cost, money, -1),
      row("Profit", was ? profitOf(was) : null, profit, money, 1),
    ].filter(({ label, cells: [c] }) => !old || c!.now !== c!.after || /each|Sales|Profit/.test(label)),
    verdict,
    tone: short ? -1 : Math.sign(gain),
    notes: [
      `${BY_THE_GAME} People and seats: there and back.`,
      `${some(plan.flights, "flight")} a week: ${some(need, "plane")} will do. Your slots allow ${slotsFree}.`,
    ],
  };
}

/** A plane in its maker's shop: what your routes would earn with it in place of the planes they have. */
function planeCompare(model: number, c: Company, t: Tables): AerobizCompare {
  const mine = c.airlines[c.me]!;
  const plane = t.planes[model]!;
  const own = mine.fleet.find((f) => f.model === model);
  const routes = mine.routes
    .filter((r) => r.flights > 0 && r.fare > 0 && r.model !== model && t.distance[r.from]![r.to]! <= plane.range)
    .map((r) => {
      const swap: Flown = { ...r, model };
      // Concorde's usual fare is twice the others', and its planes make more flights.
      if (model === CONCORDE) swap.fare = r.fare * 2;
      else if (r.model === CONCORDE) swap.fare = Math.floor(r.fare / 2);
      swap.flights = Math.max(1, Math.min(r.flights, flightsPossible(c, t, swap, r.planes, r.flights)));
      const before = profitOf(forecast(c, t, r, r));
      const after = profitOf(forecast(c, t, swap, r));
      return { name: `${t.cities[r.from]} - ${t.cities[r.to]}`, before, after, gain: shown(after) - shown(before) };
    })
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 5);
  const best = routes[0];
  const good = !!best && best.gain > 0;
  return {
    kind: "plane",
    title: plane.name,
    sub: `${plane.seats} seats, ${miles(plane.range)} miles`,
    price: `${money(plane.price)} each`,
    purse: `Cash ${money(mine.cash)}`,
    short: plane.price > mine.cash,
    layout: "one",
    heads: best ? ["Earns now", "With it"] : ["Now", "After one"],
    rows: best
      ? routes.map((r) => row(r.name, r.before, r.after, money, 1))
      : [
          row("Cash", mine.cash, mine.cash - plane.price, money, 0),
          row("You own", own?.owned ?? 0, (own?.owned ?? 0) + 1, count, 0),
          row("On no route", own?.spare ?? 0, (own?.spare ?? 0) + 1, count, 0),
        ],
    verdict: best
      ? good
        ? `Best on ${best.name}: ${signed(best.gain)} a quarter.`
        : "It would earn you no more on these routes."
      : (own?.spare ?? 0) > 0
        ? `You have ${own!.spare} with no route yet.`
        : "None of yours is waiting for a route.",
    tone: best ? (good ? 1 : -1) : 0,
    notes: [
      ...(best ? [`${BY_THE_GAME} As many planes as each route has now.`] : []),
      `You own ${own?.owned ?? 0}; on no route: ${own?.spare ?? 0}.`,
    ],
  };
}

function slotsCompare(city: number, wanted: number, c: Company, t: Tables): AerobizCompare {
  const { fee, slots, taken, held, flown } = c.cities[city]!;
  const mine = held[c.me]!;
  const free = mine - flown[c.me]!;
  const all = c.cities.reduce((n, x) => n + x.held[c.me]! * x.fee, 0);
  return {
    kind: "slots",
    title: t.cities[city]!,
    sub: `${taken} of ${slots} slots taken`,
    price: `${thousands(fee)} a slot`,
    purse: "every quarter",
    short: false,
    layout: "one",
    heads: ["Now", "If granted"],
    rows: [
      row("Your slots here", mine, mine + wanted, count, 1),
      row("Not flown yet", free, free + wanted, count, 0),
      row("Fees here", mine * fee, (mine + wanted) * fee, thousands, -1),
      row("All your slot fees", all, all + wanted * fee, thousands, -1),
    ],
    verdict: "You pay for a slot every quarter, flown or not.",
    tone: 0,
    notes: ["A flight a week takes one slot at each end."],
  };
}

/** What the player is choosing, or null. `asked`: the city last talked to about slots. */
export function compareOf(screen: ScreenText | null, c: Company | null, t: Tables, asked: number | null): AerobizCompare | null {
  if (!screen || !c) return null;
  const card = readCard(screen, t);
  if (card) return routeCompare(card, c, t);
  const tall = screen.tall.join("\n");
  if (/SEATS +\d/.test(tall) && /PRICE +\$\d/.test(tall)) {
    const model = t.planes.findIndex((p) => screen.tall.some((s) => s.slice(0, 16).trim() === p.name));
    if (model >= 0) return planeCompare(model, c, t);
  }
  if (asked !== null && /1 SLOT PRICE/.test(tall)) {
    // The number asked for stands in tall figures before the small word "slot".
    const y = screen.small.findIndex((s) => /\sslot$/.test(s));
    const n = y > 0 ? /(\d+)$/.exec(screen.tall[y - 1]!.slice(0, 30).trimEnd()) : null;
    return slotsCompare(asked, n ? Number(n[1]) : 1, c, t);
  }
  return null;
}

/** The city the game asks about: "Shall we negotiate in Hong Kong?". */
export function cityAsked(screen: ScreenText, t: Tables): number | null {
  const m = /negotiate in ([A-Za-z ]+)\?/.exec(screen.small.join(" ").replace(/\s+/g, " "));
  const n = m ? t.cities.indexOf(m[1]!.trim()) : -1;
  return n >= 0 ? n : null;
}
