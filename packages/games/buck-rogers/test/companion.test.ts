// Buck Rogers without the game file: a made-up floor and made-up events, to show that the map, the
// notes and the journal follow only what was walked, each game by itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import { BuckCompanion, RECORD } from "../companion.ts";
import type { BuckViews } from "../companion.ts";
import { COLOURS, crawlLines, crawlOf, floorBeside, lettered, pagePanels } from "../companion/pagepanels.ts";
import { wayBack } from "../../shared/crawlmap.ts";
import { COLUMN, DOORS, FACING, LAST_AREA, AREA, MAP, ROW, SCREEN, Screen, WALLS_NE, WALLS_SW } from "../facts.ts";
import { DISPLAY_SETTINGS, choices, layoutChecked, notesFor } from "../guide.ts";
import { goals } from "../goals.ts";
import { chance, counts, figures, itemAt, skillChance } from "../rules.ts";
import { MARKS } from "../story.ts";
import { EVENT, squareFields } from "../watch.ts";

installDom();

const put32 = (ram: Uint8Array, at: number, v: number) => new DataView(ram.buffer).setUint32(at, v);

/** Work RAM as it is while the game waits for a step: a floor of 16 by 16, open but for what `walls` says. */
function floor(area: number, x: number, y: number, facing = 0): Uint8Array {
  const ram = new Uint8Array(0x10000);
  put32(ram, 0xfff2, 0x3d0);
  put32(ram, 0xffee, 0x41ba);
  put32(ram, 0xffe2, 0x4a62);
  ram[0xba5d] = 0xff;
  ram[SCREEN] = Screen.walking;
  ram[AREA] = ram[LAST_AREA] = ram[MAP] = area;
  ram[ROW] = y;
  ram[COLUMN] = x;
  ram[FACING] = facing;
  // The edge of the map.
  for (let i = 0; i < 16; i++) {
    ram[WALLS_NE + i] |= 0x10;
    ram[WALLS_SW + 240 + i] |= 0x10;
    ram[WALLS_NE + i * 16 + 15] |= 1;
    ram[WALLS_SW + i * 16] |= 1;
  }
  return ram;
}
/** A wall south of a square, with the door bits the game would keep for it (3: a way through). */
function south(ram: Uint8Array, x: number, y: number, door: 0 | 1 | 3): Uint8Array {
  const i = y * 16 + x;
  ram[WALLS_SW + i] |= 0x20;
  ram[WALLS_NE + i + 16] |= 0x20;
  ram[DOORS + i] = (ram[DOORS + i] & ~0x30) | (door << 4);
  ram[DOORS + i + 16] = (ram[DOORS + i + 16] & ~3) | door;
  return ram;
}

/** The companion with a clock and a store of its own. */
class Desk {
  frame = 0;
  kept: Record<string, unknown> = {};
  companion!: BuckCompanion;
  ram = floor(0x10, 5, 5);
  constructor() {
    this.open();
  }
  rom: Uint8Array | null = null;
  open(): void {
    this.companion = new BuckCompanion({
      rom: this.rom,
      kept: structuredClone(this.kept),
      keep: (name, v) => void (this.kept[name] = structuredClone(v)),
    });
  }
  raw(kind: string, fields: Record<string, string>): void {
    const ev: HookEvent = { frame: this.frame, kind, fields, data: new Uint8Array(0) };
    this.companion.event(ev);
  }
  tell(did: string, fields: Record<string, string> = {}): void {
    this.frame += 100;
    this.raw(EVENT, { did, ...fields });
  }
  walk(ram: Uint8Array): BuckViews {
    this.ram = ram;
    this.tell("square", { ...squareFields(ram)!, state: String(ram[ROW] * 16 + ram[COLUMN]) });
    return this.see();
  }
  see(): BuckViews {
    return this.companion.observe(this.ram, this.frame);
  }
  begin(tag: string): void {
    this.frame = 0;
    this.raw("campaign", { id: tag });
    this.tell("new");
    this.tell("area", { area: "10", title: "Chicagorg spaceport" });
  }
}
const squares = (v: BuckViews, walked = true) =>
  (v.map?.squares ?? [])
    .filter((s) => s.walked === walked)
    .map((s) => `${s.x},${s.y}`)
    .sort();
