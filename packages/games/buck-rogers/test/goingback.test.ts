// Buck Rogers: going back. A saved state, a rewind, the game's own saves, the app closed and opened:
// the map and the journal must be those of the walk on screen, or say that something is missing.
// First with made-up events, then on the real game by buttons (skipped without the file).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { panelSetup } from "../../../standalone/pagehost.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import { BuckCompanion, RECORD } from "../companion.ts";
import type { BuckViews } from "../companion.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { AREA, COLUMN, DECK, LAST_AREA, MAP, PARTS, PART_RECTS, ROW, SCREEN, Screen, waiting } from "../facts.ts";
import { notesFor } from "../guide.ts";
import { game } from "../module.ts";
import { PlayRecord } from "../record.ts";
import { EVENT, squareFields } from "../watch.ts";
import { Play, buttons, skip } from "./drive.ts";

installDom();

const PLACE = { key: "10:00ff", title: "Chicagorg spaceport", sides: "oooo" };

/** A record told of made-up play, as the watcher tells it. */
class Told {
  frame = 0;
  record = new PlayRecord();
  raw(kind: string, fields: Record<string, string>): void {
    this.record.event({ frame: this.frame, kind, fields, data: new Uint8Array(0) } as HookEvent);
  }
  tell(did: string, fields: Record<string, string> = {}): void {
    this.frame += 100;
    this.raw(EVENT, { did, ...fields });
  }
  begin(tag: string): void {
    this.frame = 0;
    this.raw("campaign", { id: tag });
    this.tell("new");
  }
  walk(x: number, y: number, moment = `m${x}x${y}`): void {
    this.tell("square", { ...PLACE, x: String(x), y: String(y), state: String(y * 16 + x), moment });
  }
  load(frame: number, tag: string, x: number, y: number, moment = `m${x}x${y}`): void {
    const until = this.frame;
    this.frame = frame;
    this.raw("jump", {});
    this.raw("campaign", { id: tag });
    this.raw(EVENT, { did: "back", state: String(y * 16 + x), moment, at: String(frame), until: String(until), still: "1" });
  }
  get squares(): string {
    return this.record
      .plans()
      .flatMap((p) => p.squares.map((s) => `${s.x},${s.y}`))
      .join(" ");
  }
}

test("a slot that still holds a save keeps its map, whatever is saved in the others and by whom", () => {
  const t = new Told();
  t.begin("a");
  for (let i = 0; i < 6; i++) t.walk(i, 5);
  t.tell("saved", { save: "4:old" });
  for (let team = 0; team < 30; team++) {
    t.begin(`b${team}`);
    for (let i = 0; i < 10; i++) {
      t.walk(i, 7);
      t.tell("saved", { save: `${2 + (i % 2)}:${team}-${i}` });
    }
  }
  t.begin("c");
  t.tell("restored", { save: "4:old" });
  assert.equal(t.squares, "0,5 1,5 2,5 3,5 4,5 5,5");
  assert.equal(t.record.partial, false);
});

test("a saved state is found again after a thousand rewinds in another game, and on another walk of its own", () => {
  const t = new Told();
  t.begin("a");
  t.walk(0, 5);
  const older = t.frame;
  for (let i = 1; i < 6; i++) t.walk(i, 5);
  const frame = t.frame;
  for (const tag of ["b", "a"]) {
    if (tag === "b") {
      t.begin("b");
      t.walk(0, 5);
    } else t.load(older, "a", 0, 5);
    for (let i = 0; i < 1000; i++) {
      const [x, y] = [1 + (i % 14), 6 + (i % 5)];
      t.walk(x, y, `${tag}${i}`);
      const at = t.frame;
      t.walk(x + 1, y, `${tag}${i}on`);
      t.load(at, tag, x, y, `${tag}${i}`);
    }
    t.load(frame, "a", 5, 5);
    assert.equal(t.squares, "0,5 1,5 2,5 3,5 4,5 5,5", tag);
    assert.equal(t.record.partial, false);
  }
});

test("two walks no one can tell apart: only what they share, and it is said", () => {
  const t = new Told();
  t.begin("a");
  t.walk(5, 5);
  const start = t.frame;
  for (const [x, y] of [
    [6, 5],
    [4, 5],
  ]) {
    t.load(start, "a", 5, 5);
    t.walk(x, y);
    t.walk(5, 5, "same");
  }
  t.load(t.frame, "a", 5, 5, "same");
  assert.equal(t.squares, "5,5");
  assert.equal(t.record.partial, true);
});

test("closed within seconds of a step: the walk that was cut off, not another one, and what may be either says so", () => {
  for (const later of [3, 200]) {
    const t = new Told();
    t.begin("a");
    t.walk(5, 5);
    const start = t.frame;
    t.walk(4, 5);
    t.walk(5, 5, "back.one");
    t.frame += 5000;
    t.record.seen(t.frame);
    t.load(start, "a", 5, 5);
    t.walk(6, 5);
    const file = JSON.parse(JSON.stringify(t.record.save()));
    const reopened = () => {
      t.record = new PlayRecord();
      assert.ok(t.record.load(JSON.parse(JSON.stringify(file))));
    };
    const end = start + 100;
    // What happened after the last keeping is not on file; the squares are.
    reopened();
    t.load(end + later, "a", 6, 5, "unheard");
    assert.equal(t.squares, "5,5 6,5", `${later} frames on`);
    assert.equal(t.record.partial, false);
    // The other walk nearly fits: it may be either.
    reopened();
    t.load(end + 105, "a", 5, 5, "back.two");
    assert.equal(t.squares, "5,5");
    assert.equal(t.record.partial, true);
    // And to the letter: that one.
    reopened();
    t.load(end + 105, "a", 5, 5, "back.one");
    assert.equal(t.squares, "4,5 5,5");
  }
});

test("letting a button go at the end of a rewind may bring the next moment early: it is still that walk", () => {
  const t = new Told();
  t.begin("a");
  t.walk(5, 5);
  const start = t.frame;
  t.walk(4, 5);
  t.load(start, "a", 5, 5);
  t.walk(6, 5);
  const there = t.frame;
  t.frame += 40;
  t.raw(EVENT, { did: "moment", moment: "message" });
  t.frame += 40;
  t.raw(EVENT, { did: "moment", moment: "later" });
  t.load(there + 20, "a", 6, 5, "message");
  assert.equal(t.squares, "5,5 6,5");
  assert.equal(t.record.partial, false);
  // Only the very next one: a moment further on is none this walk had come to.
  t.load(there + 20, "a", 6, 5, "later");
  assert.equal(t.record.partial, true);
});

