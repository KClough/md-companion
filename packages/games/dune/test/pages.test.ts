// Dune's Build, Status, Goal and Rules pages: the figures from the cartridge's records and who beats
// whom as seen in the running game, the mission and the warnings from work RAM, and what a tap asks
// for. The parts that need the ROM or a saved state are skipped without them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { DunePanelObserver } from "../artmap.ts";
import type { DuneViews } from "../artmap.ts";
import { MENU_COLUMN, MENU_ITEMS, MENU_OPEN, MENU_ROW, readCatalogue } from "../build.ts";
import { duel, readFigures, shotsAMinute, turretOf } from "../figures.ts";
import { CLOCK, WarningWatch, readGoal } from "../mission.ts";
import { drawBuild } from "../companion/buildpanel.ts";
import { Paper, drawGoal, drawRules, enemyWords, goalWords, repairOf } from "../companion/pages.ts";
import type { Picks, Tap } from "../companion/pages.ts";
import { followed } from "../companion/pagepanels.ts";
import { drawStatus } from "../companion/statuspanel.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const file = (name: string) => localPath(`states/dune/${name}.state`);
const ram = (name: string) => (decodeState(new Uint8Array(readFileSync(file(name)))) as { ram: Uint8Array }).ram.slice();
const skip = !rom ? "no Dune ROM" : !existsSync(file("harkonnen-mission9")) ? "no saved state" : false;
const word = (r: Uint8Array, at: number, v: number) => ((r[at] = v >> 8), (r[at + 1] = v & 255));

const TANK = 9;
const PICKS: Picks = { item: -1, lit: -1, rule: "", enemy: false };
const paper = () => new Paper(1200, 800, 4, (s, px) => s.length * px * 0.7, true);
const words = (p: Paper) => p.ops.flatMap((o) => (o.op === "text" ? [o.text] : []));
const views = (r: Uint8Array): DuneViews => {
  const o = new DunePanelObserver(null, rom!);
  o.take(0, r, []);
  return o.views();
};

test("the figures beside a price, and one against one as the running game decided it", { skip }, () => {
  const f = readFigures(rom!, readCatalogue(rom!)!);
  const tank = f.units[TANK]!;
  assert.deepEqual([tank.price, tank.armour, tank.harm, tank.reach, tank.build, shotsAMinute(tank)], [300, 200, 38, 4, 8, 12]);
  const [trike, quad, siege, troopers] = [13, 15, 10, 3].map((t) => f.units[t]!) as [typeof tank, typeof tank, typeof tank, typeof tank];
  assert.equal(Math.round(trike.speed), Math.round(quad.speed));
  assert.deepEqual(duel(tank, quad), { shots: 4, wins: 1 });
  assert.equal(duel(siege, tank).wins, 1);
  assert.equal(duel(quad, trike).wins, 1);
  assert.equal(duel(troopers, tank).wins, -1);
  assert.equal(duel(tank, tank).wins, 0);
  const turret = turretOf(f.buildings[15]!)!;
  assert.equal(duel(siege, turret).wins, 1, "it outreaches the turret");
  assert.equal(duel(tank, turret).wins, -1);
  assert.equal(f.buildings[9]!.power, -100);
  assert.deepEqual(repairOf(f.buildings[9]!, 0.5), { cost: 90, seconds: 8 });
});

test("the mission: what it asks for, buildings left without the turrets, what the enemy brings", { skip }, () => {
  const cat = readCatalogue(rom!)!;
  const one = readGoal(ram("mission1-start"), cat);
  assert.deepEqual([one.mission, one.quota, one.credits, one.left], [1, 1000, 990, null]);
  assert.match(goalWords(one), /to 1000 by harvesting/);
  const five = readGoal(ram("atreides-mission5"), cat);
  assert.deepEqual([five.quota, five.left], [0, 14], "the game's own count: 22 with the 8 turrets");
  const nine = readGoal(ram("harkonnen-mission9"), cat);
  assert.equal(nine.left, 22);
  const said = enemyWords(nine).join(" ");
  assert.match(said, /^Emperor: 9 Siege Tanks, 6 Launchers, 3 squads of Troopers, 1 Sonic Tank, 10 rocket turrets\./);
  assert.match(said, /3 Tank factories/);
  assert.match(said, /On the way: 1 Launcher, 1 Siege Tank in 8 min;/);
  assert.match(said, /Help for you: 1 Launcher, 1 Devastator in 9 min;/);
});

