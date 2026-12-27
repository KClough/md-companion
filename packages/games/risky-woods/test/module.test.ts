import assert from "node:assert/strict";
import { test } from "node:test";
import { game } from "../module.ts";

test("Risky Woods is identified by the complete cartridge", () => {
  assert.equal(game.title, "Risky Woods");
  assert.equal(game.id, "risky-woods");
  const unrelated = new Uint8Array(0x100000);
  unrelated.set(new TextEncoder().encode("GM T-50466 -00"), 0x180);
  assert.equal(game.identify(unrelated).support, "not-this-game");
});
