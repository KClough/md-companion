// The way through the story (story.ts) on the cartridge's own rooms, with flags filled in by hand, the
// answers worked out from a puzzle, and what a tap opens being kept.

import assert from "node:assert/strict";
import { test } from "node:test";
import { openCompanion } from "../companion.ts";
import { marksIn, readDungeon, route } from "../dungeon.ts";
import { SHA1_EU, SHA1_JP, SHA1_KR, SHA1_US } from "../module.ts";
import { ELEMENTS, ITEMS, ROOM, readNames } from "../panels.ts";
import { readStory, ringSteps } from "../story.ts";
import { hasState, press, roms, start } from "./visit.ts";

const rom = roms.get(SHA1_US);
const at = (room: number, ...codes: number[]) => {
  const ram = new Uint8Array(0x10000);
  ram[ROOM] = room >> 8;
  ram[ROOM + 1] = room & 0xff;
  ram[0xf180 + (room >> 8) * 8 + ((room & 0x3f) >> 3)] = 1 << (room & 7);
  for (const c of codes) {
    const n = c & 0xfff;
    if (c >> 12 === 0xb) ram[0xf040] = n;
    else if (c >> 12 === 0xd) ram[0xf200 + (n >> 3)]! |= 1 << (n & 7);
    else ram[ram.indexOf(0, ITEMS)] = c & 0xff;
  }
  return ram;
};

test("the next goal follows the flags from the graveyard to the last fight", { skip: !rom }, () => {
  const d = readDungeon(rom)!;
  const names = readNames(rom!);
  const next = (room: number, ...codes: number[]) => readStory(d, rom!, at(room, ...codes), names);
  assert.match(next(0x000, 0xb002)!.aim, /stairs under the graveyard/);
  const key = next(0x100, 0xb004)!;
  assert.equal(key.goalRoom, 0x104);
  assert.match(key.way, /door at the lower right\. 4 rooms/);
  assert.equal(next(0x201, 0xb013, 0x202e, 0x202a, 0x2031)!.part, "1 of 4");
  // Key 1 no longer carried: the story is past it all the same.
  assert.match(next(0x12d, 0xb011)!.aim, /Key 2/);
  assert.equal(next(0x633, 0xb068)!.goalRoom, 0x635);
  assert.equal(next(0x635, 0xb080), null, "the story is over");
  // Without Key 3 the way to its gate is not taken for open.
  assert.equal(
    marksIn(d, at(0x332), 0x332).some((m) => m.kind === "lock"),
    true,
  );
  assert.equal(
    marksIn(d, at(0x332, 0x202d), 0x332).some((m) => m.kind === "lock"),
    false,
  );
});

test("the rooms are read on all four cartridges, and the last hall is reached from the first", { skip: !rom }, () => {
  for (const sha of [SHA1_US, SHA1_EU, SHA1_JP, SHA1_KR]) {
    const d = readDungeon(roms.get(sha));
    if (roms.has(sha)) assert.ok(route(d!, at(0x600), 0x600, [0x635]));
  }
});

test("the rings marked light all nine, stepped on once each", () => {
  const glow = (state: number, steps: number[]) =>
    steps.reduce((now, i) => {
      const [x, y] = [i % 3, Math.floor(i / 3)];
      for (const [cx, cy] of [
        [x, y],
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const)
        if (cx >= 0 && cy >= 0 && cx < 3 && cy < 3) now ^= 1 << (cx + 4 * cy);
      return now;
    }, state);
  for (const state of [0x525, 0x000, 0x001]) assert.equal(glow(state, ringSteps(state, true)), 0x777);
});

test("a mix that was cast and what a tap opened are kept", { skip: !rom || !hasState("us-throne") }, () => {
  const kept: Record<string, unknown> = {};
  const open = () => openCompanion({ rom: rom!, kept, keep: (name, value) => void (kept[name] = value) });
  const m = start(rom!, "us-throne");
  press(m, "-*30");
  const c = open();
  m.ram.set([3, 3, 3, 3], ELEMENTS); // made up: elements a new file does not have
  m.ram[0xf023] = 3;
  assert.equal(c.observe(m.ram, 1).magic!.mixes.find((x) => x.mask === 3)!.tried, false);
  m.ram.set([2, 2, 3, 3], ELEMENTS);
  c.observe(m.ram, 2);
  c.act!({ guide: { how: true } });
  const again = open().observe(m.ram, 3);
  assert.equal(again.magic!.mixes.find((x) => x.mask === 3)!.tried, true);
  assert.equal(again.guide!.how, true);
  assert.equal(again.guide!.answer, false);
});
