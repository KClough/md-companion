// Warriors of the Eternal Sun's record and its panel page, on made-up events: no ROM needed.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import { CLOSED } from "../companion.ts";
import type { Book, SheetView } from "../companion.ts";
import { drawSheet, footOf, keyOf, placeBeside } from "../companion/mapbook.ts";
import { FLOORS, goalsOf, journalOf } from "../guide.ts";
import { PlayRecord } from "../record.ts";
import { EXPERIENCE, LEVEL, PARTY, RECORD_BYTES } from "../panels.ts";
import { WALKING } from "../places.ts";
import { EVENT, ddWatch } from "../watch.ts";

const event = (frame: number, kind: string, fields: Record<string, string>): HookEvent =>
  ({ frame, kind, fields, data: new Uint8Array(0) }) as HookEvent;

/** A record and a hand to feed it: each call is one event a little later than the last. */
function play(record = new PlayRecord()) {
  let frame = 0;
  const say = (did: string, fields: Record<string, string> = {}) => {
    frame += 60;
    record.event(event(frame, EVENT, { did, place: "", ...fields }));
  };
  return {
    record,
    say,
    step: (place: string, cell: number, more: Record<string, string> = {}) =>
      say("step", { place, cell: String(cell), moment: `${place}:${cell}`, ...(place === "land" ? {} : { size: "16x16" }), ...more }),
    power: (tag: string) => {
      frame = 0;
      record.event(event(1, "campaign", { id: tag }));
    },
    jump: (to: number, tag: string) => {
      frame = to;
      record.event(event(to, "jump", {}));
      record.event(event(to, "campaign", { id: tag }));
    },
    now: () => frame,
  };
}
const walked = (r: PlayRecord, place: string) => [...(r.line.places.get(place)?.walked ?? [])];
const words = (r: PlayRecord) => journalOf(r.line, (n) => `item ${n}`).map((j) => j.text);

test("the same column and row on two floors, and above ground, are three squares", () => {
  const { record, say, step } = play();
  say("new");
  step("24", 100);
  step("land", 100);
  step("20", 100);
  step("20", 101);
  assert.deepEqual([walked(record, "24"), walked(record, "land"), walked(record, "20")], [[100], [100], [100, 101]]);
  assert.deepEqual(words(record), ["Entered the Silver rooms.", "Entered the Castle dungeon."]);
});

test("coming back, walking past again and hearing it again add nothing", () => {
  const { record, say, step } = play();
  say("new");
  for (let i = 0; i < 3; i++) {
    say("heard", { who: "5" });
    step("24", 117);
    say("found", { place: "24", cells: "117:16,101:20" });
    say("took", { place: "24", type: "9", cell: "5,7" });
    say("level", { who: "ANN", level: "2" });
    step("land", 9000);
  }
  assert.deepEqual(words(record), [
    "The king asked the party to explore the new land and bring him allies.",
    "Entered the Silver rooms.",
    "Picked up: item 9.",
    "ANN reached level 2.",
  ]);
  const kept = record.save();
  assert.equal(kept.stretches.flatMap((s) => s.entries).length, 7, "nothing is kept twice");
});

test("what the game marks again on a later visit never takes a mark away", () => {
  const { record, say, step } = play();
  say("new");
  step("24", 117);
  say("found", { place: "24", cells: "117:24,101:4" });
  say("found", { place: "24", cells: "117:16,101:16" });
  assert.deepEqual(
    [...record.line.places.get("24")!.found],
    [
      [117, 24],
      [101, 20],
    ],
  );
});

