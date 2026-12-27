// Ecco: The Tides of Time: marks and clues belong to a playthrough, not to the device. Without a
// game file, on made-up memory: the watcher gives every game begun from the bay (a new game or a
// password) a playthrough name of its own and never does so after a loaded position; the page
// keeps each playthrough's marks apart, shows a saved position its own, shows what an earlier
// version kept only to a playthrough from before, and forgets a level when asked. The same on the
// running game is test/playthrough-route.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { OWN_PLAY } from "../glyphs.ts";
import { rememberedLine, shownMarks } from "../companion/guide.ts";
import type { GuideView, TidesViews } from "../companion/guide.ts";
import { CONFIRM_FORGET_LABEL, FORGET_LABEL, cluesPanel } from "../companion/cluespanel.ts";
import { readRecord, recordNames } from "../companion/kept.ts";
import { bytes, fed, madeRam, madeRom, open, record, testStore } from "./made.ts";
import type { Page } from "./made.ts";
import { Part, SIZE, TOOLS, withPage } from "./standin.ts";

/** A tag as the app itself names a playthrough: the time in hex and a random part. */
const APP_TAG = "6770a1b2c3d4e5";
const lists = (events: HookEvent[]) => events.filter((e) => e.kind === "ecco2_glyphs").map((e) => e.fields.tag);

test("every game begun from the bay gets a playthrough of its own; a loaded position keeps the one it brings", () => {
  const ram = madeRam(0);
  const f = fed(madeRom(), ram, APP_TAG);
  const frames = (n: number) => Array.from({ length: n }, () => f.frame()).flat();
  // Power-on, the title: the app's own name is replaced once by one of this game's.
  frames(20);
  assert.deepEqual(f.adopted, ["tides-test1"]);
  assert.ok(f.tag.startsWith(OWN_PLAY));
  // The title left alone plays a level by itself: no game was begun.
  ram[0xa7d0] = 0x0a;
  frames(20);
  ram[0xa7d0] = 0;
  frames(20);
  // The bay where a game is begun, then the way out to a new game: a new playthrough on that very frame.
  ram[0xa7d0] = 8;
  frames(20);
  assert.deepEqual(f.adopted, ["tides-test1"]);
  ram[0xa7d0] = 0xff;
  frames(1);
  assert.deepEqual(f.adopted, ["tides-test1", "tides-test2"]);
  ram[0xa7d0] = 0x0e;
  const first = frames(20);
  assert.deepEqual(lists(first).at(-1), "tides-test2", "the level's list names the playthrough");
  // From level to level, and a death in a level: the same playthrough.
  for (const level of [0xff, 9, 9, 0xff, 4]) {
    ram[0xa7d0] = level;
    frames(20);
  }
  assert.equal(f.adopted.length, 2);
  // Back to the bay and on to the password screen: another playthrough.
  for (const level of [0, 8]) {
    ram[0xa7d0] = level;
    frames(20);
  }
  ram[0xa7d0] = 0xfe;
  frames(20);
  ram[0xa7d0] = 9;
  frames(20);
  assert.deepEqual(f.adopted, ["tides-test1", "tides-test2", "tides-test3"]);

  // A loaded position brings its own name; nothing is adopted for it, whatever the level before was.
  ram[0xa7d0] = 8;
  frames(20);
  f.tag = "tides-saved";
  ram[0xa7d0] = 9;
  f.watch.reset();
  const after = frames(20);
  assert.equal(f.adopted.length, 3);
  assert.deepEqual(lists(after), ["tides-saved"], "the list comes again with the loaded position's name");
  // A position from an earlier version of the app, in a level: its name is kept as it is.
  f.tag = APP_TAG;
  f.watch.reset();
  assert.deepEqual(lists(frames(20)), [APP_TAG]);
  assert.equal(f.adopted.length, 3);
  // Rewound into the bay and out again: that is another start.
  ram[0xa7d0] = 8;
  f.watch.reset();
  frames(3);
  ram[0xa7d0] = 0xff;
  frames(2);
  assert.equal(f.adopted.length, 5, "the bay under an earlier name takes one of this game's, and the way out another");
});

test("an unknown cartridge is given no playthrough name and no event", () => {
  const ram = madeRam(8);
  const rom = madeRom();
  rom[0x9f19c] = 0x4e;
  const f = fed(rom, ram, APP_TAG);
  for (const level of [8, 0xff, 9]) {
    ram[0xa7d0] = level;
    for (let i = 0; i < 10; i++) f.frame();
  }
  assert.deepEqual(f.adopted, []);
  assert.equal(f.events.length, 0);
});

