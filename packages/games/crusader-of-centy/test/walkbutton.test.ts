// The Walking speed Tweak by the free face button (controller button 3) and by F, through the
// player's own mapping, with nothing set up: scripted presses, on the running game from the
// private town states.

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { versionRegister } from "../../../machine/src/game.ts";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { newPlayerState } from "../../../player/state.ts";
import { device, hands } from "../../../player/test/device.ts";
import { tweakPatches } from "../../../player/tweakpatch.ts";
import { tweakHint } from "../../../player/tweaks.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { localPath, MAIN } from "../../shared/localdata.ts";
import { game, region } from "../module.ts";

/** The game on a device where nothing was set up, with a controller and a keyboard in the player's hands. */
function player(t: TestContext, rom: Uint8Array | null = null) {
  const page = device(t).start(game);
  const settings: Record<string, string> = {};
  const houseRules = game.houseRules!;
  const state = { ...newPlayerState(), rom };
  const { useTweaks } = page;
  const tweaks = tweakPatches({ game, state, settings, houseRules, useTweaks, log: () => {}, say: () => {} });
  const turn = (value: string) => {
    settings["house.walking"] = value;
    tweaks.syncTweakButtons();
  };
  return { ...page, ...tweaks, ...hands(t, game, page), turn };
}

test("what each controller button and key gives: with the Tweak on X is added on the free face button and F, and nothing else differs", (t) => {
  const p = player(t);
  const buttons = Array.from({ length: 16 }, (_, i) => i).filter((i) => i !== 8); // Select opens the menu
  const keys = [..."ABCDEFGHIJKLNOQRSTUVWXYZ"].map((c) => `Key${c}`).concat("Space", "Enter", "ArrowLeft", "ShiftLeft");
  const given = () => {
    const out: Record<string, number> = {};
    for (const i of buttons) {
      p.hold([i]);
      out[i] = p.frame();
      p.hold([]);
      p.frame();
    }
    for (const code of keys) {
      p.key("keydown", code);
      out[code] = p.frame();
      p.key("keyup", code);
      p.frame();
      p.frame();
    }
    return out;
  };
  const never = given();
  assert.deepEqual([never[3], never.KeyF], [0, 0]);
  p.turn("on");
  assert.deepEqual(given(), { ...never, 3: buttonMask("X"), KeyF: buttonMask("X") });
  p.turn("off");
  assert.deepEqual(given(), never);
});

test("the Tweak's hint names the button and the key", (t) => {
  const p = player(t);
  const hint = (by: "pad" | "keys") => tweakHint(game.houseRules![0]!, p.keyMap, p.padMap, by);
  for (const value of ["off", "on"]) {
    p.turn(value);
    assert.match(hint("pad"), /^Hold Y to walk faster on plain ground\./);
    assert.match(hint("keys"), /^Hold F \(on a controller, Y\) to walk faster on plain ground\./);
  }
});

const dir = join(MAIN, "genesis-roms", "Crusader of Centy");
const copies = (existsSync(dir) ? readdirSync(dir) : [])
  .filter((n) => /\.(gen|md|bin|smd)$/i.test(n))
  .map((n) => cartridgeImage(new Uint8Array(readFileSync(join(dir, n)))))
  .map((rom) => ({ rom, id: game.identify(rom) }))
  .filter((c) => c.id.support === "supported");

for (const { rom, id } of copies) {
  const path = localPath(`states/crusader-of-centy/town-${id.crc32}.state`);
  test(`${id.version} ${id.crc32}: the face button or F held walks fast with the Tweak on, and as the original with it off`, {
    skip: !existsSync(path),
  }, (t) => {
    const p = player(t, rom);
    const m = new Genesis(rom, { version: versionRegister(region(rom)), sound: true, battery: true, sixButton: game.sixButton });
    const start = decodeState(new Uint8Array(readFileSync(path))) as MachineState;
    /** Pixels walked in `n` frames as the player runs them. */
    const walk = (n: number) => {
      const from = u16(m.ram, 0xac12);
      for (let i = 0; i < n; i++) {
        p.syncHouseRules(m);
        m.setButtons(0, p.frame());
        m.runFrame();
      }
      return Math.abs(u16(m.ram, 0xac12) - from);
    };
    const LEFT = 14;
    const again = () => {
      p.hold([]);
      for (let i = 0; i < 3; i++) p.frame();
      m.restore(start);
    };
    const by = {
      button: (down: boolean) => p.hold(down ? [LEFT, 3] : [LEFT]),
      key: (down: boolean) => {
        p.hold([LEFT]);
        p.key(down ? "keydown" : "keyup", "KeyF");
      },
    };
    p.hold([LEFT]);
    m.restore(start);
    const normal = walk(40);
    assert.ok(normal >= 70, `${normal} pixels`);
    for (const [name, press] of Object.entries(by)) {
      const walked: Record<string, number> = {};
      for (const value of ["off", "on", "off again"]) {
        p.turn(value.slice(0, 3).trim());
        again();
        press(true);
        walked[value] = walk(40);
        press(false);
      }
      assert.deepEqual([walked.off, walked["off again"]], [normal, normal], name);
      assert.ok(walked.on! > normal * 1.6, `${name}: ${walked.on} against ${normal}`);
    }
    // Switched while the button is held, in the middle of a walk.
    again();
    p.hold([LEFT, 3]);
    walk(8);
    p.turn("on");
    walk(2);
    const fast = walk(8);
    p.turn("off");
    walk(2);
    const slow = walk(8);
    assert.ok(fast > slow * 1.5, `${fast} then ${slow}`);
  });
}