const lines = (v: BuckViews) => v.journal.flatMap((p) => p.lines);
const set = (key: string, value: string) => DISPLAY_SETTINGS.find((s) => s.key === key)!.changed!(value);
const defaults = () => {
  set("buck-rogers.map", "explored");
  set("buck-rogers.notes", "off");
};

test("the two settings start as Explored and Off, and change one at a time", () => {
  assert.deepEqual(
    DISPLAY_SETTINGS.map((s) => [s.label, s.normal]),
    [
      ["Map", "explored"],
      ["Guide notes", "off"],
    ],
  );
  for (const notes of ["off", "seen", "hints", "full"] as const)
    for (const map of ["explored", "full"] as const) {
      set("buck-rogers.notes", notes);
      const before = choices.map;
      assert.deepEqual(choices, { map: before, notes });
      set("buck-rogers.map", map);
      assert.deepEqual(choices, { map, notes });
    }
  set("buck-rogers.map", "nonsense");
  set("buck-rogers.notes", "nonsense");
  assert.deepEqual(choices, { map: "explored", notes: "off" });
});

test("turning, standing at a wall, a message and either setting open no square; a step does", () => {
  const d = new Desk();
  d.begin("a");
  assert.deepEqual(squares(d.walk(floor(0x10, 5, 5))), ["5,5"]);
  for (const facing of [1, 2, 3, 0]) {
    d.ram = floor(0x10, 5, 5, facing);
    const v = d.see();
    assert.equal(v.map!.party!.facing, facing);
    assert.deepEqual(squares(v), ["5,5"]);
  }
  // The square's script runs and shows a message.
  put32(d.ram, 0xffee, 0x41ec);
  assert.deepEqual(squares(d.see()), ["5,5"]);
  const record = JSON.stringify(d.companion.record.save());
  set("buck-rogers.map", "full");
  set("buck-rogers.notes", "full");
  let v = d.see();
  assert.deepEqual(squares(v), ["5,5"]);
  assert.equal(squares(v, false).length, 255);
  assert.ok(v.notes.length > 5);
  assert.equal(v.map!.walked, 1);
  set("buck-rogers.map", "explored");
  v = d.see();
  assert.equal(squares(v, false).length, 0);
  assert.equal(JSON.stringify(d.companion.record.save()), record);
  assert.deepEqual(lines(v), []);
  defaults();
  assert.deepEqual(squares(d.walk(floor(0x10, 6, 5))), ["5,5", "6,5"]);
});

test("a door that opened, or was shut for good, is drawn as it is now", () => {
  const d = new Desk();
  d.begin("a");
  const at = (v: BuckViews) => v.map!.squares.find((s) => s.x === 5 && s.y === 5)!.w;
  assert.equal(at(d.walk(south(floor(0x10, 5, 5), 5, 5, 1))), "oowo");
  assert.equal(at(d.walk(south(floor(0x10, 6, 5), 5, 5, 1))), "oowo");
  d.ram = south(floor(0x10, 6, 5), 5, 5, 3);
  assert.equal(at(d.see()), "oodo");
  d.ram = south(floor(0x10, 6, 5), 5, 5, 1);
  assert.equal(at(d.see()), "oowo");
});

test("the whole layout is offered only for a checked area, and only from where the team can go", () => {
  const d = new Desk();
  d.begin("a");
  set("buck-rogers.map", "full");
  const ram = floor(0x10, 5, 5);
  // A row of wall with one door, and below it another with none.
  for (let x = 0; x < 16; x++) south(south(ram, x, 7, x === 3 ? 3 : 0), x, 9, 0);
  const v = d.walk(ram);
  assert.equal(squares(v).length + squares(v, false).length, 10 * 16);
  const other = d.walk(floor(0x42, 5, 5));
  assert.equal(layoutChecked(other.map!.key), false);
  assert.equal(other.map!.checked, false);
  assert.deepEqual(squares(other, false), []);
  defaults();
});

