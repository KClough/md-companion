// The fight's figures, the way over the floors and what comes forward by itself, against a private
// cartridge and a position saved in a chance fight; skipped where they are absent.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { blowOf, fightView, foeOf, spellsView, toFell } from "../battle.ts";
import { GUIDE_FILE, openCompanion } from "../companion.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import type { Spot } from "../goals.ts";
import { floorsOf, marksOf, wayTo } from "../labyrinth.ts";

const found = findGames().find((g) => g.known.game.id === "shining-in-the-darkness");
const file = (name: string) => localPath(`states/shining-in-the-darkness/${name}.state`);
const skip = !found || !existsSync(found.path) || !existsSync(file("level-2-next")) ? "no cartridge or saved position" : false;
const rom = skip ? new Uint8Array(0) : cartridgeImage(new Uint8Array(readFileSync(found!.path)));
const ramOf = (name: string) => (decodeState(new Uint8Array(readFileSync(file(name)))) as MachineState).ram.slice();

test("a blow: half the attack less half the defence, a seventh either way", () => {
  assert.deepEqual(blowOf(23, 9), [5, 9]);
  assert.deepEqual(blowOf(10, 40), [0, 1]);
  assert.deepEqual(toFell(10, [5, 9]), [2, 2]);
  assert.deepEqual(toFell(3, [0, 1]), [3, Infinity]);
});

test("foes and a fight, from the cartridge's own records", { skip }, () => {
  const krab = foeOf(rom, 0x71)!;
  assert.deepEqual([krab.name, krab.hp, krab.attack, krab.defense], ["KAISERKRAB", 50, 63, 36]);
  assert.equal(foeOf(rom, 0x7c)!.regen, 100);

  const ram = ramOf("labyrinth-1-corridor");
  assert.equal(fightView(ram, rom), null, "none stands");
  // Made up from the figures of a chance fight on this floor: a pitworm, and a slimy ooze already gone.
  ram[0x1600] |= 4;
  ram.set([0x00, 0x01], 0x334a);
  ram.set([2, 0], 0x1259);
  ram.set([0, 0], 0x1263);
  ram.set([0x00, 0x0a, 0, 0, 0, 9, 0, 0x13, 0, 9, 0, 0], 0x34fc);
  ram[0x34fc + 0x1e] = 2;
  ram.fill(0, 0x351c, 0x35fc);
  ram.set([0, 23], 0x1554);
  ram.set([0, 12], 0x155a);
  ram.set([0, 0, 0, 0, 3], 0x1284);
  const v = fightView(ram, rom)!;
  assert.equal(v.run, 25);
  assert.equal(v.groups.length, 1);
  assert.deepEqual(
    [v.groups[0]!.name, v.groups[0]!.hp, v.groups[0]!.yours[0]!.harm, v.groups[0]!.its[0]],
    ["PITWORM", [10], [5, 9], [2, 4]],
  );
  assert.equal(pagePanels.temporary?.(openCompanion({ rom, kept: {}, keep() {} }).observe(ram, 1))?.id, "fight");
});

test("spells: who learns what, as the cartridge lists it", { skip }, () => {
  const [milo, pyra] = spellsView(ramOf("labyrinth-1-corridor"), rom)!;
  const when = (c: typeof milo, name: string, level: number) => c!.spells.find((s) => s.name === name && s.level === level);
  assert.equal(when(milo, "Burst", 1)!.when, "Level 14");
  assert.equal(when(pyra, "Heal", 1)!.when, "Level 8");
  assert.equal(when(pyra, "Heal", 3), undefined, "no one learns it");
  assert.equal(when(pyra, "Bolt", 4)!.mp, 40);
});

test("the way over the floors: from Level 1 to Dark Sol with every key, none without the trials", { skip }, () => {
  const ram = ramOf("labyrinth-1-corridor");
  const way = (...at: Spot) => wayTo(ram, rom, [at]);
  assert.ok(way(0, 11, 18), "the Kaiser Krab");
  assert.equal(way(0, 28, 26), null, "behind the Dwarf's Key door");
  assert.equal(way(1, 21, 21), null);
  ram[0x1600] |= 3;
  ram[0x1608] = 15;
  ram[0x163f] = 1 << 6;
  // The Dwarf's, the Rune and the Cell Key, the Mystic Rope and the Orb of Truth.
  [0x5f, 0x60, 0x62, 0x63, 0x70].forEach((id, i) => {
    ram[0x16fa + i * 2 + 1] = id;
  });
  ram[0x2f29] = 0;
  const floor = floorsOf(ram, rom)[0]!;
  ram[0x2f29] = 2;
  ram.set(floor, 0x400);
  for (const [at, first] of [
    [[9, 18, 3], "Strength"],
    [[11, 5, 26], "Courage"],
    [[8, 26, 19], "Truth"],
    [[5, 20, 13], "Wisdom"],
    [[4, 15, 12], "Level 2"],
  ] as [Spot, string][]) {
    const w = way(...at);
    assert.ok(w?.words.endsWith(first), `${at}: ${w?.words}`);
    for (const [i, p] of w!.path.entries()) if (i) assert.equal(Math.abs(p.x - w!.path[i - 1]!.x) + Math.abs(p.y - w!.path[i - 1]!.y), 1);
  }
  const stairs = marksOf(ram, rom, { names: true, walls: false, chests: "off" }).filter((m) => m.kind === "way");
  assert.ok(stairs.some((m) => m.x === 28 && m.y === 26 && m.words === "To Strength"));
  assert.ok(
    marksOf(ram, rom, { names: false, walls: false, chests: "what" }).some((m) => m.x === 30 && m.y === 16 && m.words === "Morningstar"),
  );
});

test("the first corridor gives nothing away, by map, letter or word", { skip }, () => {
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const ram = ramOf("labyrinth-1-corridor");
  const views = logic.observe(ram, 1);
  assert.equal(views.marks, undefined);
  assert.equal(views.way, undefined);
  assert.equal(views.back, undefined);
  assert.equal(views.party.goal, "");
  assert.equal(views.orders!.left, null);
  assert.equal(/[^ #.,d]/.exec(views.automap.cells), null, "walls, floor and the door the party came in by");
  assert.doesNotMatch(JSON.stringify(views), /Krab|Tortolyde|Doppler|Dark Knight|Dark Sol|False wall|Orb's wall|Dwarf's Key|Altar|Trial/);
});

test("what an earlier version kept open is open, and a tap is kept beside it", { skip }, () => {
  const kept: Record<string, unknown> = {};
  const ram = ramOf("labyrinth-1-corridor");
  const logic = openCompanion({
    rom,
    kept: { [GUIDE_FILE]: { places: true, chests: false } },
    keep: (name, value) => (kept[name] = value),
  });
  const views = logic.observe(ram, 1);
  assert.ok(views.marks!.length > 5);
  assert.ok(views.way!.path.length > 1);
  assert.equal(views.automap.unexplored, "hidden");
  logic.act?.({ guide: { goal: true, nonsense: 1 } });
  assert.match(logic.observe(ram, 2).party.goal, /Kaiser Krab/);
  assert.equal((kept[GUIDE_FILE] as { places?: boolean }).places, true);
  assert.equal((kept[GUIDE_FILE] as { goal?: boolean }).goal, true);
});