test("a button let go at the end of a rewind may make the game roll its dice at once: a fight the walk never had, on the walk just played", () => {
  const t = new Told();
  t.begin("a");
  t.walk(1, 1);
  t.walk(2, 1);
  // Two moments of a fight on 2,1; what the team brought into it stays.
  t.tell("moment", { moment: "aim", ground: "g21" });
  t.tell("moment", { moment: "hit for six", ground: "g21" });
  const at = t.frame - 50;
  t.tell("won", { foes: "Terrine Warrior", moment: "won", ground: "g21b" });
  t.tell("square", { ...PLACE, x: "3", y: "1", state: "19", moment: "m3x1", ground: "g31" });
  const back = (frame: number, moment: string, ground: string) => {
    const until = t.frame;
    t.frame = frame;
    t.raw("jump", {});
    t.raw("campaign", { id: "a" });
    t.raw(EVENT, { did: "back", state: "18", moment, ground, at: String(frame), until: String(until) });
  };
  back(at, "hit for two", "g21");
  assert.equal(t.squares, "1,1 2,1");
  assert.equal(t.record.journal().flatMap((p) => p.lines).length, 0);
  assert.equal(t.record.partial, false);
  // Again, from the walk that went on there, to before it began.
  t.tell("square", { ...PLACE, x: "2", y: "2", state: "34", moment: "m2x2", ground: "g22" });
  back(at - 20, "missed", "g21");
  assert.equal(t.squares, "1,1 2,1");
  assert.equal(t.record.partial, false);
  // A team that brought something else is not of this walk.
  back(at - 10, "stranger", "other");
  assert.equal(t.record.partial, true);
});

test("the same walk rewound over and over is one walk, though some goes at it ended sooner", () => {
  const t = new Told();
  t.begin("a");
  t.walk(5, 5);
  const at = t.frame;
  t.frame = at + 50;
  t.load(at + 10, "a", 5, 5);
  t.frame = at + 52;
  t.load(at + 5, "a", 5, 5);
  // Told without any change of the moment, as a scene's mark is.
  t.frame = at + 53;
  t.raw(EVENT, { did: "won", foes: "Terrine Warrior" });
  t.frame = at + 90;
  t.load(at + 54, "a", 5, 5);
  assert.deepEqual(t.record.journal()[0].lines, ["Won a fight: Terrine Warrior."]);
  assert.equal(t.record.partial, false);
});

test("the same bytes saved on two walks: the slot has the later one, a state's own save memory the one of its walk", () => {
  const t = new Told();
  t.begin("a");
  t.walk(1, 5);
  const start = t.frame;
  t.walk(1, 6);
  t.walk(1, 5, "A");
  t.tell("saved", { save: "2:x" });
  t.walk(1, 5, "A");
  const onA = t.frame;
  t.load(start, "a", 1, 5);
  t.walk(1, 4);
  t.walk(1, 5, "B");
  t.tell("saved", { save: "2:x" });
  t.tell("restored", { save: "2:x" });
  assert.equal(t.squares, "1,4 1,5");
  t.load(onA, "a", 1, 5, "A");
  t.tell("restored", { save: "2:x" });
  assert.equal(t.squares, "1,5 1,6");
  assert.equal(t.record.partial, false);
});

test("a file of records that is not whole is never written over, the panels go on, and they say so", () => {
  const t = new Told();
  t.begin("a");
  t.walk(5, 5);
  t.walk(6, 5);
  t.tell("won", { foes: "Terrine Warrior" });
  t.tell("saved", { save: "2:x" });
  type Any = ReturnType<typeof JSON.parse>;
  const change = (f: (k: Any) => void): unknown => {
    const k = JSON.parse(JSON.stringify(t.record.save()));
    f(k);
    return k;
  };
  const items = (k: Any) => k.runs.at(-1).items;
  const cases: [string, unknown][] = [
    ["a later version", change((k) => (k.version = 2))],
    ["a later version of another shape", { version: 2, games: [] }],
    ["nothing", null],
    ["a word", "x"],
    ["the current run missing", change((k) => (k.now = 999))],
    ["a run without its list", change((k) => delete k.runs[0].items)],
    ["a run after itself", change((k) => (k.runs.at(-1).after = [k.runs.at(-1).id, 0]))],
    ["a run after one that is not there", change((k) => (k.runs.at(-1).after = [777, 0]))],
    ["two runs with one number", change((k) => k.runs.push(k.runs[0]))],
    ["an empty save", change((k) => k.saves.push(null))],
    ["a save of a run that is not there", change((k) => k.saves.push(["3:y", 777, 0]))],
    ["an empty entry", change((k) => items(k).push(null))],
    ["an entry of an unknown kind", change((k) => items(k).push({ t: "zz", f: 1 }))],
    ["an entry with more to it", change((k) => (items(k)[0].colour = "red"))],
    ["a line this version does not know", change((k) => items(k).push({ t: "j", f: 1, id: "new-thing", say: "" }))],
    ["a fight without names", change((k) => items(k).push({ t: "j", f: 1, id: "won" }))],
    ["a square without sides", change((k) => items(k).push({ t: "s", f: 1, k: "10:00ff", x: 3, y: 3 }))],
    ["a square off the map", change((k) => items(k).push({ t: "s", f: 1, k: "10:00ff", x: 99, y: 3, w: "oooo" }))],
    ["states that are no numbers", change((k) => (k.runs.at(-1).states = ["a", "b"]))],
    ["something unknown beside the runs", change((k) => (k.more = 1))],
  ];
  const open = (kept: unknown) => {
    let written = 0;
    const c = new BuckCompanion({ rom: null, kept: { [RECORD]: kept }, keep: () => void written++ });
    let view = c.observe(new Uint8Array(0x10000), 4);
    const title = view;
    for (const [frame, fields] of [
      [100, { did: "new" }],
      [200, { did: "square", ...PLACE, x: "1", y: "1", state: "17" }],
      [300, { did: "saved", save: "2:z" }],
    ] as [number, Record<string, string>][])
      c.event({ frame, kind: EVENT, fields, data: new Uint8Array(0) });
    view = c.observe(new Uint8Array(0x10000), 5000);
    assert.equal(c.record.plans()[0].squares.length, 1);
    return { written, title, view };
  };
  for (const [name, kept] of cases) {
    const { written, title } = open(kept);
    assert.equal(written, 0, name);
    assert.equal(title.unread, true, name);
    for (const id of ["map", "journal"]) {
      const root = new El("div");
      const panel = pagePanels.panels.find((p) => p.id === id)!;
      panel.draw(root as unknown as HTMLElement, title, { width: 620, height: 540, mm: 4 }, undefined!);
      assert.match(root.textContent, /could not be read whole/, `${name}, ${id}`);
    }
  }
  const good = open(change(() => {}));
  assert.ok(good.written > 0);
  assert.equal(good.view.unread, false);
  // What the version before this one kept: no moments, no slots, shorter saves.
  const older = change((k) => {
    delete k.slots;
    for (const r of k.runs) {
      delete r.moments;
      delete r.slots;
    }
    k.saves = k.saves.map((s: unknown[]) => s.slice(0, 3));
  });
  const record = new PlayRecord();
  record.load(older);
  record.event({ frame: 1, kind: "campaign", fields: { id: "later" }, data: new Uint8Array(0) });
  record.event({ frame: 50, kind: EVENT, fields: { did: "restored", save: "2:x" }, data: new Uint8Array(0) });
  assert.equal(record.plans()[0].squares.length, 2);
  assert.equal(record.partial, false);
});

