// Warriors of the Eternal Sun: every saved state says which run of play it is from, so it gets that run's
// map and no other's, however alike the two are; and where the run is not on record it gets none, and the
// panel says so. Buttons from power-on; needs a ROM in the library.

import { test } from "node:test";
import assert from "node:assert/strict";
import { allSilverRooms, kingAndLaboratory, toHall, toSilverRooms } from "../bot/castle.ts";
import { partyView } from "../panels.ts";
import { momentOf, runOf } from "../watch.ts";
import { Live, found } from "./live.ts";
import type { Presses, Saved } from "./live.ts";

const skip = found ? false : "no ROM found";
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Everything of a game but the note: squares, journal, goals, pins. */
function all(live: Live) {
  const book = live.look();
  const out: string[] = [];
  for (const { key } of book.places) {
    live.logic.act!({ look: key });
    const sheet = live.look().sheet!;
    for (const q of sheet.squares) if (q.how === "walked" && key !== "land") out.push(`${key} ${q.x + sheet.left},${q.y + sheet.top}`);
    if (key === "land") out.push(`land ${sheet.walked}`);
    for (const p of sheet.pins) out.push(`pin ${key} ${p.x + sheet.left},${p.y + sheet.top} ${p.text}`);
  }
  live.logic.act!({ look: null });
  return { squares: out.sort(), journal: book.journal.map((j) => j.text), goals: book.goals.map((g) => `${g.done} ${g.text}`) };
}
/** The app opened on what was kept, and a state loaded. */
function open(kept: Live["kept"], state: Saved, options: { before?: boolean } = {}): Live {
  const live = new Live({ kept: copy(kept), rewind: true, ...options });
  live.press(5);
  live.restore(state);
  live.press(24);
  return live;
}
const some = (from: number, to: number): Presses => allSilverRooms.slice(from, to);

/** In the silver rooms, a little way in. */
function rooms(options: ConstructorParameters<typeof Live>[0] = {}): Live {
  const live = new Live({ rewind: true, ...options });
  live.play(toHall);
  live.play(toSilverRooms);
  live.play(some(0, 6));
  live.press(60);
  return live;
}

test("two walks from one state, both on record: each state gets its own map, whole, and no note", { skip }, () => {
  const start = rooms();
  const from = start.save();
  const one = open(start.kept, from);
  one.play(some(6, 16));
  one.press(50);
  const [s1, own1] = [one.save(), all(one)];
  // The same state opened a second time, on the same record.
  const two = open(one.kept, from);
  two.play(some(6, 10));
  two.press(400);
  const [s2, own2] = [two.save(), all(two)];
  assert.notDeepEqual(own1.squares, own2.squares);
  assert.equal(new Set([from, s1, s2].map((s) => runOf(s.tag)!.run)).size, 3);
  for (let i = 0; i < 2; i++)
    for (const [state, own] of [
      [s1, own1],
      [s2, own2],
    ] as const) {
      const live = open(two.kept, state);
      assert.deepEqual(all(live), own);
      assert.equal(live.look().partial, false);
      two.kept["record.json"] = live.kept["record.json"];
      two.kept["latest.json"] = live.kept["latest.json"];
    }
});

test("the save folder copied and played on two devices: a state of the other one's gets nothing, with the note", { skip }, () => {
  const start = rooms();
  const from = start.save();
  const here = open(start.kept, from);
  const there = open(start.kept, from);
  here.play(some(6, 12));
  there.play(some(6, 9));
  there.press(300);
  const [ours, theirs] = [here.save(), there.save()];
  const own = all(here);
  const other = open(here.kept, theirs);
  assert.equal(other.look().partial, true);
  assert.ok(all(other).squares.length <= 1, "only the square it stands on");
  // What was here before is still whole, there as well as here.
  for (const kept of [other.kept, here.kept]) {
    const back = open(kept, ours);
    assert.deepEqual([all(back), back.look().partial], [own, false]);
  }
  const both = open(other.kept, from);
  assert.equal(both.look().partial, false, "and the state both began from is on both records");
});

