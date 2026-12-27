// Warriors of the Eternal Sun: going back in time never shows a map, a journal or goals that are not the
// party's own, and what was kept is never lost to a file this version cannot read. The first tests
// need no ROM; the last ones play the game by buttons.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { panelSetup } from "../../../standalone/pagehost.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import {
  allSilverRooms,
  firstLook,
  kingAndLaboratory,
  saveGame1,
  secondLook,
  titleLoadGame2,
  toHall,
  toSilverRooms,
} from "../bot/castle.ts";
import { MapBook, RECORD } from "../companion.ts";
import type { Book } from "../companion.ts";
import { goalsOf, journalOf } from "../guide.ts";
import { WALKING } from "../places.ts";
import { PlayRecord } from "../record.ts";
import { EVENT } from "../watch.ts";
import { Live, found } from "./live.ts";
import type { Presses, Saved } from "./live.ts";

const skip = found ? false : "no ROM found";
const event = (frame: number, kind: string, fields: Record<string, string>): HookEvent =>
  ({ frame, kind, fields, data: new Uint8Array(0) }) as HookEvent;
const squares = (r: PlayRecord) => [...r.line.places].map(([k, p]) => `${k}:${[...p.walked].join()}`).join(" ");

const walked = (r: PlayRecord) => [...(r.line.places.get("24")?.walked ?? [])];

/** A record fed by hand. */
function hand(record: { event(ev: HookEvent): void } = new PlayRecord()) {
  let frame = 0;
  const say = (did: string, fields: Record<string, string> = {}) =>
    record.event(event((frame += 60), EVENT, { did, place: "", ...fields }));
  return {
    say,
    step: (place: string, cell: number) =>
      say("step", { place, cell: String(cell), moment: `${place}:${cell}`, ...(place === "land" ? {} : { size: "16x16" }) }),
    power: (id: string) => {
      frame = 0;
      record.event(event(1, "campaign", { id }));
    },
    /** A saved state of a frame is loaded; the moment the watcher first tells of it. */
    back: (to: number, moment: string) => {
      frame = to;
      record.event(event(to, "jump", {}));
      record.event(event(to + 10, EVENT, { did: "here", place: "", moment }));
    },
    now: () => frame,
  };
}

test("a state whose moment is on no line played shows nothing of any of them", () => {
  const r = new PlayRecord();
  const p = hand(r);
  p.power("a");
  p.say("new");
  p.step("24", 1);
  const fork = p.now();
  p.step("24", 2);
  const mine = p.now();
  p.back(fork, "24:1");
  for (const cell of [30, 31, 32]) p.step("20", cell);
  p.say("heard", { who: "5" });
  p.back(mine, "24:2");
  assert.equal(squares(r), "24:1,2");
  // One step further than any line on record.
  p.back(mine, "24:3");
  assert.equal(squares(r), "");
  assert.deepEqual([journalOf(r.line, String), goalsOf(r.line), r.partial], [[], [], true]);
});

test("where two lines fit a state alike, only what they share is shown", () => {
  const r = new PlayRecord();
  const p = hand(r);
  p.power("a");
  p.say("new");
  p.step("24", 1);
  const fork = p.now();
  p.step("24", 2);
  p.step("24", 1);
  const mine = p.now();
  p.back(fork, "24:1");
  p.step("24", 50);
  p.step("24", 1);
  assert.equal(p.now(), mine);
  p.step("24", 51);
  p.back(mine, "24:1");
  assert.equal(squares(r), "24:1");
  assert.equal(r.partial, true);
});

test("a slot that still holds a save keeps its history, however often the others are saved", () => {
  const r = new PlayRecord();
  const p = hand(r);
  p.power("a");
  p.say("new");
  p.step("24", 7);
  p.say("saved", { slot: "3", sum: "old" });
  for (let i = 0; i < 300; i++) {
    p.step("20", i % 256);
    p.say("saved", { slot: String(i % 3), sum: `s${i}` });
  }
  assert.ok(r.save().saves.length <= 121, `${r.save().saves.length} saves kept`);
  const again = new PlayRecord();
  again.load(JSON.parse(JSON.stringify(r.save())));
  const q = hand(again);
  q.power("b");
  q.say("loaded", { slot: "3", sum: "old" });
  assert.equal(squares(again), "24:7");
  assert.equal(again.partial, false);
});

