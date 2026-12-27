// This file holds spoilers: it plays parts of the written route by button presses.
//
// The Tweak "Damage from breaking objects": each check starts from a saved state of the plain
// journey, puts one setting's patch on (or none) and plays the same steps. Solid things must cost
// the full, half or no health; everything else must cost what it costs in the plain game.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { CAGE, CAGE_STAND, DRUM, Pilot } from "../bot/pilot.ts";
import { FIRST_PAGE, follow, part } from "../bot/route.ts";
import { OBJECT_DAMAGE_HALF, OBJECT_DAMAGE_NONE } from "../houserules.ts";
import { CONTROL, enemies, health, hero, MUTANT } from "../memory.ts";
import { type Copy, copies, power } from "./copies.ts";
import { branch, journey } from "./journey.ts";
import { type Entry, Ledger, plainCost } from "./ledger.ts";

interface Setting {
  name: string;
  patch(copy: Copy): RomPatch | null;
  /** What a solid thing costs under this setting, from what it costs in the plain game. */
  solid(plain: number): number;
}

const SETTINGS: Setting[] = [
  { name: "Normal", patch: () => null, solid: (plain) => plain },
  { name: "Half", patch: (copy) => OBJECT_DAMAGE_HALF(copy.rom), solid: (plain) => plain >> 1 },
  { name: "None", patch: (copy) => OBJECT_DAMAGE_NONE(copy.rom), solid: () => 0 },
];

const cost = (e: Entry) => e.before - e.after;
const onSolid = (e: Entry) => e.what === "landed" && e.kind >> 12 === 1;

/** Every attack that landed cost what the setting says: a solid thing its share, anything else the plain cost. */
function checkLanded(entries: Entry[], setting: Setting, where: string): void {
  for (const e of entries.filter((x) => x.what === "landed")) {
    const expected = onSolid(e) ? setting.solid(plainCost(e)) : plainCost(e);
    assert.equal(cost(e), expected, `${where}, frame ${e.frame}: strength ${e.strength} on kind ${e.kind.toString(16)}`);
  }
}

test("breaking the cage costs full, half or no health, and takes the same eight punches", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const plain = journey(copy);
    for (const setting of SETTINGS) {
      const where = `${copy.name}, ${setting.name}`;
      const b = branch(copy, plain, "8", setting.patch(copy));
      const before = health(b.machine.ram);
      const results = follow(b.machine, part(FIRST_PAGE, "9", "10"), { pilot: b.pilot, seen: b.seen });
      assert.deepEqual(
        results.map((r) => r.ok),
        [true, true],
        `${where}: steps 9 and 10`,
      );
      const hits = b.ledger.entries;
      assert.equal(hits.filter((e) => e.kind === CAGE).length, 8, `${where}: punches on the cage`);
      assert.equal(hits.filter((e) => e.kind === CAGE_STAND).length, 1, `${where}: punches on the stand`);
      assert.equal(hits.length, 9, `${where}: nothing else changed health`);
      checkLanded(hits, setting, where);
      assert.equal(before - health(b.machine.ram), 9 * setting.solid(8), `${where}: health spent on nine punches`);
    }
  }
});

test("an uppercut on the cage costs twice a punch: 16, 8 or nothing", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const plain = journey(copy);
    for (const setting of SETTINGS) {
      const where = `${copy.name}, ${setting.name}`;
      const b = branch(copy, plain, "8", setting.patch(copy));
      const cage = b.pilot.solid(CAGE);
      assert.ok(cage, `${where}: the cage stands`);
      b.pilot.walkTo(cage.x + 40, 8, 200);
      b.pilot.hold("Left", 2);
      b.pilot.hold("Up+A", 4);
      b.pilot.wait(60);
      assert.deepEqual(
        b.ledger.entries.map((e) => [e.what, e.kind, e.strength, cost(e)]),
        [["landed", CAGE, 0x10, setting.solid(16)]],
        `${where}: one uppercut`,
      );
    }
  }
});

test("the shoulder charge that breaks the drum costs full, half or nothing; the mutant behind it hurts as before", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const plain = journey(copy);
    for (const setting of SETTINGS) {
      const where = `${copy.name}, ${setting.name}`;
      const b = branch(copy, plain, "4", setting.patch(copy));
      const results = follow(b.machine, part(FIRST_PAGE, "5", "5"), { pilot: b.pilot, seen: b.seen });
      assert.ok(results[0].ok, `${where}: step 5, ${results[0].note}`);
      const drum = b.ledger.entries.filter((e) => e.kind === DRUM);
      assert.deepEqual(
        drum.map((e) => [e.strength, cost(e)]),
        [[0x100, setting.solid(0x20)]],
        `${where}: one charge breaks the drum`,
      );
      // Then no button until the mutant behind the drum has come over and landed a hit.
      for (let f = 0; f < 3000 && !b.ledger.entries.some((e) => e.what === "hurt"); f++) b.pilot.frame();
      const hurt = b.ledger.entries.filter((e) => e.what === "hurt");
      assert.deepEqual(
        hurt.map((e) => [e.kind, cost(e)]),
        [[MUTANT, 0x20]],
        `${where}: the mutant's hit`,
      );
      checkLanded(b.ledger.entries, setting, where);
    }
  }
});

