// The map leaves the discovering to the player: what a square may say, what each choice adds and
// nothing else, and what is forgotten when time jumps or another adventure begins.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openCompanion } from "../companion.ts";
import { turnMap } from "../companion/draw.ts";
import { backWay } from "../labyrinth.ts";
import { Met } from "../met.ts";
import { DISCOVER, choices, earlierChoices, mapSettings, startFrom } from "../options.ts";
import {
  DUNGEON_MODE,
  FACING_ADDR,
  FLOOR_ADDR,
  GRID_SIZE,
  MAP_RAM,
  POS_X_ADDR,
  POS_Y_ADDR,
  SCENE_MODE,
  VISITED_RAM,
  VISITED_STRIDE,
  cellOf,
  readAutomap,
} from "../panels.ts";
import type { AutomapView } from "../panels.ts";

const FAR = { walked: false, beside: false, met: false };
const BESIDE = { ...FAR, beside: true };
const WALKED = { ...FAR, walked: true };
const LAYOUT = { ...DISCOVER, layout: true };
const [NORTH, EAST, WEST] = [0, 1, 3];

/** A floor of solid wall with the squares given, all of it walked that is in `walked`. */
function floor(tiles: Record<string, number>, walked: [number, number][], party: [number, number], facing: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[SCENE_MODE + 1] = DUNGEON_MODE;
  ram[FLOOR_ADDR] = 0;
  ram.fill(0xc0, MAP_RAM, MAP_RAM + GRID_SIZE * GRID_SIZE);
  for (const [at, tile] of Object.entries(tiles)) {
    const [x, y] = at.split(",").map(Number) as [number, number];
    ram[MAP_RAM + y * GRID_SIZE + x] = tile;
  }
  for (const [x, y] of walked) walk(ram, x, y);
  stand(ram, party, facing);
  return ram;
}
function walk(ram: Uint8Array, x: number, y: number, on = 0): void {
  ram[VISITED_RAM + on * VISITED_STRIDE + (y - 1) * 4 + (x >> 3)]! |= 0x80 >> (x & 7);
}
function stand(ram: Uint8Array, [x, y]: [number, number], facing: number): void {
  ram[POS_X_ADDR] = x;
  ram[POS_Y_ADDR] = y;
  ram[FACING_ADDR] = facing;
}
const at = (v: AutomapView, x: number, y: number) => v.cells[y * GRID_SIZE + x];

test("a square not found and not asked for has no code, whatever stands on it", () => {
  for (let tile = 0; tile < 256; tile++) assert.equal(cellOf(tile, FAR, DISCOVER), " ");
});

test("beside a walked square: a hole, a foe and a chest are floor, a secret wall is a wall, a door is a shut door", () => {
  for (const tile of [0x07, 0x08, 0x86, 0x8f, 0x90, 0x93, 0x96, 0x97, 0x98]) assert.equal(cellOf(tile, BESIDE, DISCOVER), ".");
  for (const tile of [0xc0, 0xd3, 0xdb, 0x92, 0x9b]) assert.equal(cellOf(tile, BESIDE, DISCOVER), "#");
  for (const tile of [0x81, 0x82, 0x83, 0x8b]) assert.equal(cellOf(tile, BESIDE, DISCOVER), "l");
});

test("faced or walked through, each is what it is", () => {
  const met = { ...BESIDE, met: true };
  assert.equal(cellOf(0x86, met, DISCOVER), "c");
  assert.equal(cellOf(0x8f, met, DISCOVER), "f");
  assert.equal(cellOf(0x96, met, DISCOVER), "s");
  assert.equal(cellOf(0xd3, WALKED, DISCOVER), ",");
  assert.equal(cellOf(0x07, WALKED, DISCOVER), "p");
  assert.equal(cellOf(0x8b, WALKED, DISCOVER), "d");
});

test("the whole layout alone looks the same at a secret wall as at any other, and tells of no chest or foe", () => {
  for (const tile of [0xd3, 0xdb, 0x92]) assert.equal(cellOf(tile, FAR, LAYOUT), cellOf(0xc0, FAR, LAYOUT));
  for (const tile of [0x86, 0x93, 0x97]) assert.equal(cellOf(tile, FAR, LAYOUT), cellOf(0x00, FAR, LAYOUT));
  assert.equal(cellOf(0x86, FAR, { ...DISCOVER, chests: "where" }), "c");
  assert.equal(cellOf(0x00, FAR, { ...DISCOVER, chests: "where" }), " ", "and Treasure shows no layout");
});

