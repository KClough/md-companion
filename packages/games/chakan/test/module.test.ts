import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFor } from "../../index.ts";
import { game } from "../module.ts";
import { rom } from "./play.ts";

test("The checked copy is known by the whole cartridge", { skip: !rom }, () => {
  assert.equal(game.identify(rom!).support, "supported");
  assert.equal(gameFor(rom!).known.game.id, "chakan");
  const other = rom!.slice();
  other[0x80000] ^= 1;
  assert.notEqual(game.identify(other).support, "supported");
});