test("closed after a long stand: the history up to the last sure moment stays, and it is said that something may be missing", () => {
  const t = new Told();
  t.begin("a");
  t.walk(5, 5);
  t.walk(6, 5);
  const shown = (doing: string) => ({ shown: `10|10:00ff|6,5||FLAVIUS:1:0|${doing}` });
  t.frame += 40;
  t.raw(EVENT, { did: "moment", moment: "standing", ...shown("") });
  const last = t.frame;
  const file = JSON.stringify(t.record.save());
  const load = (after: number, doing: string, fields: Record<string, string> = {}) => {
    t.record = new PlayRecord();
    assert.ok(t.record.load(JSON.parse(file)));
    t.frame = last + after;
    t.raw("jump", {});
    t.raw("campaign", { id: "a" });
    t.raw(EVENT, { did: "back", state: "1", moment: "unheard", at: String(t.frame), until: "0", ...shown(doing), ...fields });
  };
  // As it was when the last write came to nothing: over five seconds on.
  for (const after of [340, 500]) {
    load(after, "");
    assert.equal(t.squares, "5,5 6,5", `${after} frames on`);
    assert.equal(t.record.partial, true, `${after} frames on`);
  }
  // A moment after a write, with nothing told of changed: nothing can be missing.
  load(8, "");
  assert.deepEqual([t.squares, t.record.partial], ["5,5 6,5", false]);
  // A step the state itself shows is noted from it.
  load(8, "", { shown: "10|10:00ff|7,5||FLAVIUS:1:0|", here: JSON.stringify({ ...PLACE, x: "7", y: "5" }) });
  assert.deepEqual([t.squares, t.record.partial], ["5,5 6,5 7,5", false]);
  // Someone rose a level, or the team is elsewhere: more may have happened.
  for (const other of ["10|10:00ff|6,5||FLAVIUS:2:0|", "11|11:00d5|6,5||FLAVIUS:1:0|", "10|10:00ff|9,5||FLAVIUS:1:0|"]) {
    load(8, "", { shown: other });
    assert.deepEqual([t.squares, t.record.partial], ["5,5 6,5", true], other);
  }
});

test("over forty hours in one go, and an older state still has its map; the oldest of all says that it is not certain", () => {
  const t = new Told();
  t.begin("a");
  t.walk(5, 5);
  const [first] = [t.frame];
  const c = t.record;
  // Six changes and a step on known squares every 180 frames or so, which is more than was counted in play.
  let h = 7;
  const word = () => ((h = Math.imul(h, 1103515245) + 12345) >>> 0).toString(36);
  const states: { frame: number; moment: string; x: number; hours: number }[] = [];
  const hour = 216_000;
  for (let n = 0; t.frame < 60 * hour; n++) {
    for (let k = 0; k < 6; k++) {
      t.frame += 23;
      t.raw(EVENT, { did: "moment", moment: word() });
    }
    t.frame += 23;
    const moment = `${word()}.${word()}`;
    t.raw(EVENT, { did: "square", ...PLACE, x: String(n % 16), y: "7", state: String(112 + (n % 16)), moment });
    if (n % 1000 === 500) states.push({ frame: t.frame, moment, x: n % 16, hours: t.frame / hour });
  }
  const size = JSON.stringify(c.save()).length;
  assert.ok(size < 7_500_000, `${size} letters`);
  const end = t.frame;
  const all = c.plans()[0].squares.length;
  assert.equal(all, 17);
  let sure = 0;
  for (const s of states) {
    t.load(s.frame, "a", s.x, 7, s.moment);
    assert.equal(t.squares.split(" ").length, 17, `${s.hours} hours`);
    if (end - s.frame < 40 * hour) assert.equal(t.record.partial, false, `${s.hours} hours`);
    if (!t.record.partial) sure++;
    t.frame = end;
  }
  t.load(first, "a", 5, 5);
  assert.deepEqual([t.squares, t.record.partial], ["5,5", true]);
  assert.ok(sure < states.length);
});

test("two walks alike to the letter, the older one's moments dropped: only what both share, and it is said", () => {
  const t = new Told();
  t.begin("a");
  t.walk(5, 5, "s.s");
  const start = t.frame;
  t.walk(5, 6, "a1.a");
  t.walk(5, 5, "end.same");
  const older = t.frame;
  let h = 7;
  const word = () => ((h = Math.imul(h, 1103515245) + 12345) >>> 0).toString(36);
  for (let i = 0; i < 480_000; i++) {
    t.frame += 20;
    t.raw(EVENT, { did: "moment", moment: word() });
  }
  t.load(start, "a", 5, 5, "s.s");
  t.walk(4, 5, "b1.b");
  t.walk(5, 5, "end.same");
  t.frame += 50;
  t.load(older, "a", 5, 5, "end.same");
  assert.deepEqual([t.squares, t.record.partial], ["5,5", true]);
});

test("closed at the very start of a new game: nothing can be missing, and nothing says so", () => {
  const t = new Told();
  t.frame = 4754;
  t.raw("campaign", { id: "new" });
  t.raw("jump", {});
  t.raw(EVENT, { did: "back", state: "1", moment: "m", at: "4754", until: "0", fresh: "1", shown: "0|10:00ff|0,0|||" });
  assert.equal(t.record.partial, false);
  // Any other state the record has never seen says so.
  t.raw("jump", {});
  t.raw(EVENT, { did: "back", state: "1", moment: "other", at: "9000", until: "0", shown: "10|10:00ff|5,5|||" });
  assert.equal(t.record.partial, true);
});

