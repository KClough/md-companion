// Might and Magic II: the before-and-after table (gear.ts). The figures for blows and levels are what the
// game's own routines gave when run on the machine with set-up memory; the menus are made-up work RAM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { blow, blowsOf, chance, compareView, fit, focusOf, readCounters, smithPrice } from "../gear.ts";
import type { Wearer } from "../gear.ts";
import { readTables } from "../foes.ts";
import { PARTY, RECORD_BYTES, partyView } from "../panels.ts";
import { levelGain, readPriceTables } from "../prices.ts";
import { spellNames } from "../spells.ts";

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const skip = found ? false : "no Might and Magic ROM found";
const rom = () => new Uint8Array(readFileSync(found!.path));

const nobody = (over: Partial<Wearer> = {}): Wearer => ({
  name: "Ana",
  job: 0,
  alignment: 1,
  worn: Array.from({ length: 6 }, () => ({ id: 0, flags: 0 })),
  pack: [],
  die: 0,
  plus: 0,
  shotDie: 0,
  shotPlus: 0,
  gear: 0,
  shown: 0,
  stats: Array(15).fill(12),
  base: [21, 10, 9, 15, 17, 12],
  gold: 0,
  merchant: false,
  level: 1,
  cursed: false,
  ...over,
});

test("a blow does and hits what the game's own routine gave", () => {
  const knight = nobody({ die: 6 });
  assert.deepEqual([blowsOf(knight), blow(knight), chance(knight, 3)], [1, [5, 10], 69]);
  const seven = nobody({ die: 6, level: 7, base: [21, 10, 9, 15, 8, 12] });
  assert.deepEqual([blowsOf(seven), chance(seven, 3)], [2, 97], "a bonus under nothing wraps round and hits, as in the game");
  const archer = nobody({ job: 2, die: 6, shotDie: 8, level: 7, base: [17, 16, 8, 15, 8, 12] });
  assert.deepEqual(blow(archer, true), [4, 15], "an Archer's shot is the hand weapon's die and the level");
});

/** A party of two standing in a menu: `who` 1 Good Cleric, 0 Neutral Knight. */
function menu(at: number[][]): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const long = (a: number, v: number) => ram.set([v >>> 24, v >>> 16, v >>> 8, v], a);
  for (const [i, name, job] of [
    [0, "Ann", 0],
    [1, "Cleo", 3],
  ] as const) {
    const r = PARTY + i * RECORD_BYTES;
    ram[r] = name.length;
    for (let k = 0; k < name.length; k++) ram[r + 1 + k] = name.charCodeAt(k);
    ram.set([job, 21, 10, 14, 15, 17], r + 0x14);
    ram.set([1, 21, 10, 14, 15, 17], r + 0x6e);
    ram[r + 0x25] = ram[r + 0x75] = 1;
    ram[r + 0x6d] = 50;
  }
  for (const [a, v] of at) long(a!, v!);
  return ram;
}
const SMITH = [
  [0xcb0e, 0x71ae],
  [0xcaca, 0x23d54],
  [0xcac2, 0x17460],
  [0xca86, 0x18a50],
  [0xca8a, 0xffffcab6],
  [0xca8e, 15],
];

test("the thing under the cursor at the smith, and what it stays on beside the list", () => {
  const ram = menu(SMITH);
  ram[0xcd2b] = 1;
  ram[0xcab7] = 22;
  const first = focusOf(ram, 2, null);
  assert.deepEqual(first, { at: "smith", member: 0, mode: 1, row: 2 });
  ram[0xca91] = 2;
  ram[0xcab7] = 24;
  ram[0xcd38] = 1;
  assert.deepEqual(focusOf(ram, 2, first), { at: "smith", member: 1, mode: 1, row: 2 }, "Next Char keeps the thing looked at");
  assert.equal(focusOf(menu([]), 2, first), null, "out of the shop nothing is being chosen");
});

