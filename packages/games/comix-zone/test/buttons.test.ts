// This file holds spoilers: its last test plays the start of the written route.
//
// A controller with nothing set up: the three item slots have a button each and a push of the right
// stick each, what a player chose before is kept, the pages under Controls say what the buttons do,
// and the running game uses the item when the player's own code hands it the press.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameModule } from "../../../machine/src/game.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { PAD_DEFAULTS, SIX_BUTTON_KEY_DEFAULTS } from "../../../player/controls.ts";
import { RightStick } from "../../../player/pad.ts";
import { device, hands } from "../../../player/test/device.ts";
import { ALL_GAMES } from "../../index.ts";
import { Pilot } from "../bot/pilot.ts";
import { itemSlots } from "../memory.ts";
import { game } from "../module.ts";
import { copies, power } from "./copies.ts";

/** The game as it was when the player had to give X, Y and Z a button by hand. */
const before: GameModule = { ...game, defaultButtons: undefined, buttonNames: undefined, touchNames: undefined, rightStick: undefined };
const other = ALL_GAMES.find((g) => !g.game.sixButton && !g.game.defaultButtons)!.game;

test("the left slot has the free controller button, the right stick points at all three, and nothing else moves", () => {
  assert.deepEqual(game.defaultButtons, { pad: { X: ["3"] } });
  const pad = game.defaultButtons?.pad ?? {};
  for (const [action, codes] of Object.entries(pad)) {
    assert.equal(codes.length, PAD_DEFAULTS[action].length, action);
    assert.ok(
      PAD_DEFAULTS[action].every((code) => code === ""),
      `${action} had no button before`,
    );
  }
  const used = Object.values({ ...PAD_DEFAULTS, ...pad })
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length, "no button has two uses");
  // The right stick points at the slot: left, up for the middle one, right.
  assert.deepEqual(game.rightStick, { left: "X", up: "Y", right: "Z" });
});

test("the pages under Controls say which slot each button uses and where it is", (t) => {
  const page = device(t).start(game);
  const row = (action: string) => [page.row(action).label, ...(page.row(action).cells ?? []).map((c) => c.text)];
  assert.deepEqual(row("X"), ["Left item (X)", "A", "Y"]);
  assert.deepEqual(row("Y"), ["Middle item (Y)", "S", "Right stick up"]);
  assert.deepEqual(row("Z"), ["Right item (Z)", "D", "Right stick right"]);
  assert.deepEqual(page.keyMap.defaults, SIX_BUTTON_KEY_DEFAULTS, "the keys are the six-button ones, as before");
  // The buttons on a touch screen keep their letters.
  assert.deepEqual(game.touchNames, { X: "X", Y: "Y", Z: "Z" });
});

// What the player had set by hand before, and the buttons now: X Y Z rewind fast save, "-" for none.
const SHOWN = ["X", "Y", "Z", "rewind", "fast", "save"];
type Page = ReturnType<ReturnType<typeof device>["start"]>;
const NOTHING = "3 - - 4 5 -";
const CASES: [string, (page: Page) => void, string][] = [
  ["nothing", () => {}, NOTHING],
  [
    "all three, on the shoulders and the free face button",
    (p) => {
      p.set("X", "4");
      p.set("Y", "3");
      p.set("Z", "5");
    },
    "4 3 5 - - -",
  ],
  ["only the left slot, on a press of the left stick", (p) => p.set("X", "10"), "10 - - 4 5 -"],
  ["the free face button saves", (p) => p.set("save", "3"), "- - - 4 5 3"],
  ["rewind and fast forward swapped", (p) => p.set("rewind", "5"), "3 - - 5 4 -"],
];
const shown = (page: Page) => SHOWN.map((action) => page.padMap.codes(action)[0] ?? "-").join(" ");

for (const [name, setByHand, expected] of CASES)
  test(`the player had set: ${name}`, (t) => {
    const d = device(t);
    setByHand(d.start(before));
    const elsewhere = shown(d.start(other));
    assert.equal(shown(d.start(game)), expected);
    // A change in another game moves nothing here, and one here nothing there.
    d.start(other).set("companion", "17");
    assert.equal(shown(d.start(game)), expected);
    d.start(game).set("companion", "18");
    assert.equal(shown(d.start(other)), elsewhere);
    // Reset gives this game's own.
    const page = d.start(game);
    page.padMap.reset();
    page.keepMaps();
    assert.equal(shown(d.start(game)), NOTHING);
    assert.equal(shown(d.start(other)), "- - - 4 5 -");
  });

