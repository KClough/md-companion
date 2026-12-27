import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFor } from "../../index.ts";
import { game } from "../module.ts";
import { copies } from "./play.ts";

test("Vectorman is known by the whole cartridge, not by its serial alone", () => {
  assert.equal(game.title, "Vectorman");
  const unrelated = new Uint8Array(0x200000);
  unrelated.set(new TextEncoder().encode("GM MK-1577 -00"), 0x180);
  assert.notEqual(game.identify(unrelated).support, "supported");
});

test("Every copy found is recognised, and none asks for a console of its own", { skip: copies.length === 0 }, () => {
  for (const { rom, sha1 } of copies) {
    assert.equal(game.identify(rom).support, "supported", sha1);
    assert.equal(gameFor(rom).known.game.id, "vectorman", sha1);
    assert.equal(game.region?.(rom), undefined, sha1);
  }
});
