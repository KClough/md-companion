// Streets of Rage 2: figures who stand across the old edge of the picture are whole, against the
// game's own drawing of them (see figures.ts of the first game). By buttons from power-on; skipped without the ROM.
// Spoilers: the button list plays into the game.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { game } from "../module.ts";
import { FIGURES_2, Figures } from "../../streets-of-rage/figures.ts";
import { GROW, assertWhole, frameButtons, margins, stateAt, verified } from "../../streets-of-rage/test/figures.ts";
import { cellEntry, romTables, wideView } from "../wideview.ts";

const copies = verified(game);
const buttons = frameButtons(JSON.parse(readFileSync(new URL("stages-us.json", import.meta.url), "utf8")).log);

test("Streets of Rage 2: the list routine is found in every verified copy", (t) => {
  if (copies.length === 0) return t.skip("no verified ROM found");
  for (const { name, rom } of copies) assert.ok(new Figures(new Genesis(rom, {}), FIGURES_2).start > 0, name);
});

test("Streets of Rage 2, US, Stage 1's bar: whole figures, and no red caps on the pillars", (t) => {
  const copy = copies.find((c) => c.name.startsWith("US"));
  if (!copy) return t.skip("no verified US ROM found");
  const { rom, version } = copy;
  const from = 10450;
  const state = stateAt(rom, version, buttons, from);
  const { start } = new Figures(new Genesis(rom, {}), FIGURES_2);
  // The hero himself stands across the edge.
  assertWhole(margins(rom, version, game, { start, words: [0xfc1a, 0xfc22], sign: -1 }, state, buttons.slice(from), GROW + 6));

  const wide = new Genesis(rom, { sound: true, version, render: drawWide });
  const view = wideView(wide);
  view.viewWidth = 480;
  wide.restore(state);
  for (let f = 0; f <= GROW; f++) {
    view.beforeFrame();
    wide.setButtons(0, buttons[from + f]);
    wide.runFrame();
  }
  let caps = 0;
  for (let x = 0; x < 128; x++) {
    if (cellEntry(rom, romTables(rom)!, wide.ram, 0, x, 4) === 0x810d) caps++;
    assert.notEqual(view.tile(0, x, 4), 0x810d, `column ${x}`);
  }
  assert.ok(caps > 0, "the map has them");
});
