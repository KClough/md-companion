// This file holds spoilers.
//
// What the items of the later pages are, shown by a MADE-UP ROM and never by play: no script has
// reached the frames where they lie. In a copy of the ROM held in memory only, the left item of
// the first frame is replaced by the cartridge's own record of another item (its place kept).
// The game then puts it on the floor, into a slot and to use, by button presses.

import assert from "node:assert/strict";
import { test } from "node:test";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { Pilot } from "../bot/pilot.ts";
import { FIRST_PAGE, follow, part } from "../bot/route.ts";
import { card } from "../companion/card.ts";
import { hero, itemSlots, things } from "../memory.ts";
import { game } from "../module.ts";
import { PageTracker } from "../companion/pagetracker.ts";
import { PAGES, pageTable, readPage } from "../pages.ts";
import { type Copy, copies } from "./copies.ts";

/** A copy of the ROM whose first frame has, in place of its left item, the ROM's own first record of item `kind`. */
function withItemInFirstFrame(original: Uint8Array, kind: number, hidden = false): Uint8Array {
  const rom = original.slice();
  const u16 = (at: number) => (rom[at] << 8) | rom[at + 1];
  const u32 = (at: number) => ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3]) >>> 0;
  const records: { page: number; panel: number; at: number }[] = [];
  const table = pageTable(rom);
  for (let page = 0; page < PAGES; page++) {
    const header = u32(table + page * 4);
    for (let panel = 0; panel < u16(header + 20); panel++) {
      const record = u32(header + 22 + panel * 4);
      const first = record + 16 + u16(record + 10) * 4;
      for (let i = 0; i < u16(record + 12); i++) records.push({ page, panel, at: first + i * 20 });
    }
  }
  // The first frame's things: the arrow, then the three items; the left one is the iced tea (kind 4).
  const floor = records
    .filter((r) => r.page === 0 && r.panel === 0)
    .slice(1)
    .sort((a, b) => u16(a.at + 2) - u16(b.at + 2));
  const left = floor[0];
  const tea = u16(left.at + 8);
  const source = records.find(
    (r) => r.page > 0 && u16(r.at + 8) === tea + (kind - 4) * 4 && (hidden ? (u16(r.at) & 0x4000) !== 0 : u16(r.at) === u16(left.at)),
  );
  assert.ok(source, `the ROM has a record of item ${kind}`);
  const place = rom.slice(left.at + 2, left.at + 6);
  rom.set(rom.subarray(source.at, source.at + 20), left.at);
  rom.set(place, left.at + 2);
  return rom;
}

test("made-up ROM: the fist, the grenade and the mystery item are what the card calls them", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) itemsOf(copy);
});

function itemsOf(copy: Copy): void {
  const seen: Record<number, { name: string; blasts: number; ahead: number }> = {};
  for (const kind of [3, 6, 7]) {
    const machine = new Genesis(withItemInFirstFrame(copy.rom, kind), {
      sound: true,
      render: false,
      sixButton: true,
      version: versionRegister(game.region?.(copy.rom)),
    });
    const pilot = new Pilot(machine);
    assert.ok(follow(machine, part(FIRST_PAGE, "1", "1"), { pilot })[0].ok, `${copy.name}, kind ${kind}: the first frame is in play`);
    pilot.wait(60);
    assert.deepEqual(
      pilot.floorItems().map((item) => [item.x, item.kind]),
      [
        [64, 0x3000 + kind],
        [96, 0x3005],
        [128, 0x3002],
      ],
      `${copy.name}, kind ${kind}: on the floor`,
    );
    pilot.pickUpAll();
    pilot.wait(30);
    assert.deepEqual(itemSlots(machine.ram), [0x3000 + kind, 0x3005, 0x3002], `${copy.name}, kind ${kind}: in the slots`);
    const name = card(machine.ram, copy.name).items[0].name;
    // Use it, and count what bursts: every new record of the game's blast kinds, and how far ahead of the hero.
    const before = new Set(things(machine.ram).map((thing) => thing.at));
    const me = hero(machine.ram);
    assert.ok(me);
    const blasts = new Set<number>();
    let ahead = 0;
    pilot.onFrame = () => {
      for (const thing of things(machine.ram)) {
        if (before.has(thing.at) || (thing.kind !== 0x1002 && thing.kind !== 0x1003)) continue;
        blasts.add(thing.at);
        ahead = Math.max(ahead, thing.x - me.x);
      }
    };
    pilot.hold("X", 6);
    pilot.wait(150);
    assert.equal(itemSlots(machine.ram)[0], 0, `${copy.name}, kind ${kind}: used up`);
    seen[kind] = { name, blasts: blasts.size, ahead };
  }
  assert.deepEqual(
    [3, 6, 7].map((kind) => seen[kind].name),
    ["Super-hero fist", "Grenade", "Mystery item"],
  );
  // The fist strikes all around; the grenade, and the mystery item in this check, burst well ahead.
  assert.ok(seen[3].blasts >= 5, `the fist: ${JSON.stringify(seen[3])}`);
  assert.ok(seen[6].blasts >= 1 && seen[6].ahead > 40, `the grenade: ${JSON.stringify(seen[6])}`);
  assert.ok(seen[7].blasts >= 1 && seen[7].ahead > 40, `the mystery item: ${JSON.stringify(seen[7])}`);
}

test("made-up ROM: a hidden item is not on the floor, and the Page panel does not say one lies there", (t) => {
  const copy = copies()[0];
  if (!copy) return t.skip("no Comix Zone ROM here");
  const rom = withItemInFirstFrame(copy.rom, 4, true);
  const machine = new Genesis(rom, { sound: true, render: false, sixButton: true, version: versionRegister(game.region?.(copy.rom)) });
  const pilot = new Pilot(machine);
  assert.ok(follow(machine, part(FIRST_PAGE, "1", "1"), { pilot })[0].ok);
  pilot.wait(60);
  // The game holds it as a record of its own kind, draws nothing, and Down picks up only the other two.
  assert.deepEqual(
    pilot.floorItems().map((item) => [item.x, item.kind]),
    [
      [64, 0x3001],
      [96, 0x3005],
      [128, 0x3002],
    ],
  );
  const view = new PageTracker(rom).view(machine.ram);
  assert.deepEqual(
    view.floor.map((item) => item.x),
    [96, 128],
    "only what can be seen and picked up lies on the floor",
  );
  assert.deepEqual(
    readPage(rom, 0)?.panels[0].items.map((item) => [item.x, item.hidden]),
    [
      [64, true],
      [96, false],
      [128, false],
    ],
  );
  pilot.pickUpAll();
  pilot.wait(30);
  assert.deepEqual(itemSlots(machine.ram), [0x3005, 0x3002, 0]);
});
