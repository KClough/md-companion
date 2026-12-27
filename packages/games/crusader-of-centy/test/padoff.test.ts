// With the Walking speed Tweak off the player has the three-button pad this game always had: the
// same keys, the same on-screen buttons and the same answers when the game reads the pad.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { versionRegister } from "../../../machine/src/game.ts";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { newKeyMap } from "../../../player/controls.ts";
import { RewindHistory } from "../../../player/rewind.ts";
import { newPlayerState } from "../../../player/state.ts";
import { SCREENS, touchPage } from "../../../player/test/touchstub.ts";
import { tweakPatches } from "../../../player/tweakpatch.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { localPath, MAIN } from "../../shared/localdata.ts";
import { game, region } from "../module.ts";

test("the Tweak off: A, S and D are second keys for A, B and C", () => {
  const keys = newKeyMap(!!game.sixButton);
  assert.deepEqual(
    ["KeyA", "KeyS", "KeyD"].map((code) => keys.action(code)),
    ["A", "B", "C"],
  );
  assert.deepEqual(keys.differences(), {});
});

test("the Tweak off: the on-screen buttons are A, B and C, as large and in the same place as a three-button game's", () => {
  for (const [name, screen] of Object.entries(SCREENS)) {
    const now = touchPage(game, screen).layout();
    assert.equal(now.six, false, name);
    assert.deepEqual(now, touchPage({}, screen).layout(), name);
  }
});

test("the Tweak off: the pad answers as a three-button pad, whatever is held", () => {
  const made = (sixButton?: boolean) => new Genesis(new Uint8Array(0x200), { sixButton });
  const answers = (m: Genesis, held: number) => {
    m.setButtons(0, held);
    const pad = m.pads[0]!;
    pad.reset();
    return [false, true, false, true, false, true, false, true].map((high) => (pad.select(high), pad.pins()));
  };
  const [now, three] = [made(game.sixButton), made()];
  for (const held of [0, buttonMask("X"), buttonMask(["Left", "Y"]), buttonMask(["A", "Z", "Start"]), 0xfff])
    assert.deepEqual(answers(now, held), answers(three, held), held.toString(16));
});

const dir = join(MAIN, "genesis-roms", "Crusader of Centy");
const copies = (existsSync(dir) ? readdirSync(dir) : [])
  .filter((n) => /\.(gen|md|bin|smd)$/i.test(n))
  .map((n) => cartridgeImage(new Uint8Array(readFileSync(join(dir, n)))))
  .map((rom) => ({ rom, id: game.identify(rom) }))
  .filter((c) => c.id.support === "supported" && /^(US|Europe)$/.test(c.id.version ?? ""));

for (const { rom, id } of copies) {
  const path = localPath(`states/crusader-of-centy/town-${id.crc32}.state`);
  const setUp = () => {
    const settings: Record<string, string> = {};
    const parts = { game, state: { ...newPlayerState(), rom }, settings, houseRules: game.houseRules!, log: () => {}, say: () => {} };
    const { syncHouseRules } = tweakPatches(parts);
    const make = () => {
      const m = new Genesis(rom, { version: versionRegister(region(rom)), sound: true, battery: true, sixButton: game.sixButton });
      m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
      return m;
    };
    /** Frames as the player runs them: the tweaks as set, the buttons, the frame. Gives the pixels walked. */
    const run = (m: Genesis, buttons: Parameters<typeof buttonMask>[0], n: number) => {
      const from = u16(m.ram, 0xac12);
      for (let i = 0; i < n; i++) {
        syncHouseRules(m);
        m.setButtons(0, buttonMask(buttons));
        m.runFrame();
      }
      return Math.abs(u16(m.ram, 0xac12) - from);
    };
    return { settings, make, run };
  };
  const ram = (m: Genesis) => createHash("sha1").update(m.ram).digest("hex");

  test(`${id.version}: the Tweak never on is the game with a three-button pad, byte for byte, X held or not`, {
    skip: !existsSync(path),
  }, () => {
    const { settings, make, run } = setUp();
    settings["house.walking"] = "off";
    const [now, plain] = [make(), make()];
    for (const buttons of [["Left"], ["Left", "X"], ["Up", "Y"], [], ["A", "Z"], ["Right", "Mode"]] as const)
      for (let i = 0; i < 20; i++) {
        run(now, [...buttons], 1);
        plain.pads[0]!.sixButton = false;
        plain.setButtons(0, buttonMask([...buttons]));
        plain.runFrame();
        assert.equal(ram(now), ram(plain), `${buttons} ${i}`);
        assert.equal(now.cpu.cycles, plain.cpu.cycles);
      }
  });

  test(`${id.version}: switched while walking with X held, by a saved state from either side, and by rewinding past the switch`, {
    skip: !existsSync(path),
  }, () => {
    const { settings, make, run } = setUp();
    const set = (value: string) => {
      settings["house.walking"] = value;
    };
    const m = make();
    const walk = (buttons: Parameters<typeof run>[1]) => run(m, buttons, 8);
    run(m, ["Left"], 8);
    const slow = walk(["Left", "X"]);
    set("on");
    run(m, ["Left", "X"], 2);
    const fast = walk(["Left", "X"]);
    assert.ok(fast > slow * 1.5, `${slow} then ${fast}`);
    assert.ok(Math.abs(walk(["Left"]) - slow) <= 1, "X let go");
    const madeOn = m.snapshot();
    set("off");
    run(m, ["Left", "X"], 2);
    assert.ok(Math.abs(walk(["Left", "X"]) - slow) <= 1, "off with X still held");
    const madeOff = m.snapshot();
    m.restore(madeOn);
    run(m, ["Left", "X"], 2);
    assert.ok(Math.abs(walk(["Left", "X"]) - slow) <= 1, "made on, loaded off");
    set("on");
    m.restore(madeOff);
    run(m, ["Left", "X"], 2);
    assert.ok(walk(["Left", "X"]) > slow * 1.5, "made off, loaded on");
    // Rewinding keeps the Tweak as it is set now, whatever it was then.
    const history = new RewindHistory(100);
    set("off");
    m.restore(madeOff);
    for (const value of ["off", "on"]) {
      set(value);
      for (let i = 0; i < 6; i++) {
        run(m, ["Right", "X"], 1);
        history.push(m.snapshot(), m.frame, "");
      }
    }
    for (let i = 0; i < 9; i++) assert.equal(history.stepBack(), true);
    const then = history.restore() as MachineState;
    // The hero turns round in these frames, so the two are measured against each other.
    const [on, off] = ["on", "off"].map((value) => {
      m.restore(then);
      set(value);
      return run(m, ["Left", "X"], 10);
    });
    assert.ok(on! > off! * 1.5, `rewound: ${on} on, ${off} off`);
  });
}
