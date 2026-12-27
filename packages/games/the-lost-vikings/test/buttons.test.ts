// This game's own default buttons for using an item (Y) and opening the bag (Mode): what they leave of a player's
// own choices, what the pages under Controls say, and what the game is given for each controller button and key.
// No game is run here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonMask } from "../../../machine/src/genesis.ts";
import type { GameModule } from "../../../machine/src/game.ts";
import { ACTION_LABELS, KEY_DEFAULTS, PAD_DEFAULTS, SIX_BUTTON_KEY_DEFAULTS, controlsTable } from "../../../player/controls.ts";
import { device, hands } from "../../../player/test/device.ts";
import { ALL_GAMES } from "../../index.ts";
import { game } from "../module.ts";

/** The game as it was when the player had to set both buttons by hand. */
const before: GameModule = { ...game, defaultButtons: undefined, buttonNames: undefined };
const other = ALL_GAMES.find((g) => !g.game.sixButton)!.game;
const { pad, keys } = game.defaultButtons as { pad: Record<string, string[]>; keys: Record<string, string[]> };

test("no other game has buttons, keys or names of its own", (t) => {
  // These games name buttons of their own too; their own tests cover them. In the order of the list.
  const own = [
    "aerobiz",
    "alex-kidd-enchanted-castle",
    "alien-soldier",
    "alisia-dragoon",
    "bram-stokers-dracula",
    "bubsy",
    "bubsy-2",
    "cannon-fodder",
    "castlevania-bloodlines",
    "chuck-rock",
    "chuck-rock-2",
    "comix-zone",
    "contra-hard-corps",
    "crue-ball",
    "faery-tale-adventure",
    "fantasia",
    "ghouls-n-ghosts",
    "hook",
    "james-pond-2",
    "jurassic-park",
    "kid-chameleon",
    "legend-of-galahad",
    "lemmings",
    "lemmings-2",
    "micro-machines",
    "monster-world-4",
    "new-zealand-story",
    "ranger-x",
    "robocop-versus-the-terminator",
    "rock-n-roll-racing",
    "rocket-knight-adventures",
    "shadow-dancer",
    "shinobi-iii",
    "sonic-spinball",
    "space-harrier-2",
    "streets-of-rage-2",
    "streets-of-rage-3",
    "the-humans",
    game.id,
    "the-terminator",
    "wonder-boy-3-monster-lair",
  ];
  assert.deepEqual(
    ALL_GAMES.filter((g) => g.game.defaultButtons || g.game.buttonNames || g.game.touchNames)
      .map((g) => g.game.id)
      .sort(),
    own,
  );
  for (const { game: g } of ALL_GAMES) {
    if (own.includes(g.id)) continue;
    const page = device(t).start(g);
    assert.deepEqual(page.padMap.defaults, PAD_DEFAULTS, g.id);
    assert.deepEqual(page.keyMap.defaults, g.sixButton ? SIX_BUTTON_KEY_DEFAULTS : KEY_DEFAULTS, g.id);
    for (const action of page.padMap.actions())
      assert.equal(page.row(action).label, action === "menu" ? "Menu" : ACTION_LABELS[action], g.id);
  }
});

test("every place exists in the shared tables, no button or key has two uses, and nothing else moves", () => {
  assert.deepEqual([pad, keys], [{ Y: ["3"], Mode: ["10"] }, { Mode: ["KeyF"] }]);
  for (const [own, shared] of [
    [pad, PAD_DEFAULTS],
    [keys, SIX_BUTTON_KEY_DEFAULTS],
  ] as const) {
    for (const [action, codes] of Object.entries(own)) {
      assert.equal(codes.length, shared[action].length, action);
      assert.ok(
        shared[action].every((code) => code === ""),
        `${action} had nothing before`,
      );
    }
    const used = Object.values({ ...shared, ...own })
      .flat()
      .filter((code) => code !== "");
    assert.equal(new Set(used).size, used.length);
  }
});

