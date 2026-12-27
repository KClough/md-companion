// This file holds spoilers: it plays the written route by button presses.

import assert from "node:assert/strict";
import { test } from "node:test";
import { CAGE, CAGE_STAND, DRUM } from "../bot/pilot.ts";
import { MUTANT } from "../memory.ts";
import { copies } from "./copies.ts";
import { journey } from "./journey.ts";
import { plainCost } from "./ledger.ts";

test("the written route is followed to its end on every release, and health changes by the game's own rules", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const { results, entries } = journey(copy);
    for (const r of results) assert.ok(r.ok, `${copy.name} step ${r.step}: ${r.note}`);
    assert.deepEqual(
      results.map((r) => r.step),
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
      copy.name,
    );
    // Every attack that landed cost what the routine says, and nothing else did.
    const landed = entries.filter((e) => e.what === "landed");
    for (const e of landed) {
      const cost = e.before - e.after;
      // The cost never takes the last $20 of health; the route stays far above that.
      assert.equal(cost, plainCost(e), `${copy.name} frame ${e.frame}: strength ${e.strength} on kind ${e.kind.toString(16)}`);
    }
    // The cage breaks at the eighth punch on every release, each costing its strength of 8; the
    // stand under it does not break and costs the same.
    const cage = landed.filter((e) => e.kind === CAGE);
    assert.equal(cage.length, 8, `${copy.name}: punches that landed on the cage`);
    for (const e of cage) assert.equal(e.before - e.after, 8, `${copy.name}: a punch on the cage`);
    const stand = landed.filter((e) => e.kind === CAGE_STAND);
    assert.deepEqual(
      stand.map((e) => e.before - e.after),
      [8],
      `${copy.name}: one punch on the stand`,
    );
    // One shoulder charge breaks the drum, at its fixed cost of $20.
    const drum = landed.filter((e) => e.kind === DRUM);
    assert.deepEqual(
      drum.map((e) => [e.strength, e.before - e.after]),
      [[0x100, 0x20]],
      `${copy.name}: the charge at the drum`,
    );
    // A hit on an enemy with an ordinary move is free.
    for (const e of landed.filter((x) => x.kind === MUTANT && x.strength !== 0x100)) assert.equal(e.before, e.after);
    // The mutants' own hits took health.
    const hurt = entries.filter((e) => e.what === "hurt");
    assert.ok(hurt.length >= 1, `${copy.name}: the enemies landed a hit`);
    for (const e of hurt) assert.ok(e.after < e.before, `${copy.name} frame ${e.frame}: a hit hurts`);
  }
});
