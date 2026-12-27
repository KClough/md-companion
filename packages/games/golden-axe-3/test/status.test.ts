import assert from "node:assert/strict";
import { test } from "node:test";
import { spellWords } from "../../shared/axepages.ts";
import { status } from "../status.ts";

test("Status places foes from the camera and says what a cast takes and uses", () => {
  const ram = new Uint8Array(65536);
  const word = (at: number, value: number) => ram.set([value >> 8, value & 255], at);
  word(0xdcac, 4);
  word(0xc776, 10);
  word(0xdca4, 470);
  ram[0xc7a4] = 3;
  ram[0xc8e4] = 4;
  ram[0xcbc4] = 17;
  ram[0xcbc4 + 0x142] = 10;
  word(0xcbc4 + 0x2e, 669);
  const view = status(ram)!;
  assert.deepEqual([view.stageName, view.stage, view.stages], ["6A", 6, 8]);
  assert.deepEqual(view.foes, [{ id: "1:17", left: 10, x: 199, z: 0 }]);
  assert.deepEqual(spellWords(view.players[0]), ["Cast now: each foe loses 16", "That cast uses 3.", "Stronger at 6: loses 32"]);
  word(0xc776, 13);
  assert.equal(status(ram), null);
});