const ROWS = [
  [7, 2, 0, 192, 0, 112, 0],
  [9, 1, 1, 32, 0, 216, 0],
];
const list = (tag: string, key = "L"): HookEvent => ({
  frame: 0,
  kind: "ecco2_glyphs",
  fields: { key, count: "2", tag },
  data: Uint8Array.from(ROWS.flat()),
});
const met = (id: number, kind: string, key = "L"): HookEvent => ({
  frame: 0,
  kind: "ecco2_glyph",
  fields: { key, id: String(id), kind, seen: "1", met: "1" },
  data: new Uint8Array(0),
});
const heard = (n: number, at: string, key = "L"): HookEvent => ({
  frame: 0,
  kind: "ecco2_heard",
  fields: { key, n: String(n), at },
  data: new Uint8Array(0),
});
const marks = (o: Page) => shownMarks(o.views().guide, "met").map((m) => `${m.kind}${m.id}${m.met ? "+met" : ""}`);
const clues = (o: Page) => o.views().guide.clues.map((c) => c.n);

test("a new game shows none of another game's marks; a saved position shows its own again", async () => {
  const store = testStore();
  const o = await open(store);
  o.take(1, madeRam(), [list("tides-a")]);
  o.take(2, null, [met(7, "barrier"), heard(6, "10,10")]);
  o.act!({ type: "ecco2-pin" });
  assert.deepEqual([marks(o), clues(o), o.views().guide.pin], [["barrier7+met"], [6], { x: 300, y: 40 }]);
  // A new game on the same device, the same level.
  o.take(3, null, [list("tides-b")]);
  assert.deepEqual([marks(o), clues(o), o.views().guide.pin], [[], [], null]);
  o.take(4, null, [met(9, "key")]);
  assert.deepEqual(marks(o), ["key9+met"]);
  // A position saved in the first game, loaded.
  o.take(5, null, [list("tides-a")]);
  assert.deepEqual([marks(o), clues(o), o.views().guide.pin], [["barrier7+met"], [6], { x: 300, y: 40 }]);
  await o.settled();
  // Each playthrough has a record of its own, and another session finds both.
  assert.deepEqual([...store.data.keys()].sort(), [recordNames("tides-a")[0], recordNames("tides-b")[0]]);
  const later = await open(store);
  later.take(1, madeRam(), [list("tides-b")]);
  assert.deepEqual([marks(later), clues(later)], [["key9+met"], []]);
  later.take(2, null, [list("tides-a")]);
  assert.deepEqual([marks(later), clues(later)], [["barrier7+met"], [6]]);
  // A playthrough never met before starts with nothing.
  later.take(3, null, [list("tides-c")]);
  assert.deepEqual([marks(later), clues(later), later.views().guide.pin], [[], [], null]);
});

const EARLIER = '{"levels":[["L",{"seen":[7],"met":[7],"pin":{"x":5,"y":6},"heard":[{"n":6,"x":1,"y":2}]}]]}';

test("what an earlier version kept for the device goes to a playthrough from before, never to a game begun now", async () => {
  const was = bytes(EARLIER);
  const store = testStore({ "map-marks.json": was });
  const o = await open(store);
  // A game begun now.
  o.take(1, madeRam(), [list("tides-new")]);
  assert.deepEqual([marks(o), clues(o), o.views().guide.pin], [[], [], null]);
  // A position saved under an earlier version (the app's own name for its playthrough), and a host with no names.
  o.take(2, null, [list(APP_TAG)]);
  assert.deepEqual([marks(o), clues(o), o.views().guide.pin], [["barrier7+met"], [6], { x: 5, y: 6 }]);
  o.take(3, null, [list("")]);
  assert.deepEqual([marks(o), clues(o)], [["barrier7+met"], [6]]);
  await o.settled();
  assert.deepEqual(store.data.get("map-marks.json"), was, "never written");
});

test("Forget this level clears the level for this playthrough only, and it stays forgotten", async () => {
  const store = testStore({ "map-marks.json": bytes(EARLIER) });
  const o = await open(store);
  o.take(1, madeRam(), [list(APP_TAG)]);
  o.take(2, null, [met(9, "key"), heard(7, "20,20"), list(APP_TAG, "M"), met(7, "barrier", "M"), list("tides-other"), met(7, "barrier")]);
  o.take(3, null, [list(APP_TAG)]);
  assert.deepEqual(
    [marks(o), clues(o)],
    [
      ["barrier7+met", "key9+met"],
      [7, 6],
    ],
  );
  o.act!({ type: "ecco2-forget" });
  assert.deepEqual([marks(o), clues(o), o.views().guide.pin], [[], [], null]);
  await o.settled();
  // Another level of the same playthrough, and the same level of another, are as they were.
  o.take(4, null, [list(APP_TAG, "M")]);
  assert.deepEqual(marks(o), ["barrier7+met"]);
  o.take(5, null, [list("tides-other")]);
  assert.deepEqual(marks(o), ["barrier7+met"]);
  // Another session: still forgotten, though the earlier record still holds the level.
  const later = await open(store);
  later.take(1, madeRam(), [list(APP_TAG)]);
  assert.deepEqual([marks(later), clues(later), later.views().guide.pin], [[], [], null]);
  assert.equal(readRecord(store.data.get(recordNames(APP_TAG)[0])!)!.get("L")!.epoch, 1);
  // What Ecco meets again after it is marked again.
  later.take(2, null, [met(9, "key")]);
  assert.deepEqual(marks(later), ["key9+met"]);
});