test("beside a file that cannot be read a new record begins, is found again, and the player is told", async () => {
  const kept: Record<string, string> = {};
  const good = new BuckCompanion({ rom: null, kept: {}, keep: (name, v) => void (kept[name] = JSON.stringify(v)) });
  for (const [frame, kind, fields] of [
    [1, "campaign", { id: "a" }],
    [100, EVENT, { did: "new" }],
    [200, EVENT, { did: "square", ...PLACE, x: "5", y: "5", state: "85" }],
  ] as [number, string, Record<string, string>][])
    good.event({ frame, kind, fields, data: new Uint8Array(0) });
  const whole = kept[RECORD];
  const latest = kept["latest.json"] ?? "{}";
  const cases: [string, Record<string, string>, number][] = [
    ["half written", { "record.json": whole.slice(0, whole.length / 2) }, 1],
    ["empty", { "record.json": "" }, 1],
    ["a later version", { "record.json": JSON.stringify({ version: 2 }) }, 1],
    ["half written, with what came since", { "record.json": whole.slice(0, 9), "latest.json": latest }, 1],
    ["what came since half written", { "record.json": whole, "latest.json": latest.slice(0, 9) }, 1],
    ["the one beside it half written too", { "record.json": "{", "record-2.json": "{" }, 2],
  ];
  const { ram } = watched(0x10);
  for (const [name, text, bad] of cases) {
    const files = new Map<string, Uint8Array>(Object.entries(text).map(([k, v]) => [k, new TextEncoder().encode(v)]));
    const before = new Map([...files].map(([k, v]) => [k, v.slice()]));
    const open = async () => {
      const store = {
        get: async (k: string) => files.get(k) ?? null,
        set: async (k: string, v: Uint8Array) => void files.set(k, v),
        keys: async () => [...files.keys()],
      };
      const c = new BuckCompanion(await panelSetup(store, null));
      return {
        c,
        tell: (frame: number, kind: string, fields: Record<string, string>) => c.event({ frame, kind, fields, data: new Uint8Array(0) }),
      };
    };
    const one = await open();
    const title = one.c.observe(new Uint8Array(0x10000), 4);
    assert.equal(title.unread, true, name);
    assert.deepEqual([...files.keys()], [...before.keys()], `${name}: nothing before the player plays`);
    one.tell(90, "campaign", { id: "b" });
    one.tell(100, EVENT, { did: "new" });
    one.tell(200, EVENT, { did: "square", ...squareFields(ram)! });
    const v = one.c.observe(ram, 204);
    for (const view of [title, v])
      for (const panel of pagePanels.panels.filter((p) => ["map", "journal"].includes(p.id))) {
        const root = new El("div");
        panel.draw(root as unknown as HTMLElement, view, { width: 620, height: 540, mm: 4 }, { act() {} } as unknown as PanelTools);
        assert.match(root.textContent, /left as it is.*new record is kept beside it/, `${name}, ${panel.id}`);
      }
    one.tell(300, EVENT, { did: "saved", save: "2:new" });
    for (const [k, bytes] of before) assert.deepEqual(files.get(k), bytes, `${name}: ${k} is as it was`);
    assert.ok(files.has(`record-${bad + 1}.json`), name);
    // The next time the new record is there, whole, and nothing is wrong with it.
    const two = await open();
    two.tell(1, "campaign", { id: "c" });
    two.tell(900, EVENT, { did: "restored", save: "2:new" });
    const again = two.c.observe(ram, 904);
    assert.deepEqual([again.unread, again.partial, again.map?.walked], [false, false, 1], name);
    for (const [k, bytes] of before) assert.deepEqual(files.get(k), bytes, `${name}: ${k} is as it was`);
  }
});

test("the second file goes with the whole record before it and with the one before that", () => {
  const files: Record<string, string> = {};
  const wholes: string[] = [];
  const keep = (name: string, value: unknown) => {
    const text = JSON.stringify(value);
    if (name === RECORD && files[name] !== text) wholes.push(text);
    files[name] = text;
  };
  const c = new BuckCompanion({ rom: null, kept: {}, keep });
  let frame = 0;
  const raw = (kind: string, fields: Record<string, string>) => c.event({ frame, kind, fields, data: new Uint8Array(0) });
  raw("campaign", { id: "a" });
  frame = 100;
  raw(EVENT, { did: "new" });
  const { ram } = watched(0x10);
  let h = 7;
  const word = () => ((h = Math.imul(h, 1103515245) + 12345) >>> 0).toString(36);
  let last = { frame: 0, moment: "" };
  let most = 0;
  for (let i = 0; i < 9000; i++) {
    frame += 20;
    last = { frame, moment: word() };
    raw(EVENT, { did: "moment", moment: last.moment });
    if (i % 60 === 0) raw(EVENT, { did: "square", ...PLACE, x: String((i / 60) % 16), y: String((i / 960) & 15), state: String(i) });
    // A rewind now and then.
    if (i % 700 === 699) {
      raw("jump", {});
      raw(EVENT, { did: "back", state: "1", moment: last.moment, at: String(frame), until: String(frame) });
    }
    c.observe(ram, frame);
    most = Math.max(most, files["latest.json"].length);
    if (i % 450 !== 449) continue;
    for (const whole of wholes.slice(-2)) {
      const r = new PlayRecord();
      assert.ok(r.load(JSON.parse(whole), JSON.parse(files["latest.json"])));
      assert.deepEqual(r.plans(), c.record.plans());
      const kept = JSON.parse(JSON.stringify(r.save()));
      const own = JSON.parse(JSON.stringify(c.record.save()));
      assert.equal(kept.runs.length, own.runs.length);
      // All but what came in the last second.
      for (const [n, run] of own.runs.entries()) {
        assert.ok(run.moments.startsWith(kept.runs[n].moments), `run ${run.id}`);
        assert.ok(run.moments.length - kept.runs[n].moments.length <= (run.id === own.now ? 4 * 9 : 0), `run ${run.id}`);
      }
    }
  }
  assert.ok(wholes.length > 4 && wholes.length < 20, `${wholes.length} whole records`);
  assert.ok(most < 45_000, `${most} letters`);
});

test("a note on a place reached tells only what is met on that square", () => {
  const seen = (x: number, y: number, level: "seen" | "hints") =>
    notesFor("10:00ff", level, (a, b) => a === x && b === y)
      .filter((n) => n.x === x && n.y === y)
      .map((n) => n.text)
      .join();
  for (const level of ["seen", "hints"] as const) {
    assert.doesNotMatch(seen(13, 9, level), /squad|missile|inside|heal/i);
    assert.doesNotMatch(seen(4, 10, level), /corridor|way in/i);
    assert.doesNotMatch(seen(11, 10, level), /corridor|fuse/i);
    assert.doesNotMatch(seen(14, 9, level), /technician|grenade|charge/i);
    for (const [x, y] of [
      [13, 9],
      [4, 10],
      [11, 10],
      [14, 9],
    ])
      assert.notEqual(seen(x, y, level), "");
  }
});