test("guide notes: off, places reached, hints that name no place, and everything", () => {
  const reached = (x: number, y: number) => x === 10 && y === 7;
  assert.deepEqual(notesFor("10:00ff", "off", reached), []);
  assert.deepEqual(
    notesFor("10:00ff", "seen", reached).map((n) => n.name),
    ["Fire station"],
  );
  const hints = notesFor("10:00ff", "hints", reached);
  const all = notesFor("10:00ff", "full", () => false);
  const plain = new Set(all.map((n) => n.text));
  const names = all.map((n) => n.name);
  assert.ok(hints.length > 1);
  // In every area a hint says less than the note.
  for (const key of ["20", "23", "30", "31", "32", "41", "42", "43s9", "43s10", "43s11", "43s12", "51", "52", "60", "61", "62"]) {
    const told = new Set(notesFor(key, "full", () => false).map((n) => n.text));
    assert.ok(told.size > 2, key);
    for (const h of notesFor(key, "hints", () => false)) assert.ok(h.name === "" && !told.has(h.text), h.text);
  }
  for (const h of hints) {
    if (h.name) assert.equal(h.name, "Fire station");
    else {
      assert.ok(!plain.has(h.text), h.text);
      assert.deepEqual([h.x, h.y], [-1, -1]);
      for (const n of names) assert.ok(!h.text.includes(n), h.text);
    }
  }
  assert.ok(all.length > hints.length);
  // The ports have none.
  assert.deepEqual(
    notesFor("63p3:00ff", "full", () => true),
    [],
  );
});

test("each save slot, an older save, and a new team: squares, notes and journal stay their own", () => {
  const d = new Desk();
  set("buck-rogers.notes", "seen");
  d.begin("a");
  d.walk(floor(0x10, 10, 6));
  // The same bytes saved twice, before and after a walk round: the slot tells them apart.
  d.tell("saved", { save: "2:same" });
  const first = d.see();
  d.walk(floor(0x10, 10, 7));
  d.tell("won", { foes: "Terrine Warrior" });
  d.tell("mark", { id: MARKS[0].id });
  d.walk(floor(0x10, 10, 6));
  d.tell("saved", { save: "3:same" });
  const second = d.see();
  assert.deepEqual(
    second.notes.map((n) => n.name),
    ["Fire station"],
  );
  assert.equal(lines(second).length, 2);

  d.tell("restored", { save: "2:same" });
  assert.deepEqual(d.walk(floor(0x10, 10, 6)), first);
  // The switch, the page closed and opened, and the later save.
  d.open();
  d.frame = 0;
  d.raw("campaign", { id: "b" });
  d.tell("restored", { save: "3:same" });
  assert.deepEqual(d.walk(floor(0x10, 10, 6)), second);
  // The same event once more makes no second entry.
  d.tell("mark", { id: MARKS[0].id });
  assert.deepEqual(d.see().journal, second.journal);

  // A new team in the same place.
  d.begin("c");
  let v = d.walk(floor(0x10, 10, 6));
  assert.deepEqual(squares(v), ["10,6"]);
  assert.deepEqual([lines(v), v.notes, v.partial, v.plans.length], [[], [], false, 1]);
  // A save this record has not seen: it says so and shows nothing of the others.
  d.tell("restored", { save: "4:same" });
  v = d.walk(floor(0x10, 10, 6));
  assert.deepEqual([squares(v), lines(v), v.partial], [["10,6"], [], true]);
  d.tell("restored", { save: "2:same" });
  assert.deepEqual(d.walk(floor(0x10, 10, 6)), first);
  defaults();
});