test("two parties with the same bytes in the same slot are told apart by which was saved there last", () => {
  const p = play();
  p.power("a");
  p.say("new");
  p.step("land", 1);
  p.step("24", 7);
  p.say("saved", { slot: "0", sum: "same" });
  p.say("saved", { slot: "1", sum: "same" });
  p.power("b");
  p.say("new");
  p.step("land", 1);
  p.say("saved", { slot: "0", sum: "same" });
  p.power("c");
  p.say("loaded", { slot: "1", sum: "same" });
  assert.deepEqual(walked(p.record, "24"), [7], "slot 2 is still the first party's");
  p.power("d");
  p.say("loaded", { slot: "0", sum: "same" });
  assert.deepEqual(walked(p.record, "24"), [], "slot 1 is the second party's now");
  assert.equal(p.record.partial, false);
  p.power("e");
  p.say("loaded", { slot: "2", sum: "strange" });
  assert.deepEqual([p.record.line.places.size, p.record.partial], [0, true]);
});

test("a saved state brings its own save memory back: the slot holds the older save again", () => {
  const p = play();
  p.power("a");
  p.say("new");
  p.step("24", 1);
  p.say("saved", { slot: "0", sum: "same" });
  const then = p.now();
  p.say("moment", { moment: "24:1" });
  p.step("24", 2);
  p.step("24", 1);
  p.say("saved", { slot: "0", sum: "same" });
  p.jump(then, "a");
  p.say("here", { moment: "24:1" });
  p.say("loaded", { slot: "0", sum: "same" });
  assert.deepEqual(walked(p.record, "24"), [1]);
});

test("a state from before a fork, and one from either side of it, find their own past", () => {
  const p = play();
  p.power("a");
  p.say("new");
  p.step("24", 1);
  const fork = p.now();
  p.step("24", 2);
  const left = p.now();
  p.jump(fork, "a");
  assert.equal(p.record.finding, true);
  p.say("here", { moment: "24:1" });
  assert.deepEqual(walked(p.record, "24"), [1]);
  p.step("24", 33);
  const right = p.now();
  p.jump(left, "a");
  p.record.event(event(left + 12, EVENT, { did: "here", place: "", moment: "24:2" }));
  assert.deepEqual(walked(p.record, "24"), [1, 2]);
  p.jump(right, "a");
  p.record.event(event(right + 12, EVENT, { did: "here", place: "", moment: "24:33" }));
  assert.deepEqual(walked(p.record, "24"), [1, 33]);
});

test("pins follow the line of play and only stand on places entered", () => {
  const p = play();
  p.power("a");
  p.say("new");
  p.step("24", 5);
  p.record.pin("24", 5, "Danger");
  p.say("saved", { slot: "0", sum: "x" });
  p.record.pin("24", 5, "");
  p.record.pin("20", 5, "Never been");
  assert.equal(p.record.line.places.get("24")!.pins.size, 0);
  assert.equal(p.record.line.places.has("20"), false);
  p.say("loaded", { slot: "0", sum: "x" });
  assert.deepEqual([...p.record.line.places.get("24")!.pins], [[5, "Danger"]]);
});

test("what was kept comes back whole, and anything else is an empty record", () => {
  const p = play();
  p.power("a");
  p.say("new");
  p.step("24", 5, { way: "21" });
  p.step("24", 6, { hidden: "5:1" });
  p.say("saved", { slot: "3", sum: "x" });
  const again = new PlayRecord();
  again.load(JSON.parse(JSON.stringify(p.record.save())));
  assert.deepEqual(again.line, p.record.line);
  assert.deepEqual([...again.line.places.get("24")!.hidden], ["5:1", "6:3"]);
  for (const bad of [null, 3, {}, { version: 2 }, { version: 1, stretches: [null], now: 1, saves: [] }]) {
    const r = new PlayRecord();
    r.load(bad);
    assert.equal(r.line.places.size, 0);
  }
});