test("a state from a side path is found again after 1,000 later loads", () => {
  const r = new PlayRecord();
  const p = hand(r);
  p.power("a");
  p.say("new");
  p.step("20", 1);
  const fork = p.now();
  p.step("24", 9);
  p.back(fork, "20:1");
  for (let i = 2; i < 9; i++) p.step("20", i);
  const side = p.now();
  for (let i = 0; i < 1000; i++) {
    p.back(fork, "20:1");
    p.step("24", 5);
    p.step("24", 6);
  }
  p.back(side, "20:8");
  assert.equal(squares(r), "20:1,2,3,4,5,6,7,8");
  assert.equal(r.partial, false);
});

/** A record worth keeping, as this version writes it. */
function good() {
  const r = new PlayRecord();
  const p = hand(r);
  p.power("a");
  p.say("new");
  p.step("24", 122);
  p.say("found", { place: "24", cells: "122:16" });
  p.say("heard", { who: "5" });
  r.pin("24", 122, "Danger");
  p.say("saved", { slot: "0", sum: "x" });
  p.say("loaded", { slot: "0", sum: "x" });
  return JSON.parse(JSON.stringify(r.save()));
}
type Any = ReturnType<typeof good>;
const broken: Record<string, (k: Any) => unknown> = {
  "from a later version": (k) => ({ ...k, version: 2 }),
  nothing: () => null,
  "not a record": () => [1, 2],
  "no line played": (k) => ({ ...k, now: 99 }),
  "no slots": (k) => ({ ...k, slots: undefined }),
  "a stretch missing its entries": (k) => ({ ...k, stretches: [k.stretches[0], { ...k.stretches[1], entries: undefined }] }),
  "a stretch after itself": (k) => ({ ...k, stretches: [k.stretches[0], { ...k.stretches[1], after: [k.stretches[1].id, 0] }] }),
  "a stretch after one that is gone": (k) => ({ ...k, stretches: k.stretches.slice(1) }),
  "an empty save": (k) => ({ ...k, saves: [null] }),
  "an empty entry": (k) => entry(k, null),
  "an entry of a later kind": (k) => entry(k, { k: "trap", f: 1, place: "24", cell: 5 }),
  "an event of a later kind": (k) => entry(k, { k: "event", f: 1, id: "solved", what: "5", place: "24" }),
  "found without squares": (k) => entry(k, { k: "found", f: 1, place: "24" }),
  "a step without a place": (k) => entry(k, { k: "walk", f: 1, cell: 5 }),
  "a pin without words": (k) => entry(k, { k: "pin", f: 1, place: "24", cell: 5 }),
};
const entry = (k: Any, e: unknown) => ({ ...k, stretches: k.stretches.map((s: Any) => ({ ...s, entries: [...s.entries, e] })) });

/** The page's own store, in memory. */
function shelf(text: string) {
  const files = new Map<string, Uint8Array>([[RECORD, new TextEncoder().encode(text)]]);
  let warned = 0;
  return {
    text: () => new TextDecoder().decode(files.get(RECORD)),
    warned: () => warned,
    store: {
      get: async (k: string) => files.get(k) ?? null,
      set: async (k: string, v: Uint8Array) => void files.set(k, v),
      keys: async () => [...files.keys()],
      unreadable: () => void warned++,
    } as never,
  };
}

