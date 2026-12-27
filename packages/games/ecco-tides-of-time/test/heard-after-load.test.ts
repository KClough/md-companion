// Ecco: The Tides of Time's Clues after a loaded position: a message the game shows on the very
// first frame after a load, before the watcher has looked at the level again, is filed under the
// level that is in memory now, never under the one before the load. Without a game file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { TALK } from "../glyphs.ts";
import { fed, madeRam, madeRom, open, testStore } from "./made.ts";

test("a message shown on the first frame after a load is filed under the loaded level", async () => {
  const ram = madeRam(9);
  const f = fed(madeRom(), ram, "tides-a");
  const page = await open(testStore());
  let n = 0;
  const frame = () => {
    const now = f.frame();
    page.take(++n, ram, now);
    return now;
  };
  for (let i = 0; i < 10; i++) frame();
  const before = page.views().guide.key;
  assert.ok(before);

  // A position in another level is loaded; on its first frame, inside the frame, the game shows message 6.
  ram[0xa7d0] = 4;
  ram.fill(0xff, 0x1000, 0x1010); // that level places nothing
  f.watch.reset();
  const sent = f.events.length;
  f.machine.cpu.r[3] = 6;
  f.machine.cpu.r[11] = 0;
  f.hooks.get(TALK)!(f.machine);
  const inFrame = f.events.slice(sent);
  // The frame ends; the app hands the page everything said during the frame and after it, in order.
  const after = f.frame();
  page.take(++n, ram, [...inFrame, ...after]);
  const heard = inFrame.find((e) => e.kind === "ecco2_heard");
  const lists = [...inFrame, ...after].filter((e) => e.kind === "ecco2_glyphs");
  assert.ok(heard, "the message is said");
  assert.equal(lists.length, 1, "the level's list is sent once");
  assert.notEqual(lists[0].fields.key, before);
  assert.equal(heard!.fields.key, lists[0].fields.key, "under the level in memory now");
  assert.ok(
    inFrame.indexOf(lists[0]) >= 0 && inFrame.indexOf(lists[0]) < inFrame.indexOf(heard!),
    "the list first, so the page knows the level",
  );

  // The page lists it in the loaded level, and the level before has nothing of it.
  assert.equal(page.views().guide.key, lists[0].fields.key);
  assert.deepEqual(
    page.views().guide.clues.map((c) => c.n),
    [6],
  );
  const g = lists[0];
  page.take(++n, null, [{ ...g, fields: { ...g.fields, key: before } }]);
  assert.deepEqual(page.views().guide.clues, []);
});

test("before the watcher has ever looked at a level, a message is not said", () => {
  const f = fed(madeRom(), madeRam(9), "tides-a");
  f.machine.cpu.r[3] = 6;
  f.hooks.get(TALK)!(f.machine);
  assert.deepEqual(f.events, []);
});
