// What the Weapons, Plan and Crew pages tell: the choice of weapon, the campaign codes, and campaign
// 1's tables at the start of its flight, reached by buttons (with a ROM in the library).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { Sheet } from "../../shared/sheet.ts";
import type { TacticsViews } from "../../desert-strike/companion/tacticspanels.ts";
import { drawCrew, drawPlan, drawWeapons } from "../../desert-strike/pages.ts";
import { shotsFor } from "../../desert-strike/tactics.ts";
import type { Gun } from "../../desert-strike/tactics.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { codeCampaign } from "../tactics.ts";

const found = findGames().find((g) => g.known.game.id === "jungle-strike");
const gun = (damage: number, mine = false): Gun => ({ name: "", damage, reload: 12, rounds: 9, mine });

test("the lightest weapon that does it in four shots, and a quarter of its bite in a danger zone", () => {
  const guns = [gun(5), gun(25), gun(100)];
  assert.deepEqual(shotsFor(100, guns, [1000, 60, 9], false), { needs: [20, 4, 1], best: 1 });
  assert.deepEqual(shotsFor(150, guns, [1000, 60, 9], false), { needs: [30, 6, 2], best: 2 });
  assert.deepEqual(shotsFor(150, guns, [1000, 60, 1], false).best, 1, "no rounds left for it");
  assert.deepEqual(shotsFor(100, guns, [1000, 60, 9], true), { needs: [100, 17, 4], best: 2 });
  assert.equal(shotsFor(400, guns, [1000, 60, 9], true).best, -1, "end the zone first");
  assert.equal(shotsFor(100, [gun(3), gun(1000, true)], [1000, 9], false).best, 0, "a mine is never the choice");
});

test("campaign 1 from the start: enemies, missions, what loses it, and the pages hold their taps", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(codeCampaign(rom, "WS6MHPZJFTZ"), 6);
  assert.equal(codeCampaign(rom, "WS6MHPZJFTW"), 0, "a wrong last letter");
  assert.equal(codeCampaign(rom, "00000000000"), 0);
  const m = new Genesis(rom);
  const press = (frames: number, held = 0) => {
    m.setButtons(0, held);
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  const kept: Record<string, unknown> = {};
  const logic = pagePanels.open!({ rom, kept: {}, keep: (name, value) => void (kept[name] = value) });
  const before = logic.observe(m.ram, 0) as TacticsViews;
  assert.equal(before.tactics!.on, false);
  assert.equal(before.tactics!.copilots.length, 5, "the crew can be compared before a flight");
  assert.equal(before.extras, undefined);
  press(1500);
  for (let n = 0; n < 20 && !(m.ram[0x29e9] === 0xff); n++) {
    press(10, buttonMask("Start"));
    press(590);
  }
  const v = logic.observe(m.ram, m.frame) as TacticsViews;
  const t = v.tactics!;
  assert.ok(t.on);
  const van = t.foes.find((f) => f.name === "Attack vans")!;
  assert.deepEqual([van.armour, van.hit, van.normal.needs], [100, 20, [20, 4, 1]]);
  const first = t.goals[0];
  assert.deepEqual([first.first, first.at.length], [true, 16], "16 things to shoot for the monuments");
  assert.ok(t.losses.length >= 10);
  assert.ok(t.fuel && t.fuelFor > 60 && t.fuelLow === 0);
  assert.deepEqual([t.seats, t.zones.length], [6, 0]);
  logic.act!({ plan: true });
  assert.equal((logic.observe(m.ram, m.frame) as TacticsViews).plan, true);
  assert.deepEqual(kept["tactics.json"], { plan: true, codes: [] });
  const shown = { foe: 0, zone: false, mission: 0 };
  for (const [w, h, unit] of [
    [1192, 792, 8.13],
    [440, 640, 4.2],
  ]) {
    const s = new Sheet(w, h);
    const extra = { plan: true, codes: [] };
    for (const taps of [drawWeapons(s, t, shown, 1000, unit), drawPlan(s, t, shown, extra, unit), drawCrew(s, t, extra, unit)])
      for (const { box: b } of taps) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h);
  }
});