test("a state saved before the player gave tags keeps its map, and one its record has lost gets the note", { skip }, () => {
  const old = rooms({ before: true });
  old.play(some(6, 12));
  old.press(100);
  const state = old.save();
  assert.equal(runOf(state.tag), null);
  const own = all(old);
  const now = open(old.kept, state);
  assert.deepEqual([all(now), now.look().partial], [own, false]);
  const lost = open({}, state);
  assert.equal(lost.look().partial, true);
});

test("a state of today's, played on in the player as it was and brought back: what was walked there is not here, and the panel says so", {
  skip,
}, () => {
  const today = rooms();
  const at = all(today);
  const earlier = open({}, today.save(), { before: true });
  // Only a few steps, and more, and out and back to where it was.
  let steps = 6;
  for (const n of [1, 4]) {
    earlier.play(some(steps, steps + n));
    steps += n;
    const state = earlier.save();
    assert.equal(state.tag, today.save().tag);
    const back = open(today.kept, state);
    assert.equal(back.look().partial, true, `after ${n}`);
    const seen = all(back).squares;
    assert.ok(at.squares.every((q) => seen.includes(q)));
    assert.ok(seen.length <= at.squares.length + 1);
  }
});

test("pins, journal and goals come through a load, rewinds and a restart, once each", { skip }, () => {
  const live = new Live({ rewind: true });
  live.play(toHall);
  live.play(kingAndLaboratory);
  live.press(60);
  live.logic.act!({ look: "18" });
  const sheet = live.look().sheet!;
  const square = sheet.squares.find((q) => q.how === "walked")!;
  live.logic.act!({ pin: { place: "18", x: square.x + sheet.left, y: square.y + sheet.top, text: "Danger" } });
  live.press(60);
  const own = all(live);
  assert.ok(own.squares.some((q) => q.startsWith("pin")) && own.journal.length > 2 && own.goals.length > 0);
  const state = live.save();
  const same = (from: Live, what: string) => assert.deepEqual([all(from), from.look().partial], [own, false], what);
  live.press(120);
  for (let i = 0; i < 5; i++) {
    live.rewind(40);
    live.press(45);
    same(live, `rewind ${i}`);
  }
  live.restore(state);
  live.press(24);
  same(live, "a load");
  const again = open(live.kept, state);
  same(again, "a restart");
  again.rewind(10);
  again.press(20);
  same(again, "a restart and a rewind");
});

test("after Reset game the panel is empty until the next game begins, and the game left is still on record", { skip }, () => {
  const live = rooms();
  const [state, own] = [live.save(), all(live)];
  assert.ok(own.squares.length > 2);
  live.reset();
  let frames = 0;
  for (const [n, button] of toHall)
    for (let i = 0; i < n; i++) {
      live.press(1, button);
      if (!partyView(live.machine.ram).length) {
        frames++;
        const book = live.look();
        assert.deepEqual([book.on, book.sheet, book.journal, book.goals], [false, null, [], []], `frame ${live.machine.frame}`);
      }
    }
  assert.ok(frames > 1000, `${frames} frames without a party`);
  const now = all(live);
  assert.ok(now.squares.length === 1 && !now.journal.length && !live.look().partial, "the new party's own");
  live.restore(state);
  live.press(24);
  assert.deepEqual([all(live), live.look().partial], [own, false]);
});

test("the game itself runs the same, frame for frame, whether play gets tags or not", { skip }, () => {
  const [one, two] = [new Live(), new Live({ before: true })];
  let frames = 0;
  for (const [n, button] of [...toHall, ...toSilverRooms, ...allSilverRooms])
    for (let i = 0; i < n; i++) {
      one.press(1, button);
      two.press(1, button);
      frames++;
      if (Buffer.compare(one.machine.ram, two.machine.ram)) assert.fail(`work RAM differs at frame ${one.machine.frame}`);
    }
  assert.ok(frames > 3000);
  assert.equal(momentOf(one.machine.ram), momentOf(two.machine.ram));
});
