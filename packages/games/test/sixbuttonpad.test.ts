// Which pad every game in the list has. A game asks for the six-button pad itself, or one of its
// tweaks brings it while it is on; with every tweak off the keys, the on-screen buttons and the
// console's pad follow the module alone.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../machine/src/genesis.ts";
import { KEY_DEFAULTS, newKeyMap, PAD_DEFAULTS, PAD_RESERVED, SIX_BUTTON_KEY_DEFAULTS } from "../../player/controls.ts";
import { newPlayerState } from "../../player/state.ts";
import { device } from "../../player/test/device.ts";
import { SCREENS, touchPage } from "../../player/test/touchstub.ts";
import { tweakPatches } from "../../player/tweakpatch.ts";
import { GAMES } from "../index.ts";

const OWN = [
  "alien-soldier",
  "alisia-dragoon",
  "beyond-oasis",
  "comix-zone",
  "ghouls-n-ghosts",
  "jurassic-park",
  "legend-of-galahad",
  "lemmings",
  "lemmings-2",
  "ranger-x",
  "robocop-versus-the-terminator",
  "rock-n-roll-racing",
  "shadow-dancer",
  "streets-of-rage-2",
  "streets-of-rage-3",
  "the-humans",
  "the-lost-vikings",
  "the-terminator",
  "wonder-boy-3-monster-lair",
];
const BY_TWEAK = ["crusader-of-centy walking"];

test("the games with six buttons of their own, and the tweaks that bring them", () => {
  assert.deepEqual(
    GAMES.filter((k) => k.game.sixButton)
      .map((k) => k.game.id)
      .sort(),
    OWN,
  );
  assert.deepEqual(
    GAMES.flatMap((k) => (k.game.houseRules ?? []).filter((r) => r.sixButton).map((r) => `${k.game.id} ${r.id}`)),
    BY_TWEAK,
  );
});

test("every game with its tweaks off has its own pad, keys and on-screen buttons, and no other game's tweaks change them", () => {
  const screen = SCREENS["phone, 4:3 picture"]!;
  const layouts = new Map([false, true].map((sixButton) => [sixButton, touchPage({ sixButton }, screen).layout()]));
  for (const { game } of GAMES) {
    const own = OWN.includes(game.id);
    const houseRules = game.houseRules ?? [];
    const settings: Record<string, string> = {};
    const { padGame, syncHouseRules } = tweakPatches({
      game,
      state: newPlayerState(),
      settings,
      houseRules,
      log: () => {},
      say: () => {},
    });
    const check = (six: boolean, when: string) => {
      const machine = new Genesis(new Uint8Array(0x400), { sixButton: game.sixButton });
      // The empty ROM fits no patch: with the tweaks off nothing is tried.
      if (when === "off") syncHouseRules(machine);
      if (when === "off") assert.deepEqual([machine.pads[0]!.sixButton, machine.pads[1]!.sixButton], [six, six], game.id);
      assert.equal(!!padGame.sixButton, six, `${game.id}, ${when}`);
      assert.deepEqual(touchPage(padGame, screen).layout(), layouts.get(six), `${game.id}, ${when}`);
    };
    check(own, "off");
    assert.equal(newKeyMap(!!game.sixButton).action("KeyA"), own ? "X" : "A", game.id);
    for (const rule of houseRules) settings[`house.${rule.id}`] = "on";
    check(own || BY_TWEAK.some((t) => t.startsWith(`${game.id} `)), "every tweak on");
  }
});

test("a tweak that needs X, Y or Z names a key and a button for one of them, all on places the game leaves free", () => {
  for (const { game } of GAMES) {
    const sixKeys = game.sixButton ? SIX_BUTTON_KEY_DEFAULTS : KEY_DEFAULTS;
    const shared = {
      pad: { ...PAD_DEFAULTS, ...game.defaultButtons?.pad },
      keys: { ...sixKeys, ...game.defaultButtons?.keys },
    };
    for (const rule of game.houseRules ?? []) {
      const where = `${game.id} ${rule.id}`;
      const own = { pad: rule.defaultButtons?.pad ?? {}, keys: rule.defaultButtons?.keys ?? {} };
      if (rule.sixButton && !game.sixButton)
        for (const places of [own.pad, own.keys])
          assert.ok(
            ["X", "Y", "Z"].some((b) => places[b]?.[0]),
            `${where} has a button`,
          );
      for (const column of ["pad", "keys"] as const) {
        const taken = Object.values(shared[column]).flat();
        for (const [action, codes] of Object.entries(own[column])) {
          assert.deepEqual(
            shared[column][action],
            codes.map(() => ""),
            `${where}: ${action} had nothing`,
          );
          for (const code of codes) assert.ok(!taken.includes(code) && !Object.hasOwn(PAD_RESERVED, code), `${where}: ${code} is free`);
        }
      }
      for (const [, button] of rule.hint.matchAll(/\{(\w*)\}/g)) assert.ok(own.pad[button!] && own.keys[button!], `${where}: {${button}}`);
    }
  }
});

test("the keys and buttons of every game are its own with its tweaks off, and with them on unless one needs X, Y or Z", (t) => {
  for (const { game } of GAMES) {
    const page = device(t).start(game);
    const before = JSON.stringify([page.keyMap.defaults, page.padMap.defaults]);
    const settings: Record<string, string> = {};
    const houseRules = game.houseRules ?? [];
    const { useTweaks } = page;
    const { syncTweakButtons } = tweakPatches({
      game,
      state: newPlayerState(),
      settings,
      houseRules,
      useTweaks,
      log: () => {},
      say: () => {},
    });
    const now = () => JSON.stringify([page.keyMap.defaults, page.padMap.defaults]);
    assert.equal(now(), before, game.id);
    for (const rule of houseRules) settings[`house.${rule.id}`] = "on";
    syncTweakButtons();
    assert.equal(
      now() !== before,
      BY_TWEAK.some((tweak) => tweak.startsWith(`${game.id} `)),
      game.id,
    );
    for (const rule of houseRules) settings[`house.${rule.id}`] = "off";
    syncTweakButtons();
    assert.equal(now(), before, game.id);
  }
});