test("starting the game stores nothing, and what is cleared stays cleared", (t) => {
  const d = device(t);
  d.start(game).keepMaps();
  assert.deepEqual([d.line("pad"), d.line("keys")], [null, null]);
  const page = d.start(game);
  for (const action of ["X", "Y", "Z"]) page.clear(action, "pad");
  d.start(other).set("save", "18");
  const back = d.start(game);
  for (const action of ["X", "Y", "Z"]) assert.deepEqual(back.padMap.codes(action), [], action);
});

test("what the game is given for each controller button and each push of the right stick", (t) => {
  const h = hands(t, game, device(t).start(game));
  const given = (numbers: number[], frames = 1) => {
    h.hold(numbers);
    let mask = 0;
    for (let i = 0; i < frames; i++) mask |= h.frame();
    return mask;
  };
  const gives: Record<string, string> = {
    2: "A",
    0: "B",
    1: "C",
    3: "X",
    9: "Start",
    12: "Up",
    13: "Down",
    14: "Left",
    15: "Right",
  };
  for (let button = 0; button < 16; button++) {
    if (button === 8) continue; // Select opens the menu
    assert.equal(given([button]), gives[button] ? buttonMask(gives[button]) : 0, `button ${button}`);
    assert.deepEqual(
      [h.rewind(), h.fast()],
      [button === 4, button === 5],
      `button ${button}: rewind and fast forward stay on the shoulders`,
    );
    assert.equal(given([], 3), 0);
  }
  // The triggers stay the panels' alone.
  assert.deepEqual(h.asked, ["stepPanels -1 true", "stepPanels 1 true"]);
  for (const [x, button] of [
    [-1, "X"],
    [1, "Z"],
  ] as const) {
    h.hold([], x);
    assert.deepEqual(
      [h.frame(), h.frame(), h.frame()],
      [buttonMask(button), buttonMask(button), 0],
      `the stick pushed ${x < 0 ? "left" : "right"}`,
    );
    assert.equal(given([], 3), 0);
  }
  const stick = new RightStick();
  assert.equal(stick.flick({ index: 0, axes: [0, 0, 0, -1] }, game.rightStick), buttonMask("Y"), "the stick pushed up");
  assert.equal(stick.flick({ index: 0, axes: [0, 0, 0, 0] }, game.rightStick), 0);
  assert.equal(stick.flick({ index: 0, axes: [0, 0, 0, 1] }, game.rightStick), 0, "down does nothing");
});

test("with nothing set up, a controller uses each item in the running game", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  const h = hands(t, game, device(t).start(game));
  for (const copy of found) {
    const machine = power(copy);
    const pilot = new Pilot(machine);
    assert.ok(pilot.reachFirstPanel(), `${copy.name}: the first panel`);
    pilot.pickUpAll();
    pilot.wait(60);
    const full = itemSlots(machine.ram);
    assert.ok(
      full.every((kind) => kind !== 0),
      `${copy.name}: three items in hand`,
    );
    const kept = machine.snapshot();
    /** Runs the game on what the player's own code makes of the controller, and says which slots emptied. */
    const used = (press: () => void): boolean[] => {
      machine.restore(kept);
      press();
      for (let f = 0; f < 90; f++) {
        machine.setButtons(0, h.frame());
        machine.runFrame();
        if (f === 8) h.hold([]);
      }
      return itemSlots(machine.ram).map((kind, slot) => kind === 0 && full[slot] !== 0);
    };
    assert.deepEqual(
      used(() => h.hold([3])),
      [true, false, false],
      `${copy.name}: the free face button`,
    );
    // The stick presses are left free.
    assert.deepEqual(
      used(() => h.hold([10, 11])),
      [false, false, false],
      `${copy.name}: both sticks pressed`,
    );
    // A push up is the middle slot: two frames of Y, as the player's stick code gives them.
    machine.restore(kept);
    const up = new RightStick().flick({ index: 0, axes: [0, 0, 0, -1] }, game.rightStick);
    for (let f = 0; f < 90; f++) {
      machine.setButtons(0, f < 2 ? up : 0);
      machine.runFrame();
    }
    assert.deepEqual(
      itemSlots(machine.ram).map((kind) => kind === 0),
      [false, true, false],
      `${copy.name}: the stick pushed up`,
    );
    // A push of the right stick is two frames long: enough for the game.
    assert.deepEqual(
      used(() => h.hold([], -1)),
      [true, false, false],
      `${copy.name}: the stick pushed left`,
    );
    assert.deepEqual(
      used(() => h.hold([], 1)),
      [false, false, true],
      `${copy.name}: the stick pushed right`,
    );
    // None of A, B and C uses an item.
    assert.deepEqual(
      used(() => h.hold([2, 0, 1])),
      [false, false, false],
      `${copy.name}: A, B and C together`,
    );
  }
});
