// A tweak that needs X, Y or Z brings a default key and controller button for it while it is on
// (HouseRule.defaultButtons), and its hint names the ones the player really has. What the player
// chose or cleared always wins. The games here are made up; the maps, the Controls page, the
// stored lines, the controller and the keyboard are the player's own code.

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import type { GameModule, HouseRule } from "../../machine/src/game.ts";
import { buttonMask, Genesis } from "../../machine/src/genesis.ts";
import { KEY_DEFAULTS, PAD_DEFAULTS } from "../controls.ts";
import type { PageView } from "../pagekit.ts";
import { tweaksPage } from "../settingpages.ts";
import { newPlayerState } from "../state.ts";
import { tweakPatches } from "../tweakpatch.ts";
import { tweakHint } from "../tweaks.ts";
import { device, hands } from "./device.ts";

const X = buttonMask("X");
const rule = (more: Partial<HouseRule> = {}): HouseRule => ({
  id: "run",
  label: "Run",
  normal: "Normal",
  changed: "Fast while held",
  hint: "Hold {X} to run.",
  sixButton: true,
  defaultButtons: { pad: { X: ["3"] }, keys: { X: ["KeyF"] } },
  patch: { id: "run", edits: [{ at: 0x300, expect: [0], put: [1] }] },
  ...more,
});
const madeUp = (houseRules: HouseRule[]) => ({ id: "made-up", title: "Made up", houseRules }) as unknown as GameModule;
const run = madeUp([rule()]);
const three = { id: "three", title: "Three" } as unknown as GameModule;

/** A game started on a device, with its tweaks as the player's menu switches them. */
function start(d: ReturnType<typeof device>, game: GameModule = run, settings: Record<string, string> = {}) {
  const page = d.start(game);
  const houseRules = game.houseRules ?? [];
  const { useTweaks } = page;
  const parts = { game, state: newPlayerState(), settings, houseRules, useTweaks, log: () => {}, say: () => {} };
  const tweaks = tweakPatches(parts);
  const turn = (value: string) => {
    settings["house.run"] = value;
    tweaks.syncTweakButtons();
  };
  const places = () => [page.keyMap.get("X")[0], page.padMap.get("X")[0]];
  return { ...page, ...tweaks, turn, places };
}

test("on, X has a key and a button with nothing set up; off, the shared tables are back as they were", (t) => {
  const d = device(t);
  const g = start(d);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual([g.keyMap.defaults, g.padMap.defaults], [KEY_DEFAULTS, PAD_DEFAULTS]);
    assert.deepEqual(g.places(), ["", ""]);
    g.turn("on");
    assert.deepEqual(g.places(), ["KeyF", "3"]);
    assert.deepEqual(
      g.row("X").cells!.map((c) => c.text),
      ["F", "Y"],
    );
    assert.ok(g.keyMap.isDefault() && g.padMap.isDefault());
    g.keepMaps();
    assert.deepEqual([d.line("keys"), d.line("pad")], [null, null], "nothing is stored by it");
    g.turn("off");
  }
  assert.deepEqual(start(d, run, { "house.run": "on" }).places(), ["KeyF", "3"], "on from the start");
});

test("a tweak this ROM refuses takes its key and button away again", (t) => {
  const g = start(device(t), madeUp([rule({ patch: { id: "run", edits: [{ at: 0x300, expect: [7], put: [1] }] } })]));
  g.turn("on");
  g.syncHouseRules(new Genesis(new Uint8Array(0x800)));
  assert.equal(g.houseRefused.has("run"), true);
  assert.deepEqual(g.places(), ["", ""]);
});

test("one of a tweak's further choices brings the button too", (t) => {
  const more = [{ value: "faster", label: "Faster", patch: { id: "faster", edits: [{ at: 0x302, expect: [0], put: [1] }] } }];
  const g = start(device(t), madeUp([rule({ more })]));
  g.turn("faster");
  assert.deepEqual(g.places(), ["KeyF", "3"]);
  g.turn("nonsense");
  assert.deepEqual(g.places(), ["", ""]);
});