test("warnings: a harvester that loses life, power, full silos; nothing on a quiet battlefield", { skip }, () => {
  const cat = readCatalogue(rom!)!;
  const r = ram("atreides-mission5");
  const watch = new WarningWatch();
  assert.deepEqual(watch.update(r, cat), []);
  // Made up: one of the Quads is a harvester, then it is hit.
  const at = 0x1000 + 27 * 0x8c;
  r[at + 2] = 16;
  assert.deepEqual(watch.update(r, cat), []);
  word(r, at + 0x12, 100);
  const hit = watch.update(r, cat);
  assert.deepEqual(
    hit.map((w) => w.text),
    ["Harvester under attack"],
  );
  assert.deepEqual([hit[0]!.x >> 5, hit[0]!.y >> 5], [r[at + 0xc], r[at + 0xa]]);
  const later = (r[CLOCK + 2]! << 8) | r[CLOCK + 3]!;
  word(r, CLOCK + 2, later + 601);
  assert.deepEqual(
    watch.update(r, cat).map((w) => w.text),
    ["Harvester stands still"],
    "the hit is told for ten seconds; then it has stood on guard for as long",
  );
  r[at + 0x54] = 5;
  const me = 0x4d10 + 0x46;
  word(r, me + 0x1a, 50);
  word(r, me + 0x1c, 80);
  assert.deepEqual(
    watch.update(r, cat).map((w) => w.id),
    ["power"],
  );
});

test("a price builds, a name only looks; the enemy's list and a warning's place are one tap", { skip }, () => {
  const r = ram("mission1-start");
  // A factory's menu as the game lays it out: Exit, Repair, Stop, Tank, Quad.
  r[MENU_OPEN] = 1;
  r.fill(0x80, MENU_ITEMS, MENU_ITEMS + 18);
  r.set([0xff, 0xfc, 0xfb, TANK, 15], MENU_ITEMS);
  r[MENU_COLUMN] = 0;
  r[MENU_ROW] = 1;
  r[0xbf85] = 4;
  const v = views(r);
  assert.equal(followed(v), "build");
  const p = paper();
  drawBuild(p, v, { ...PICKS });
  const taps = p.taps.map((t) => t.tap);
  const acts = taps.flatMap((t) => ("act" in t ? [t.act as { choose: { code: number } }] : [])).map((a) => a.choose.code);
  assert.deepEqual(acts.sort(), [TANK, 15, 0xfb, 0xfc, 0xff].sort());
  assert.ok(taps.some((t: Tap) => "pick" in t && t.pick.item === 15));
  const looked = paper();
  drawBuild(looked, v, { ...PICKS, item: 15, lit: TANK });
  assert.ok(
    words(looked).some((s) => /LEAVES 790/.test(s)),
    "990 credits less 200",
  );

  const goal = paper();
  const start = views(ram("mission1-start"));
  drawGoal(goal, start, { ...PICKS });
  assert.deepEqual(
    goal.taps.map((t) => t.tap),
    [{ pick: { enemy: true } }],
  );
  assert.ok(!words(goal).some((s) => /ORDOS/.test(s)), "the enemy stays untold until the tap");

  const status = paper();
  drawStatus(status, { ...start, warnings: [{ id: "worm1", text: "Sandworm near", help: "", x: 40, y: 72 }] });
  assert.deepEqual(status.taps[0]!.tap, { act: { jump: { x: 40, y: 72 } } });
  const rules = paper();
  drawRules(rules, start, { ...PICKS });
  assert.equal(rules.taps.length, 5);
});