test("a loaded state goes back to its own moment; until that is known nothing later is shown", () => {
  const d = new Desk();
  d.begin("a");
  const one = d.walk(floor(0x10, 5, 5));
  const when = d.frame;
  d.walk(floor(0x10, 6, 5));
  d.walk(floor(0x10, 7, 5));
  const jump = (frame: number, tag: string, x: number) => {
    d.frame = frame;
    d.raw("jump", {});
    assert.equal(d.see().on, false);
    d.raw("campaign", { id: tag });
    d.raw(EVENT, { did: "here", state: String(5 * 16 + x) });
  };
  jump(when, "a", 5);
  d.ram = floor(0x10, 5, 5);
  assert.deepEqual(d.see(), one);
  // The other way from there, then back to the same frame: the first way, by the team's place.
  d.walk(floor(0x10, 5, 6));
  jump(when + 100, "a", 6);
  d.ram = floor(0x10, 6, 5);
  assert.deepEqual(squares(d.see()), ["5,5", "6,5"]);
  // The same state loaded again and again, with hardly a moment of play between.
  for (let i = 0; i < 3; i++) {
    jump(when, "a", 5);
    d.ram = floor(0x10, 5, 5);
    assert.deepEqual(d.see(), one);
  }
  jump(when, "z", 5);
  assert.equal(d.see().partial, true);
});

test("two floors with the same coordinates, there and back", () => {
  const d = new Desk();
  d.begin("a");
  d.walk(floor(0x10, 5, 5));
  d.tell("area", { area: "11", title: "Salvation III" });
  let v = d.walk(floor(0x11, 5, 5));
  assert.deepEqual(squares(v), ["5,5"]);
  assert.equal(v.map!.title, "Salvation III");
  d.walk(floor(0x11, 5, 6));
  d.tell("area", { area: "10", title: "Chicagorg spaceport" });
  v = d.walk(floor(0x10, 5, 5));
  assert.deepEqual([v.map!.title, squares(v), v.plans.length], ["Chicagorg spaceport", ["5,5"], 2]);
  // A look at the other floor, and back.
  assert.equal(floorBeside(v, 1), v.plans[1].key);
  assert.equal(floorBeside(v, -1), null);
  d.companion.act({ plan: v.plans[1].key });
  v = d.see();
  assert.deepEqual([v.map!.title, squares(v), v.map!.party], ["Salvation III", ["5,5", "5,6"], null]);
  d.companion.act({ plan: null });
  assert.equal(d.see().map!.title, "Chicagorg spaceport");
  assert.equal(d.companion.record.journal().length, 3);
});

test("a record that cannot be read is left alone, and play goes on from nothing", () => {
  for (const bad of [
    null,
    5,
    {},
    { version: 1 },
    { version: 1, runs: [{}], saves: [], now: 1 },
    { version: 2, runs: [], saves: [], now: 0 },
  ]) {
    const d = new Desk();
    d.kept[RECORD] = bad;
    d.open();
    d.begin("a");
    assert.deepEqual(squares(d.walk(floor(0x10, 5, 5))), ["5,5"]);
  }
});

test("a long game is kept small, and its saves outlive many rewinds", () => {
  const d = new Desk();
  d.begin("a");
  d.walk(floor(0x10, 5, 5));
  d.tell("saved", { save: "2:x" });
  for (let i = 0; i < 400; i++) {
    d.raw("jump", {});
    d.raw("campaign", { id: "a" });
    d.walk(floor(0x10, i % 16, 1 + (i % 14)));
  }
  assert.ok(d.companion.record.save().runs.length < 200);
  d.tell("restored", { save: "2:x" });
  assert.deepEqual(squares(d.walk(floor(0x10, 5, 5))), ["5,5"]);
  assert.equal(d.see().partial, false);
});

test("the panels draw at the sizes of a phone, a second screen and a monitor", () => {
  const d = new Desk();
  const tools: PanelTools = { act: (a: unknown) => d.companion.act(a) } as PanelTools;
  const empty = d.companion.observe(new Uint8Array(0x10000), 0);
  d.begin("a");
  d.walk(floor(0x10, 10, 7));
  d.walk(floor(0x11, 6, 1));
  d.tell("won", { foes: "Terrine Warrior" });
  set("buck-rogers.notes", "full");
  const v = d.see();
  assert.equal([...lettered(v.map!, v.notes)].length, 0);
  set("buck-rogers.map", "full");
  const full = d.see();
  assert.equal(lettered(full.map!, full.notes).get(0), "A");
  for (const size of [
    { width: 360, height: 640, mm: 3 },
    { width: 620, height: 540, mm: 4 },
    { width: 1200, height: 800, mm: 5 },
  ])
    for (const views of [empty, v, full])
      for (const panel of pagePanels.panels) {
        const root = new El("div");
        panel.draw(root as unknown as HTMLElement, views, size, tools);
        const text = root.textContent;
        assert.ok(text.length > 5, panel.id);
        if (!views.on) assert.match(text, /Begin or restore a game/);
        else if (panel.id === "map") assert.match(text, /Salvation III/);
        else if (panel.id === "journal") assert.match(text, /Won a fight: Terrine Warrior/);
      }
  defaults();
});