test("what was kept and cannot be read whole stays as it is, the panels go on and say so", async () => {
  const text = JSON.stringify(good());
  const half = text.slice(0, text.length >> 1);
  for (const [name, bad] of [
    ...Object.entries(broken).map(([n, f]) => [n, JSON.stringify(f(good()))]),
    ["half written", half],
    ["empty", ""],
  ]) {
    const { store, text: file, warned } = shelf(bad);
    const book = new MapBook(await panelSetup(store, null));
    const p = hand(book);
    p.power("b");
    p.say("new");
    p.say("here", { moment: "m" });
    p.step("20", 9);
    p.say("saved", { slot: "0", sum: "y" });
    const view = book.observe(new Uint8Array(0x10000), 100000);
    await null;
    assert.equal(file(), bad, `${name}: the file`);
    assert.deepEqual([view.on, view.sheet?.walked], [true, 1], `${name}: the panels go on`);
    assert.ok(view.unread || warned() === 1, `${name}: the player is told`);
  }
  // And one that can be read is read, and kept on.
  const { store, text: file, warned } = shelf(text);
  const book = new MapBook(await panelSetup(store, null));
  assert.equal(squares(book.record), "24:122");
  const p = hand(book);
  p.power("b");
  p.say("loaded", { slot: "0", sum: "x" });
  p.say("here", { moment: "m" });
  const view = book.observe(new Uint8Array(0x10000), 100000);
  assert.deepEqual([view.sheet?.walked, view.sheet?.pins.length, view.journal.length, view.unread, warned()], [1, 1, 2, false, 0]);
  await null;
  assert.notEqual(file(), text);
});

test("the panel says so when a part is not on record, and when what was kept could not be read", async () => {
  installDom();
  Object.defineProperty(El.prototype, "firstElementChild", {
    configurable: true,
    get(this: El) {
      return this.children[0] ?? null;
    },
  });
  (globalThis.document as unknown as Record<string, unknown>).activeElement = null;
  const { pagePanels } = await import("../companion/pagepanels.ts");
  const { store } = shelf(JSON.stringify({ version: 2 }));
  const book = new MapBook(await panelSetup(store, null));
  const p = hand(book);
  p.power("b");
  p.say("loaded", { slot: "0", sum: "x" });
  p.say("here", { moment: "m" });
  p.step("20", 9);
  const root = new El("div");
  const draw = (b: Book) =>
    pagePanels.panels
      .find((q) => q.id === "map")!
      .draw(root as unknown as HTMLElement, { party: [], map: null, book: b } as never, { width: 1000, height: 760, mm: 10 }, {
        store: null,
        act() {},
        redraw() {},
        show() {},
      } as PanelTools);
  const view = book.observe(new Uint8Array(0x10000), 100000);
  draw(view);
  assert.match(root.text(), /not on record/);
  assert.match(root.text(), /could not be read. It is left as it is/);
  draw({ ...view, partial: false, unread: false });
  assert.doesNotMatch(root.text(), /not on record|could not be read/);
});

test("closed on an autosave moments after going back, the record opens on that line and not on the one before", async () => {
  const { store } = shelf(JSON.stringify(good()));
  const open = async () => new MapBook(await panelSetup(store, null));
  const book = await open();
  const p = hand(book);
  p.power("b");
  p.say("new");
  p.step("24", 1);
  const fork = p.now();
  for (const cell of [2, 3, 4]) p.step("24", cell);
  book.observe(new Uint8Array(0x10000), p.now());
  p.back(fork, "24:1");
  p.step("24", 70);
  await null;
  // The app is gone before the last step is kept; the state is a little later still.
  const again = await open();
  hand(again).back(p.now() + 200, "24:71");
  const seen = squares(again.record);
  assert.ok(["24:1", "24:1,70"].includes(seen), seen);
  // Long after that, nothing says it is the same line.
  const last = await open();
  hand(last).back(p.now() + 90000, "24:72");
  assert.equal(squares(last.record), "");
});

test("closed while standing still just after going back, a line that passed the same spot is not taken for it", () => {
  const r = new PlayRecord();
  const p = hand(r);
  p.power("a");
  p.say("new");
  p.step("24", 1);
  const fork = p.now();
  p.step("24", 2);
  p.step("24", 1);
  const there = p.now() + 30;
  p.step("24", 3);
  p.back(fork, "24:1");
  const again = new PlayRecord();
  again.load(JSON.parse(JSON.stringify(r.save())));
  hand(again).back(there, "24:1");
  assert.equal(squares(again), "24:1");
});

test("after a restart a state is found on its own line, also when the line played last was almost as long", () => {
  const r = new PlayRecord();
  const p = hand(r);
  p.power("a");
  p.say("new");
  p.step("24", 1);
  const fork = p.now();
  for (let i = 2; i < 40; i++) p.step("24", i);
  const mine = p.now();
  p.back(fork, "24:1");
  for (let i = 100; i < 134; i++) p.step("24", i);
  const again = new PlayRecord();
  again.load(JSON.parse(JSON.stringify(r.save())));
  hand(again).back(mine, "24:39");
  assert.equal(walked(again).length, 39);
  assert.equal(again.partial, false);
});

