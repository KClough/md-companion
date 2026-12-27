// The weapons' figures, what a weapon on the ground makes of the two in hand, the switch, and the forms of Green's machine.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { u16 } from "../../shared/bytes.ts";
import { guardian } from "../guardians.ts";
import { arms, CHASER, figure, FIRE, FORCE, indexOf, knownShots, LIGHTNING, SHOTS, shotOf, Switch, take } from "../weapons.ts";
import { enter, select } from "../bot/opening.ts";

const found = findGames().find((g) => g.known.game.id === "gunstar-heroes");
const put = (ram: Uint8Array, at: number, value: number): void => {
  ram[at] = value >> 8;
  ram[at + 1] = value & 255;
};

test("every pair is there once, and a new weapon goes where the game puts it", () => {
  const seen = new Set<number>();
  for (let a = 1; a <= 4; a++) for (let b = 0; b <= 4; b++) seen.add(indexOf(a, b));
  assert.equal(seen.size, 14);
  assert.ok(!seen.has(-1));
  const both = { first: FORCE, second: CHASER, firing: 3 };
  assert.deepEqual(take(both, FIRE), { hand: { first: FIRE, second: FORCE, firing: 3 }, left: CHASER });
  assert.deepEqual(take({ ...both, firing: 1 }, FIRE), { hand: { first: FIRE, second: CHASER, firing: 1 }, left: FORCE });
  assert.deepEqual(take({ ...both, firing: 2 }, FIRE), { hand: { first: FORCE, second: FIRE, firing: 2 }, left: CHASER });
});

test("the figures come from the cartridge, and a weapon taken in the game ends where the page said", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.ok(knownShots(rom));
  // What the running game took from a target that stood still, on Normal.
  assert.deepEqual(
    SHOTS.map((_, i) => figure(rom, i, 1).hit),
    [5, 5, 5, 5, 5, 5, 3, 4, 5, 3, 6, 4, 6, 4],
  );
  const m = new Genesis(rom, { render: false });
  const r = m.ram;
  select(m);
  enter(m, 1);
  put(r, 0xa470, LIGHTNING * 4);
  const before = arms(r)!;
  assert.equal(before.switchButton, "A");
  // A weapon made to lie at the player's feet, set up as the game does it ($1A2D0, $1A380).
  const at = 0xdee0;
  assert.equal((at - 0xc800) % 0x60, 0);
  put(r, at, 0x58 + (FIRE - 1) * 4);
  put(r, at + 2, 0x8f00);
  put(r, at + 4, 8);
  put(r, at + 0x10, u16(r, 0xa410));
  put(r, at + 0x14, u16(r, 0xa414));
  r[at + 0x21] = 0x18;
  r[at + 0x23] = 8;
  for (const part of [0x28, 0x2a, 0x2c, 0x2e]) put(r, at + part, 0xf808);
  assert.equal(arms(r)!.lies, FIRE);
  const said = take(before.hand, FIRE).hand;
  for (let i = 0; i < 90 && arms(r)?.hand.first !== FIRE; i++) {
    m.setButtons(0, buttonMask(i % 20 < 10 ? "Down" : "Down+B"));
    m.runFrame();
  }
  assert.deepEqual(arms(r)!.hand, said);

  const hands = new Switch();
  hands.ask(2);
  for (let i = 0; i < 90; i++) {
    m.setButtons(0, hands.press(r));
    m.runFrame();
  }
  assert.equal(shotOf(arms(r)!.hand), indexOf(FORCE));
});

test("the forms of Green's machine follow the order the game drew", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const r = new Uint8Array(65536);
  r[0xa200] = 1;
  put(r, 0xa284, 0x38);
  put(r, 0xa414, 144);
  put(r, 0xa204, 4);
  put(r, 0xa20a, 2);
  put(r, 0x80c2, 0x18);
  put(r, 0x80d6, 0xc980);
  put(r, 0xc980, 0x24);
  for (let i = 0; i < 4; i++) put(r, 0x8204 + i * 8, 0x87b5 + i);
  // Order words, steps and roads as they were when each form was on the screen.
  for (const [left, road, along, shaft, stepAlong, stepShaft, name] of [
    [4, 0, 0, 0, 0, 0, "Soldier Force"],
    [3, 2, 16, 0, 0, 2, "Tails Force"],
    [2, 4, 16, 0, 2, 2, "Blaster Force"],
    [1, 6, 16, 0, 2, 4, "Urchin Force"],
    [0, 0, 16, 0, 4, 4, "Tiger Force"],
    [3, 4, 12, 12, 2, 0, "Crab Force"],
    [2, 2, 20, 28, 2, 2, "Eagle Force"],
  ] as const) {
    for (const [where, value] of [
      [0x921a, left],
      [0xa980, road],
      [0x9200, along],
      [0x921c, shaft],
      [0x921e, stepAlong],
      [0x9220, stepShaft],
    ])
      put(r, where, value);
    const g = guardian(rom, r)!;
    assert.equal(g.name, name);
    assert.deepEqual([g.strength, g.form], [123, { number: 5 - left, of: 5 }]);
  }
});
