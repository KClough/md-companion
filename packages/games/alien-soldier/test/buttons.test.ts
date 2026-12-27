// The three hidden moves on X, Y and Z against the game's own combinations, in the first stage of the running game.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { AMMO, BOSS_HEALTH, HEALTH, SCENE, SHOT_MODE, STAGE_PLAY, WEAPONS } from "../memory.ts";
import { status } from "../status.ts";
import { OPENING, power, press, rom } from "./play.ts";

const HERO_STATE = 0xa404;
const ACROSS = 0xa410;
const DASH = 0x10;
const COUNTER = 0x3a;

test("one press dashes, counters or changes the shot as the combination does", { skip: !rom }, () => {
  const m = power();
  for (const [frames, buttons] of OPENING) press(m, frames, buttons, false);
  assert.equal(word(m.ram, SCENE), STAGE_PLAY);
  const start = m.snapshot() as MachineState;
  /** The hero's states, one after the other, and where he ends. */
  const moves = (steps: readonly (readonly [number, string])[], mapped = true) => {
    m.restore(start);
    const states: number[] = [];
    for (const [frames, buttons] of steps)
      for (let i = 0; i < frames; i++) {
        press(m, 1, buttons, mapped);
        const now = word(m.ram, HERO_STATE);
        if (states.at(-1) !== now) states.push(now);
      }
    return { states, across: word(m.ram, ACROSS), health: word(m.ram, HEALTH), mode: word(m.ram, SHOT_MODE) };
  };
  const own = moves(
    [
      [2, "Down+Right+C"],
      [20, ""],
    ],
    false,
  );
  assert.ok(own.states.includes(DASH));
  assert.deepEqual(
    moves([
      [2, "X"],
      [20, ""],
    ]),
    own,
    "the way he faces",
  );
  assert.ok(
    moves([
      [20, "Right+B"],
      [4, "Right+B+X"],
      [20, "Right+B"],
    ]).states.includes(DASH),
    "while running and shooting",
  );
  assert.ok(
    moves([
      [20, "C"],
      [4, "C+X"],
      [20, "C"],
    ]).states.includes(DASH),
    "in a jump with the button still held",
  );
  const left = moves([
    [10, "Left"],
    [2, "X"],
    [14, ""],
  ]);
  assert.ok(left.states.includes(DASH) && left.across < word(start.ram, ACROSS), "to the left");

  assert.ok(
    moves(
      [
        [2, "B"],
        [2, ""],
        [2, "B"],
        [6, ""],
      ],
      false,
    ).states.includes(COUNTER),
  );
  assert.ok(
    moves([
      [2, "Y"],
      [6, ""],
    ]).states.includes(COUNTER),
  );
  assert.ok(
    moves([
      [30, "B"],
      [4, "B+Y"],
      [6, "B"],
    ]).states.includes(COUNTER),
    "while shooting",
  );

  const mode = word(start.ram, SHOT_MODE);
  assert.equal(
    moves(
      [
        [2, "Down+A"],
        [6, ""],
      ],
      false,
    ).mode,
    mode ^ 2,
  );
  assert.equal(
    moves([
      [2, "Z"],
      [6, ""],
    ]).mode,
    mode ^ 2,
  );
  // Held, it is one press; and the combinations still work through the mapping.
  assert.equal(moves([[30, "Z"]]).mode, mode ^ 2);
  assert.deepEqual(
    moves([
      [2, "Down+Right+C"],
      [20, ""],
    ]),
    own,
  );
});

test("the second screen's figures", () => {
  const ram = new Uint8Array(0x10000);
  const put = (at: number, ...words: number[]) =>
    words.forEach((w, i) => {
      ram[at + i * 2] = w >> 8;
      ram[at + i * 2 + 1] = w & 255;
    });
  assert.equal(status(ram), null);
  put(SCENE, STAGE_PLAY);
  put(0xa400, 8);
  put(HEALTH, 512, 512);
  put(WEAPONS, 0, 4, 8, 10);
  put(AMMO, 1000, 249, 1, 0, 1000, 1000, 1000, 1000);
  const full = status(ram)!;
  assert.deepEqual(
    full.weapons.map((w) => `${w.name} ${w.left}`),
    ["Buster 100", "Flame 25", "Sword 1", "Lancer 0"],
  );
  assert.deepEqual([full.burns, full.moving, full.boss], [true, true, null]);
  put(HEALTH, 511);
  put(BOSS_HEALTH, 0x3800, 0x7000);
  assert.deepEqual([status(ram)!.burns, status(ram)!.boss], [false, 50]);
});
