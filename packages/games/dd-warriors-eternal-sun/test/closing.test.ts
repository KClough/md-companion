// Warriors of the Eternal Sun: the app closed at any moment, and the state of that moment loaded at
// the next opening. What was sure stays, what may be another walk's is left out, and the panel says
// that some may be missing when it may be and not otherwise. Then the two files a record is kept in.
// The first tests play the game by buttons from power-on and need a ROM in the library.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { panelSetup } from "../../../standalone/pagehost.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import { allSilverRooms, kingAndLaboratory, toHall, toSilverRooms } from "../bot/castle.ts";
import { MapBook } from "../companion.ts";
import type { Book } from "../companion.ts";
import { LAND_SIDE, stairsBy, whereIs } from "../places.ts";
import { PlayRecord } from "../record.ts";
import { EVENT, momentOf } from "../watch.ts";
import { Live, found } from "./live.ts";
import type { Presses, Saved } from "./live.ts";

const skip = found ? false : "no ROM found";
const flat = (presses: Presses) => presses.flatMap(([n, b]) => new Array<string>(n).fill(b));
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The squares and the journal on the line of play, and whether some may be missing. */
function all(live: Live) {
  const { record } = live.logic as unknown as { record?: PlayRecord };
  assert.equal(record, undefined, "read through the panel");
  const book = live.look();
  const cells: string[] = [];
  for (const { key } of book.places) {
    live.logic.act!({ look: key });
    const sheet = live.look().sheet!;
    for (const q of sheet.squares) if (q.how === "walked") cells.push(`${key} ${q.x + sheet.left},${q.y + sheet.top}`);
  }
  live.logic.act!({ look: null });
  return { cells: cells.sort(), journal: book.journal.map((j) => j.text), partial: book.partial };
}
type All = ReturnType<typeof all>;
const not = (a: string[], b: string[]) => a.filter((c) => !b.includes(c));

/** A new page on what was kept, with a state loaded and a little play. */
function reopen(kept: Record<string, unknown>, state: Saved, frames = 24, before = false): Live {
  const live = new Live({ kept: copy(kept), before });
  live.press(5);
  live.restore(state);
  live.press(frames);
  return live;
}

/** Closes the app on some frames of a way and opens it on the state of that frame. */
function closings(live: Live, way: string[], when: (frame: number, nowhere: boolean) => boolean) {
  const tried: { frame: number; own: All; now: All }[] = [];
  let own = all(live);
  way.forEach((b, i) => {
    const told = live.told.length;
    live.press(1, b);
    if (i % 4 === 3) live.look();
    if (live.told.slice(told).some((t) => t.did !== "moment")) own = all(live);
    if (!when(i, !whereIs(live.machine.ram))) return;
    const again = reopen(live.kept, live.save());
    // Nothing is shown while the party is on the stairs.
    for (let k = 0; k < 60 && !again.look().on; k++) again.press(2);
    const now = all(again);
    tried.push({ frame: live.machine.frame, own, now });
  });
  return tried;
}

function historyStays(tried: ReturnType<typeof closings>) {
  for (const { frame, own, now } of tried) {
    const missing = not(own.cells, now.cells);
    assert.ok(missing.length <= 2, `closed at ${frame}: ${missing.length} of ${own.cells.length} squares missing`);
    assert.ok(own.journal.length - now.journal.length <= 1, `closed at ${frame}: journal ${now.journal.length} of ${own.journal.length}`);
    // The square under the party may come in just then.
    assert.ok(not(now.cells, own.cells).length <= 1, `closed at ${frame}: not this walk's: ${not(now.cells, own.cells)}`);
    if (missing.length || now.journal.length < own.journal.length) assert.ok(now.partial, `closed at ${frame}: the panel says so`);
  }
}

test("closed on a stairway or just after it, the map, the journal and the goals up to there stay", { skip }, () => {
  for (const [way, from] of [
    [[...flat(toSilverRooms), ...flat(allSilverRooms.slice(0, 6))], 0],
    [flat(kingAndLaboratory), 1100],
  ] as const) {
    const live = new Live();
    live.play(toHall);
    live.press(30);
    live.play([...way.slice(0, from)].map((b) => [1, b] as const));
    let near = -99;
    const tried = closings(live, way.slice(from), (i, nowhere) => {
      if (nowhere) near = i;
      return nowhere ? i % 9 === 0 : i - near < 70 && i % 11 === 0;
    });
    assert.ok(tried.length >= 8, `${tried.length} closings`);
    historyStays(tried);
  }
});