test("a flame, a blast, the paper plane and the drink change health alike on every setting", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const plain = journey(copy);
    for (const setting of SETTINGS) {
      const where = `${copy.name}, ${setting.name}`;
      // The drum's flame: a jump at it from the left.
      const flame = branch(copy, plain, "4", setting.patch(copy));
      const drum = flame.pilot.solid(DRUM);
      assert.ok(drum, `${where}: the drum stands`);
      flame.pilot.walkTo(drum.x - 43, 12, 200);
      flame.pilot.hold("Right+B", 30);
      flame.pilot.wait(60);
      assert.deepEqual(
        flame.ledger.entries.map((e) => [e.what, e.kind, cost(e)]),
        [["hurt", DRUM, 96]],
        `${where}: the flame burns`,
      );

      // In the quiet panel: the dynamite's blast (Z, the third slot), standing beside it.
      const quiet = branch(copy, plain, "8", setting.patch(copy));
      quiet.pilot.tap("Z", 6, 300);
      assert.deepEqual(
        quiet.ledger.entries.map((e) => [e.what, cost(e)]),
        [["hurt", 512]],
        `${where}: the blast`,
      );
      // The iced tea (X, the first slot) gives half a bar back.
      const drunk = quiet.ledger.entries.length;
      quiet.pilot.tap("X", 6, 120);
      assert.deepEqual(
        quiet.ledger.entries.slice(drunk).map((e) => [e.what, cost(e)]),
        [["drink", -639]],
        `${where}: the drink`,
      );
      // The paper plane (the attack button held): two points of health a frame for ninety frames.
      const made = quiet.ledger.entries.length;
      quiet.pilot.hold("A", 130);
      const folding = quiet.ledger.entries.slice(made);
      assert.equal(folding.length, 90, `${where}: frames the plane takes health`);
      for (const e of folding) assert.deepEqual([e.what, cost(e)], ["plane", 2], `${where}: the plane`);
      // The plane flies to the panel's edge and back, and hurts the hero who stands in its way.
      const thrown = quiet.ledger.entries.length;
      quiet.pilot.wait(240);
      assert.deepEqual(
        quiet.ledger.entries.slice(thrown).map((e) => [e.what, cost(e)]),
        [["hurt", 256]],
        `${where}: the returning plane`,
      );
    }
  }
});

test("a special move that lands on an enemy keeps its cost on every setting", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    // From power-on: the Custom button becomes the shoulder smash in the game's own options.
    const start = power(copy);
    const pilot = new Pilot(start);
    pilot.chooseCustom(1, copy.name !== "us");
    assert.equal(start.ram[CONTROL[copy.name].custom], 1, `${copy.name}: Custom is the shoulder smash`);
    assert.ok(pilot.reachFirstPanel(), `${copy.name}: the first panel`);
    assert.ok(pilot.toPanel(1), `${copy.name}: the second panel`);
    const kept = start.snapshot();
    for (const setting of SETTINGS) {
      const where = `${copy.name}, ${setting.name}`;
      const machine = power(copy);
      machine.restore(kept);
      const patch = setting.patch(copy);
      if (patch) assert.equal(machine.applyPatch(patch), "done", where);
      const ledger = new Ledger(machine, copy.name);
      const p = new Pilot(machine);
      const smash = () => ledger.entries.find((e) => e.what === "landed" && e.kind === MUTANT && e.strength === 0x100 && !e.waived);
      for (let presses = 0; presses < 20 && !smash(); presses++) {
        const me = hero(machine.ram);
        const foe = enemies(machine.ram)[0];
        if (!me || !foe) {
          p.wait(30);
          continue;
        }
        p.walkTo(foe.x + (me.x > foe.x ? 40 : -40), 12, 120);
        p.hold(foe.x < me.x ? "Left" : "Right", 2);
        p.tap("C", 6, 40);
      }
      const landed = smash();
      assert.ok(landed, `${where}: the smash landed on the mutant`);
      assert.equal(cost(landed), 0x20, `${where}: its fixed cost`);
    }
  }
});
