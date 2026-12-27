// This file holds spoilers: it plays parts of the written route by button presses.
//
// The buttons, on both pads the game knows: what uses an item, what the game's own Control screen
// does to A, B and C, and that the Moves panel's card says the same as the game does.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { Pilot } from "../bot/pilot.ts";
import { card } from "../companion/card.ts";
import { CONTROL, hero, itemSlots, REC, sixButtonPad, u16 } from "../memory.ts";
import { copies, power } from "./copies.ts";

const TEA = 0x3004;
const KNIFE = 0x3005;
const DYNAMITE = 0x3002;

/** From power-on to the first panel with the three things picked up (the route's steps 1 and 2). */
function withItems(machine: Genesis, where: string): Pilot {
  const pilot = new Pilot(machine);
  assert.ok(pilot.reachFirstPanel(), `${where}: the first panel`);
  pilot.pickUpAll();
  pilot.wait(60);
  assert.deepEqual(itemSlots(machine.ram), [TEA, KNIFE, DYNAMITE], `${where}: the three slots after step 2`);
  return pilot;
}

test("six-button pad: X, Y and Z use the three item slots, and A, B and C never do", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const machine = power(copy);
    const pilot = withItems(machine, copy.name);
    assert.ok(sixButtonPad(machine.ram), `${copy.name}: the game sees a six-button pad`);
    assert.equal(card(machine.ram, copy.name).pad, "six", `${copy.name}: the card says so`);
    for (const button of ["A", "B", "C", "C", "A"]) {
      pilot.tap(button, 6, 60);
      assert.deepEqual(itemSlots(machine.ram), [TEA, KNIFE, DYNAMITE], `${copy.name}: ${button} uses no item`);
    }
    pilot.tap("Y", 6, 60);
    assert.deepEqual(itemSlots(machine.ram), [TEA, 0, DYNAMITE], `${copy.name}: Y uses the middle slot`);
    pilot.tap("X", 6, 60);
    assert.deepEqual(itemSlots(machine.ram), [0, 0, DYNAMITE], `${copy.name}: X uses the left slot`);
    pilot.tap("Z", 6, 60);
    assert.deepEqual(itemSlots(machine.ram), [0, 0, 0], `${copy.name}: Z uses the right slot`);
  }
});

test("three-button pad: the third button frames a slot, and the attack button then uses it", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const machine = power(copy, { sixButton: false });
    const pilot = withItems(machine, copy.name);
    assert.ok(!sixButtonPad(machine.ram), `${copy.name}: the game sees a three-button pad`);
    const shown = card(machine.ram, copy.name);
    assert.equal(shown.pad, "three", `${copy.name}: the card says so`);
    assert.deepEqual(
      shown.buttons.map((b) => b.does),
      ["Attack", "Jump", "Choose an item"],
      `${copy.name}: the card's buttons`,
    );
    for (const button of ["A", "B"]) {
      pilot.tap(button, 6, 60);
      assert.deepEqual(itemSlots(machine.ram), [TEA, KNIFE, DYNAMITE], `${copy.name}: ${button} alone uses no item`);
    }
    // The first press shows the frame where it was last (the left slot at first); each further press moves it.
    const press = (buttons: string[]) => {
      for (const button of buttons) pilot.tap(button, 6, 36);
      pilot.wait(60);
      return itemSlots(machine.ram);
    };
    assert.deepEqual(press(["C", "A"]), [0, KNIFE, DYNAMITE], `${copy.name}: C then A uses the left slot`);
    assert.deepEqual(press(["C", "C", "A"]), [0, 0, DYNAMITE], `${copy.name}: C, C, A uses the middle slot`);
    assert.deepEqual(press(["C", "C", "A"]), [0, 0, 0], `${copy.name}: C, C, A again uses the right slot`);
  }
});

/** What one press of a button makes the hero do, tried from the same moment each time. */
function job(machine: Genesis, pilot: Pilot, button: string): "attack" | "jump" | "third" | "nothing" {
  const kept = machine.snapshot();
  const before = hero(machine.ram);
  assert.ok(before);
  let rose = 0;
  const states = new Set<number>();
  for (let f = 0; f < 40; f++) {
    pilot.frame(f < 6 ? button : "");
    const now = hero(machine.ram);
    if (!now) continue;
    rose = Math.max(rose, before.y - now.y);
    states.add(u16(machine.ram, now.at + REC.move));
  }
  machine.restore(kept);
  if (rose >= 40) return "jump";
  if (states.has(PUNCH)) return "attack";
  return [...states].some((s) => s !== 0) ? "third" : "nothing";
}

/** The hero's move word during a standing punch. */
const PUNCH = 5;

test("the game's own Control screen deals Attack, Jump and Custom to A, B and C six ways, and the card follows it", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const seen = new Set<string>();
    for (let deal = 0; deal < 6; deal++) {
      const where = `${copy.name}, deal ${deal}`;
      const machine = power(copy);
      const pilot = new Pilot(machine);
      // Custom becomes the shoulder smash, so that the third button shows a move of its own.
      pilot.chooseCustom(1, copy.name !== "us", deal);
      assert.equal(machine.ram[CONTROL[copy.name].buttons], deal, `${where}: the game's byte for the deal`);
      assert.equal(machine.ram[CONTROL[copy.name].custom], 1, `${where}: the game's byte for Custom`);
      assert.ok(pilot.reachFirstPanel(), `${where}: the first panel`);
      pilot.wait(60);
      const jobs = ["A", "B", "C"].map((button) => job(machine, pilot, button));
      assert.deepEqual([...jobs].sort(), ["attack", "jump", "third"], `${where}: one button each (${jobs.join(", ")})`);
      seen.add(jobs.join());
      const shown = card(machine.ram, copy.name);
      const said = shown.buttons.map((b) => (b.does === "Attack" ? "attack" : b.does === "Jump" ? "jump" : "third"));
      assert.deepEqual(said, jobs, `${where}: the card names the buttons as the game uses them`);
      assert.equal(shown.buttons[jobs.indexOf("third")].does, "Shoulder smash", `${where}: the card names the Custom move`);
      assert.equal(shown.attack, "ABC"[jobs.indexOf("attack")], `${where}: the card's attack button`);
    }
    assert.equal(seen.size, 6, `${copy.name}: six different deals`);
  }
});
