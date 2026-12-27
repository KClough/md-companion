// Aerobiz: the words read from the screen, the quarter's sum by the game's own rules, the goal's year;
// and, with a local game file and saved states (skipped without them), the panels' figures against
// those the game itself showed.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { readCard } from "../compare.ts";
import type { AerobizCompare } from "../compare.ts";
import { openCompanion } from "../companion.ts";
import type { AerobizViews } from "../companion.ts";
import { game } from "../module.ts";
import { dateOf, inGame, miles, money, thousands } from "../panels.ts";
import { CITY_COUNT, flightCost, mostFlights, quarter, share } from "../rules.ts";
import type { PlaneModel, Tables, World } from "../rules.ts";
import { readScreen, settled } from "../screen.ts";

const plane = (name: string, seats: number, range: number, fuel: number): PlaneModel => ({
  name,
  seats,
  range,
  fuel,
  price: 4700,
  first: 1957,
  last: 1983,
  upkeep: 40,
});
const grid = (value: number) => Array.from({ length: CITY_COUNT }, () => new Array<number>(CITY_COUNT).fill(value));
const names = Array.from({ length: CITY_COUNT }, (_, n) => (n === 0 ? "TOKYO" : n === 3 ? "SINGAPOR" : `CITY${n}`));
const tables: Tables = {
  planes: [plane("B707", 202, 690, 40), plane("DC8", 269, 810, 34)],
  cities: names,
  shortNames: names,
  distance: grid(530),
  fare: grid(1200),
  opening: 1000,
};
const world = (more: Partial<World> = {}): World => ({
  fuel: 100,
  fares: 50,
  service: 50,
  adverts: 150,
  appeal: 100,
  trade: 100,
  levels: [0, 1, 2, 3].map(() => ({ adverts: 49, service: 54 })),
  draw: [14, 5, 20, 20, ...new Array<number>(18).fill(5)],
  setOut: [73, 37, 40, 37, ...new Array<number>(18).fill(30)],
  event: new Array<number>(CITY_COUNT).fill(0),
  hotels: [[], [], [], []],
  campaign: [null, null, null, null],
  campaignCities: 0,
  campaignPairs: [[], [], [], []],
  ...more,
});
const route = { airline: 0, from: 0, to: 3, model: 0, flights: 5, fare: 1200 };

test("a quarter's sum: the figures of the first quarter flown on the running game", () => {
  // Tokyo to Singapore, two B707s, 5 flights, $1200: the game's report said $29080K sold and 24240 carried.
  assert.equal(flightCost(tables.planes[0]!, 530, 5, 100), 1272);
  assert.equal(mostFlights(0, 530, 2), 6);
  const [first] = quarter(tables, world(), [route]);
  assert.deepEqual(first, { wish: 2114, carried: 404, seats: 404, sales: 2908, cost: 1272 });
  // The top fare still filled every seat, and paid $43630K.
  assert.equal(quarter(tables, world(), [{ ...route, fare: 1800 }])[0]!.sales, 4363);
  // A route few want: the planes leave part empty, and an eleventh event leaves a tenth of them.
  const [thin] = quarter(tables, world({ appeal: 12 }), [route]);
  assert.ok(thin!.carried < 404 && thin!.carried === thin!.wish);
  const event = new Array<number>(CITY_COUNT).fill(0);
  event[3] = 11;
  assert.ok(quarter(tables, world({ event }), [route])[0]!.wish < first!.wish / 9);
  // A rival on the same pair shares its travellers.
  assert.ok(quarter(tables, world(), [route, { ...route, airline: 1 }])[0]!.wish < first!.wish);
  assert.equal(share(0x10002, 3, 0), 0);
});

