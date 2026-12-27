// What the player plays with is kept for the panels, and Kid Chameleon's Status names those buttons.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { GameModule } from "../../machine/src/game.ts";
import { buttonWords } from "../../games/kid-chameleon/companion/pagepanels.ts";
import { handsNow } from "../hands.ts";
import { device, hands } from "./device.ts";

test("the hands kept are those of the last button the game was given", (t) => {
  const game = { id: "g", title: "G" } as unknown as GameModule;
  const d = device(t);
  const h = hands(t, game, d.start(game));
  const words = () => buttonWords(0, handsNow());
  h.frame();
  assert.equal(handsNow(), "pad", "nothing pressed yet");
  h.key("keydown", "KeyX");
  h.frame();
  assert.equal(handsNow(), "keys");
  assert.deepEqual(words().slice(0, 3), ["Z", "X", "C"]);
  h.key("keyup", "KeyX");
  for (let i = 0; i < 5; i++) h.frame();
  h.hold([0]);
  h.frame();
  assert.equal(handsNow(), "pad");
  assert.deepEqual(words().slice(0, 3), ["X", "A", "B"]);
  assert.deepEqual(buttonWords(1, "touch"), ["Run", "Move", "Jump", "Start"]);
});
