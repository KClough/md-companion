// Streets of Rage: figures who stand across the old edge of the picture are whole, against the
// game's own drawing of them (see figures.ts). By buttons from power-on; skipped without the ROM.
// Spoilers: the button list plays into the game.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { game } from "../module.ts";
import { FIGURES_1, Figures } from "../figures.ts";
import { GROW, assertWhole, frameButtons, margins, stateAt, verified } from "./figures.ts";

const copies = verified(game);
const buttons = frameButtons(JSON.parse(readFileSync(new URL("round1.json", import.meta.url), "utf8")).log);

test("Streets of Rage: the list routine is found in every verified copy", (t) => {
  if (copies.length === 0) return t.skip("no verified ROM found");
  for (const { name, rom } of copies) assert.ok(new Figures(new Genesis(rom, {}), FIGURES_1).start > 0, name);
});

test("Streets of Rage, Round 1: whole figures past the old edge", (t) => {
  const copy = copies[0];
  if (!copy) return t.skip("no verified ROM found");
  // A fighter at the left; then the boss at the right, who had no head.
  for (const from of [8450, 10250]) {
    const state = stateAt(copy.rom, copy.version, buttons, from);
    assertWhole(margins(copy.rom, copy.version, game, { placed: 0xafca }, state, buttons.slice(from), GROW + 6));
  }
});
