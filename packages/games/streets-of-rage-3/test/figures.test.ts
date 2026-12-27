// Streets of Rage 3: figures who stand across the old edge of the picture are whole, against the
// game's own drawing of them (see figures.ts of the first game). By buttons from power-on; skipped without the ROM.
// Spoilers: the button list plays into the game.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { game } from "../module.ts";
import { FIGURES_3, Figures } from "../../streets-of-rage/figures.ts";
import { GROW, assertWhole, frameButtons, margins, stateAt, verified } from "../../streets-of-rage/test/figures.ts";
import { status } from "../status.ts";

const copies = verified(game);
const buttons = frameButtons(JSON.parse(readFileSync(new URL("stages-us.json", import.meta.url), "utf8")).log);

test("Streets of Rage 3: the list routine is found in every verified copy", (t) => {
  if (copies.length === 0) return t.skip("no verified ROM found");
  for (const { name, rom } of copies) assert.ok(new Figures(new Genesis(rom, {}), FIGURES_3).start > 0, name);
});

test("Streets of Rage 3, US, Stage 1's quay: whole figures, and the lives the counters show", (t) => {
  const copy = copies.find((c) => c.name.startsWith("US"));
  if (!copy) return t.skip("no verified US ROM found");
  const { rom, version } = copy;
  const from = 10450;
  const state = stateAt(rom, version, buttons, from);
  const { start } = new Figures(new Genesis(rom, {}), FIGURES_3);
  assertWhole(margins(rom, version, game, { start, words: [0xf710], sign: 1 }, state, buttons.slice(from), GROW + 6));
  // The counters say "x2" here.
  assert.equal(status(state.ram)?.lives, 2);
});
