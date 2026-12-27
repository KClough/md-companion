// A game's own default buttons and keys, and one stored line for every game: what the player chose or
// cleared in one game must still be there after a change made in another. Through the player's own code:
// the Controls page (bindings.ts), the settings (settings.ts) and the mapping (keymap.ts). The games here are made up.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { GameModule } from "../../machine/src/game.ts";
import { KEY_DEFAULTS, PAD_DEFAULTS, SIX_BUTTON_KEY_DEFAULTS, newKeyMap, newPadMap } from "../controls.ts";
import { device } from "./device.ts";

const own = {
  id: "own",
  title: "Own",
  sixButton: true,
  defaultButtons: { pad: { Y: ["3"], Mode: ["4"], rewind: ["10"] }, keys: { Mode: ["KeyF"] } },
} as unknown as GameModule;
const six = { id: "six", title: "Six", sixButton: true } as unknown as GameModule;
const three = { id: "three", title: "Three" } as unknown as GameModule;

test("a button cleared in one game stays cleared there after a change in another", (t) => {
  const d = device(t);
  d.start(own).clear("Y", "pad");
  d.start(three).set("save", "11");
  const back = d.start(own);
  assert.deepEqual(back.padMap.codes("Y"), []);
  assert.deepEqual(back.padMap.codes("Mode"), ["4"]);
  assert.deepEqual(back.padMap.codes("save"), ["11"]);
});

test("a key cleared in a six-button game stays cleared there after a change in a three-button game", (t) => {
  const d = device(t);
  d.start(six).clear("Y", "keys");
  d.start(three).set("pause", "KeyO");
  const back = d.start(six);
  assert.deepEqual(back.keyMap.codes("Y"), []);
  assert.deepEqual(back.keyMap.codes("pause"), ["KeyO"]);
});

test("a choice equal to another game's default is kept, and one put back to this game's default is dropped", (t) => {
  const d = device(t);
  d.start(three).set("rewind", "10");
  d.start(own).set("save", "11");
  assert.deepEqual(d.start(three).padMap.codes("rewind"), ["10"]);
  d.start(three).set("rewind", "4");
  d.start(three).set("save", "17");
  assert.equal(d.line("pad"), JSON.stringify({ save: ["17"] }));
});

test("a default that only gave way to the player's choice is never stored as cleared for the other games", (t) => {
  const d = device(t);
  d.start(three).set("map", "10"); // where this game keeps rewind
  const here = d.start(own);
  assert.deepEqual(here.padMap.codes("rewind"), []);
  here.set("save", "17");
  assert.deepEqual(d.start(three).padMap.codes("rewind"), ["4"]);
  d.start(three).clear("map", "pad");
  assert.deepEqual(d.start(own).padMap.codes("rewind"), ["10"], "back once its button is free");
});

test("reset gives each game its own defaults and stores nothing", (t) => {
  const d = device(t);
  const here = d.start(own);
  here.clear("Mode", "pad");
  here.clear("Mode", "keys");
  assert.ok(!here.padMap.isDefault() && !here.keyMap.isDefault());
  for (const map of [here.padMap, here.keyMap]) map.reset();
  here.keepMaps();
  assert.deepEqual([d.line("pad"), d.line("keys")], [null, null]);
  assert.deepEqual([here.padMap.codes("Mode"), here.keyMap.codes("Mode")], [["4"], ["KeyF"]]);
  assert.deepEqual([d.start(three).padMap.codes("rewind"), d.start(three).keyMap.codes("Mode")], [["4"], []]);
});

test("a game that names nothing gets the shared tables as they are", () => {
  assert.deepEqual(newPadMap().defaults, PAD_DEFAULTS);
  assert.deepEqual(newKeyMap(false).defaults, KEY_DEFAULTS);
  assert.deepEqual(newKeyMap(true).defaults, SIX_BUTTON_KEY_DEFAULTS);
  assert.deepEqual(newPadMap({ Y: ["3"] }).defaults, { ...PAD_DEFAULTS, Y: ["3"] });
  assert.equal(
    JSON.stringify(Object.keys(newPadMap({ Y: ["3"] }).defaults)),
    JSON.stringify(Object.keys(PAD_DEFAULTS)),
    "the rows keep their order",
  );
});
