// The goals followed to the end on made-up flags, the figures of foes and shops, and what a tap opens. The
// cartridge's tables are read; no play here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { areaPlan } from "../companion/pages.ts";
import { openCompanion } from "../companion/pagepanels.ts";
import { foes, stockList, stocksView } from "../status.ts";
import { STEPS, nextStep, storyWay } from "../story.ts";
import { areaReader, layOut, readWorld, run } from "../world.ts";

const found = findGames().find((g) => g.known.game.id === "landstalker");
const skip = found ? false : "no Landstalker ROM";
const world = () => readWorld(cartridgeImage(new Uint8Array(readFileSync(found!.path))))!;
const word = (ram: Uint8Array, at: number, v: number) => ram.set([v >> 8, v & 255], at);

test("every goal comes in its turn and has a way to it from the one before", { skip, timeout: 60000 }, () => {
  const w = world();
  const ram = new Uint8Array(65536);
  const enter = (room: number) => {
    word(ram, 0x1204, room);
    const bit = (w.rom[w.p.seen + room * 2]! << 8) | w.rom[w.p.seen + room * 2 + 1]!;
    ram[0x10c0 + (bit >> 3)]! |= 1 << (bit & 7);
  };
  const raise = (f: number) => {
    ram[0x1000 + (f >> 3)]! |= 1 << (f & 7);
  };
  enter(149);
  let entry = { x: 58, y: 28 };
  const lost: string[] = [];
  STEPS.forEach((step, n) => {
    assert.equal(nextStep(w, ram), n, step.aim);
    const way = run(storyWay(w, ram, entry))!;
    if (/^No door/.test(way.way!)) lost.push(step.aim);
    for (const f of step.each ?? []) raise(f);
    const done = step.done[0];
    if (done === undefined) return;
    enter(w.now(ram, typeof done === "object" && "room" in done ? done.room : step.rooms[0]!));
    if (typeof done === "number") raise(done);
    else if ("item" in done) ram[0x1040 + (done.item >> 1)]! |= done.item & 1 ? 0x20 : 2;
    const door = w.waysOf((ram[0x1204]! << 8) | ram[0x1205]!)[0];
    if (door) entry = { x: door.x, y: door.y };
  });
  // Out of these two rooms the game itself leads on, by no door.
  assert.deepEqual(lost, ["Bring the news to the Duke", "Beat King Nole, and what comes after"]);
});

test("a place holds each room once, and all of it fits its page", { skip }, () => {
  const w = world();
  const shrine = layOut(w, "Lake Shrine");
  assert.equal(shrine.at.size, 63);
  const ram = new Uint8Array(65536).fill(255, 0x10c0, 0x1140);
  const v = areaReader(w)(ram, 308, 25, 30, true, [], [])!;
  assert.equal(v.rooms.length, 63);
  assert.ok(v.marks.some((m) => m.kind === "key"));
  const plan = areaPlan(v, "tilted", 1200, 500);
  assert.equal(plan(null).zoomed, false);
  assert.equal(plan({ cell: 7, centre: null }).zoomed, true);
});

test("a foe's hearts, the blows it takes and its harm", () => {
  // An orc of the mines against 14 hearts, no armour: 5 to 4 blows and 4.7 hearts at most were seen in the game.
  const ram = new Uint8Array(65536);
  word(ram, 0x547e, 14 * 256 - 1);
  word(ram, 0x547c, 256);
  const e = 0x5480;
  ram[e + 0x0c] = 0x80;
  ram[e + 0x3b] = 5;
  word(ram, e + 0x3c, 921);
  word(ram, e + 0x3e, 5 * 256);
  word(ram, e + 0x7e, 5 * 256);
  word(ram, e + 0x7c, 1792);
  ram[0x5500] = 0x80;
  assert.deepEqual(foes(ram), [{ name: "Orc", count: 1, left: "5", blows: "4-5", harm: "4.7" }]);
});

test("73 Life Stocks lie in chests and eight are sold; a chest opened counts", { skip }, () => {
  const w = world();
  const ram = new Uint8Array(65536);
  const all = stockList(w);
  const first = all.find((s) => s.chest >= 0)!;
  ram[0x1080 + (first.chest >> 3)] = 1 << (first.chest & 7);
  const v = stocksView(all, ram);
  assert.deepEqual([v.found, v.total, v.shops.length], [1, 73, 8]);
  assert.equal(v.shops.find((s) => s.place === "Massan")!.price, 150);
});

test("a tap opens a hint and is kept; anything else a panel sends is left alone", () => {
  const kept: unknown[] = [];
  const logic = openCompanion({ rom: null, kept: { "guide.json": { marks: true } }, keep: (_, v) => kept.push(v) });
  logic.act!({ guide: { how: true, nonsense: true } });
  logic.act!(null);
  assert.deepEqual(kept, [{ how: true, answer: false, marks: true, gear: false, life: false }]);
});