/** A team that left Salvation III from 5,6 and is back on it at 5,5; `door` puts a door between the two squares. */
function backOnDeck(door = false): Desk {
  const d = new Desk();
  d.begin("a");
  const deck = (x: number, y: number, facing = 0) => (door ? south(floor(0x11, x, y, facing), 5, 5, 3) : floor(0x11, x, y, facing));
  d.tell("area", { area: "11", title: "Salvation III" });
  d.walk(deck(5, 5));
  d.walk(deck(5, 6));
  d.tell("area", { area: "10", title: "Chicagorg spaceport" });
  d.walk(floor(0x10, 5, 5));
  d.tell("area", { area: "11", title: "Salvation III" });
  d.walk(deck(5, 5));
  d.walk(deck(6, 5));
  d.walk(deck(7, 5, 1));
  return d;
}

test("made up: the first-person map knows what is ahead and the way back to a way on the team took", () => {
  const v = backOnDeck().see();
  const crawl = crawlOf(v.map!, v.notes);
  assert.deepEqual(crawl.stairs, [[5, 6]], "the square the team left the deck from");
  assert.ok(
    crawl.squares.every((q) => q.how === "walked"),
    "nothing but walked squares while the setting is Explored",
  );
  assert.deepEqual(crawlLines(v.map!, crawl), ["Ahead: open.", "Way back: 3 steps to the way to Chicagorg spaceport, first west."]);
  const way = wayBack(crawl)!;
  assert.deepEqual(way.path, [
    [7, 5],
    [6, 5],
    [5, 5],
    [5, 6],
  ]);
  // At the edge of the map a wall is ahead.
  const d = backOnDeck();
  const edge = d.walk(floor(0x11, 7, 0, 0));
  assert.equal(crawlLines(edge.map!, crawlOf(edge.map!, edge.notes))[0], "Ahead: a wall.");
  // No way over squares not walked: 7,0 does not join the others.
  assert.equal(crawlLines(edge.map!, crawlOf(edge.map!, edge.notes)).length, 1);
  // A floor never left: the way back leads to where the team came in.
  const fresh = new Desk();
  fresh.begin("a");
  fresh.walk(floor(0x10, 5, 5));
  fresh.walk(floor(0x10, 6, 5));
  const here = fresh.walk(floor(0x10, 7, 5));
  assert.equal(crawlLines(here.map!, crawlOf(here.map!, here.notes))[1], "Way back: 2 steps to where you came in, first west.");
});

test("made up: a way back through a door says that the door may be locked", () => {
  const v = backOnDeck(true).see();
  assert.deepEqual(crawlLines(v.map!, crawlOf(v.map!, v.notes)), [
    "Ahead: open.",
    "Way back: 3 steps to the way to Chicagorg spaceport, first west, through 1 door, which may be locked.",
  ]);
});

test("made up: the full layout's squares are never drawn as walked, and unwalked paper is far darker", () => {
  set("buck-rogers.map", "full");
  const d = new Desk();
  d.begin("a");
  const v = d.walk(floor(0x10, 10, 7));
  const crawl = crawlOf(v.map!, v.notes);
  const walked = crawl.squares.filter((q) => q.how === "walked");
  assert.deepEqual(
    walked.map((q) => [q.x, q.y]),
    [[10, 7]],
  );
  assert.ok(crawl.squares.length > 100 && crawl.squares.every((q) => q.how === "walked" || q.how === "layout"));
  assert.equal(wayBack(crawl), null, "no way is claimed over squares the team has not walked");
  const light = (hex: string) => [1, 3, 5].reduce((n, i) => n + Number.parseInt(hex.slice(i, i + 2), 16), 0);
  assert.ok(light(COLOURS.walked) > 4 * light(COLOURS.paper) && light(COLOURS.layout) < light(COLOURS.walked) / 2);
  defaults();
});