test("a fight is won in the frame it ends, and a lost team has won nothing", () => {
  const ram = new Uint8Array(0x10000);
  const put32 = (at: number, v: number) => new DataView(ram.buffer).setUint32(at, v);
  put32(0xfff2, 0x3d0);
  ram[AREA] = ram[LAST_AREA] = ram[MAP] = 0x10;
  // Someone in the team, and one foe.
  const being = (place: number, name: string, state: number) => {
    for (let i = 0; i < name.length; i++) ram[0xba68 + place * 214 + i] = name.charCodeAt(i);
    ram[0xc470 + place * 26] = state;
    ram[0xc470 + place * 26 + 2] = place;
  };
  const told: string[] = [];
  const machine = { ram, frame: 0, batteryReads: 0, batteryWrites: 0, battery: null } as unknown as Genesis;
  const watch = game.watch!(machine, {
    push: (_, fields) => void (["won", "away"].includes(fields.did) && told.push(`${fields.did} ${fields.foes}`)),
  });
  const frames = (screen: number, n: number) => {
    ram[SCREEN] = screen;
    for (let i = 0; i < n; i++) {
      (machine as { frame: number }).frame++;
      watch.afterFrame();
    }
  };
  being(0, "FLAVIUS", 1);
  frames(Screen.walking, 5);
  being(8, "TERRINE WARRIOR", 1);
  frames(Screen.fight, 50);
  being(8, "TERRINE WARRIOR", 0x83);
  frames(Screen.afterFight, 1);
  assert.deepEqual(told, ["won Terrine Warrior"]);
  frames(Screen.afterFight, 60);
  frames(Screen.walking, 5);
  assert.equal(told.length, 1);
  being(8, "TERRINE WARRIOR", 1);
  frames(Screen.fight, 50);
  being(0, "FLAVIUS", 0x84);
  frames(Screen.afterFight, 34);
  assert.equal(told.length, 1);
});

/** The watcher on a made-up machine: the game waits for a step at 7,3 of an area walked by squares. */
function watched(area: number) {
  const ram = new Uint8Array(0x10000);
  const put32 = (at: number, v: number) => new DataView(ram.buffer).setUint32(at, v);
  put32(0xfff2, 0x3d0);
  put32(0xffee, 0x41ba);
  put32(0xffe2, 0x4a62);
  ram[0xba5d] = 0xff;
  ram[AREA] = ram[LAST_AREA] = ram[MAP] = area;
  ram[SCREEN] = Screen.walking;
  ram[ROW] = 3;
  ram[COLUMN] = 7;
  const machine = { ram, frame: 0, batteryReads: 0, batteryWrites: 0, battery: null };
  const told: Record<string, string>[] = [];
  const watch = game.watch!(machine as unknown as Genesis, { push: (_, fields) => void told.push(fields) });
  const frames = (n: number) => {
    for (let k = 0; k < n; k++) {
      machine.frame++;
      watch.afterFrame();
    }
  };
  return { ram, put32, told, watch, frames };
}

test("a state or a rewind into the midst of a scene that has already changed the deck names no place yet", () => {
  const { ram, put32, told, watch, frames } = watched(0x20);
  ram[DECK] = 2;
  frames(5);
  assert.ok(told.some((e) => e.title === "Derelict ship, deck 2"));
  // The ladder's own script runs: the number of the deck is the next one's, the walls and the place are not.
  put32(0xffee, 0x41ec);
  ram[DECK] = 1;
  frames(5);
  told.length = 0;
  watch.reset!();
  frames(3);
  assert.equal(told[0].did, "back");
  assert.deepEqual(
    told.filter((e) => e.title).map((e) => e.title),
    [],
  );
});

test("after such a load the floor of the walk is on show at once, without a guess where on it the team is", () => {
  const { ram, put32 } = watched(0x20);
  ram[DECK] = 2;
  const c = new BuckCompanion({ rom: null, kept: {}, keep: () => {} });
  const tell = (frame: number, kind: string, fields: Record<string, string>) => c.event({ frame, kind, fields, data: new Uint8Array(0) });
  tell(1, "campaign", { id: "a" });
  tell(100, EVENT, { did: "new" });
  tell(200, EVENT, { did: "square", ...squareFields(ram)!, moment: "one" });
  tell(300, EVENT, { did: "moment", moment: "scene" });
  tell(400, EVENT, { did: "moment", moment: "later" });
  // The scene has changed the part of the map and the deck, not yet the rest.
  put32(0xffee, 0x41ec);
  ram[DECK] = 1;
  ram[PARTS] = 1;
  for (const [n, v] of [0xffff, 0xffff, 4, 4].entries()) new DataView(ram.buffer).setUint16(PART_RECTS + n * 2, v);
  tell(320, "jump", {});
  tell(320, "campaign", { id: "a" });
  tell(320, EVENT, { did: "back", state: "1", moment: "scene", at: "319", until: "400" });
  const v = c.observe(ram, 320);
  assert.deepEqual([v.map?.title, v.map?.walked, v.map?.party, v.partial], ["Derelict ship, deck 2", 1, null, false]);
  const root = new El("div");
  pagePanels.panels[0].draw(root as unknown as HTMLElement, v, { width: 620, height: 540, mm: 4 }, { act() {} } as unknown as PanelTools);
  assert.doesNotMatch(root.textContent, /not here now|starts when/);
  assert.match(root.textContent, /next step/);
});

test("between the title and the first news of the game that begins, nothing of the older game is on show", () => {
  const { ram } = watched(0x20);
  ram[DECK] = 2;
  const c = new BuckCompanion({ rom: null, kept: {}, keep: () => {} });
  const tell = (frame: number, kind: string, fields: Record<string, string>) => c.event({ frame, kind, fields, data: new Uint8Array(0) });
  tell(1, "campaign", { id: "a" });
  tell(100, EVENT, { did: "new" });
  tell(100, EVENT, { did: "here", state: "1" });
  tell(200, EVENT, { did: "square", ...squareFields(ram)! });
  tell(210, EVENT, { did: "won", foes: "Terrine Warrior" });
  assert.equal(c.observe(ram, 220).on, true);
  // The team is lost: the title, and a new game. Its area is set a second before its opening is on the screen.
  ram[AREA] = ram[LAST_AREA] = 0;
  assert.equal(c.observe(ram, 300).on, false);
  ram[AREA] = 0x10;
  const early = c.observe(ram, 400);
  assert.deepEqual([early.on, early.map, early.journal], [false, null, []]);
  tell(485, EVENT, { did: "new" });
  tell(485, EVENT, { did: "here", state: "2" });
  const now = c.observe(ram, 486);
  assert.deepEqual([now.on, now.map, now.journal], [true, null, []]);
});