test("a chest shows once faced, stays while play runs on, and goes with a jump or another adventure", () => {
  const ram = floor({ "10,10": 0, "10,9": 0, "11,10": 0x86 }, [[10, 10]], [10, 10], NORTH);
  const logic = openCompanion({ rom: null, kept: {}, keep() {} });
  const chest = () => at(logic.observe(ram).automap, 11, 10);
  assert.equal(chest(), ".", "beside the party, not looked at");
  stand(ram, [10, 10], EAST);
  assert.equal(chest(), "c");
  walk(ram, 10, 9);
  stand(ram, [10, 9], NORTH);
  assert.equal(chest(), "c", "remembered on the way on");
  logic.event?.({ kind: "jump", frame: 1, fields: {}, data: new Uint8Array(0) });
  assert.equal(chest(), ".", "a rewind forgets it");

  const met = new Met();
  stand(ram, [10, 10], EAST);
  assert.equal(met.look(ram).size, 1);
  const other = floor({ "10,10": 0, "11,10": 0x86 }, [[10, 10]], [10, 10], WEST);
  assert.equal(met.look(other).size, 0, "fewer squares walked: another adventure");
});

test("each choice adds only its own, and starts off for a new player", () => {
  startFrom(undefined, undefined);
  assert.deepEqual(choices, DISCOVER);
  for (const row of mapSettings) {
    assert.equal(row.normal, row.choices[0]!.value, row.label);
    row.changed(row.choices.at(-1)!.value);
    const changed = (Object.keys(DISCOVER) as (keyof typeof DISCOVER)[]).filter((k) => choices[k] !== DISCOVER[k]);
    assert.equal(changed.length, 1, row.label);
    row.changed(row.normal);
  }
  assert.deepEqual(choices, DISCOVER);
});

test("choices an earlier version kept hold what they showed", () => {
  assert.deepEqual(earlierChoices({ unexplored: "hidden" }, { places: false, chests: false }), DISCOVER);
  assert.deepEqual(earlierChoices({ unexplored: "shown" }, null), { ...DISCOVER, layout: true, chests: "where" });
  assert.deepEqual(earlierChoices({ unexplored: "shown", treasure: "off" }, null), LAYOUT, "the button of this version");
  assert.deepEqual(earlierChoices(null, { places: true }), { ...DISCOVER, names: true, walls: true, way: true });
  assert.deepEqual(earlierChoices(null, { chests: true }), { ...DISCOVER, way: true, chests: "what" });
  startFrom({ unexplored: "shown" }, null);
  assert.equal(mapSettings.find((s) => s.label === "Whole layout")!.normal, "on", "the menu's row begins with it");
  startFrom(undefined, undefined);
});

test("a cave floor two caves share has only the name of the one the party came from", () => {
  const ram = floor({ "5,5": 0 }, [], [5, 5], NORTH);
  ram[FLOOR_ADDR] = 10;
  walk(ram, 1, 1, 9);
  assert.equal(readAutomap(ram).floorName, "Cave of Strength");
  walk(ram, 30, 1, 11);
  assert.equal(readAutomap(ram).floorName, "Cave of Strength / Courage");
});

test("the way back keeps to walked squares, also where a square never walked would be shorter", () => {
  // Round the block at (15, 29) from (14, 30); (15, 30) is open and was not walked.
  const walked: [number, number][] = [[16, 30], [16, 29], [16, 28], [15, 28], [14, 28], [14, 29], [14, 30]]; // biome-ignore format: a path
  const tiles = Object.fromEntries([...walked, [15, 30]].map(([x, y]) => [`${x},${y}`, 0]));
  const ram = floor({ ...tiles, "16,31": 0x81 }, walked, [14, 30], NORTH);
  const way = backWay(ram)!;
  assert.deepEqual(way.path.at(-1), { x: 16, y: 31 });
  assert.equal(way.path.length, 8);
  assert.match(way.words, /^7 steps to the way out, first north/);
  ram[MAP_RAM + 28 * GRID_SIZE + 15] = 0x07;
  assert.deepEqual(backWay(ram)!.path, [], "never over a hole");
});

test("facing up turns squares, places and party together", () => {
  const ram = floor({ "10,10": 0, "11,10": 0 }, [[10, 10], [11, 10]], [10, 10], EAST); // biome-ignore format: a path
  const spot = [{ x: 11, y: 10 }];
  const { map, shown } = turnMap(readAutomap(ram), { marks: [], path: spot, back: [], family: "" }, EAST);
  assert.equal(map.party!.facing, "N");
  assert.deepEqual(shown.path, [{ x: map.party!.x, y: map.party!.y - 1 }], "what lies ahead is above");
  assert.equal(at(map, shown.path[0]!.x, shown.path[0]!.y), ",");
});
