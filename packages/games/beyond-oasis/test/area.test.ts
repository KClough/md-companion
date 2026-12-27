import { test } from "node:test";
import assert from "node:assert/strict";
import { DOOR_LIST, PLACES, areaReader, groundRows, nearestChest, wayTo } from "../atlas.ts";
import type { Rooms, Thing } from "../atlas.ts";
import { heartBonus, readArms, readFoes } from "../guide.ts";
import { openCompanion } from "../companion.ts";
import { OBJECTS, OBJECT_BYTES, WEAPONS } from "../panels.ts";

const put = (r: Uint8Array, at: number, v: number) => r.set([v >> 8, v & 255], at);
const names = Array.from({ length: 64 }, (_, i) => `N${i}`);
const thing = (t: Partial<Thing>): Thing => ({ type: 0x3c, x: 0, y: 0, flag: { bank: 1, bit: 9 }, item: 0, uses: 0, later: null, ...t });

test("every door joins two rooms that have a place on a map", () => {
  assert.equal(PLACES.size, 185);
  for (const d of DOOR_LIST) assert.ok(PLACES.has(d.from) && PLACES.has(d.to), `${d.from.toString(16)} to ${d.to.toString(16)}`);
});

test("the way goes door by door, and a lock without its key is told with the nearest key", () => {
  const door = DOOR_LIST.find((d) => d.from === 0x100 && d.to === 0x101)!;
  const things = new Map([
    [0x100, [thing({ type: 0x5a, x: door.x * 8, y: door.y * 8, flag: { bank: 1, bit: 1 } })]],
    [0x8, [thing({ item: 0x0d, flag: { bank: 1, bit: 2 } })]],
  ]);
  const rooms: Rooms = { ground: () => null, things: (room) => things.get(room) ?? [] };
  const ram = new Uint8Array(65536);
  const way = wayTo(rooms, ram, 0x100, 0x102)!;
  assert.deepEqual(
    way.doors.map((d) => d.to),
    [0x101, 0x102],
  );
  assert.deepEqual(way.lock, { key: 0x0d, room: 0x100 });
  assert.equal(nearestChest(rooms, ram, 0x100, 0x0d)?.room, 0x8);
  ram[0x0db2] = 1;
  assert.equal(wayTo(rooms, ram, 0x100, 0x102)!.lock, null, "with the key in hand");
});

test("a room not seen gives neither its ground nor its signs away", () => {
  const cells = new Uint8Array(64 * 64).fill(1);
  const rooms: Rooms = { ground: () => ({ width: 64, height: 64, cells }), things: () => [thing({ x: 100, y: 100 })] };
  const read = areaReader(rooms);
  const v = read(new Uint8Array(65536), 0x100, { x: 5, y: 5 }, new Set([0x101]), true, null)!;
  assert.deepEqual([v.name, v.seen, v.signs.length], ["Water Shrine", 2, 2]);
  assert.deepEqual(
    v.rooms.filter((r) => r.rows).map((r) => r.room),
    [0x100, 0x101],
  );
  assert.equal(read(new Uint8Array(65536), 0x100, null, new Set(), false, null)!.signs.length, 0, "no signs before the tap");
  assert.deepEqual(groundRows({ width: 4, height: 1, cells: new Uint8Array([1, 1, 0x31, 0x90]) }, [0, 0, 4, 1]), ["124151"]);
});

test("harm goes both ways with the weapon in hand", () => {
  assert.deepEqual([1, 9, 10, 50, 100, 200].map(heartBonus), [0, 0, 1, 5, 7, 11]);
  const r = new Uint8Array(65536);
  r.set([1, 0xff, 3, 12], WEAPONS);
  put(r, OBJECTS + 0x96, 10);
  const foe = OBJECTS + 5 * OBJECT_BYTES;
  put(r, foe, 0x22);
  put(r, foe + 0x8a, 21);
  put(r, foe + 0x88, 30);
  put(r, foe + 0x90, 16);
  r[0x0db0] = 1;
  const [ogre] = readFoes(r, names).rows;
  assert.deepEqual(
    [ogre.name, ogre.hp, ogre.most, ogre.harm, ogre.blows],
    ["Ogre", 21, 30, "16", "3"],
    "a BROAD hit takes 6, and 1 more at ten hearts",
  );
  put(r, 0x2abc, 8);
  put(r, 0x2abc + 0x32, 5);
  const near = readArms(r, names).near!;
  assert.deepEqual([near.name, near.now, near.harm], ["N5", "7", "9"]);
});

test("what a tap opens is off at first and kept", () => {
  const kept: Record<string, unknown> = {};
  const logic = openCompanion({ rom: null, kept, keep: (name, value) => (kept[name] = value) });
  logic.act!({ guide: { way: true, other: true } });
  assert.deepEqual(kept["guide.json"], { signs: false, way: true, boss: false, gems: false });
});