test("the screen's two fonts, and a route's card with the plane being picked", () => {
  const vram = new Uint8Array(0x10000);
  const put = (x: number, y: number, t: number) => vram.set([t >> 8, t & 0xff], 0xc000 + (y * 32 + x) * 2);
  for (const [i, c] of [..."1963 APR"].entries()) if (c !== " ") put(2 + i, 2, c.charCodeAt(0) + 0x478);
  for (const [i, c] of [..."5FT"].entries()) {
    put(18 + i, 6, 2 * c.charCodeAt(0) + 0x4b9);
    put(18 + i, 7, 2 * c.charCodeAt(0) + 0x4ba);
  }
  const reg = new Uint8Array(32);
  reg[2] = 0x30;
  const seen = readScreen({ reg, vram });
  assert.equal(seen.small[2], "  1963 APR");
  assert.equal(seen.tall[6], "                  5FT");

  const look = (row: number, words: string) => ({ small: Object.assign(new Array<string>(28).fill(""), { [row]: words }), tall: [] });
  assert.equal(settled(look(20, "  do y"), look(20, "  do you wish"))!.small[20], "", "a line still being typed");
  assert.equal(settled(look(14, "$1200"), look(14, "$1205")), null, "a fare being moved");

  const small = new Array<string>(28).fill("");
  small[4] = "            C     0";
  small[6] = "          269";
  small[8] = "        5060      0";
  small[13] = "                     -new-";
  small[16] = "     x0     TOKYO-SINGAPOR";
  const card = readCard({ small, tall: new Array<string>(28).fill("") }, tables);
  assert.deepEqual(card, { from: 0, to: 3, planes: 0, fare: null, fresh: true, flights: null, model: 1, before: null });
  small[16] = "";
  assert.equal(readCard({ small, tall: [] }, tables), null);
});

test("dates, money and miles as the panels write them; a cleared memory is no game", () => {
  assert.deepEqual(
    [dateOf(1), dateOf(3), dateOf(4), dateOf(81), dateOf(128)],
    ["APR 1963", "OCT 1963", "JAN 1964", "APR 1983", "JAN 1995"],
  );
  assert.deepEqual([money(2908), money(-1628), money(184372), money(9999)], ["$29.1M", "-$16.3M", "$1,844M", "$100M"]);
  assert.equal(thousands(124), "$1,240K");
  assert.equal(miles(530), "3,310");
  assert.equal(inGame(new Uint8Array(0x10000)), false);
});

const romFile = findGames().find(
  (g) => g.known.game.id === game.id && g.identity.support === "supported" && !/Air Management/.test(g.path),
)?.path;
const state = (name: string) => localPath(`states/aerobiz/${name}.state`);
const missing = !romFile ? "no Aerobiz ROM" : !existsSync(state("fare-picked")) ? "no saved states" : false;

/** The panels' views after a second and a bit of play from a saved state. */
function play(name: string): AerobizViews {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { sound: true, battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as never);
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const push = (kind: string, fields: Record<string, string>, data = new Uint8Array()) =>
    logic.event!({ kind, fields, data, frame: m.frame } as never);
  const watch = game.watch!(m, { push } as never);
  for (let i = 0; i < 70; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  return logic.observe(m.ram);
}

test("the second quarter: money, routes and goal are the game's own report", { skip: missing }, () => {
  const { company: c, names: n, compare } = play("second-quarter");
  assert.ok(c && n);
  assert.equal(compare, null);
  const me = c.airlines[c.me]!;
  assert.deepEqual([me.name, n.cities[me.home], c.date, c.left, me.cash], ["JAPANA", "Tokyo", "JUL 1963", 126, 184372]);
  // The Quarterly Report: $29080K sold, $45360K spent, -$16280K, 24240 passengers.
  assert.deepEqual([me.sales, me.spent, me.profit, me.passengers], [2908, 4536, -1628, 24240]);
  assert.deepEqual(
    c.airlines.map((a) => a.profit),
    [-1628, -1481, -2213, -3844],
  );
  assert.deepEqual([c.goal.linked, c.goal.passengers, c.goal.wanted, c.goal.profit], [2, 24, 3500, -1628]);
  // The city's page and the slots page: Tokyo 14 slots held, 5 flown, 16 of 60 taken; Hong Kong 4 of 80.
  assert.deepEqual([c.cities[0]!.held[0], c.cities[0]!.flown[0], c.cities[0]!.taken, c.cities[0]!.slots], [14, 5, 16, 60]);
  assert.deepEqual([c.cities[2]!.taken, c.cities[2]!.slots, c.cities[2]!.fee], [4, 80, 2]);
});

test("a fare being raised: now against after, before it is confirmed", { skip: missing }, () => {
  const seen = play("fare-picked").compare as AerobizCompare;
  assert.equal(seen.title, "Tokyo - Singapore");
  const figures = Object.fromEntries(seen.rows.map((r) => [r.label, [r.cells[0]!.now, r.cells[0]!.after]]));
  assert.deepEqual(figures.Fare, ["$1,200", "$1,205"]);
  assert.deepEqual(figures.Sales, ["$29.1M", "$29.2M"]);
  assert.equal(seen.tone, 1);
});
