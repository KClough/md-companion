// The Map panel's readings for judging height: the things standing in the room, the ground under
// Nigel, and what each floor is to him (level, one jump up, too high, lower). Scripted button
// presses along the written route (step 3); nothing writes the game's memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { opening } from "../bot/opening.ts";
import { toVillage } from "../bot/village.ts";
import { JUMP_RISE, groundUnder, roomThings, roomView, stepKind } from "../status.ts";

const found = findGames().find((g) => g.known.game.id === "landstalker");
const put = (ram: Uint8Array, at: number, v: number) => ((ram[at] = v >> 8), (ram[at + 1] = v & 255));

test("a floor is level, one jump up, too high or lower, by the height of a jump", () => {
  assert.equal(JUMP_RISE, 28);
  // Floors come 16 apart: one level up is within a jump, two are not.
  assert.deepEqual(
    [0, 16, 32, 48].map((h) => stepKind(h, 16)),
    ["drop", "level", "step", "wall"],
  );
  // From the top of something 24 high, a floor 48 high is 24 up: within a jump. One more level is not.
  assert.deepEqual(
    [16, 32, 48, 52, 53, 64].map((h) => stepKind(h, 24)),
    ["drop", "step", "step", "step", "wall", "wall"],
  );
});

test("the things in the room are read from its list: shown ones only, up to the list's end", () => {
  const ram = new Uint8Array(65536);
  const thing = (n: number, x0: number, x1: number, y0: number, y1: number, z: number, top: number, flags = 0) => {
    const e = 0x5400 + n * 0x80;
    ram[e] = x0 >> 4;
    ram[e + 8] = flags;
    put(ram, e + 0x12, z);
    put(ram, e + 0x18, x0);
    put(ram, e + 0x1a, x1);
    put(ram, e + 0x1c, y0);
    put(ram, e + 0x1e, y1);
    put(ram, e + 0x54, top);
  };
  thing(1, 0x1b0, 0x1bf, 0x150, 0x15f, 32, 47);
  thing(2, 0x200, 0x21f, 0x100, 0x11f, 0, 15, 1); // hidden
  thing(3, 0x230, 0x23f, 0x180, 0x18f, 64, 79, 0x40); // carried over Nigel's head
  thing(4, 0x100, 0x11f, 0x100, 0x10f, 0, 7);
  ram[0x5400 + 5 * 0x80] = 0xff; // the end of the list
  thing(6, 0x300, 0x30f, 0x300, 0x30f, 0, 15);
  // Boxes in cells (16 to a cell, the far edge one past the last unit), and the height of the top to stand on.
  assert.deepEqual(roomThings(ram), [
    { x0: 27, x1: 28, y0: 21, y1: 22, top: 48 },
    { x0: 16, x1: 18, y0: 16, y1: 17, top: 8 },
  ]);
});

test("on the way to the raft the map has the chest, the box where it stands, and the ground under Nigel", {
  skip: !found,
  timeout: 400000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  let cave: MachineState | null = null;
  opening(rom, (m, name) => {
    if (name === "cave") cave = m.snapshot();
  });
  assert.ok(cave);
  const m = new Genesis(rom, { sound: true });
  m.restore(cave);
  let frames = 0;
  let onSomething = 0;
  let chest = 0;
  let box = 0;
  const kinds = new Set<string>();
  toVillage(m, () => {
    frames++;
    const view = roomView(m.ram);
    if (!view) return;
    assert.equal(view.ground, groundUnder(m.ram).under, `frame ${frames}`);
    assert.deepEqual(view.things, roomThings(m.ram));
    if (view.ground > m.ram[0x5439]) onSomething++;
    // The first thing in the room's list, where the panel's own mark for the chest and the box already looks.
    const first = view.things.find(
      (t) => t.x0 <= m.ram[0x5480] + 0.5 && m.ram[0x5480] + 0.5 <= t.x1 && t.y0 <= m.ram[0x5481] + 0.5 && m.ram[0x5481] + 0.5 <= t.y1,
    );
    if (view.room === 151 && m.ram[0x54bb] === 18 && first) chest++;
    if (view.room === 157 && m.ram[0x54bb] === 22 && first) box++;
    for (const row of view.rows) for (const c of row) if (c !== " ") kinds.add(stepKind(Number.parseInt(c, 16) * 16, view.ground));
  });
  assert.ok(chest > 100, `the chest of the second room is on the map (${chest} frames)`);
  assert.ok(box > 100, `the box is on the map while it stands (${box} frames)`);
  assert.ok(onSomething > 1000, `standing on the box and the raft, the ground is their top (${onSomething} frames)`);
  assert.deepEqual([...kinds].sort(), ["drop", "level", "step", "wall"]);
});
