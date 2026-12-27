// Shinobi III: the cartridge is recognised by its header, and the registry offers it without changing what the other
// games return and ahead of its catalogue line.

import { test } from "node:test";
import assert from "node:assert/strict";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { GAMES, gameFor } from "../../index.ts";
import { FACTS, game, identify } from "../module.ts";

function invented(size: number, good: boolean, serial = "MK-1136       "): Uint8Array {
  const rom = new Uint8Array(size);
  const put = (at: number, t: string) => {
    for (let i = 0; i < t.length; i++) rom[at + i] = t.charCodeAt(i);
  };
  put(0x100, "SEGA GENESIS    ");
  put(0x180, serial);
  put(0x1f0, "U");
  const sum = computeChecksum(rom) ^ (good ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("the module names the game and recognises its cartridge by header", () => {
  assert.equal(game.id, "shinobi-iii");
  assert.equal(game.houseRules, undefined);
  assert.equal(Object.keys(FACTS.verified).length, 1);
  const known = identify(invented(FACTS.romSize, true));
  assert.equal(known.support, "known-unverified");
  assert.equal(identify(invented(FACTS.romSize, false)).support, "unsupported");
  assert.equal(identify(invented(FACTS.romSize, true, "GM MK-1303 -00")).support, "not-this-game");
  assert.equal(identify(new Uint8Array(0x400)).support, "not-this-game");
});

test("the registry offers it after the earlier modules, before its catalogue line", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at >= 4, "after the first three games and Gauntlet IV");
  assert.equal(GAMES[at].path, "packages/games/shinobi-3/module.ts");
  assert.equal(gameFor(invented(FACTS.romSize, true)).known.game.id, "shinobi-iii");
  assert.equal(gameFor(invented(0xc0000, true, "GM MK-1303 -00")).known.game.id, "phantasy-star-3");
});
