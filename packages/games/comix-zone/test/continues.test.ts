// This file holds spoilers: it plays parts of the written route by button presses.
//
// Continues, in the plain game and with the Tweak "Continues: More". A defeat is the route's
// step D1 (the hero's own dynamite and paper planes in the first panel); what the game does next
// is read by looking: a hook on the instruction that spends a continue and on each way out of it.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { REWIND_EVERY, RewindHistory } from "../../../player/rewind.ts";
import { Pilot } from "../bot/pilot.ts";
import { DEFEAT, DEFEAT_STEP, follow, PICK_UP } from "../bot/route.ts";
import { CONTINUES_MORE, MORE_CONTINUES } from "../houserules.ts";
import { continues, FULL_HEALTH, health, hero, itemSlots, panel } from "../memory.ts";
import { SITES } from "../sites.ts";
import { type Copy, copies, power } from "./copies.ts";

type State = ReturnType<Genesis["snapshot"]>;

/** What the game did with each defeat: the continues before and after, and which way it went. */
interface Spent {
  before: number;
  after: number;
  went: "again" | "over" | "";
}

function watchSpending(machine: Genesis, copy: Copy): Spent[] {
  const { spend } = SITES[copy.name];
  // `subq.b #1,(continues)` then `bpl.s`: straight on is the end of the game, the branch the page again.
  const over = spend.after + 2;
  const again = over + 0x1a;
  const spent: Spent[] = [];
  machine.onExec(spend.at, () => spent.push({ before: continues(machine.ram), after: NaN, went: "" }));
  machine.onExec(spend.after, () => {
    spent[spent.length - 1].after = continues(machine.ram);
  });
  machine.onExec(over, () => {
    const last = spent[spent.length - 1];
    if (last && !last.went) last.went = "over";
  });
  machine.onExec(again, () => {
    const last = spent[spent.length - 1];
    if (last && !last.went) last.went = "again";
  });
  return spent;
}

/** Presses nothing until the game has dealt with the defeat (the route's D2). */
function afterDefeat(pilot: Pilot, spent: Spent[], count: number): Spent {
  for (let f = 0; f < 2400 && !(spent.length === count && spent[count - 1].went); f++) pilot.frame();
  assert.equal(spent.length, count, "the game dealt with the defeat");
  return spent[count - 1];
}

/** Presses nothing until the page has started again after a continue. */
function pageAgain(pilot: Pilot): boolean {
  for (let f = 0; f < 2400; f++) {
    if (hero(pilot.ram) && health(pilot.ram) === FULL_HEALTH && panel(pilot.ram) === 0) {
      pilot.wait(300);
      return true;
    }
    pilot.frame();
  }
  return false;
}

function defeat(machine: Genesis, copy: Copy, pilot: Pilot, first: boolean): void {
  const steps = first ? DEFEAT : [PICK_UP, DEFEAT_STEP];
  const results = follow(machine, steps, { pilot });
  for (const r of results) assert.ok(r.ok, `${copy.name} step ${r.step}: ${r.note}`);
  assert.equal(results.length, steps.length, copy.name);
}

test("the plain game starts with no continue: the first defeat ends it, and a new game starts with none again", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const machine = power(copy);
    const spent = watchSpending(machine, copy);
    const pilot = new Pilot(machine);
    defeat(machine, copy, pilot, true);
    assert.equal(continues(machine.ram), 0, `${copy.name}: no continue in hand`);
    assert.deepEqual(afterDefeat(pilot, spent, 1), { before: 0, after: -1, went: "over" }, `${copy.name}: the game is over`);
    // Start again from the title: a new game, with none in hand.
    assert.ok(pilot.reachFirstPanel(9000), `${copy.name}: a new game reaches the first panel`);
    assert.equal(continues(machine.ram), 0, `${copy.name}: a new game starts with none`);
    assert.equal(spent.length, 1, copy.name);
  }
});

