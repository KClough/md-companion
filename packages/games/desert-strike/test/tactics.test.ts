// What the Weapons, Plan and Crew pages tell: the campaign codes, and campaign 1's tables at the
// start of its flight, reached by buttons (with a ROM in the library).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import type { TacticsViews } from "../companion/tacticspanels.ts";
import { desertCode } from "../tactics.ts";

const found = findGames().find((g) => g.known.game.id === "desert-strike");

test("campaign 1 from the start: codes, enemies, danger zones, missions and what loses it", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  // Three the game took, one whose score it refuses, one with a wrong last letter.
  assert.deepEqual(
    ["EMZRHJE", "TLAJOAZ", "BETBKLG", "VEEEEKF", "EMZRHJF"].map((c) => desertCode(rom, c)),
    [2, 3, 4, 0, 0],
  );
  const m = new Genesis(rom);
  const press = (frames: number, held = 0) => {
    m.setButtons(0, held);
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  const logic = pagePanels.open!({ rom, kept: {}, keep: () => {} });
  press(1500);
  for (let n = 0; n < 20 && m.ram[0x251d] !== 0xff; n++) {
    press(10, buttonMask("Start"));
    press(590);
  }
  const t = (logic.observe(m.ram, m.frame) as TacticsViews).tactics!;
  assert.ok(t.on);
  const vda = t.foes.find((f) => f.name === "VDA")!;
  assert.deepEqual([vda.armour, vda.hit, vda.normal.needs, vda.zone.needs], [100, 25, [34, 4, 1], [100, 17, 4]]);
  assert.deepEqual([t.zones.length, t.zoneKeys], [9, ["Radar site x2", "Enemy aircraft x2", "Power station"]]);
  assert.deepEqual([t.goals[0].first, t.goals[0].at.length, t.goals[4].waits], [true, 2, 4]);
  assert.deepEqual(t.losses, ["Landing zone", "Secret agent", "Enemy commander x2"]);
  assert.deepEqual([t.seats, t.mend, t.copilots[2].missing, t.code], [6, 150, true, null]);
  assert.ok(t.fuel && t.fuelFor > 60 && t.fuelLow === 0);
});