test("a glyph met again is said again, so a forgotten level fills as Ecco swims it", () => {
  const ram = madeRam();
  const f = fed(madeRom(), ram, "tides-a");
  const seenIn = (events: HookEvent[]) => events.filter((e) => e.kind === "ecco2_glyph" && e.fields.seen === "1").length;
  const metIn = (events: HookEvent[]) => events.filter((e) => e.kind === "ecco2_glyph" && e.fields.met === "1").length;
  const run = (n: number) => Array.from({ length: n }, () => f.frame()).flat();
  run(10);
  // Barrier 7 on the picture and ringing to a song.
  const at = record(ram, 0, 0xa6c4a, 0x14, 7, 192, 112);
  ram[at + 0x15] = 0x28;
  const first = run(10);
  assert.deepEqual([seenIn(first), metIn(first)], [1, 1], "said once while it lasts");
  // Off the picture and silent, then on it and ringing again.
  ram[at + 0x25] = 0;
  ram[at + 0x24] = 0x10;
  ram[at + 0x15] = 0;
  assert.deepEqual([seenIn(run(10)), metIn(run(10))], [0, 0]);
  ram[at + 0x24] = 0;
  ram[at + 0x25] = 192;
  ram[at + 0x15] = 0x28;
  const again = run(10);
  assert.deepEqual([seenIn(again), metIn(again)], [1, 1]);
});

const GUIDE: GuideView = { key: "L", marks: [], keyHeld: false, lastAir: null, pin: null, at: null, clues: [] };

test("one plain line says what is remembered, and the Clues panel offers to forget the level", () => {
  assert.equal(rememberedLine({ ...GUIDE, remembered: { glyphs: 0, clues: 0, pin: false } }), "");
  assert.equal(rememberedLine(GUIDE), "");
  assert.equal(
    rememberedLine({ ...GUIDE, remembered: { glyphs: 2, clues: 1, pin: true } }),
    "Kept for this playthrough, in this level: 2 glyphs, 1 clue and your mark. A new game starts with none.",
  );
  assert.equal(
    rememberedLine({ ...GUIDE, remembered: { glyphs: 1, clues: 0, pin: false } }),
    "Kept for this playthrough, in this level: 1 glyph. A new game starts with none.",
  );
  assert.equal(
    rememberedLine({ ...GUIDE, remembered: { glyphs: 0, clues: 3, pin: false }, trouble: true }),
    "Kept for this playthrough, in this level: 3 clues. A new game starts with none. An older record could not be read; it was left as it is.",
  );
  withPage(null, () => {
    const asked: unknown[] = [];
    const tools = { ...TOOLS, act: (a: unknown) => void asked.push(a) } as unknown as PanelTools;
    const root = new Part();
    const view = (guide: GuideView): TidesViews => ({
      map: { on: true } as TidesViews["map"],
      status: { level: 9, name: "Two Tides", air: 1, health: 1 },
      guide,
    });
    const draw = (guide: GuideView) => cluesPanel.draw(root as unknown as HTMLElement, view(guide), SIZE, tools);
    // Nothing kept: no line and no button.
    draw({ ...GUIDE, remembered: { glyphs: 0, clues: 0, pin: false } });
    assert.equal(root.querySelector("button"), null);
    assert.equal(root.querySelector(".kept"), null);
    // Marks kept and no clue: the line and the button are there all the same.
    const some: GuideView = { ...GUIDE, remembered: { glyphs: 2, clues: 0, pin: true } };
    draw(some);
    assert.equal(root.querySelector(".line")!.textContent, rememberedLine(some));
    const button = root.querySelector("button")!;
    assert.equal(button.textContent, FORGET_LABEL);
    // One press asks, the second forgets: a stray touch loses nothing.
    button.onclick!();
    assert.deepEqual(asked, []);
    assert.equal(button.textContent, CONFIRM_FORGET_LABEL);
    button.onclick!();
    assert.deepEqual(asked, [{ type: "ecco2-forget" }]);
    // Drawn again for another state, the button asks afresh.
    draw({ ...some, remembered: { glyphs: 3, clues: 0, pin: true } });
    assert.equal(root.querySelector("button")!.textContent, FORGET_LABEL);
  });
});