test("the team's own screens, as in training, belong to the game: their moments are told and found", () => {
  const { ram, put32, told, watch, frames } = watched(0x11);
  frames(5);
  ram[SCREEN] = Screen.menu;
  put32(0xfff2, 0x3b6);
  ram[0xba68 + 60] = 9;
  frames(5);
  const last = told.filter((e) => e.did === "moment").at(-1)!.moment;
  ram[0xba68 + 60] = 10;
  frames(5);
  assert.notEqual(told.filter((e) => e.did === "moment").at(-1)!.moment, last);
  ram[0xba68 + 60] = 9;
  told.length = 0;
  watch.reset!();
  frames(1);
  assert.equal(told[0]?.did, "back");
  assert.equal(told[0].moment, last);
  const companion = new BuckCompanion({ rom: null, kept: {}, keep: () => {} });
  assert.equal(companion.observe(ram, 100).on, true);
});

// The real game, by buttons.

const [UP, DOWN, LEFT, RIGHT, C, START] = ["Up", "Down", "Left", "Right", "C", "Start"].map(buttonMask);
const hold = (p: Play, held: number, frames: number) => {
  for (let i = 0; i < frames; i++) p.frame(held);
};
const press = (p: Play, held: number, frames: number, then: number) => {
  hold(p, held, frames);
  hold(p, 0, then);
};
const where = (p: Play) => `${p.machine.ram[COLUMN]},${p.machine.ram[ROW]}`;
/** Until the game has waited for a step for a moment; messages are answered with C. */
const calm = (p: Play) => {
  for (let still = 0, n = 0; still < 12; n++) {
    assert.ok(n < 9000, "the game waits for a step");
    if (waiting(p.machine.ram)) still++;
    else still = 0;
    p.frame(still === 0 && n % 60 > 40 && n % 60 < 47 ? C : 0);
  }
};
const step = (p: Play, held: number) => {
  const from = where(p);
  for (let n = 0; where(p) === from; n++) {
    assert.ok(n < 110, `a step from ${from}`);
    p.frame(held);
  }
  calm(p);
};
const story = (v: BuckViews) => ({
  squares: v.map?.squares.filter((s) => s.walked).map((s) => `${s.x},${s.y}`),
  journal: v.journal,
  partial: v.partial,
  team: v.team.map((m) => [m.name, m.hits, m.experience]),
});
/** All the record holds of the walk, for a screen that shows no map. */
const held = (p: Play) => ({
  squares: p.companion.record.plans().map((q) => q.squares.map((s) => `${s.x},${s.y}`)),
  journal: p.companion.record.journal(),
  partial: p.companion.record.partial,
});
/** The app closed and opened again: only what was kept is left. */
const reopen = (p: Play) => {
  p.kept = JSON.parse(JSON.stringify(p.kept));
  p.openCompanion();
};
/** The team in front of the fire station, with nothing met on the squares around it: the list of the saves up to its first save. */
function atTheStation(): Play {
  const p = new Play();
  p.run(buttons("saves"), () => p.machine.frame === 16530);
  assert.equal(where(p), "10,6");
  assert.ok(waiting(p.machine.ram));
  return p;
}

test("by buttons: states taken after a won fight, before the team can step, keep their own walk", { skip }, () => {
  const p = new Play();
  const list = buttons("saves");
  const states: { state: ReturnType<Play["saveState"]>; held: ReturnType<typeof held>; screen: number }[] = [];
  let older: ReturnType<Play["saveState"]> | null = null;
  p.run(list, () => {
    const { frame, ram } = p.machine;
    if (!older && frame > 12200 && waiting(ram)) older = p.saveState();
    if (frame > 15080 && frame < 16200 && frame % 97 === 0 && !waiting(ram))
      states.push({ state: p.saveState(), held: held(p), screen: ram[SCREEN] });
    return frame === 16200;
  });
  const screens = new Set(states.map((s) => s.screen));
  assert.ok(screens.has(Screen.afterFight) && screens.has(Screen.treasure));
  assert.equal(states.at(-1)!.held.journal[0].lines.filter((l) => l.startsWith("Won 2 fights")).length, 1);
  // The other walk: one step back, and longer than the first.
  p.loadState(older!);
  hold(p, 0, 20);
  step(p, LEFT);
  while (p.machine.frame < 16300) p.frame(0);
  const record = p.kept;
  for (const again of [false, true])
    for (const s of [...states].reverse()) {
      p.kept = JSON.parse(JSON.stringify(record));
      if (again) p.openCompanion();
      p.loadState(s.state);
      hold(p, 0, 5);
      assert.deepEqual(held(p), s.held, `screen ${s.screen}${again ? ", after a restart" : ""}`);
      assert.equal(p.look().map !== null, true, "the map is on show before the team can step");
    }
});

test("by buttons: a state with the game's save menu open, saved after another walk, keeps its own walk in the slot", { skip }, () => {
  const p = atTheStation();
  const start = p.saveState();
  step(p, DOWN);
  step(p, UP);
  const want = story(p.look());
  // The menu as far as slot 2.
  press(p, START, 20, 60);
  press(p, RIGHT, 6, 30);
  press(p, C, 10, 250);
  press(p, RIGHT, 6, 60);
  assert.equal(p.machine.ram[SCREEN], Screen.menu);
  const menu = p.saveState();
  const until = p.machine.frame + 100;
  const save = () => {
    p.loadState(menu);
    hold(p, 0, 5);
    press(p, C, 6, 360);
    calm(p);
    assert.deepEqual(story(p.look()), want);
    // Off and on, and the game's own restore of slot 2.
    p.switchOn(p.machine.battery!.slice());
    reopen(p);
    hold(p, 0, 3400);
    press(p, START, 4, 200);
    press(p, START, 4, 200);
    for (let i = 0; i < 3; i++) press(p, RIGHT, 4, 40);
    press(p, C, 4, 300);
    press(p, RIGHT, 6, 90);
    press(p, C, 6, 600);
    for (let i = 0; i < 4; i++) press(p, RIGHT, 4, 40);
    press(p, C, 4, 460);
    calm(p);
    assert.equal(where(p), "10,6");
    assert.deepEqual(story(p.look()), want);
  };
  save();
  p.loadState(start);
  hold(p, 0, 20);
  step(p, LEFT);
  step(p, DOWN);
  step(p, UP);
  while (p.machine.frame < until) p.frame(0);
  save();
});