test("the stairs above ground are read to the end of the cartridge's table", { skip }, () => {
  const { rom } = new Live();
  const land = Array.from({ length: LAND_SIDE * LAND_SIDE }, (_, i) => stairsBy(rom, i % LAND_SIDE, Math.floor(i / LAND_SIDE)));
  // The stairs in the hall, those to the dungeon, and the table's last.
  assert.deepEqual([stairsBy(rom, 53, 86), stairsBy(rom, 57, 79), stairsBy(rom, 18, 23)], [[24], [18], [37]]);
  assert.equal(new Set(land.flat()).size, 31);
});

test("closed anywhere on a walk, the panel says that some may be missing only where it may be", { skip }, () => {
  const live = new Live();
  live.play(toHall);
  live.press(30);
  const tried = closings(live, [...flat(toSilverRooms), ...flat(allSilverRooms.slice(0, 40))].slice(0, 2000), (i) => i % 37 === 36);
  assert.ok(tried.length > 30, `${tried.length} closings`);
  historyStays(tried);
  const says = tried.filter((t) => t.now.partial).length;
  assert.ok(says <= tried.length / 6, `${says} of ${tried.length} say so`);
});

/** The app closed on one walk as its party stands where that of a second walk from the same state stood in the same frame. */
function lookalikes(wait: number, options: { before?: boolean; lost?: boolean } = {}) {
  const { before = false, lost = false } = options;
  const start = new Live({ before });
  start.play(toHall);
  start.press(60);
  const state = start.save();
  const one = reopen(start.kept, state, 0, before);
  one.press(wait);
  one.press(72, "Right");
  for (let i = 0; i < 72; i++) {
    one.press(1, "Left");
    if (i % 4 === 3) one.look();
  }
  const own = all(one);
  const closed = one.save();
  const moment = momentOf(one.machine.ram);
  const two = reopen(lost ? start.kept : one.kept, state, 0, before);
  two.press(400);
  two.play([
    [72, "Down"],
    [72, "Up"],
    [20, "Right"],
    [30, "Left"],
    [wait + 144 - 400 - 194, ""],
  ]);
  assert.equal(two.machine.frame, one.machine.frame);
  assert.equal(momentOf(two.machine.ram), moment, "nothing tells the two apart");
  two.press(500);
  two.restore(closed);
  two.press(24);
  return { own, now: all(two) };
}

test("closed as the party comes onto a square where another walk stood in the same frame: its own walk, whole, and no note", {
  skip,
}, () => {
  for (const wait of [700, 721]) {
    const { own, now } = lookalikes(wait);
    assert.deepEqual(now, own, `after ${wait}`);
    assert.equal(now.partial, false);
  }
});

test("the same with no record of its own, from before the tags or with its writes lost: only what both share, and the note", {
  skip,
}, () => {
  for (const wait of [700, 721])
    for (const options of [{ before: true }, { lost: true }]) {
      const { own, now } = lookalikes(wait, options);
      assert.deepEqual(not(now.cells, own.cells), [], `after ${wait}: another walk's squares`);
      assert.equal(now.partial, true);
    }
});

// The record, on made-up play.

const event = (frame: number, kind: string, fields: Record<string, string>): HookEvent =>
  ({ frame, kind, fields, data: new Uint8Array(0) }) as HookEvent;

/** A session of play, looked at as the page does. */
function session(book: { event(ev: HookEvent): void; observe?(ram: Uint8Array, frame: number): unknown }, tag: string) {
  let frame = 0;
  const say = (did: string, fields: Record<string, string> = {}) => book.event(event(frame, EVENT, { did, place: "", ...fields }));
  const at = (cell: number) => ({ place: "24", x: String(cell % 16), y: String(cell >> 4) });
  book.event(event(1, "campaign", { id: tag }));
  return {
    say,
    frame: () => frame,
    step: (cell: number, wait = 16) => {
      frame += wait;
      say("moment", { moment: `m${cell}`, ...at(cell) });
      say("step", { ...at(cell), cell: String(cell), size: "16x16" });
      book.observe?.(new Uint8Array(0x10000), frame);
    },
    back: (to: number, cell: number, moment = `m${cell}`) => {
      frame = to;
      book.event(event(to, "jump", {}));
      say("back", { at: String(to), moment, until: "0", ...at(cell) });
      say("here");
    },
    wait: (frames: number) => void (frame += frames),
  };
}
const walked = (r: PlayRecord) => [...(r.line.places.get("24")?.walked ?? [])];