test("prices as the smith asks them", () => {
  assert.deepEqual([smithPrice(50, 1, false), smithPrice(50, 1, true), smithPrice(50, 3, false)], [100, 50, 2100]);
  assert.deepEqual([smithPrice(50, 0, false, true), smithPrice(50, 0, true, true)], [12, 25]);
});

test("with a ROM: the smith's table, who is barred, and a secret kept until it is asked for", { skip }, () => {
  const bytes = rom();
  const tables = readTables(bytes)!;
  const counters = readCounters(bytes);
  assert.deepEqual(
    counters.stock(0, 2, 1).map((s) => s.plus),
    [1, 1, 1, 1, 1, 1],
    "the first day's specials are +1",
  );
  const source = (ram: Uint8Array, told: boolean) => ({
    tables,
    counters,
    prices: readPriceTables(bytes),
    spellNames: spellNames(bytes),
    party: partyView(ram),
    ram,
    town: 0,
    day: 1,
    told,
  });
  const ram = menu(SMITH);
  ram[0xcd2b] = 1;
  ram[0xcab7] = 24;
  const shop = compareView(source(ram, false), focusOf(ram, 2, null))!;
  assert.deepEqual([shop.title, shop.price, shop.purse, shop.short], ["Short Sword", "15 gold", "Ann: 50, then 35", false]);
  assert.deepEqual(
    shop.rows.map((r) => r.cells[0]!.after === "no"),
    [false, true],
    "no blade for a Cleric",
  );

  // Equip, the cursor on the first thing carried: padded armour with a bonus of 2 the game does not tell.
  const sheet = menu([
    [0xcb0e, 0x721e],
    [0xc8a2, 0x6616],
    [0xc028, 0x60cc],
    [0xc02c, 0xffffc724],
  ]);
  sheet[0xc725] = 17;
  sheet[PARTY + 0x3f] = 127;
  sheet[PARTY + 0x4b] = 2;
  const focus = focusOf(sheet, 2, null);
  const kept = compareView(source(sheet, false), focus)!;
  const told = compareView(source(sheet, true), focus)!;
  assert.deepEqual([kept.title, kept.rows[0]!.cells[0]!.after], ["Padded Armor", "3"]);
  assert.deepEqual([told.title, told.rows[0]!.cells[0]!.after], ["Padded Armor +2", "5"]);

  const sword = nobody({ worn: [{ id: 13, flags: 0 }, ...Array.from({ length: 5 }, () => ({ id: 0, flags: 0 }))], die: 6 });
  assert.deepEqual(fit(tables, counters.alignments, sword, 68, 0).off, ["Nunchakas"], "two hands: the one in hand comes off");
  assert.equal(fit(tables, counters.alignments, sword, 127, 0xff).no, "cursed");
});

test("with a ROM: what a level needs and gives is what the game's own training gave", { skip }, () => {
  const t = readPriceTables(rom())!;
  const member = (jobNumber: number, level: number, spellLevel: number, endurance: number, wits: number) => ({
    ...partyView(menu([]))[0]!,
    jobNumber,
    level,
    spellLevel,
    endurance,
    intellect: wits,
    personality: wits,
    experience: 0,
    spells: [],
  });
  const got = (m: ReturnType<typeof member>, town: number) => {
    const g = levelGain(t, town, m);
    return [g.short, g.hp, g.spellLevel, g.learns.length];
  };
  assert.deepEqual(got(member(0, 1, 0, 19, 10), 0), [1500, 9, 0, 0]);
  assert.deepEqual(got(member(1, 6, 0, 17, 14), 0), [64000, 7, 1, 4]);
  assert.deepEqual(got(member(3, 2, 1, 18, 20), 2), [3000, 8, 2, 3]);
  assert.deepEqual(got(member(5, 3, 0, 17, 15), 2), [6000, 7, 0, 0]);
  assert.deepEqual(got(member(2, 19, 6, 17, 16), 0), [5696000, 7, 7, 2]);
});
