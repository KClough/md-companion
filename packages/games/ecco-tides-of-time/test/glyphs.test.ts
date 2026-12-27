// Ecco: The Tides of Time's map marks: the key and barrier glyphs Ecco has met.
//
// Without a game file: the reading of the level's lists and of the game's own state on made-up
// memory (a glyph is seen only on the picture, met only through the record that names it, opened
// only by the game's own state; another sort of thing is never a mark; an unknown cartridge gets
// nothing), and the page's half (what is remembered, what never is, the line under the map, the
// player's mark). The same on the running game is test/glyphs-route.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Genesis } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { ECCO_FLAGS, KEY_HELD, glyphWatch, known, opened, placedGlyphs } from "../glyphs.ts";
import { NOTE_AIR, NOTE_BARRIER, NOTE_KEY, NOTE_MARKS, NOTE_SEEN, kindKnown, noteFor, shownMarks } from "../companion/guide.ts";
import type { TidesViews } from "../companion/guide.ts";
import { MARKS_DISPLAY, markLook, marksMode } from "../companion/mappanel.ts";
import { pagePanels } from "../companion/pagepanels.ts";

const put16 = (b: Uint8Array, at: number, v: number) => b.set([(v >> 8) & 255, v & 255], at);
const put32 = (b: Uint8Array, at: number, v: number) => b.set([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255], at);

/** A made-up cartridge with the words the reading checks and a table of sorts: $13, $14 and $2B. */
function madeRom(): Uint8Array {
  const rom = new Uint8Array(0x100000);
  for (const [at, v] of [
    [0x9f19c, 0x08ea],
    [0x9f19e, 0x0005],
    [0x8543a, 0x08aa],
    [0x8543c, 0x0005],
    [0x9ea56, 0x1568],
    [0x9eab6, 0x116a],
    [0x96380, 0x48e7],
    [0x923f2, 0x7201],
  ])
    put16(rom, at, v);
  const sorts = 0x4000;
  put32(rom, 0x5cba, sorts);
  for (let s = 0; s < 0x100; s++) rom[sorts + s * 0x20 + 0xc] = 4;
  for (const s of [0x13, 0x14]) {
    put32(rom, sorts + s * 0x20 + 4, 0xa6c4a);
    rom[sorts + s * 0x20 + 0xc] = 5;
    rom[sorts + s * 0x20 + 0xd] = 6;
  }
  rom[sorts + 0x2b * 0x20 + 0xc] = 6;
  return rom;
}

/** Made-up work RAM: a level of 4 by 2 blocks with a barrier (7) in block 1, a plant and a key (9) in block 6, a barrier (8) in block 2. */
function madeRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const table = 0x1000;
  const data = 0x1100;
  put32(ram, 0xdcbc, 0xffff0000 | table);
  put32(ram, 0xdcc0, 0xffff0000 | data);
  put16(ram, 0xdcc4, 8);
  put16(ram, 0xae52, 4);
  for (let i = 0; i < 8; i++) put16(ram, table + i * 2, 0xffff);
  put16(ram, table + 1 * 2, 0);
  ram.set([1, 0x14, 7, 0x04, 0x8e, 0x00], data);
  put16(ram, table + 2 * 2, 0x10);
  ram.set([1, 0x14, 8, 0x04, 0x11, 0x00], data + 0x10);
  put16(ram, table + 6 * 2, 0x20);
  ram.set([2, 0x2b, 3, 0x02, 0x2c, 0x22, 0x99, 0x13, 9, 0x00, 0x4b, 0x00], data + 0x20);
  // plane A's context, so the level has a size and a key
  put16(ram, 0xdcc6 + 0x1a, 4);
  put16(ram, 0xdcc6 + 0x1c, 2);
  ram[0xa7d0] = 9;
  return ram;
}

/** Puts a record in the first list: its routine, sort, number and place. Returns its address. */
function record(ram: Uint8Array, n: number, routine: number, sort: number, id: number, x: number, y: number): number {
  const at = 0xb134 + n * 0x80;
  ram.fill(0, at, at + 0x80);
  put32(ram, at, (ram[0xcfb4] << 24) | (ram[0xcfb5] << 16) | (ram[0xcfb6] << 8) | ram[0xcfb7]);
  put32(ram, 0xcfb4, 0xffff0000 | at);
  put32(ram, at + 0xc, routine);
  put16(ram, at + 0x10, 0xc001);
  ram[at + 0x12] = id;
  ram[at + 0x13] = sort;
  put16(ram, at + 0x24, x);
  put16(ram, at + 0x28, y);
  return at;
}
const clearRecords = (ram: Uint8Array) => put32(ram, 0xcfb4, 0);
const madeBit = (ram: Uint8Array, id: number, on: boolean) => {
  const at = 0xb014 + 6 * 0x20 + (id >> 3);
  ram[at] = on ? ram[at] | (1 << (id & 7)) : ram[at] & ~(1 << (id & 7));
};