function shelf(files: Record<string, string> = {}) {
  const held = new Map(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v) as Uint8Array]));
  const store = {
    get: async (k: string) => held.get(k) ?? null,
    set: async (k: string, v: Uint8Array) => void held.set(k, v),
    keys: async () => [...held.keys()],
    unreadable: () => {},
  } as never;
  const text = (k: string) => (held.has(k) ? new TextDecoder().decode(held.get(k)) : undefined);
  return {
    text,
    open: async () => new MapBook(await panelSetup(store, null)),
    files: () => Object.fromEntries([...held.keys()].map((k) => [k, text(k)!])),
  };
}
const half = (s: string) => s.slice(0, s.length >> 1);
const ram = new Uint8Array(0x10000);

test("a second file counts only beside the whole it belongs to, however alike the other one is", async () => {
  const base = shelf();
  const p = session(await base.open(), "t");
  p.say("new");
  p.say("here");
  p.step(1);
  p.step(2);
  p.say("saved", { slot: "0", sum: "x" });
  await null;
  const fork = p.frame();
  // Two walks from one state, equally long, each kept whole on its way.
  const walk = async (first: number) => {
    const disk = shelf(base.files());
    const q = session(await disk.open(), "t");
    q.back(fork, 2);
    for (let i = 0; i < 60; i++) q.step(first + i, 80);
    await null;
    return { files: disk.files(), end: q.frame(), last: first + 59 };
  };
  const [x, y] = [await walk(30), await walk(100)];
  const last = (files: Record<string, string>) => JSON.parse(files["record.json"]).stretches.at(-1);
  assert.deepEqual(
    [last(x.files).entries.length, last(x.files).moments.length],
    [last(y.files).entries.length, last(y.files).moments.length],
    "the wholes are equally long",
  );
  assert.ok(JSON.parse(x.files["latest.json"]).entries[1].length > 5);
  const open = async (files: Record<string, string>, at: number, cell: number) => {
    const book = await shelf(files).open();
    session(book, "t").back(at, cell);
    return walked(book.record);
  };
  const mixed = { "record.json": y.files["record.json"], "latest.json": x.files["latest.json"] };
  for (const [at, cell] of [
    [x.end, x.last],
    [y.end, y.last],
  ] as const) {
    const cells = await open(mixed, at, cell);
    assert.ok(!(cells.some((c) => c >= 30 && c < 100) && cells.some((c) => c >= 100)), `squares of both walks: ${cells}`);
  }
  // Each with its own is whole.
  assert.equal((await open(x.files, x.end, x.last)).length, 62);
  // A new whole beside the second file from before it, of the same walk: nothing is lost.
  const disk = shelf(x.files);
  const old = disk.text("latest.json")!;
  const book = await disk.open();
  const q = session(book, "t");
  q.back(x.end, x.last);
  q.step(200);
  const before = disk.files();
  q.say("saved", { slot: "1", sum: "y" });
  await null;
  const files = disk.files();
  assert.equal(walked((await shelf({ ...files, "latest.json": old }).open()).record).length, 63, "of an earlier stretch");
  assert.equal(walked((await shelf({ ...files, "latest.json": before["latest.json"] }).open()).record).length, 63, "of the same one");
});

test("both files of a record half written: the next number is begun beside them, and found again", async () => {
  const good = shelf();
  const p = session(await good.open(), "a");
  p.say("new");
  p.say("here");
  for (const cell of [1, 2, 3]) p.step(cell);
  p.say("saved", { slot: "0", sum: "x" });
  await null;
  const [whole, latest] = [good.text("record.json")!, good.text("latest.json")!];
  const one = { "record.json": half(whole), "latest.json": half(latest) };
  for (const [name, spoilt] of Object.entries({
    "the first number": one,
    "the first without a second file": { "record.json": half(whole) },
    "the second, after an unreadable first": { ...one, "record-2.json": half(whole), "latest-2.json": half(latest) },
    "the second, after a good first": {
      "record.json": whole,
      "latest.json": latest,
      "record-2.json": half(whole),
      "latest-2.json": half(latest),
    },
  }) as [string, Record<string, string>][]) {
    const disk = shelf(spoilt);
    for (const opening of [1, 2, 3]) {
      const book = await disk.open();
      const q = session(book, `o${opening}`);
      if (opening === 1) q.say("new");
      else q.say("loaded", { slot: "1", sum: `s${opening - 1}` });
      q.say("here");
      q.step(10 * opening);
      assert.equal((book.observe(ram, 1e6) as Book).unread, opening === 1, `${name}, opening ${opening}: said once`);
      q.say("saved", { slot: "1", sum: `s${opening}` });
      await null;
      assert.deepEqual(walked(book.record), [10, 20, 30].slice(0, opening), `${name}, opening ${opening}`);
      for (const [file, text] of Object.entries(spoilt)) assert.equal(disk.text(file), text, `${name}: ${file} is left as it was`);
    }
  }
});