test("by buttons: two walks on one square in the same frame, and the app closed soon after a step", { skip }, () => {
  const p = atTheStation();
  const start = p.saveState();
  step(p, DOWN);
  step(p, UP);
  hold(p, 0, 700);
  const longest = p.machine.frame;
  p.loadState(start);
  hold(p, 0, 30);
  step(p, DOWN);
  step(p, UP);
  hold(p, 0, 300);
  const first = { state: p.saveState(), want: story(p.look()) };
  // The other walk ends on the same square and stands there in the same frame.
  p.loadState(start);
  hold(p, 0, 20);
  step(p, LEFT);
  step(p, DOWN);
  step(p, UP);
  step(p, RIGHT);
  assert.equal(where(p), "10,6");
  for (const more of [2, 30, 58, 60, 125, 300]) {
    hold(p, 0, more);
    const own = { state: p.saveState(), want: story(p.look()) };
    const kept = JSON.parse(JSON.stringify(p.kept));
    // The app closed right here, and opened with this very state.
    reopen(p);
    p.loadState(own.state);
    hold(p, 0, 20);
    assert.deepEqual(story(p.look()), own.want, `closed ${more} frames on`);
    p.kept = kept;
    p.openCompanion();
    p.loadState(own.state);
    hold(p, 0, 2);
  }
  while (p.machine.frame < longest) p.frame(0);
  const second = story(p.look());
  assert.notDeepEqual(second.squares, first.want.squares);
  for (const held of [0, UP, DOWN, LEFT, RIGHT]) {
    p.loadState(first.state);
    hold(p, held, 8);
    const now = story(p.look());
    const own = new Set([...first.want.squares!, where(p)]);
    assert.deepEqual(new Set(now.squares), own, `held ${held}`);
    assert.equal(now.partial, false);
  }
});

test("by buttons: Rewind by the player's own code, walking and standing, and on another way from there", { skip }, () => {
  const p = new Play();
  const list = buttons("saves").flatMap(({ frames, held }) => Array<number>(held === null ? 0 : frames).fill(held ?? 0));
  const truth = new Map<number, string>();
  const now = () => JSON.stringify(held(p));
  let i = 0;
  const on = (frames: number) => {
    for (let n = 0; n < frames; n++) {
      p.frame(list[i++]);
      truth.set(p.machine.frame, now());
    }
  };
  while (p.machine.frame < 6900) p.frame(list[i++]);
  p.recordRewind();
  on(400);
  const screens = new Set<number>();
  // Steps on the tarmac, a fight, its spoils, and the steps after it.
  for (const [skipTo, times] of [
    [7300, 12],
    [9080, 3],
    [11500, 12],
    [12200, 8],
  ]) {
    while (p.machine.frame < skipTo) on(1);
    for (let n = 0; n < times; n++) {
      on(41);
      const state = p.saveState();
      const want = truth.get(p.machine.frame)!;
      const at = p.rewind(24 + (n % 5) * 31);
      p.frame(0);
      screens.add(p.machine.ram[SCREEN]);
      assert.ok(
        [at, at + 1, at + 2].some((f) => truth.get(f) === now()),
        `rewound to ${at}: ${now()} for ${truth.get(at)}`,
      );
      hold(p, n % 2 ? LEFT : 0, 30);
      p.loadState(state);
      p.recordRewind();
      on(1);
      assert.equal(JSON.parse(now()).partial, false);
      assert.ok(
        now() === want || JSON.parse(now()).squares.flat().length >= JSON.parse(want).squares.flat().length,
        "the state after the rewind",
      );
    }
  }
  for (const s of [Screen.walking, Screen.fight, Screen.afterFight]) assert.ok(screens.has(s), `screen ${s}`);
});

test("by buttons: Rewind over the end of the opening, again and again", { skip }, () => {
  const p = new Play();
  const list = buttons("saves").flatMap(({ frames, held }) => Array<number>(held === null ? 0 : frames).fill(held ?? 0));
  const truth = new Map<number, string>();
  let i = 0;
  while (p.machine.frame < 6440) p.frame(list[i++]);
  p.recordRewind();
  let times = 0;
  while (p.machine.frame < 6960) {
    p.frame(list[i++]);
    truth.set(p.machine.frame, JSON.stringify(held(p)));
    if (p.machine.frame % 37 !== 1 || p.machine.frame < 6500) continue;
    const from = p.machine.frame;
    const state = p.saveState();
    // As far as the frames kept since the last one go.
    times++;
    const at = p.rewind(200);
    p.frame(0);
    const got = JSON.stringify(held(p));
    assert.ok(
      [at, at + 1, at + 2].some((f) => truth.get(f) === got),
      `${from} rewound to ${at}: ${got} for ${truth.get(at)}`,
    );
    hold(p, times % 2 ? LEFT : 0, 30);
    p.loadState(state);
    p.recordRewind();
  }
  assert.ok(times >= 12);
});

test("by buttons: the app closed after a long stand, and right after a step, at speed 1 and 8", { skip }, () => {
  const list = buttons("saves").flatMap(({ frames, held }) => Array<number>(held === null ? 0 : frames).fill(held ?? 0));
  // Plain play, told of at once.
  const truth = new Map<number, ReturnType<typeof held>>();
  const plain = new Play();
  const around = [4753, 5367, 7141, 8162, 10316, 13768];
  const near = (f: number) => around.some((a) => f >= a && f < a + 60);
  while (plain.machine.frame < 13830) {
    plain.frame(list[plain.machine.frame]);
    if (near(plain.machine.frame)) truth.set(plain.machine.frame, held(plain));
  }
  for (const speed of [4, 8]) {
    const p = new Play();
    p.every = speed;
    while (p.machine.frame < 13810) {
      p.frame(list[p.machine.frame]);
      const at = p.machine.frame;
      if (!near(at) || (at - around.find((a) => at < a + 60)!) % 7 > 1) continue;
      // Another page, with what was kept up to here and the state of this frame.
      const q = new Play();
      q.kept = JSON.parse(JSON.stringify(p.kept));
      q.openCompanion();
      q.loadState(p.saveState());
      for (let i = 0; i < 6; i++) q.frame(list[q.machine.frame]);
      const now = held(q);
      const then = [at, at + 1, at + 2, at + 3, at + 4, at + 5, at + 6].map((f) => truth.get(f)).filter((t) => t !== undefined);
      const same = then.some((t) => JSON.stringify([t.squares, t.journal]) === JSON.stringify([now.squares, now.journal]));
      assert.ok(same, `closed at ${at}, speed ${speed}: ${JSON.stringify(now)} for ${JSON.stringify(then[0])}`);
      if (at < 5000) assert.equal(now.partial, false, `a game just begun, closed at ${at}`);
    }
  }
});