interface Fed {
  events: HookEvent[];
  watch: ReturnType<typeof glyphWatch>;
  frame(): HookEvent[];
}
function fed(rom: Uint8Array, ram: Uint8Array): Fed {
  const events: HookEvent[] = [];
  let n = 0;
  const machine = { rom, ram } as unknown as Genesis;
  const watch = glyphWatch(machine, {
    push: (kind, fields, data) => events.push({ frame: n, kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  return {
    events,
    watch,
    frame() {
      n++;
      const before = events.length;
      watch.afterFrame();
      return events.slice(before);
    },
  };
}

test("the level's lists give its key and barrier glyphs and nothing else; an unknown cartridge gives nothing", () => {
  const rom = madeRom();
  const ram = madeRam();
  assert.equal(known(rom), true);
  assert.deepEqual(placedGlyphs(rom, ram), [
    { id: 7, kind: "barrier", x: 128 + 64, y: 14 * 8 },
    { id: 8, kind: "barrier", x: 256 + 8, y: 8 },
    { id: 9, kind: "key", x: 256 + 32, y: 128 + 88 },
  ]);
  const other = madeRom();
  put16(other, 0x9f19c, 0x4e71);
  assert.equal(known(other), false);
  const f = fed(other, ram);
  for (let i = 0; i < 20; i++) f.frame();
  assert.equal(f.events.length, 0, "no event at all for a cartridge whose routines are elsewhere");
  // lists that make no sense give no glyphs rather than nonsense
  const broken = madeRam();
  put16(broken, 0xdcc4, 0);
  assert.deepEqual(placedGlyphs(rom, broken), []);
});

test("a glyph is seen only on the console's picture, met only through the record that carries its number, and opened only by the game's own state", () => {
  const rom = madeRom();
  const ram = madeRam();
  const f = fed(rom, ram);
  const first = f.frame();
  assert.equal(first[0].kind, "ecco2_glyphs");
  assert.equal(first[0].fields.count, "3");
  assert.deepEqual(
    [...first[0].data].filter((_, i) => i % 7 === 6),
    [0, 0, 0],
    "none opened",
  );
  // Barrier 7 in memory but past the picture's edge: not seen.
  put16(ram, 0xad9c, 0);
  put16(ram, 0xad9e, 0);
  const barrier = record(ram, 0, 0xa6c4a, 0x14, 7, 400, 112);
  madeBit(ram, 7, true);
  assert.deepEqual(f.frame(), []);
  // On the picture: seen, and nothing said of what it is.
  put16(ram, 0xad9c, 120);
  let got = f.frame();
  assert.deepEqual(
    got.map((e) => [e.kind, e.fields.id, e.fields.seen, e.fields.met, e.fields.open]),
    [["ecco2_glyph", "7", "1", undefined, undefined]],
  );
  // The plant on the picture and a push-back record with another barrier's number: barrier 7 is not met, barrier 8 is.
  record(ram, 1, 0x9b5d8, 0x2b, 3, 200, 100);
  record(ram, 2, 0xa6e24, 0xfe, 8, 190, 110);
  got = f.frame();
  assert.deepEqual(
    got.map((e) => [e.fields.id, e.fields.met]),
    [["8", "1"]],
    "the record's own number decides, not the nearest glyph",
  );
  // Barrier 7 rings to a song: met. Nothing opens.
  ram[barrier + 0x15] = 40;
  got = f.frame();
  assert.deepEqual(
    got.map((e) => [e.fields.id, e.fields.met, e.fields.open]),
    [["7", "1", undefined]],
  );
  ram[barrier + 0x15] = 0;
  // The key's short-lived record carries the key glyph's number.
  record(ram, 3, 0xa6fde, 0xfe, 9, 0, 0);
  got = f.frame();
  assert.deepEqual(
    got.map((e) => [e.fields.id, e.fields.kind, e.fields.met]),
    [["9", "key", "1"]],
  );
  // The game opens barrier 7: said on that very frame.
  ram[barrier + 0x7a] = 1;
  got = f.frame();
  assert.deepEqual(
    got.map((e) => [e.fields.id, e.fields.open]),
    [["7", "1"]],
  );
  assert.equal(opened(rom, ram, { id: 7, kind: "barrier", x: 0, y: 0 }), true);
  // Its record is freed with the made bit left set: still opened, no new event.
  clearRecords(ram);
  assert.deepEqual(f.frame(), []);
  assert.equal(opened(rom, ram, { id: 7, kind: "barrier", x: 0, y: 0 }), true);
  // The level starts again (the game clears the made table): shut again, from the game's state.
  madeBit(ram, 7, false);
  got = f.frame();
  assert.deepEqual(
    got.map((e) => [e.fields.id, e.fields.open]),
    [["7", "0"]],
  );
});

test("after a loaded position the list comes again from what the game holds then, with nothing kept from before", () => {
  const rom = madeRom();
  const ram = madeRam();
  const f = fed(rom, ram);
  f.frame();
  madeBit(ram, 7, true);
  f.frame();
  f.watch.reset();
  // The loaded position: barrier 7 not opened, barrier 8 opened and gone.
  madeBit(ram, 7, false);
  madeBit(ram, 8, true);
  const got = f.frame();
  assert.equal(got[0].kind, "ecco2_glyphs");
  assert.deepEqual(
    [...got[0].data].filter((_, i) => i % 7 === 6),
    [0, 1, 0],
  );
  assert.deepEqual([got[1].kind, got[1].fields.at], ["ecco2_air", ""], "the last breath is forgotten with the load");
});

test("Ecco's last breath is where his air last rose", () => {
  const rom = madeRom();
  const ram = madeRam();
  const f = fed(rom, ram);
  put16(ram, 0xaa18, 500);
  put16(ram, 0xaa1a, 300);
  put16(ram, 0xaa1e, 40);
  f.frame();
  put16(ram, 0xaa18, 499);
  assert.deepEqual(f.frame(), []);
  put16(ram, 0xaa18, 700);
  assert.deepEqual(f.frame(), [], "still breathing");
  put16(ram, 0xaa1a, 310);
  put16(ram, 0xaa18, 0x380);
  f.frame();
  put16(ram, 0xaa1a, 400);
  const got = f.frame();
  assert.deepEqual(
    got.map((e) => [e.kind, e.fields.at]),
    [["ecco2_air", "310,40"]],
  );
});

/** A store in memory. */
function memoryStore(): PanelStore & { data: Map<string, Uint8Array> } {
  const data = new Map<string, Uint8Array>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, b) => void data.set(k, b),
    keys: async (p) => [...data.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}
const openPanels = async (rom: Uint8Array, store: PanelStore) =>
  (await pagePanels.observe!({ rom, store, now: () => 0 })) as unknown as PageObserver<TidesViews>;
const listEvent = (key: string, rows: number[][]): HookEvent => ({
  frame: 0,
  kind: "ecco2_glyphs",
  fields: { key, count: String(rows.length) },
  data: Uint8Array.from(rows.flat()),
});
const glyphEvent = (key: string, id: number, kind: string, fields: Record<string, string>): HookEvent => ({
  frame: 0,
  kind: "ecco2_glyph",
  fields: { key, id: String(id), kind, ...fields },
  data: new Uint8Array(0),
});

test("the page remembers what Ecco has met in a level, never whether a barrier is open; the line under the map says one thing", async () => {
  const rom = madeRom();
  const store = memoryStore();
  const o = await openPanels(rom, store);
  const ram = madeRam();
  const rows = [
    [7, 2, 0, 192, 0, 112, 0],
    [8, 2, 1, 8, 0, 8, 0],
    [9, 1, 1, 32, 0, 216, 0],
  ];
  o.take(1, ram, [listEvent("L", rows)]);
  let g = o.views().guide;
  assert.equal(g.marks.length, 3);
  assert.deepEqual(shownMarks(g, "met"), [], "nothing is shown before Ecco has met it");
  assert.equal(shownMarks(g, "all").length, 3);
  assert.deepEqual(shownMarks(g, "off"), []);
  assert.equal(noteFor(g, 1, "met", "plain"), "plain");
  // Seen: shown, but not as a barrier yet.
  o.take(2, null, [glyphEvent("L", 7, "barrier", { seen: "1" })]);
  g = o.views().guide;
  assert.deepEqual(
    shownMarks(g, "met").map((m) => [m.id, kindKnown(m, "met")]),
    [[7, false]],
  );
  assert.deepEqual(markLook(g.marks[0], "met"), { colour: "#ffffff", filled: false });
  assert.equal(noteFor(g, 1, "met", "plain"), NOTE_SEEN);
  assert.equal(kindKnown(g.marks[0], "all"), true, "Every glyph says what each one is");
  // Met: a barrier.
  o.take(3, null, [glyphEvent("L", 7, "barrier", { met: "1" })]);
  g = o.views().guide;
  assert.deepEqual(markLook(g.marks[0], "met"), { colour: "#ff5a4a", filled: true });
  assert.equal(noteFor(g, 1, "met", "plain"), NOTE_BARRIER);
  // The key song: read from work RAM.
  ram[ECCO_FLAGS] = KEY_HELD;
  o.take(4, ram, [glyphEvent("L", 9, "key", { met: "1" })]);
  g = o.views().guide;
  assert.equal(g.keyHeld, true);
  assert.equal(noteFor(g, 1, "met", "plain"), NOTE_KEY);
  assert.deepEqual(markLook(g.marks[2], "met"), { colour: "#ffd84a", filled: true });
  // Opened.
  ram[ECCO_FLAGS] = 0;
  o.take(5, ram, [glyphEvent("L", 7, "barrier", { open: "1" })]);
  g = o.views().guide;
  assert.deepEqual(markLook(g.marks[0], "met"), { colour: "#7ad97a", filled: false });
  assert.equal(noteFor(g, 1, "met", "plain"), NOTE_MARKS);
  // Air low with a last breath known comes first.
  o.take(6, null, [{ frame: 6, kind: "ecco2_air", fields: { key: "L", at: "40,30" }, data: new Uint8Array(0) }]);
  g = o.views().guide;
  assert.deepEqual(g.lastAir, { x: 40, y: 30 });
  assert.equal(noteFor(g, 0.2, "met", "plain"), NOTE_AIR);
  assert.equal(noteFor(g, 0.2, "off", "plain"), "plain", "Off says nothing new");
  // A loaded position: the list again, with barrier 7 shut. It is shut on the map; that Ecco met it is kept.
  o.take(7, ram, [listEvent("L", rows), { frame: 7, kind: "ecco2_air", fields: { key: "L", at: "" }, data: new Uint8Array(0) }]);
  g = o.views().guide;
  assert.equal(g.marks[0].open, false, "open is the game's state, never remembered");
  assert.equal(g.marks[0].met, true);
  assert.equal(g.lastAir, null);
  // The player's own mark, at Ecco's place.
  put16(ram, 0xaa1a, 300);
  put16(ram, 0xaa1e, 90);
  o.take(8, ram, []);
  o.act!({ type: "ecco2-pin" });
  assert.deepEqual(o.views().guide.pin, { x: 300, y: 90 });
  // Another level: nothing of this one.
  o.take(9, ram, [listEvent("M", [[7, 2, 0, 192, 0, 112, 0]])]);
  g = o.views().guide;
  assert.deepEqual([g.marks[0].seen, g.marks[0].met, g.pin], [false, false, null]);
  // A later session: what was met and the mark come back; a barrier's state does not.
  const later = await openPanels(rom, store);
  later.take(1, ram, [listEvent("L", rows)]);
  g = later.views().guide;
  assert.deepEqual([g.marks[0].seen, g.marks[0].met, g.marks[0].open, g.marks[2].met], [true, true, false, true]);
  assert.deepEqual(g.pin, { x: 300, y: 90 });
  later.act!({ type: "ecco2-unpin" });
  assert.equal(later.views().guide.pin, null);
  // An opened barrier needs no memory to be shown.
  const fresh = await openPanels(rom, memoryStore());
  fresh.take(1, ram, [listEvent("L", [[7, 2, 0, 192, 0, 112, 1]])]);
  assert.deepEqual(
    shownMarks(fresh.views().guide, "met").map((m) => [m.id, m.open]),
    [[7, true]],
  );
});

test("Map marks is a Display setting that starts at What Ecco has met, and the module watches the glyphs", () => {
  assert.equal(MARKS_DISPLAY.normal, "met");
  assert.deepEqual(
    MARKS_DISPLAY.choices.map((c) => c.value),
    ["off", "met", "all"],
  );
  assert.equal(marksMode("off"), "off");
  assert.equal(marksMode("nonsense"), "met");
  assert.ok(pagePanels.displaySettings?.some((s) => s.key === MARKS_DISPLAY.key));
  assert.equal(pagePanels.panels[0].id, "map");
});

test("a new level is noticed on its first frame: nothing of the level before is said of it", () => {
  const rom = madeRom();
  const ram = madeRam();
  const f = fed(rom, ram);
  const first = f.frame();
  const before = first[0].fields.key;
  f.frame();
  // The next level: another level number, barrier 7 placed elsewhere, and its record on the picture at once.
  ram[0xa7d0] = 10;
  ram[0x1100 + 4] = 0x22;
  put16(ram, 0xad9c, 0);
  put16(ram, 0xad9e, 0);
  record(ram, 0, 0xa6c4a, 0x14, 7, 144, 16);
  madeBit(ram, 7, true);
  const got = f.frame();
  assert.deepEqual(
    got.map((e) => e.kind),
    ["ecco2_glyphs", "ecco2_glyph"],
  );
  assert.notEqual(got[0].fields.key, before);
  assert.equal(got[1].fields.key, got[0].fields.key, "the glyph is spoken of under the new level's name");
  assert.deepEqual([...got[0].data.slice(0, 6)], [7, 2, 0, 128 + 16, 0, 16]);
});