test("Continues: More starts a new game with three, spends one a defeat, and ends the game after the last", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const machine = power(copy);
    assert.equal(machine.applyPatch(CONTINUES_MORE(copy.rom)), "done", copy.name);
    const spent = watchSpending(machine, copy);
    const pilot = new Pilot(machine);
    for (let left = MORE_CONTINUES; left >= 0; left--) {
      defeat(machine, copy, pilot, left === MORE_CONTINUES);
      assert.equal(continues(machine.ram), left, `${copy.name}: continues in hand before the defeat`);
      const done = afterDefeat(pilot, spent, MORE_CONTINUES - left + 1);
      if (left === 0) {
        assert.deepEqual(done, { before: 0, after: -1, went: "over" }, `${copy.name}: the last continue is gone, the game is over`);
        break;
      }
      assert.deepEqual(done, { before: left, after: left - 1, went: "again" }, `${copy.name}: a continue is used`);
      // The page starts again: its first panel, a full bar, empty slots, the three things on the floor.
      assert.ok(pageAgain(pilot), `${copy.name}: the page starts again`);
      assert.deepEqual(itemSlots(machine.ram), [0, 0, 0], `${copy.name}: the item slots are empty`);
      assert.equal(pilot.floorItems().length, 3, `${copy.name}: the three things lie on the floor again`);
    }
    // A new game after the end has three again.
    assert.ok(pilot.reachFirstPanel(9000), `${copy.name}: a new game reaches the first panel`);
    assert.equal(continues(machine.ram), MORE_CONTINUES, `${copy.name}: a new game starts with three again`);
  }
});

test("continues in hand are kept by a saved state, a load and a rewind", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const machine = power(copy);
    const patch = CONTINUES_MORE(copy.rom);
    assert.equal(machine.applyPatch(patch), "done", copy.name);
    const spent = watchSpending(machine, copy);
    const pilot = new Pilot(machine);
    defeat(machine, copy, pilot, true);
    // The player's own rewind store, fed every other frame as the player feeds it, across the defeat.
    const history = new RewindHistory(4000);
    const before = machine.frame;
    pilot.onFrame = () => {
      if (machine.frame % REWIND_EVERY === 0) history.push(machine.snapshot(), machine.frame, "");
    };
    history.push(machine.snapshot(), machine.frame, "");
    assert.equal(afterDefeat(pilot, spent, 1).went, "again", copy.name);
    assert.ok(pageAgain(pilot), copy.name);
    pilot.onFrame = null;
    assert.equal(continues(machine.ram), MORE_CONTINUES - 1, `${copy.name}: two left after the first defeat`);
    const kept = machine.snapshot();

    // A second defeat, then the saved state loaded again: two in hand, and the next defeat uses one.
    defeat(machine, copy, pilot, false);
    assert.equal(afterDefeat(pilot, spent, 2).after, MORE_CONTINUES - 2, copy.name);
    machine.restore(kept);
    assert.equal(continues(machine.ram), MORE_CONTINUES - 1, `${copy.name}: the load gives back the saved count`);
    defeat(machine, copy, pilot, false);
    assert.deepEqual(afterDefeat(pilot, spent, 3), { before: 2, after: 1, went: "again" }, `${copy.name}: play goes on from the load`);

    // The same saved state in a machine without the Tweak: the continues already in hand stay.
    const plain = power(copy);
    plain.restore(kept as State);
    assert.equal(continues(plain.ram), MORE_CONTINUES - 1, `${copy.name}: a state keeps its continues with the Tweak off`);

    // Rewind to before the first defeat was dealt with: three in hand again.
    let steps = 0;
    while (history.stepBack()) steps++;
    assert.ok(steps > 100, `${copy.name}: the rewind store went back ${steps} steps`);
    machine.restore(history.restore() as State);
    assert.equal(machine.frame, before, `${copy.name}: back at the frame the rewind began`);
    assert.equal(continues(machine.ram), MORE_CONTINUES, `${copy.name}: three in hand before the defeat`);
    assert.ok(health(machine.ram) <= 0, `${copy.name}: and the hero is down again`);
    assert.deepEqual(
      afterDefeat(pilot, spent, 4),
      { before: 3, after: 2, went: "again" },
      `${copy.name}: the defeat plays out the same after the rewind`,
    );
  }
});