test("the pages under Controls say what the two buttons do and where they are", (t) => {
  const page = device(t).start(game);
  const row = (action: string) => [page.row(action).label, ...page.row(action).cells!.map((c) => c.text)];
  assert.deepEqual(row("Y"), ["Use item (Y)", "S", "Y"]);
  assert.deepEqual(row("Mode"), ["Open bag (Mode)", "F", "L3"]);
  assert.deepEqual(row("X"), ["Previous Viking (X)", "A", "Right stick left"]);
  assert.deepEqual(row("C"), ["Use machine or hint (C)", ...row("C").slice(1)]);
  assert.deepEqual(controlsTable(page.keyMap, page.padMap, game.buttonNames, true, game.rightStick).game.slice(-4), [
    { what: "Previous Viking (X)", keys: ["A"], pad: "Right stick left" },
    { what: "Use item (Y)", keys: ["S"], pad: "Y" },
    { what: "Next Viking (Z)", keys: ["D"], pad: "Right stick right" },
    { what: "Open bag (Mode)", keys: ["F"], pad: "L3" },
  ]);
  page.set("Mode", "11");
  page.clear("Y", "pad");
  assert.deepEqual(
    [row("Y"), row("Mode")],
    [
      ["Use item (Y)", "S", "none"],
      ["Open bag (Mode)", "F", "R3"],
    ],
  );
});

test("the buttons on the screen keep their letters, and their size", () => {
  for (const button of ["A", "B", "C", "X", "Z"] as const) assert.equal(game.touchNames?.[button], button);
  assert.equal(game.touchNames?.Start, undefined, "Start is no lettered button (touch.ts)");
});

// What the player had set by hand before, and the buttons now: X Y Z Mode rewind fast save, "-" for none.
const SHOWN = ["X", "Y", "Z", "Mode", "rewind", "fast", "save"];
type Page = ReturnType<ReturnType<typeof device>["start"]>;
const CASES: [string, (page: Page) => void, string][] = [
  ["nothing", () => {}, "- 3 - 10 4 5 -"],
  ["only Y, on the free face button", (p) => p.set("Y", "3"), "- 3 - 10 4 5 -"],
  ["only Y, on the left stick", (p) => p.set("Y", "10"), "- 10 - - 4 5 -"],
  ["only Mode, on the free face button", (p) => p.set("Mode", "3"), "- - - 3 4 5 -"],
  [
    "both, as they are now by themselves",
    (p) => {
      p.set("Y", "3");
      p.set("Mode", "10");
    },
    "- 3 - 10 4 5 -",
  ],
  [
    "both, one on the right stick",
    (p) => {
      p.set("Y", "11");
      p.set("Mode", "3");
    },
    "- 11 - 3 4 5 -",
  ],
  [
    "both, the other way round",
    (p) => {
      p.set("Y", "10");
      p.set("Mode", "3");
    },
    "- 10 - 3 4 5 -",
  ],
  ["the free face button saves", (p) => p.set("save", "3"), "- - - 10 4 5 3"],
  [
    "rewind and fast forward cleared",
    (p) => {
      p.clear("rewind", "pad");
      p.clear("fast", "pad");
    },
    "- 3 - 10 - - -",
  ],
  ["rewind and fast forward swapped", (p) => p.set("rewind", "5"), "- 3 - 10 5 4 -"],
];
const shown = (page: Page) => SHOWN.map((action) => page.padMap.codes(action)[0] ?? "-").join(" ");

