// A tweak that needs X, Y or Z brings the six-button pad while it is on and takes it away again:
// the console's pads, the on-screen buttons and the Controls page follow; the player's keys and
// controller buttons never do.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { GameModule, HouseRule } from "../../machine/src/game.ts";
import { buttonMask, Genesis } from "../../machine/src/genesis.ts";
import { controlsBinding } from "../bindings.ts";
import { CONSOLE_BUTTONS, newKeyMap, newPadMap, padButtons } from "../controls.ts";
import { keyboardInput } from "../keyboard.ts";
import { newInputState, newPlayerState } from "../state.ts";
import { tweakPatches } from "../tweakpatch.ts";
import { sixButtonNow } from "../tweaks.ts";
import { SCREENS, touchPage } from "./touchstub.ts";

const ROM = new Uint8Array(0x800);
const edit = (at: number, expect = 0) => ({ id: `edit-${at}`, edits: [{ at, expect: [expect], put: [1] }] });
const rule = (id: string, at: number, more: Partial<HouseRule> = {}): HouseRule => {
  return { id, label: id, normal: "Normal", changed: "On", hint: "", patch: edit(at), ...more };
};
const FAST = rule("fast", 0x300, { sixButton: true, more: [{ value: "faster", label: "Faster", patch: edit(0x302) }] });
const OTHER = rule("other", 0x310);
/** Its patch expects a byte the ROM does not hold. */
const UNFIT = rule("unfit", 0x320, { sixButton: true, patch: edit(0x320, 7) });

function player(game: Partial<GameModule> = {}, houseRules = [FAST, OTHER, UNFIT]) {
  const settings: Record<string, string> = {};
  const parts = { game: game as GameModule, state: newPlayerState(), settings, houseRules, log: () => {}, say: () => {} };
  const { padGame, syncHouseRules } = tweakPatches(parts);
  const machine = new Genesis(ROM.slice());
  const frame = (m = machine) => {
    syncHouseRules(m);
    return m.pads.map((p) => p.sixButton);
  };
  return { settings, padGame, machine, frame };
}

test("the console's pads have six buttons exactly while a tweak that needs them is on", () => {
  const { settings, padGame, machine, frame } = player();
  const steps: [string, string, boolean][] = [
    ["fast", "off", false],
    ["fast", "on", true],
    ["fast", "faster", true],
    ["fast", "nonsense", false],
    ["fast", "on", true],
    ["fast", "off", false],
    ["other", "on", false],
  ];
  assert.deepEqual(frame(), [false, false], "nothing chosen yet");
  for (const [id, value, six] of steps) {
    settings[`house.${id}`] = value;
    assert.deepEqual(frame(), [six, six], `${id} ${value}`);
    assert.equal(!!padGame.sixButton, six);
    assert.equal(machine.hasPatch("edit-768") || machine.hasPatch("edit-770"), six, "the pad and the patch go together");
  }
});

test("a tweak this ROM refuses brings no buttons", () => {
  const { settings, padGame, frame } = player();
  settings["house.unfit"] = "on";
  assert.deepEqual(frame(), [false, false]);
  assert.equal(padGame.sixButton, false);
});

test("a game with six buttons of its own keeps them, and the rest of the module is the same", () => {
  const game = { id: "x", title: "X", sixButton: true };
  const { settings, padGame, frame } = player(game);
  for (const value of ["off", "on", "off"]) {
    settings["house.fast"] = value;
    assert.deepEqual(frame(), [true, true]);
  }
  assert.equal(padGame.title, "X");
  assert.equal(sixButtonNow({}, [], {}, new Set()), false);
});

test("a game started with the tweak on has the pad from its first frame, and with it off never", () => {
  const { settings, frame } = player();
  settings["house.fast"] = "on";
  assert.deepEqual(frame(new Genesis(ROM.slice())), [true, true]);
  settings["house.fast"] = "off";
  assert.deepEqual(frame(new Genesis(ROM.slice())), [false, false]);
});

test("a state made with the tweak on loads with it off, and the other way round: the setting decides", () => {
  const { settings, machine, frame } = player();
  for (const [made, loaded] of [
    ["on", "off"],
    ["off", "on"],
  ]) {
    settings["house.fast"] = made;
    frame();
    machine.setButtons(0, buttonMask(["Left", "X"]));
    const saved = machine.snapshot();
    settings["house.fast"] = loaded;
    machine.restore(saved);
    assert.deepEqual(frame(), [loaded === "on", loaded === "on"]);
  }
});

for (const [name, screen] of Object.entries(SCREENS))
  test(`on-screen buttons, ${name}: X, Y and Z come and go with the tweak, and off is a three-button game again`, () => {
    const { settings, padGame } = player();
    const page = touchPage(padGame, screen);
    const [three, six] = [touchPage({}, screen).layout(), touchPage({ sixButton: true }, screen).layout()];
    assert.equal(six.six, true);
    for (let i = 0; i < 2; i++) {
      settings["house.fast"] = "off";
      page.touch.sync();
      assert.deepEqual(page.layout(), three);
      settings["house.fast"] = "on";
      page.touch.sync();
      assert.deepEqual(page.layout(), six);
    }
  });

