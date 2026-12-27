import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberFull } from "../../shared/axepages.ts";
import { status } from "../status.ts";

test("A foe's strength is its bars, and its full is what it arrived with", () => {
  const ram = new Uint8Array(65536);
  ram[0x1fed] = 4;
  ram[0x880] = 3;
  ram[0x877] = 1;
  const foe = 0x93c;
  const set = (bars: number, points: number) => {
    ram[foe] = 7;
    ram[foe + 0x4a] = bars;
    ram[foe + 0x4b] = points;
  };
  const read = rememberFull(status);
  set(2, 6);
  // There already when first looked at: what it began with is not known.
  assert.equal(read(ram, 0)!.foes[0].full, undefined);
  ram[foe] = 0;
  read(ram, 6);
  set(2, 8);
  assert.equal(read(ram, 12)!.foes[0].full, 16);
  set(1, 8);
  assert.deepEqual([read(ram, 18)!.foes[0].left, read(ram, 24)!.foes[0].full], [8, 16]);
  // A jump in time, as when a position is loaded, forgets.
  assert.equal(read(ram, 6000)!.foes[0].full, undefined);
  assert.equal(status(ram)!.players[0].most, 5);
});
