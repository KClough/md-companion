// Buck Rogers in the registry: one game, the same identity as its catalogue line, panels and nothing that changes play.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buckRogers } from "../../catalogue/games.ts";
import { ALL_GAMES, CATALOGUE, GAMES, hasOwnFeatures, namedByProduct } from "../../index.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";

test("listed once, as a module, under the name and save identity it had in the catalogue", () => {
  const listed = ALL_GAMES.filter((g) => g.game.id === "buck-rogers");
  assert.equal(listed.length, 1);
  assert.equal(listed[0].game, game);
  assert.ok(GAMES.includes(listed[0]));
  assert.ok(!CATALOGUE.some((g) => g.game.id === game.id));
  assert.ok(namedByProduct(listed[0]));
  assert.ok(hasOwnFeatures(listed[0]));
  assert.equal(listed[0].pagePanels, pagePanels);
  // Everything a save file is named and read by is the catalogue line's own.
  const { watch, ...rest } = game;
  assert.equal(typeof watch, "function");
  assert.deepEqual(rest, buckRogers);
});

test("no Tweak and no wide view", () => {
  assert.equal(game.wideView, undefined);
  assert.equal(game.houseRules, undefined);
  assert.equal(game.rightStick, undefined);
});
