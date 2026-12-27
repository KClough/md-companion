// The stick, the bike button, the page and the sides in the first stage of the running game, by scripted presses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { BIKE_STATE, FACING, JOINED, PAD, POWER, WEAPON, WEAPONS } from "../memory.ts";
import { status } from "../status.ts";
import { StageView } from "../wideview.ts";
import { places } from "../sprites.ts";
import { OPENING, power, press, rom } from "./play.ts";

const FIRES_LEFT = 0x4000;
const FIRES_RIGHT = 0x2000;

test("the right stick fires to its side, and one button calls the bike, gets in and changes the weapon", { skip: !rom }, () => {
  const m = power();
  for (const [frames, buttons] of OPENING) press(m, frames, buttons);
  press(m, 30, "", -1);
  assert.deepEqual([word(m.ram, FACING), word(m.ram, PAD) & 0x7000], [0, FIRES_LEFT]);
  press(m, 30, "Right", 1);
  assert.deepEqual([word(m.ram, FACING), word(m.ram, PAD) & 0x7000], [1, FIRES_RIGHT], "while walking");
  // The tap the player sends with the stick's first push must not fire the other way.
  press(m, 4, "A", 1);
  assert.equal(word(m.ram, PAD) & 0x7000, FIRES_RIGHT);
  press(m, 20, "Up");
  press(m, 60, "Up+Right");
  press(m, 80);
  assert.equal(word(m.ram, BIKE_STATE), 0);
  press(m, 90, "Mode");
  press(m, 10, "Up+Mode");
  press(m, 50, "Mode");
  press(m, 40);
  assert.deepEqual([word(m.ram, BIKE_STATE), word(m.ram, JOINED)], [3, 1]);
  for (const weapon of [1, 0]) {
    press(m, 5, "Mode");
    press(m, 40);
    assert.equal(word(m.ram, WEAPON), weapon);
  }
});

test("the page: what the power is good for, and nothing before a stage", { skip: !rom }, () => {
  const m = power();
  press(m, 300);
  assert.equal(status(m.ram), null);
  for (const [frames, buttons] of OPENING) press(m, frames, buttons);
  const now = status(m.ram)!;
  assert.deepEqual(
    now.weapons.map((w) => [w.name, w.chosen, w.left]),
    [
      ["Flame", true, "124 shots"],
      ["Ground blast", false, "15 shots"],
    ],
  );
  // Made up: every weapon found, and little power.
  const ram = m.ram.slice();
  ram.fill(1, WEAPONS, WEAPONS + 8);
  ram[POWER] = 0;
  ram[POWER + 1] = 200;
  assert.deepEqual(
    status(ram)!.weapons.map((w) => w.left),
    ["6 shots", "Needs power", "6 shots", "1 s", "Needs power", "Needs full power", "Needs power", "Takes no power"],
  );
});

test("a scripted minute with widescreen: the game's memory is the plain game's, and the ground is its map", { skip: !rom }, () => {
  const plain = power();
  const wide = power(true);
  const view = new StageView(wide, places(rom!)!);
  view.viewWidth = 480;
  const run: (readonly [number, string])[] = [
    ...OPENING,
    [60, "Up+Right"],
    [600, "Right+C"],
    [60, "Up+Right"],
    [300, "Left+A"],
    [1400, "Right+C"],
  ];
  const sizes = new Set<number>();
  let extras = 0;
  for (const [frames, buttons] of run)
    for (let i = 0; i < frames; i++) {
      view.beforeFrame();
      for (const m of [plain, wide]) {
        m.setButtons(0, buttons ? buttonMask(buttons) : 0);
        m.runFrame();
      }
      assert.ok(Buffer.from(plain.ram).equals(Buffer.from(wide.ram)), `frame ${wide.frame}`);
      if (view.scene !== "stage") continue;
      sizes.add(wideRenderer(wide)!.outWidth);
      assert.equal(view.differed, 0, `frame ${wide.frame}`);
      extras = Math.max(extras, view.extraCount);
    }
  assert.deepEqual([...sizes], [480]);
  assert.ok(extras > 10, "enemies in the sides");
});
