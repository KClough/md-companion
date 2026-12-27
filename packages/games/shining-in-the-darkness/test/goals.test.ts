// SPOILERS: the steps of the story in order. The goal follows the game's own records to the end.

import { test } from "node:test";
import assert from "node:assert/strict";
import { GOALS, ITEM, TRIALS, readGoal, storyView, toldStory } from "../goals.ts";
import { PARTY_FLAGS, VISITED_RAM, VISITED_STRIDE } from "../panels.ts";

const step = (ram: Uint8Array) => GOALS.findIndex((g) => g.line === readGoal(ram));
const set = (at: number, bit: number) => (ram: Uint8Array) => {
  ram[at]! |= 1 << bit;
};
const hold = (id: number, place: number) => (ram: Uint8Array) => {
  ram[0x16ea + place * 2 + 1] = id;
};
const walk = (floor: number) => (ram: Uint8Array) => {
  ram[VISITED_RAM + floor * VISITED_STRIDE + 59] = 0x10;
};

test("goal: each step in story order, by the game's own records", () => {
  const ram = new Uint8Array(0x10000).fill(0x7f, 0x16ea, 0x171a);
  assert.equal(step(ram), 0);
  const story = [
    set(0x163f, 1),
    set(PARTY_FLAGS, 1),
    (r: Uint8Array) => {
      set(PARTY_FLAGS, 0)(r);
      hold(ITEM.dwarf, 0)(r);
    },
    set(TRIALS, 0),
    set(0x163f, 2),
    set(TRIALS, 1),
    hold(ITEM.idol, 1),
    set(0x163f, 6),
    set(TRIALS, 2),
    set(TRIALS, 3),
    walk(1),
    walk(2),
    hold(ITEM.rope, 2),
    walk(3),
    hold(ITEM.cell, 3),
    set(0x163f, 0),
    set(0x1607, 4),
    hold(ITEM.vial, 4),
    set(0x1609, 0),
    set(0x1607, 7),
  ];
  assert.equal(story.length, GOALS.length - 1);
  story.forEach((happens, i) => {
    happens(ram);
    assert.equal(step(ram), i + 1);
  });
  assert.equal(storyView(ram, []).step, GOALS.length - 1);
});

test("goal: a trial passed skips the opening steps even with the party bits clear", () => {
  const ram = new Uint8Array(0x10000);
  ram[TRIALS] = 1;
  assert.match(readGoal(ram), /Courage/);
});

test("goal: untold until asked, and only the trials passed have a name", () => {
  const ram = new Uint8Array(0x10000);
  ram[TRIALS] = 1;
  const all = storyView(ram, [{ place: "Level 1", things: ["Mithril Ore (3,4)"] }]);
  const quiet = toldStory(all, { goal: false, how: true, missed: false });
  assert.deepEqual(quiet, { line: "", how: [], step: 0, steps: 0, trials: [{ name: "Strength", passed: true }], missed: [] });
  assert.deepEqual(toldStory(all, { goal: true, how: true, missed: true }), all);
});