test("by buttons: a rewind to the last frames before a step, and the step is noted when the team takes it", { skip }, () => {
  const list = buttons("saves").flatMap(({ frames, held }) => Array<number>(held === null ? 0 : frames).fill(held ?? 0));
  // Plain play: when each square was stepped on.
  const plain = new Play();
  const steps: number[] = [];
  const truth = new Map<number, ReturnType<typeof held>>();
  let known = 0;
  while (plain.machine.frame < 16600) {
    plain.frame(list[plain.machine.frame]);
    const now = held(plain);
    truth.set(plain.machine.frame, now);
    const n = now.squares.flat().length;
    if (n > known && plain.machine.frame > 6900) steps.push(plain.machine.frame);
    known = n;
  }
  assert.ok(steps.length >= 8, `${steps}`);
  for (const speed of [1, 8]) {
    const p = new Play();
    p.every = speed;
    for (const step of steps) {
      while (p.machine.frame < step - 40) p.frame(list[p.machine.frame]);
      const before = p.saveState();
      for (const [less, more] of [
        [1, 3],
        [2, 9],
        [3, 25],
        [5, 40],
      ]) {
        p.loadState(before);
        p.recordRewind();
        while (p.machine.frame < step + 12) p.frame(list[p.machine.frame]);
        const at = p.rewind(12 + less);
        while (p.machine.frame < step + more) p.frame(list[p.machine.frame]);
        const what = `speed ${speed}, step at ${step}, rewound to ${at}, ${more} frames after the step`;
        // Told by now, but for what is still on its way at speed 8.
        const state = p.saveState();
        for (let k = 0; k < 8; k++) p.frame(list[p.machine.frame]);
        const now = [0, 1, 2, 3, 4, 5, 6, 7, 8].some((k) => JSON.stringify(truth.get(step + more + k)) === JSON.stringify(held(p)));
        assert.ok(now, `${what}: ${JSON.stringify(held(p).squares)} for ${JSON.stringify(truth.get(step + more)!.squares)}`);
        // The state of that moment, in another page with what was kept.
        const q = new Play();
        q.kept = JSON.parse(JSON.stringify(p.kept));
        q.openCompanion();
        q.loadState(state);
        q.frame(list[q.machine.frame]);
        assert.deepEqual(held(q).squares, truth.get(step + more)!.squares, `${what}, opened anew`);
        assert.equal(held(q).partial, false, `${what}, opened anew`);
      }
      p.loadState(before);
    }
  }
});

test("by buttons: closed while the team goes from one area to the next, and nothing is lost", { skip }, () => {
  const list = buttons("first-mission").flatMap(({ frames, held }) => Array<number>(held === null ? 0 : frames).fill(held ?? 0));
  const p = new Play();
  p.every = 8;
  const truth: string[] = [];
  let title = 0;
  const pages: { at: number; state: ReturnType<Play["saveState"]>; kept: string }[] = [];
  while (p.machine.frame < 45640) {
    p.frame(list[p.machine.frame]);
    const at = p.machine.frame;
    if (at > 45100 && (at % 47 === 0 || (at > 45160 && at < 45172) || (at > 45578 && at < 45590)))
      pages.push({ at, state: p.saveState(), kept: JSON.stringify(p.kept) });
    if (!title && at > 45400 && p.companion.record.journal().at(-1)!.title === "Salvation III") title = at;
  }
  truth.push(JSON.stringify(p.companion.record.journal()));
  assert.ok(title > 45560 && title < 45610, `${title}`);
  for (const { at, state, kept } of pages) {
    const q = new Play();
    q.kept = JSON.parse(kept);
    q.openCompanion();
    q.loadState(state);
    while (q.machine.frame < 45640) q.frame(list[q.machine.frame]);
    assert.equal(JSON.stringify(q.companion.record.journal()), truth[0], `closed at ${at}`);
    assert.equal(q.companion.record.partial, false, `closed at ${at}`);
  }
});

test("by buttons: Rewind to every moment in which C was down, in talks and fights, keeps the walk", { skip }, () => {
  const p = new Play();
  const list = buttons("first-mission").flatMap(({ frames, held }) => Array<number>(held === null ? 0 : frames).fill(held ?? 0));
  const truth = new Map<number, ReturnType<typeof held>>();
  const c = buttonMask("C");
  while (p.machine.frame < 8900) p.frame(list[p.machine.frame]);
  const screens = new Map<number, number>();
  while (p.machine.frame < 16300) {
    const f = p.machine.frame;
    // A press begins in the next frame: play it, and go back to each of its moments.
    if (list[f] !== c || list[f - 1] === c) {
      p.frame(list[f]);
      truth.set(p.machine.frame, held(p));
      continue;
    }
    const before = p.saveState();
    const end = f + 12;
    for (let to = f + 2; to < f + 8; to += 2) {
      p.loadState(before);
      p.recordRewind();
      while (p.machine.frame < end) {
        p.frame(list[p.machine.frame]);
        if (to === f + 2) truth.set(p.machine.frame, held(p));
      }
      const at = p.rewind(end - to);
      p.frame(0);
      const now = held(p);
      screens.set(p.machine.ram[SCREEN], (screens.get(p.machine.ram[SCREEN]) ?? 0) + 1);
      assert.ok(
        [at, at + 1, at + 2].some((k) => JSON.stringify(truth.get(k)) === JSON.stringify(now)),
        `rewound to ${at}: ${JSON.stringify(now)} for ${JSON.stringify(truth.get(at))}`,
      );
      assert.equal(now.partial, false, `rewound to ${at}`);
    }
    p.loadState(before);
    p.frame(list[f]);
  }
  assert.ok((screens.get(Screen.fight) ?? 0) >= 50 && (screens.get(Screen.walking) ?? 0) >= 6, JSON.stringify([...screens]));
});

test("by buttons: a state of the end of the opening, and Rewind to it, keep the story line the game had already marked", { skip }, () => {
  const p = new Play();
  const list = buttons("saves").flatMap(({ frames, held }) => Array<number>(held === null ? 0 : frames).fill(held ?? 0));
  const to = (frame: number) => {
    while (p.machine.frame < frame) p.frame(list[p.machine.frame]);
  };
  const states: ReturnType<Play["saveState"]>[] = [];
  for (const f of [6500, 6600, 6630, 6700, 6780, 6784, 6785]) {
    to(f);
    states.push(p.saveState());
  }
  p.recordRewind();
  to(6830);
  const want = held(p);
  assert.equal(want.journal.flatMap((q) => q.lines).length, 1);
  for (const state of states) {
    p.loadState(state);
    const from = p.machine.frame;
    p.recordRewind();
    to(6830);
    assert.deepEqual(held(p), want, `the state of ${from}`);
    if (from > 6780) continue;
    const at = p.rewind(60);
    to(6830);
    assert.deepEqual(held(p), want, `the state of ${from}, then Rewind to ${at}`);
  }
});
