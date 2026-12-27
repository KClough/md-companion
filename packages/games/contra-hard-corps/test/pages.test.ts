// The Weapons, Heroes and Ways pages and the buttons beside them: the figures from the cartridge, words that fit, a tap
// that takes a weapon, and the slide, the next weapon and the right stick in the running game.

import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import type { Sticks } from "../../../machine/src/game.ts";
import { Sheet } from "../../shared/sheet.ts";
import { closeWidth } from "../../shared/smallletters.ts";
import { mapButtons } from "../buttons.ts";
import { HEROES, hitOf, inPicture, knownCode, RAM, wayOf } from "../facts.ts";
import { drawHeroes, drawWays, drawWeapons, rowsOf } from "../pages.ts";
import { openStatus } from "../status.ts";
import type { View } from "../status.ts";
import { consoleFor, localRom } from "./roms.ts";

const rom = localRom("US");
const skip = rom ? false : "no Contra: Hard Corps (US) ROM";
const u16 = (b: Uint8Array, a: number) => (b[a] << 8) | b[a + 1];
const put = (b: Uint8Array, a: number, v: number) => b.set([v >> 8, v & 0xff], a);

test("US: the harm of each hit is the cartridge's, one player and two", { skip }, () => {
  const hits = (both: boolean) => HEROES.map((h) => h.weapons.map((w) => hitOf(rom!, w, both)));
  assert.deepEqual(hits(false), [
    [10, 12, 3, 7, 5],
    [10, 12, 3, 6, 2],
    [10, 6, 5, 3, 30],
    [10, 3, 22, 15, 4],
  ]);
  assert.deepEqual(hits(true)[0], [8, 10, 2, 5, 3]);
});

test("what flies, lies and stands in the picture: the cases, and a guardian with what is left", () => {
  const ram = new Uint8Array(0x10000);
  const thing = (n: number, id: number, x: number, at: number, value: number) => {
    const base = 0xb000 + n * 0x80;
    put(ram, base, id);
    put(ram, base + 6, x + 128);
    put(ram, base + 10, 100 + 128);
    put(ram, base + at, value);
  };
  thing(0, 0x1e, 50, 0x40, 0);
  thing(1, 0x0c, 60, 0x40, 5);
  thing(2, 0x20, 400, 0x40, 0);
  thing(3, 0x9a, 200, 0x36, 414);
  thing(4, 0x9a, 200, 0x36, 0);
  assert.deepEqual(inPicture(ram), { cases: [2, 5], guardians: [{ left: 414, full: 750 }] });
});

test("the way so far follows the stage and the first choice", () => {
  const ram = new Uint8Array(0x10000);
  ram[RAM.stage] = 0x0c;
  assert.deepEqual(wayOf(ram), { part: "city", first: null });
  ram[RAM.stage] = 0x15;
  ram[0xa088] = 1;
  assert.deepEqual(wayOf(ram), { part: "train", first: "research" });
});

test("the words of every weapon keep their size beside the figures, and the pages draw at both sizes", () => {
  // The room from the letter box to the first figure on a page 1280 wide, at 4 pixels a letter pixel.
  for (const w of HEROES.flatMap((h) => h.weapons)) assert.ok(closeWidth(w.does) * 4 <= 506, w.does);
  assert.deepEqual(rowsOf(0b11101), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(rowsOf(0b10), [1, 2, 3, 4, 5]);
  for (const [w, h, unit] of [
    [1280, 960, 8.13],
    [500, 300, 3.5],
  ]) {
    const s = new Sheet(w, h);
    const hits = [10, 3, 22, 15, 4, 30];
    const view = { hero: 3, hand: 2, wanted: -1, held: 0b100110, bombs: 2, both: false, hits, cases: [], guardians: [], taps: true };
    const slots = drawWeapons(s, view, unit).map((r) => r.slot);
    assert.deepEqual(slots, [1, 2, 5]);
    drawHeroes(s, [1], unit);
    for (const shown of [false, true]) {
      const b = drawWays(s, null, shown, unit);
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h);
    }
  }
});

test("US: a tap, the next weapon with fire held, the slide and the right stick, all by the game's own buttons", { skip }, () => {
  const m = new Genesis(rom!, { sound: false, version: consoleFor(rom!) });
  const { ram } = m;
  const logic = openStatus({ rom: rom!, kept: {}, keep: () => {} });
  const still: Sticks = { x: 0, y: 0, rightX: 0, rightY: 0 };
  const run = (frames: number, buttons = "", sticks = still) => {
    const held = buttons ? buttonMask(buttons) : 0;
    for (let i = 0; i < frames; i++) {
      put(ram, RAM.p1Invincibility, 0x60);
      logic.pad!(ram, { buttons: held, any: held !== 0 });
      m.setButtons(0, mapButtons(m, held, sticks));
      m.runFrame();
    }
  };
  run(750);
  for (const b of ["Start", "Start", "B", "A", "C", "Start"]) {
    run(6, b);
    run(90);
  }
  assert.deepEqual((logic.observe(ram) as View).pages?.choosing, [0]);
  for (let k = 0; k < 80 && !(u16(ram, RAM.stage) === 0x0c00 && u16(ram, RAM.p1X) > 0); k++) {
    run(4, k % 2 ? "B" : "Start");
    run(26);
  }
  run(500);
  const slot = () => ram[RAM.p1Weapons];
  ram[RAM.p1Weapons + 1] = 0b10101;
  run(4, "Y+B");
  run(12, "B");
  assert.equal(slot(), 2);
  logic.act!({ weapon: 4 });
  run(20, "B");
  assert.equal(slot(), 4);
  logic.act!({ weapon: 3 });
  run(20);
  assert.equal(slot(), 4, "one he does not hold is not asked for");
  run(4, "X");
  run(6);
  assert.equal(u16(ram, RAM.p1Obj + 2), 7, "slides");
  run(60);
  const place = () => u16(ram, RAM.p1X) + u16(ram, RAM.camX);
  const from = place();
  run(40, "", { ...still, rightX: -1 });
  assert.equal(place(), from, "stands and shoots");
  assert.ok(ram[RAM.p1Weapons + 2] !== 0);
  run(30);
  assert.equal(ram[RAM.p1Weapons + 2], 0, "his own way of shooting is back");
});

test("Probotector has the same buttons, and another game's code none of them", () => {
  const europe = localRom("Europe");
  if (europe) assert.ok(knownCode(europe));
  assert.equal(knownCode(new Uint8Array(0x200000)), false);
  const other = { rom: new Uint8Array(0x200000), ram: new Uint8Array(0x10000) } as unknown as Genesis;
  assert.equal(mapButtons(other, buttonMask("X+Y+B")), buttonMask("B"));
});