test("made up: the Map panel has the two lines, Track, a button that turns the sheet, and no plus or minus", () => {
  const d = backOnDeck();
  const v = d.see();
  const root = new El("div");
  const tools: PanelTools = { act: (a: unknown) => d.companion.act(a) } as PanelTools;
  const map = pagePanels.panels.find((p) => p.id === "map")!;
  const draw = () => map.draw(root as unknown as HTMLElement, v, { width: 1200, height: 800, mm: 8.13 }, tools);
  draw();
  const text = () => root.textContent;
  assert.match(text(), /Ahead: open\./);
  assert.match(text(), /Way back: 3 steps/);
  assert.match(text(), /Green: a way to another place\. Gold dots: the way back\./);
  assert.doesNotMatch(text(), /squares? walked/);
  assert.match(text(), /Track/);
  const buttons = () => root.all().filter((e) => e.tagName === "BUTTON");
  assert.ok(!buttons().some((b) => ["+", "-", "\u2212"].includes(b.textContent.trim())), "no plus and minus");
  const heading = () => buttons().find((b) => b.dataset.k === "heading")!;
  assert.equal(heading().textContent, "North up");
  heading().click();
  assert.equal(heading().textContent, "Facing up");
  assert.equal(root.all().filter((e) => e.tagName === "CANVAS").length, 1, "one sheet, kept while the page is drawn again");
  heading().click();
  assert.equal(heading().textContent, "North up");
});

/** A made-up cartridge: a gun (item 9, a laser) and a suit (item 20), and tables that add nothing. */
function cartridge(): Uint8Array {
  const rom = new Uint8Array(0x20000);
  rom.set([0, 3, 6, 1, 8, 0, 0, 8], 0x779e + 9 * 8);
  rom.set([1, 54, 0, 0, 0, 0, 0, 0], 0x779e + 20 * 8);
  return rom;
}
const thing = (id: number, tier = 0, price = 100) => [id, 0, 0, 0, tier, 0x80, price >> 8, price & 255, 0, 0];
/** Someone in a place: attack 41, no armour of their own, 20 hits, a gun in hand. */
function someone(ram: Uint8Array, place: number, name: string, foe: boolean, x: number, y: number): void {
  const at = 0xba68 + place * 214;
  const state = 0xc470 + place * 26;
  for (let i = 0; i < name.length; i++) ram[at + i] = name.charCodeAt(i);
  ram.set([17, 16, 12, 12, 12, 10, 1, 1, 3, 2], at + 16);
  ram.set([41, 1, 8, 50, 2, 0, 1, 0, 2], at + 34);
  ram[at + 46] = 20;
  ram.set(thing(9), at + 84 + 90);
  ram.set([1, foe ? 0 : 1, place], state);
  ram[state + 4] = 50;
  ram[state + 14] = 20;
  ram[state + 18] = x;
  ram[state + 19] = y;
}

