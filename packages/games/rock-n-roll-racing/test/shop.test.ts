import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { CompareTable } from "../../shared/comparetable.ts";
import { carTable } from "../figures.ts";
import { outlook, seasonView } from "../race.ts";
import { shopOf } from "../shop.ts";
import { press, rom, TO_CAR_SHOP } from "./play.ts";

const lines = (table: CompareTable): string[] =>
  table.rows.map((row) => `${row.label} ${row.cells.map((c) => (c.now ? `${c.now}>${c.after}` : c.after)).join(" | ")}`);

test("the shops say what is pointed at, its price and what it changes in the race", { skip: !rom }, () => {
  const m = new Genesis(rom!, { sound: true });
  for (const wait of TO_CAR_SHOP) {
    press([m], "", wait);
    press([m], "Start", 6);
  }
  press([m], "", 300);
  const car = shopOf(m.ram, rom!)!;
  assert.deepEqual([car.title, car.price, car.purse], ["Marauder", "$18,000", "$2,000 left of $20,000"]);
  press([m], "Start", 6);
  press([m], "", 500);
  const season = seasonView(m.ram, rom!)!;
  assert.deepEqual([season.need, season.races, season.players[0].have], [1400, 8, 0]);
  assert.deepEqual(season.places, [
    { money: 10000, points: 400 },
    { money: 7000, points: 200 },
    { money: 4000, points: 100 },
    { money: 0, points: 0 },
  ]);
  // Into the shop, one to the right of the way out.
  press([m], "Right", 6);
  press([m], "", 40);
  press([m], "C", 6);
  press([m], "", 300);
  press([m], "Right", 6);
  press([m], "", 40);
  const part = shopOf(m.ram, rom!)!;
  assert.deepEqual([part.title, part.price, part.purse], ["War Hammer", "$40,000", "$38,000 short"]);
  // The rivals' figures are the ones the game had in memory in the first race.
  assert.deepEqual(lines(part), [
    "Top speed 37>38 | 33",
    "Acceleration 176>180 | 156",
    "Cornering 2 | 3",
    "Grip 192 | 224",
    "Jumping 32 | 27",
    "Armour 6 | 6",
  ]);
});

test("a cartridge whose car table is not found shows nothing", () => {
  assert.equal(shopOf(new Uint8Array(0x10000), new Uint8Array(0x100000)), null);
  assert.ok(carTable(new Uint8Array(0x100000)) < 0);
});

test("what is said of the points left is true", () => {
  assert.match(outlook(0, 1400, 8).words, /4 wins/);
  assert.equal(outlook(1000, 1400, 1).good, true);
  assert.equal(outlook(900, 1400, 1).good, false);
});