test("a gain, a level and a fall just before a state was made are in its journal, once", () => {
  const party = (hurt: boolean, level: number, experience: number) => `ANN:${level}:${hurt}:${experience},BOB:1:false:10`;
  const r = new PlayRecord();
  const p = session(r, "a");
  p.say("new");
  p.say("here");
  p.step(1);
  p.say("people", { people: party(false, 1, 10) });
  p.step(2);
  p.wait(20);
  p.say("moment", { moment: "won" });
  const state = p.frame() + 10;
  p.wait(45);
  p.say("gained", { experience: "40" });
  p.say("level", { who: "ANN", level: "2" });
  p.say("fell", { who: "ANN" });
  p.say("people", { people: party(true, 2, 50) });
  const own = r.line.events.map((e) => `${e.id} ${e.what}`);
  assert.deepEqual(own.slice(-3), ["gained 40", "level ANN:2", "fell ANN"]);
  p.back(state, 2, "won");
  assert.equal(r.line.events.length, own.length - 3);
  // The watcher takes the party as it finds it in the state, and tells of it once it has stood still.
  p.wait(45);
  p.say("people", { people: party(true, 2, 50) });
  assert.deepEqual(r.line.events.map((e) => `${e.id} ${e.what}`).sort(), own.sort());
  assert.equal(r.partial, false);
  p.say("people", { people: party(true, 2, 50) });
  assert.equal(r.line.events.length, own.length, "once");
  // And a gain since then, told by itself.
  p.say("gained", { experience: "5" });
  p.say("people", { people: party(true, 2, 55) });
  assert.equal(r.line.events.filter((e) => e.id === "gained").length, 2);
});

test("a state on no line, near where the record ends or on a stairway from there, gets what is sure and the words for it", async () => {
  const disk = shelf();
  const p = session(await disk.open(), "a");
  p.say("new");
  p.say("here");
  for (const cell of [1, 2, 3]) p.step(cell);
  const end = p.frame();
  await null;
  const files = disk.files();
  const open = async (at: number, fields: Record<string, string>) => {
    const book = await shelf(files).open();
    book.event(event(at, "jump", {}));
    book.event(event(at, EVENT, { did: "back", at: String(at), moment: "other", until: "0", ...fields }));
    return [walked(book.record), book.record.partial];
  };
  assert.deepEqual(await open(end + 10, { place: "" }), [[1, 2, 3], true], "nowhere");
  assert.deepEqual(await open(end + 10, { place: "24", x: "4", y: "0" }), [[1, 2, 3], true], "a step on");
  assert.deepEqual(await open(end + 10, { place: "land", x: "57", y: "79", stairs: "18,24" }), [[1, 2, 3], true], "up the stairs");
  assert.deepEqual(await open(end + 10, { place: "land", x: "90", y: "20" }), [[], true], "where no stairs lead");
  assert.deepEqual(await open(end + 10, { place: "24", x: "12", y: "9" }), [[], true], "too far off");
  assert.deepEqual(await open(end + 3600, { place: "" }), [[], true], "long after");

  installDom();
  Object.defineProperty(El.prototype, "firstElementChild", {
    configurable: true,
    get(this: El) {
      return this.children[0] ?? null;
    },
  });
  (globalThis.document as unknown as Record<string, unknown>).activeElement = null;
  const { pagePanels } = await import("../companion/pagepanels.ts");
  const book = await shelf(files).open();
  const q = session(book, "a");
  q.back(end + 10, 4, "other");
  const root = new El("div");
  pagePanels.panels
    .find((x) => x.id === "map")!
    .draw(
      root as unknown as HTMLElement,
      { party: [], map: null, book: book.observe(ram, end + 20) } as never,
      { width: 1000, height: 760, mm: 10 },
      {
        store: null,
        act() {},
        redraw() {},
        show() {},
      } as PanelTools,
    );
  assert.match(root.text(), /not on record/);
  assert.match(root.text(), /another walk/);
});