test("made up: a weapon in hand and what the maker and practice add decide chance and harm", () => {
  const rom = cartridge();
  const ram = floor(0x10, 5, 5);
  someone(ram, 0, "ANN", false, 5, 5);
  const plain = figures(ram, rom, 0);
  assert.deepEqual([plain.attack, plain.armour, plain.dice, plain.sides, plain.bonus, plain.range], [41, 50, 1, 8, 0, 8]);
  const better = itemAt(new Uint8Array(thing(9, 2)), 0, rom);
  ram[0xba68 + 77] = 9;
  const with2 = figures(ram, rom, 0, { weapon: better });
  assert.deepEqual([with2.attack, with2.bonus], [44, 3], "two for the maker, one for the weapon it practised with");
  assert.equal(figures(ram, rom, 0, { armour: itemAt(new Uint8Array(thing(20)), 0, rom) }).armour, 54);
  assert.equal(figures(ram, rom, 0, { weapon: null }).weapon, null);
  // Never sure, never hopeless, worse past half the reach and three quarters of it, and nothing past it.
  assert.deepEqual(
    [chance(41, 50, 1, 8), chance(41, 50, 5, 8), chance(41, 50, 7, 8), chance(41, 50, 9, 8), chance(90, 50, 1, 1), chance(10, 50, 1, 1)],
    [55, 45, 30, null, 95, 5],
  );
  // The mark by which a foe shrugs off lasers.
  someone(ram, 8, "BOT", true, 6, 5);
  assert.equal(counts(ram, 8, plain.weapon), 1);
  ram[0xba68 + 8 * 214 + 67] = 0x18;
  assert.equal(counts(ram, 8, plain.weapon), 0);
  // No point, no chance; eight a point up to twice the level, then two.
  assert.deepEqual(
    [0, 1, 4, 6].map((p) => skillChance(rom, 5, p, 2, [15, 0, 0, 0, 0])),
    [0, 23, 47, 51],
  );
});

test("made up: the page of the moment comes up by itself, and then the map again", () => {
  const d = new Desk();
  d.rom = cartridge();
  d.open();
  d.begin("a");
  const walk = d.walk(floor(0x10, 5, 5));
  assert.equal(walk.moment, null, "a walk alone moves nothing");
  const ram = floor(0x10, 5, 5);
  ram[SCREEN] = Screen.fight;
  someone(ram, 0, "ANN", false, 5, 5);
  someone(ram, 8, "BOT", true, 7, 5);
  someone(ram, 9, "BOT", true, 15, 5);
  d.ram = ram;
  d.frame += 10;
  const v = d.see();
  assert.equal(v.moment, "fight");
  assert.deepEqual(
    v.fight!.foes.map((f) => [f.name, f.count, f.hits, f.away, f.arms[0].hit]),
    [["Bot", 2, "20", 2, "55%"]],
  );
  const after = floor(0x10, 5, 5);
  d.ram = after;
  d.frame += 10;
  assert.equal(d.see().moment, "map");
  d.frame += 400;
  assert.equal(d.see().moment, null);
});

test("made up: Goals says what the game has told, and the way only after a tap, which is kept", () => {
  const ram = floor(0x11, 5, 5);
  assert.equal(goals(ram).main!.id, "derelict");
  assert.deepEqual(goals(ram).places, []);
  ram[0x9806] = 1;
  assert.match(goals(ram).main!.now, /headquarters/);
  ram[0x9806] = 0;
  const order: string[] = [];
  for (const mark of [0x9824, 0x9876, 0x9855, 0x98b0, 0x98c3]) {
    ram[mark] = 1;
    order.push(goals(ram).main!.id);
  }
  assert.deepEqual(order, ["ceres", "mars", "venus", "mercury", "escape"]);
  ram[0x985c] = 0x20;
  assert.equal(goals(ram).main, null);
  assert.equal(goals(ram).won, true);
  // The asteroid near Psyche can be reached only until the base near Ceres is done.
  const early = floor(0x11, 5, 5);
  early[0x9824] = 1;
  early[0x985a] = 2;
  assert.deepEqual(
    goals(early).side.map((g) => g.id),
    ["asteroid"],
  );
  early[0x9876] = 1;
  assert.deepEqual(goals(early).side, []);

  const kept = new Map<string, string>();
  const before = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) },
  });
  const d = new Desk();
  d.begin("a");
  const v = d.walk(floor(0x11, 5, 5));
  const panel = pagePanels.panels.find((p) => p.id === "goals")!;
  const root = new El("div");
  const draw = () => panel.draw(root as unknown as HTMLElement, v, { width: 1200, height: 800, mm: 8 }, {} as PanelTools);
  draw();
  const { now, way, missed } = v.goals!.main!;
  assert.ok(root.textContent.includes(now) && !root.textContent.includes(way) && !root.textContent.includes(missed[0]));
  root.querySelector("button")!.click();
  assert.ok(root.textContent.includes(way));
  assert.equal(kept.get("sfp.buck-rogers.goals.way"), "on");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: before });
});
