// The choices that last: what the cartridge says of promotions and the blacksmith (needs a ROM in the
// library, else skipped), and which step and which finds the progress flags lead to.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finds, forgedFor, grown, waysUp } from "../guide.ts";
import { itemInfo } from "../romdata.ts";
import { FLAG_BYTES, HINTS, hintsNow, recruitsNow, stepNow } from "../story.ts";
import { panelFor, sceneOf } from "../panels.ts";
import { romFile } from "../tools/harness.ts";

const file = romFile();
const rom = file ? new Uint8Array(readFileSync(file)) : null;
const skip = rom ? false : "needs the ROM";

/** Progress flags as the page gets them. */
const flags = (...set: number[]): string => {
  const b = new Uint8Array(FLAG_BYTES);
  for (const n of set) b[n >> 3] |= 0x80 >> (n & 7);
  return Buffer.from(b).toString("hex");
};

test("the step after the last one done, and nothing before the game says so", () => {
  assert.equal(stepNow(flags())?.done, 600);
  assert.equal(stepNow(flags(600, 608, 501))?.done, 610);
  assert.equal(stepNow(flags(600, 507))?.done, 700, "a step missed on the way does not hold the goal back");
  assert.equal(stepNow(flags(543)), null, "the last battle ends it");
});

test("who and what can be found now: not before it can be reached, not once had or lost", () => {
  const ids = (f: string) => recruitsNow(f).map((r) => r.id);
  assert.deepEqual(ids(flags(600)), []);
  assert.deepEqual(ids(flags(505)), [6]);
  assert.deepEqual(ids(flags(505, 6)), []);
  assert.deepEqual(ids(flags(505, 507)), [], "lost with the town");
  const at = (f: string) => hintsNow(f).map((h) => h.flag);
  assert.ok(at(flags(608)).includes(132));
  assert.ok(!at(flags(608, 132)).includes(132));
  assert.ok(!at(flags(608, 700)).includes(132));
});

test("the priest brings the promotion page up only when somebody can be promoted", () => {
  const page = (scene: string, ready: boolean) => panelFor(sceneOf({ scene, battle: null, ready }));
  assert.equal(page("church (menu)", true), "promotion");
  assert.equal(page("church (menu)", false), "party");
  assert.equal(page("church (care)", true), "party");
  assert.equal(page("church (promotion, member)", false), "promotion");
  assert.equal(page("shop (blacksmith)", true), "items");
});

test("promotions, forged weapons and finds as the cartridge has them", { skip }, () => {
  // Knight: Paladin, or Pegasus Knight with the Pegasus Wing. A promoted class goes no further.
  assert.deepEqual(waysUp(rom!, 1), [
    { to: 13, item: null },
    { to: 14, item: 0x76 },
  ]);
  assert.deepEqual(waysUp(rom!, 13), []);
  assert.deepEqual(grown(rom!, 0, 0, [20, 8, 15, 14, 13], 5, 5), [20, 8, 15, 14, 13], "no level, no change");
  // A Bird Battler may be given a sword only the Hero can wear.
  const sword = forgedFor(rom!, 23).at(-1)!.item;
  assert.equal(((itemInfo(rom!, sword)?.classes ?? 0) >>> 23) & 1, 0);
  assert.deepEqual(forgedFor(rom!, 1), [], "not for those not promoted");
  const known = new Set(finds(rom!).map((f) => f.flag));
  assert.deepEqual(
    HINTS.filter((h) => !known.has(h.flag)),
    [],
    "every place told of has something in it",
  );
});