// By buttons.

/** All there is to see of a game: the squares of every place, the journal, the goals. */
function all(live: Live) {
  const book = live.look();
  const cells: string[] = [];
  for (const { key } of book.places) {
    live.logic.act!({ look: key });
    const sheet = live.look().sheet!;
    for (const q of sheet.squares) if (q.how === "walked") cells.push(`${key} ${q.x + sheet.left},${q.y + sheet.top}`);
  }
  live.logic.act!({ look: null });
  return {
    on: book.on,
    partial: book.partial,
    cells: cells.sort(),
    journal: book.journal.map((j) => j.text),
    goals: live.look().goals.map((g) => g.text),
  };
}

/** Loads a state and holds a direction from the first frame: at no time is there a square, a line or a goal that is not the state's own or walked since. */
function backAndOn(live: Live, saved: Saved, own: ReturnType<typeof all>, held: string, wait: number, name: string) {
  live.restore(saved);
  live.press(wait);
  const from = live.told.length;
  let shown = 0;
  for (let i = 0; i < 40; i++) {
    live.press(2, held);
    const now = all(live);
    if (!now.on) continue;
    shown++;
    const since = live.told.slice(from).filter((t) => t.did === "step").length;
    const strange = now.cells.filter((c) => !own.cells.includes(c));
    assert.ok(strange.length <= since, `${name}, ${2 * i} frames on: not this game's: ${strange}`);
    assert.deepEqual(
      own.cells.filter((c) => !now.cells.includes(c)),
      [],
      `${name}: missing`,
    );
    assert.deepEqual([now.journal, now.goals, now.partial], [own.journal, own.goals, own.partial], name);
  }
  assert.ok(shown > 25, `${name}: shown ${shown} times of 40`);
}

test("a state loaded with a direction held shows its own path: below, above ground, after a pause and a restart", { skip }, () => {
  const live = new Live();
  live.play(toHall);
  const hall = live.save();
  live.play(toSilverRooms);
  live.play(allSilverRooms.slice(0, 30));
  const below = live.save();
  const belowOwn = all(live);
  live.restore(hall);
  live.press(20);
  live.play([
    [40, "Right"],
    [30, ""],
  ]);
  const above = live.save();
  const aboveOwn = all(live);
  // Another way, longer than both: the king, the shop and the laboratory.
  live.restore(hall);
  live.play(kingAndLaboratory);
  assert.ok(all(live).journal.length > 3);
  const kept = JSON.parse(JSON.stringify(live.kept));
  for (const wait of [0, 9]) {
    backAndOn(live, below, belowOwn, "Up", wait, `below, ${wait}`);
    backAndOn(live, above, aboveOwn, "Right", wait, `above, ${wait}`);
    for (const [saved, own, held] of [
      [below, belowOwn, "Up"],
      [above, aboveOwn, "Left"],
    ] as const) {
      const fresh = new Live({ kept: JSON.parse(JSON.stringify(kept)) });
      fresh.press(5);
      backAndOn(fresh, saved, own, held, wait, `after a restart, ${held}, ${wait}`);
    }
  }
});

test("a save made from a menu that was open in a loaded state is noticed", { skip }, () => {
  const live = new Live();
  for (const part of [toHall, toSilverRooms, firstLook, saveGame1]) live.play(part);
  let saved = false;
  const on: Presses = secondLook;
  for (let i = 0; i < on.length; i++) {
    live.play([on[i]]);
    // The menu is open and the last presses, which save, are still to come.
    if (saved || i !== on.length - 13) continue;
    assert.equal(live.machine.ram[WALKING], 0, "the menu is open");
    live.restore(live.save());
    saved = true;
  }
  const own = all(live);
  assert.ok(own.cells.filter((c) => c.startsWith("24 ")).length > 10);
  live.power();
  live.play(titleLoadGame2);
  assert.deepEqual(all(live), own);
});
