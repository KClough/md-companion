// X-Men 2: Clone Wars's status from made-up work RAM: the stage by the scene numbers the game
// registers, the X-Man, health in bars, the meter only for the characters that have it, and nothing
// shown outside a stage or in an attract demo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { choice, compare, HEROES, moves } from "../heroes.ts";
import { guardians, marks } from "../parts.ts";
import { RAM, xmenView } from "../status.ts";
import { statusRows } from "../companion/pagepanels.ts";

const put16 = (ram: Uint8Array, at: number, v: number) => {
  ram[at] = v >> 8;
  ram[at + 1] = v & 0xff;
};

/** RAM where the game registered Siberia as scene 0 and Avalon's outside as scene 9 (the RAM bytes g_Scn*). */
function ram(scene: number, character: number): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[(0x200 - 0x3b70) & 0xffff] = 0;
  r[(0x200 - 0x3b4a) & 0xffff] = 9;
  put16(r, RAM.scene, scene);
  r[RAM.character] = character;
  put16(r, RAM.lives, 8);
  put16(r, RAM.player1 + 0x68, 0x700);
  return r;
}

test("a stage, the X-Man, health and lives; no meter for Wolverine", () => {
  assert.deepEqual(xmenView(ram(0, 5)), { on: true, stage: "Siberia", character: "Wolverine", health: 7, lives: 8, meter: -1 });
  assert.equal(xmenView(ram(9, 5)).stage, "Avalon, outside");
});

test("the meter for a character with the second bar, as a share of full", () => {
  const r = ram(0, 1);
  r[RAM.hasMeter] = 1;
  put16(r, RAM.player1 + 0x9e, 0x10);
  const v = xmenView(r);
  assert.equal(v.meter, 0x10);
  assert.deepEqual(statusRows(v).at(-1), ["Power", "50%"]);
});

test("nothing outside a stage, before a character, or in an attract demo", () => {
  assert.equal(xmenView(ram(0x30, 5)).on, false, "the title is no stage");
  assert.equal(xmenView(ram(0, 0xff)).on, false, "no character yet");
  const demo = ram(0, 5);
  demo[RAM.demo] = 1;
  assert.equal(xmenView(demo).on, false);
});

const put32 = (r: Uint8Array, at: number, v: number) => {
  put16(r, at, v >>> 16);
  put16(r, at + 2, v & 0xffff);
};

test("the heroes are compared only while one is to be chosen, with the health the stage will begin with", () => {
  const r = ram(1, 5);
  r[(0x200 - 0x3b7a) & 0xffff] = 1; // the choice's own scene
  put32(r, (0x200 - 0x3b30) & 0xffff, 0x06826c);
  put16(r, (0x200 - 0x3b0e) & 0xffff, 6);
  put32(r, (0x200 - 0x3b28) & 0xffff, 0xffc43c);
  r[0xc43c + 0x3c] = 3;
  put16(r, 0xc66c, 0x200);
  assert.deepEqual(choice(r), { hero: 3, count: 6, bars: 7 }, "never less than seven bars");
  put16(r, 0xc66c, 0x900);
  const at = choice(r)!;
  assert.equal(at.bars, 9);
  const table = compare(at);
  assert.equal(table.rows.length, 6, "no Magneto before he joins");
  assert.deepEqual(
    table.rows.filter((row) => row.on).map((row) => row.label),
    ["Nightcrawler"],
  );
  const say = { A: "X", B: "A", C: "B" };
  assert.deepEqual(
    moves(at, say).find((m) => m.keys.startsWith("Hold X")),
    { keys: "Hold X, point, let go", does: "Teleports. A longer hold goes farther", harm: "4" },
  );
  put16(r, RAM.scene, 2);
  assert.equal(choice(r), null, "not once the stage has begun");
});

const file = findGames().find((g) => g.known.game.id === "x-men-2" && g.identity.support === "supported")?.path;
test("the heroes' blows, powers and walk are those of their records", { skip: file ? false : "no X-Men 2 ROM" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(file!)));
  const records = [0x182a16, 0x1e2a52, 0x1cee64, 0x1a6180, 0x1b9002, 0x1964f4, 0x1cd99c];
  const fastest = Math.max(...records.map((at) => u16(rom, at + 0x1c)));
  records.forEach((at, i) => {
    assert.equal(HEROES[i]!.speed, Math.round((100 * u16(rom, at + 0x1c)) / fastest));
    // Magneto's blow is a bolt with a harm of its own.
    if (i !== 6) assert.equal(HEROES[i]!.blow, rom[at + 4]);
    // Beast, Nightcrawler and Wolverine strike with their own bodies.
    if ([0, 3, 5].includes(i)) assert.deepEqual(HEROES[i]!.power, [rom[at + 5], rom[at + 7]]);
  });
});

test("a part's panels go with their doors by letter, and what is taken or broken is gone; a guardian's strength", () => {
  const r = ram(0, 5);
  const rom = new Uint8Array(0x200);
  const things = [
    [0x0de48e, 7, 100, 50],
    [0x0de9a0, 7, 300, 60],
    [0x117ca2, 0, 200, 70],
  ];
  put32(r, (0x200 - 0x38dc) & 0xffff, 0xff1000);
  put16(r, (0x200 - 0x38d8) & 0xffff, things.length);
  put32(r, (0x200 - 0x3bfa) & 0xffff, 0xff2000);
  things.forEach(([kind, number, x, y], i) => {
    const at = 0x1000 + i * 14;
    put32(r, at, kind!);
    r[at + 4] = 1;
    put16(r, at + 6, x!);
    put16(r, at + 8, y!);
    put32(r, at + 10, 0x100 + i * 16);
    put16(rom, 0x100 + i * 16 + 6, number!);
  });
  const signs = () => marks(r, rom).map((m) => `${m.kind} ${m.sign} ${m.x}`);
  const live = ["panel A 100", "door A 300", "health 1 200"];
  assert.deepEqual(signs().slice(0, 3), live);
  put16(r, 0x2000 + 14, 1); // the panel broken
  r[0x1000 + 2 * 14 + 4] = 0; // the health taken
  assert.deepEqual(
    signs().filter((s) => live.includes(s)),
    ["door A 300"],
  );
  put32(r, (0x200 - 0x34a6) & 0xffff, 0xff3000);
  put16(r, (0x200 - 0x13f2) & 0xffff, 2);
  put32(r, 0x3004, 0xff4000);
  put32(r, 0x4000, 0x035b5c);
  r[0x4004] = 0x80;
  put16(r, 0x4068, 30);
  assert.deepEqual(guardians(r), [{ name: "Magneto", left: 20, all: 40 }], "he is held at ten");
  put16(r, 0x4009, 900);
  assert.deepEqual(guardians(r), [], "not while he is far off the screen");
});