test("goals open and close on events alone", () => {
  const p = play();
  p.say("new");
  assert.deepEqual(goalsOf(p.record.line), []);
  p.say("heard", { who: "5" });
  assert.deepEqual(
    goalsOf(p.record.line).map((g) => g.done),
    [false, false],
  );
  p.say("land", { land: "1" });
  for (const n of Object.keys(FLOORS)) p.step(n, 3);
  assert.deepEqual(
    goalsOf(p.record.line).map((g) => [g.done, g.text.includes("8 of 8")]),
    [
      [true, false],
      [false, false],
      [true, true],
    ],
  );
  // A floor nobody has checked is not one of the eight.
  p.step("6", 3);
  assert.match(words(p.record).at(-1)!, /not checked yet/);
});

// The panel page, on a stand-in for the browser's.

const sheet: SheetView = {
  key: "24",
  title: "Silver rooms",
  w: 16,
  h: 16,
  left: 0,
  top: 0,
  squares: [
    { x: 10, y: 7, how: "walked", sides: "owdw" },
    { x: 10, y: 6, how: "seen", sides: "owow" },
  ],
  ways: [[10, 8]],
  pins: [],
  party: { x: 10, y: 7, facing: 0 },
  walked: 1,
  layer: "explored",
  checked: true,
  full: false,
};
const book: Book = {
  ...CLOSED,
  on: true,
  sheet,
  here: "24",
  places: [
    { key: "land", title: "Above ground" },
    { key: "24", title: "Silver rooms" },
  ],
};

test("the words under a sheet say what is on it, and that a place is not checked", () => {
  assert.equal(footOf(sheet), "1 square walked.");
  assert.match(footOf({ ...sheet, layer: "full", full: true }), /Full layout shown/);
  assert.match(footOf({ ...sheet, layer: "full", checked: false }), /not checked yet/);
  assert.match(keyOf(sheet), /amber: a door.*green: stairs.*darker: seen/);
  assert.doesNotMatch(keyOf(sheet), /violet|pins/);
  assert.equal(placeBeside(book, -1), "land");
  assert.equal(placeBeside(book, 1), null);
});

test("the sheet draws walked, seen and laid out squares apart, and the party's arrow turned", () => {
  const fills: string[] = [];
  const turns: number[] = [];
  const letters: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) =>
      k in t
        ? t[k as string]
        : (...a: unknown[]) => {
            if (k === "fillRect") fills.push(String(t.fillStyle));
            if (k === "rotate") turns.push(Number(a[0]));
            if (k === "fillText") letters.push(String(a[0]));
          },
    set: (t, k, v) => {
      t[k as string] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const full: SheetView = {
    ...sheet,
    party: { x: 10, y: 7, facing: 1 },
    squares: [...sheet.squares, { x: 11, y: 5, how: "layout", sides: "wwhw" }],
  };
  drawSheet(ctx, full, [{ x: 10, y: 7, text: "a", walked: true }], 24);
  for (const colour of ["#486568", "#2c4148", "#273845", "#efe4c7", "#8d8a80", "#efab50", "#c79bf0", "#7fd6a2"])
    assert.ok(fills.includes(colour), colour);
  assert.deepEqual(turns, [Math.PI / 2]);
  assert.deepEqual(letters, ["A"]);
});

