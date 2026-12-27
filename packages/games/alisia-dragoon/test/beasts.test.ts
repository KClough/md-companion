import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFor } from "../../index.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { game, mapButtons } from "../module.ts";
import { BEASTS, HARM, status } from "../status.ts";
import { buttons, power, rom } from "./play.ts";

/** Made-up work RAM: a new game in its first stage, the dragon out, and one find open beside the player. */
function memory(kind: number, change: (ram: Uint8Array) => void = () => {}): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const long = (at: number, v: number): void => new DataView(ram.buffer).setUint32(at, v);
  ram[0x0429] = 1;
  for (const at of [0x0006, 0x002a, 0x002e, 0x0032]) long(at, 12);
  for (let i = 0; i < 4; i++) {
    long(0xdbfa + i * 10, 12);
    long(0xdbfe + i * 10, 12);
    ram[0xdbfa + i * 10 + 9] = 16;
  }
  ram[0xb070] = 1;
  long(0xb076, 0x0e8a60);
  ram[0xb070 + 0x63] = kind;
  ram[0xb070 + 0x7e] = 4;
  ram[0xb070 + 0x7f] = 0x7d + kind;
  change(ram);
  return ram;
}
const says = (kind: number, change?: (ram: Uint8Array) => void): string | undefined => status(memory(kind, change))?.find?.effect;

test("A find says what it would change, and when it would be wasted", () => {
  assert.equal(says(0), "Level 1 → 2, harm 4 → 6");
  assert.equal(
    says(0, (ram) => (ram[0x1d] = 7)),
    "Your thunder is at its best",
  );
  assert.equal(says(1), "Life is full");
  assert.equal(
    says(2, (ram) => (ram[9] = 5)),
    "Life 1¼ → 2¼, of 3 → 4",
  );
  assert.equal(says(4), "Level 1 → 2, fireballs 1 → 2, life 3 → 4");
  assert.equal(says(6), "No beast has fallen");
  assert.equal(says(7), undefined);
  assert.equal(status(new Uint8Array(0x10000)), null);
});

test("The known copy, its harm table, and each beast called by its own button through the game’s own screen", { skip: !rom }, () => {
  assert.equal(gameFor(rom!).known.game.id, "alisia-dragoon");
  const other = rom!.slice();
  other[0x80000] ^= 1;
  assert.notEqual(game.identify(other).support, "supported");
  assert.deepEqual([...rom!.subarray(0x129e6, 0x129ee)], [...HARM]);

  const machine = power();
  for (let frame = 0; frame < 2300; frame++) {
    machine.setButtons(0, mapButtons(machine, buttons(frame)));
    machine.runFrame();
  }
  const out = (): string | undefined => status(machine.ram)?.beasts.find((b) => b.out)?.name;
  const press = (button: string): void => {
    for (let i = 0; i < 160; i++) {
      machine.setButtons(0, mapButtons(machine, i < 5 ? buttonMask(button) : 0));
      machine.runFrame();
    }
  };
  assert.equal(out(), BEASTS[0]);
  for (const [button, beast] of [
    ["Z", 2],
    ["Y", 1],
    ["Mode", 3],
    ["X", 0],
  ] as const) {
    press(button);
    assert.equal(out(), BEASTS[beast], button);
  }
  press("X");
  assert.equal(out(), undefined, "called again, it goes");
  const round = machine.ram[0x0f];
  machine.runFrame();
  machine.runFrame();
  assert.notEqual(machine.ram[0x0f], round, "the game goes on");
});