test("a finger holding X when the tweak goes off holds nothing afterwards, and lifting it presses nothing", () => {
  const { settings, padGame } = player();
  settings["house.fast"] = "on";
  const { touch, press } = touchPage(padGame, SCREENS["phone, 4:3 picture"]!);
  const lift = press("X");
  touch.sync();
  assert.equal(touch.mask(), buttonMask("X"), "held from frame to frame");
  settings["house.fast"] = "off";
  touch.sync();
  assert.equal(touch.mask(), 0);
  lift();
  assert.equal(touch.mask(), 0);
  const liftA = press("A");
  assert.equal(touch.mask(), buttonMask("A"));
  liftA();
  assert.equal(touch.mask(), 0);
});

/** The Controls page's rows for a game, over the player's own mappings. */
function controls(game: GameModule, keyMap = newKeyMap(), padMap = newPadMap()) {
  const nothing = () => {};
  const page = { game, input: newInputState(), keyMap, padMap, keepMaps: nothing, renderMenu: nothing, log: nothing };
  return controlsBinding(page).bindRow;
}

test("the Controls page says X, Y and Z are not used only while they are not", () => {
  const { settings, padGame } = player();
  const row = controls(padGame);
  for (const [value, unused] of [
    ["off", true],
    ["on", false],
    ["off", true],
  ] as const) {
    settings["house.fast"] = value;
    for (const button of ["X", "Y", "Z"]) assert.equal(/^Not used by this game/.test(row(button).hint!), unused, `${button} ${value}`);
    assert.doesNotMatch(row("A").hint!, /Not used/);
  }
});

test("the player's keys and controller buttons are the same with the tweak on and off, cleared ones included", () => {
  const { settings, padGame, frame } = player();
  const keys: [string, string | null][] = [
    ["defaults", null],
    ["A's second key cleared", '{"A":["KeyZ","","Space"]}'],
    ["B and C with no key at all", '{"B":["",""],"C":["",""]}'],
    [
      "W, A, S, D to walk",
      '{"Up":["KeyW"],"Down":["KeyS"],"Left":["KeyA"],"Right":["KeyD"],"A":["KeyZ","","Space"],"B":["KeyX",""],"C":["KeyC",""]}',
    ],
    ["X on Q", '{"X":["KeyQ"]}'],
  ];
  for (const [what, saved] of keys) {
    const keyMap = newKeyMap(!!padGame.sixButton);
    const padMap = newPadMap();
    keyMap.load(saved);
    padMap.load('{"A":[""],"Y":["5"]}');
    const all = () => [CONSOLE_BUTTONS.map((b) => [b, keyMap.get(b), padMap.get(b)]), keyMap.save(), padMap.save()];
    settings["house.fast"] = "off";
    const before = JSON.stringify(all());
    for (const value of ["on", "off", "on"]) {
      settings["house.fast"] = value;
      frame();
      const row = controls(padGame, keyMap, padMap);
      for (const button of CONSOLE_BUTTONS) row(button);
      assert.equal(JSON.stringify(all()), before, `${what}, ${value}`);
    }
  }
});

test("no controller button gives X, Y or Z until the player sets one", () => {
  const padMap = newPadMap();
  const hold = (i: number) => ({ axes: [0, 0], buttons: Array.from({ length: 17 }, (_, j) => ({ pressed: i === j })) });
  const extras = () =>
    Array.from({ length: 17 }, (_, i) => padButtons(hold(i), padMap))
      .flat()
      .filter((b) => "XYZ".includes(b));
  assert.deepEqual(extras(), []);
  padMap.rebind("X", 0, "3");
  assert.deepEqual(extras(), ["X"]);
});

test("a key held for X is let go by the key, whichever way the tweak was switched, and by losing the focus", () => {
  const { settings, frame, machine } = player();
  const handlers = new Map<string, (e: unknown) => void>();
  const globals = globalThis as unknown as { window: unknown; Node: unknown };
  globals.window = { addEventListener: (type: string, handler: (e: unknown) => void) => void handlers.set(type, handler) };
  globals.Node = class {};
  const input = newInputState();
  const keyMap = newKeyMap();
  keyMap.rebind("X", 0, "KeyQ");
  let released = 0;
  const nothing = () => {};
  const parts = {
    state: newPlayerState(),
    input,
    fastForward: {},
    rewindKeys: {},
    settings,
    keyMap,
    nav: { isOpen: false },
    typeBar: { owns: () => false },
    noticeEl: {},
    menuInputOn: () => null,
    noteKey: nothing,
    releaseTouch: () => released++,
    quickIsOpen: () => false,
    showBadge: nothing,
    log: nothing,
  };
  keyboardInput(parts as unknown as Parameters<typeof keyboardInput>[0]);
  const key = (type: string) => handlers.get(type)!({ code: "KeyQ", key: "q", target: null, preventDefault: nothing });
  for (const [down, up] of [
    ["on", "off"],
    ["off", "on"],
  ]) {
    settings["house.fast"] = down;
    frame();
    key("keydown");
    assert.equal(input.held, buttonMask("X"));
    settings["house.fast"] = up;
    frame();
    machine.setButtons(0, input.held);
    key("keyup");
    assert.equal(input.held, 0);
  }
  key("keydown");
  handlers.get("blur")!({});
  assert.equal(input.held, 0);
  assert.equal(released, 1);
});