for (const [name, setByHand, expected] of CASES)
  test(`the player had set: ${name}`, (t) => {
    const d = device(t);
    setByHand(d.start(before));
    const elsewhere = shown(d.start(other));
    assert.equal(shown(d.start(game)), expected);
    // A change in another game, and one here, move nothing else in either.
    d.start(other).set("companion", "17");
    assert.equal(shown(d.start(game)), expected);
    d.start(game).set("companion", "18");
    assert.equal(shown(d.start(other)), elsewhere);
    assert.equal(shown(d.start(game)), expected);
    // Reset gives this game's own.
    const page = d.start(game);
    page.padMap.reset();
    page.keepMaps();
    assert.equal(shown(page), CASES[0][2]);
    assert.equal(shown(d.start(game)), CASES[0][2]);
    assert.equal(shown(d.start(other)), "- - - - 4 5 -");
  });

test("starting the game stores nothing", (t) => {
  const d = device(t);
  d.start(game).keepMaps();
  assert.deepEqual([d.line("pad"), d.line("keys")], [null, null]);
});

test("what is cleared here stays cleared after a change in another game", (t) => {
  const d = device(t);
  const page = d.start(game);
  for (const action of ["Y", "Mode"]) {
    page.clear(action, "pad");
    page.clear(action, "keys");
  }
  const there = d.start(other);
  there.set("save", "18");
  there.set("pause", "KeyO");
  const back = d.start(game);
  for (const action of ["Y", "Mode"]) assert.deepEqual([back.padMap.codes(action), back.keyMap.codes(action)], [[], []], action);
});

test("F opens the bag, unless the player gave F to something else", (t) => {
  const d = device(t);
  assert.deepEqual([d.start(game).keyMap.action("KeyF"), d.start(game).keyMap.action("KeyS")], ["Mode", "Y"]);
  d.start(before).set("pause", "KeyF");
  const page = d.start(game);
  assert.equal(page.keyMap.action("KeyF"), "pause");
  assert.deepEqual(page.keyMap.codes("Mode"), []);
});

test("what the game is given for each controller button and key", (t) => {
  const h = hands(t, game, device(t).start(game));
  const given = (numbers: number[], frames = 1) => {
    h.hold(numbers);
    let mask = 0;
    for (let i = 0; i < frames; i++) mask |= h.frame();
    return mask;
  };
  const none = () => assert.equal(given([], 3), 0);
  const gives: Record<string, string> = {
    2: "A",
    0: "B",
    1: "C",
    3: "Y",
    9: "Start",
    10: "Mode",
    12: "Up",
    13: "Down",
    14: "Left",
    15: "Right",
  };
  for (let button = 0; button < 16; button++) {
    if (button === 8) continue; // Select opens the menu
    assert.equal(given([button]), gives[button] ? buttonMask(gives[button]) : 0, `button ${button}`);
    assert.deepEqual([h.rewind(), h.fast()], [button === 4, button === 5], `button ${button}`);
    none();
  }
  // The triggers are the panels' alone, on letting go.
  assert.deepEqual(h.asked, ["stepPanels -1 true", "stepPanels 1 true"]);
  // The right stick still changes Viking, once a push.
  for (const [x, button] of [
    [-1, "X"],
    [1, "Z"],
  ] as const) {
    h.hold([], x);
    assert.deepEqual([h.frame(), h.frame(), h.frame()], [buttonMask(button), buttonMask(button), 0]);
    none();
  }
  // Select with a shoulder saves or loads; the game and the player's own functions get nothing of it.
  h.asked.length = 0;
  for (const shoulder of [4, 5]) {
    assert.equal(given([8]), 0);
    assert.equal(given([8, shoulder], 3), 0);
    assert.deepEqual([h.rewind(), h.fast()], [false, false]);
    assert.equal(given([8]), 0);
    none();
  }
  assert.deepEqual(h.asked, ["quickLoad", "saveState 0"]);
  for (const [code, button] of [
    ["KeyF", "Mode"],
    ["KeyS", "Y"],
  ]) {
    h.key("keydown", code);
    assert.equal(h.frame(), buttonMask(button));
    h.key("keyup", code);
    h.frame();
    assert.equal(h.frame(), 0);
  }
});