test("every page and every pin is reached by plain buttons, and only pins ask anything of the record", async () => {
  installDom();
  // Two things the stand-in page leaves out.
  Object.defineProperty(El.prototype, "firstElementChild", {
    configurable: true,
    get(this: El) {
      return this.children[0] ?? null;
    },
  });
  (globalThis.document as unknown as Record<string, unknown>).activeElement = null;
  const { pagePanels } = await import("../companion/pagepanels.ts");
  const map = pagePanels.panels.find((p) => p.id === "map")!;
  const root = new El("div");
  const asked: unknown[] = [];
  const tools = { store: null, act: (a: unknown) => void asked.push(a), redraw() {}, show() {} } as PanelTools;
  const size = { width: 1000, height: 760, mm: 10 };
  const ground = { width: 27, height: 27, x: 3, y: 3, cells: new Array(27 * 27).fill(16), facing: -1 };
  const draw = (b: Book, near: unknown = null) =>
    map.draw(root as unknown as HTMLElement, { party: [], map: near, book: b } as never, size, tools);
  const press = (k: string) => {
    const e = root.all().find((n) => n.dataset.k === k);
    assert.ok(e, `a button for ${k}`);
    assert.equal(e.tagName.toLowerCase(), "button");
    e.click();
  };
  const has = (text: string) => root.text().includes(text);
  draw(book);
  assert.ok(has("Silver rooms"));
  press("journal");
  // The key of the map is on the Journal page.
  assert.ok(has("Nothing has happened yet.") && has("The map. ") && has("Green: stairs."));
  // The game running on does not turn the page back.
  draw({
    ...book,
    journal: [{ text: "Entered the Silver rooms.", place: "24" }],
    goals: [{ text: "Bring the king allies.", done: false }],
  });
  assert.ok(has("Entered the Silver rooms.") && has("To do: Bring the king allies."));
  press("back");
  assert.ok(!root.all().some((n) => n.dataset.k === "notes"), "no Notes button while the notes are off");
  draw({ ...book, noteLevel: "hints", hint: "Look up.", notes: [{ x: 10, y: 7, text: "Carvings.", walked: true }] });
  press("notes");
  assert.ok(has("Carvings.") && has("Look up."));
  press("back");
  assert.deepEqual(asked, [], "looking asks nothing");
  press("pin");
  press("pin-Danger");
  assert.deepEqual(asked, [{ pin: { place: "24", x: 10, y: 7, text: "Danger" } }]);
  press("before");
  assert.deepEqual(asked.at(-1), { look: "land" });
  draw(book, ground);
  press("near");
  assert.ok(has("Nearby ground"));
  // With no game under way the panel shows what it showed before there was a book.
  draw(CLOSED);
  assert.ok(has("No map in this scene."));
});

test("a fall, a level and a gain are told once, though the game shuffles its records meanwhile", () => {
  const ram = new Uint8Array(0x10000);
  const long = (at: number, v: number) => ram.set([v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255], at);
  // Above ground, in the castle, walking.
  for (const [at, v] of [
    [0x8640, 0x78d18],
    [0x8644, 0x703ea],
    [0x8660, 0x6f3ea],
    [0x874e, 0x6fbea],
  ])
    long(at, v);
  ram[WALKING] = 0xff;
  const person = (i: number, name: string, level: number, hp: number, experience: number) => {
    const at = PARTY + i * RECORD_BYTES;
    ram.fill(0, at, at + RECORD_BYTES);
    ram[at] = 1;
    ram.set(new TextEncoder().encode(name), at + 2);
    ram.set([10, 64, 15, 96], at + 0x20);
    ram.set([level, hp, 9], at + LEVEL);
    long(at + EXPERIENCE, experience);
  };
  const told: Record<string, string>[] = [];
  const machine = { ram, frame: 0, battery: null, onExec() {} };
  const watch = ddWatch(machine as never, { push: (_kind, fields) => void told.push(fields) });
  const run = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      machine.frame++;
      watch.afterFrame();
    }
  };
  person(0, "ANN", 1, 5, 0);
  person(1, "BOB", 1, 5, 0);
  watch.reset();
  run(120);
  for (let i = 0; i < 5; i++) {
    person(0, "ANN", 1, 0, 0);
    run(2);
    person(0, "BOB", 1, 5, 0);
    run(2);
  }
  person(0, "BOB", 2, 5, 60);
  person(1, "ANN", 1, 0, 0);
  run(200);
  const news = told.filter((t) => ["fell", "level", "gained"].includes(t.did)).map((t) => `${t.did} ${t.who ?? t.experience}`);
  assert.deepEqual(news.sort(), ["fell ANN", "gained 60", "level BOB"]);
  // The console starts again after the last of them falls.
  ram.fill(0);
  run(200);
  assert.equal(told.filter((t) => t.did === "ended").length, 1);
});