type Started = ReturnType<typeof start>;
// What the player did, on which side of the switch, and X's key and button with the tweak on.
const CHOICES: [string, "on" | "off", (g: Started) => void, [string, string]][] = [
  ["X on other places", "off", (g) => (g.set("X", "KeyQ"), g.set("X", "10")), ["KeyQ", "10"]],
  ["X on other places", "on", (g) => (g.set("X", "KeyQ"), g.set("X", "10")), ["KeyQ", "10"]],
  ["X cleared", "on", (g) => (g.clear("X", "keys"), g.clear("X", "pad")), ["", ""]],
  ["X set, then cleared", "off", (g) => (g.set("X", "3"), g.clear("X", "pad"), g.set("X", "KeyF"), g.clear("X", "keys")), ["", ""]],
  ["F pauses and the free face button saves", "off", (g) => (g.set("pause", "KeyF"), g.set("save", "3")), ["", ""]],
  ["F pauses and the free face button saves", "on", (g) => (g.set("pause", "KeyF"), g.set("save", "3")), ["KeyP", ""]], // a key is swapped, as ever
  ["Y on the free face button", "off", (g) => g.set("Y", "3"), ["KeyF", ""]],
  ["something else moved", "on", (g) => (g.set("rewind", "10"), g.set("rewind", "KeyR")), ["KeyF", "3"]],
];
for (const [what, side, choose, expected] of CHOICES)
  test(`the player's choice wins and stays: ${what}, made with the tweak ${side}`, (t) => {
    const d = device(t);
    const g = start(d);
    g.turn(side);
    choose(g);
    const chosen = () => JSON.stringify([g.keyMap.differences(), g.padMap.differences()]);
    const before = chosen();
    for (const value of ["on", "off", "on"]) {
      g.turn(value);
      assert.equal(chosen(), before);
    }
    assert.deepEqual(g.places(), expected);
    // Stored, started again, and after a change made in another game.
    d.start(three).set("companion", "17");
    assert.deepEqual(start(d, run, { "house.run": "on" }).places(), expected);
    const codes = Object.values(g.padMap.defaults).flatMap((_, i) => g.padMap.codes(g.padMap.actions()[i]));
    assert.equal(new Set(codes).size, codes.length, "no button does two things");
  });

test("Reset to defaults gives the tweak's own places while it is on, and none while it is off", (t) => {
  const g = start(device(t));
  g.turn("on");
  g.clear("X", "pad");
  g.padMap.reset();
  assert.deepEqual(g.places(), ["KeyF", "3"]);
  g.turn("off");
  g.padMap.reset();
  assert.deepEqual(g.places(), ["", ""]);
});

/** The same, with a controller and a keyboard in the player's hands. */
function played(t: TestContext) {
  const g = start(device(t));
  return { ...g, ...hands(t, run, g) };
}

test("the tweak switched while the controller button is held: X at once, and gone at once", (t) => {
  const g = played(t);
  g.hold([3, 14]);
  const left = buttonMask("Left");
  for (const [value, mask] of [
    ["off", left],
    ["on", left | X],
    ["off", left],
    ["on", left | X],
  ] as const) {
    g.turn(value);
    assert.equal(g.frame(), mask, value);
  }
  g.hold([14]);
  assert.equal(g.frame(), left);
});

test("the tweak switched while the key is held: never a button left pressed, and the arrows stay held", (t) => {
  const g = played(t);
  const left = buttonMask("Left");
  g.turn("on");
  g.key("keydown", "ArrowLeft");
  g.key("keydown", "KeyF");
  assert.equal(g.frame(), left | X);
  g.turn("off");
  assert.equal(g.frame(), left);
  g.key("keyup", "KeyF");
  g.key("keydown", "KeyF");
  assert.equal(g.frame(), left, "off: the key is nothing");
  g.turn("on");
  g.key("keydown", "KeyF"); // the keyboard's own repeat of a key held down
  assert.equal(g.frame(), left | X);
  g.key("keyup", "KeyF");
  g.frame();
  assert.equal(g.frame(), left);
});

test("the hint names the key and button the player has, or will have once it is on", (t) => {
  const g = start(device(t));
  const hints = () => (["keys", "pad", "touch"] as const).map((by) => tweakHint(rule(), g.keyMap, g.padMap, by));
  const same = (expected: string[]) => {
    for (const value of ["off", "on"]) {
      g.turn(value);
      assert.deepEqual(hints(), expected, value);
    }
  };
  same(["Hold F (on a controller, Y) to run.", "Hold Y to run.", "Hold X on the screen (on a controller, Y) to run."]);
  g.set("X", "10");
  same(["Hold F (on a controller, L3) to run.", "Hold L3 to run.", "Hold X on the screen (on a controller, L3) to run."]);
  g.clear("X", "keys");
  same(["Hold L3 on a controller to run.", "Hold L3 to run.", "Hold X on the screen (on a controller, L3) to run."]);
  g.set("X", "3");
  g.clear("X", "pad");
  same([
    "Hold X (none set: see Controls > Game buttons) to run.",
    "Hold X (none set: see Controls > Game buttons) to run.",
    "Hold X on the screen to run.",
  ]);
  assert.equal(tweakHint(rule({ hint: "Plain words." }), g.keyMap, g.padMap, "keys"), "Plain words.");
});

test("the Tweaks page shows the hint that way", (t) => {
  const g = start(device(t));
  const view = { game: run, place: {}, state: newPlayerState(), settings: {}, houseRules: run.houseRules, houseRefused: new Map() };
  const page = tweaksPage("house", { ...view, keyMap: g.keyMap, padMap: g.padMap } as unknown as PageView);
  assert.equal(page.items[0].hint, "Hold F (on a controller, Y) to run.");
});
