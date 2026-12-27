// Ecco: The Tides of Time: what the map remembers is never lost through the app's own doing. Through
// the panels' observer, on a store that can be made to fail: a record that cannot be read is left
// as it is and a new one begins beside it, with the player told; a read that fails is tried again
// and nothing is written meanwhile; one bad entry is left out and the rest kept; two pages on one
// record join their marks. No game file.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { joinLevel, readRecord, recordNames } from "../companion/kept.ts";
import { shownMarks } from "../companion/guide.ts";
import type { TidesViews } from "../companion/guide.ts";
import { pagePanels } from "../companion/pagepanels.ts";

const put16 = (b: Uint8Array, at: number, v: number) => b.set([(v >> 8) & 255, v & 255], at);
const put32 = (b: Uint8Array, at: number, v: number) => b.set([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255], at);
const bytes = (s: string) => new TextEncoder().encode(s);

/** A made-up cartridge with the words the readings check and two messages of our own (6 and 7). */
function madeRom(): Uint8Array {
  const rom = new Uint8Array(0x100000);
  const set: [number, number][] = [
    [0x9f19c, 0x08ea],
    [0x9f19e, 0x0005],
    [0x8543a, 0x08aa],
    [0x8543c, 0x0005],
    [0x9ea56, 0x1568],
    [0x9eab6, 0x116a],
    [0x96380, 0x48e7],
    [0x923f2, 0x7201],
    [0xbbe16, 0x41f9],
    [0xbbe18, 0x0000],
    [0xbbe1a, 0x6534],
    [0xbbe2e, 0x0038],
    [0xbbe30, 0x0070],
  ];
  for (const [at, v] of set) put16(rom, at, v);
  put32(rom, 0x5cba, 0x4000);
  for (let s = 0; s < 0x100; s++) rom[0x4000 + s * 0x20 + 0xc] = 4;
  for (const s of [0x13, 0x14]) {
    put32(rom, 0x4000 + s * 0x20 + 4, 0xa6c4a);
    rom[0x4000 + s * 0x20 + 0xc] = 5;
    rom[0x4000 + s * 0x20 + 0xd] = 6;
  }
  for (const [n, at, text] of [
    [6, 0x7100, "ONE LINE OF OUR OWN"],
    [7, 0x7200, "ANOTHER OF OURS"],
  ] as const) {
    put32(rom, 0x6534 + n * 4, at);
    rom.set(
      [...text].map((c) => c.charCodeAt(0)),
      at,
    );
  }
  return rom;
}
function madeRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  put16(ram, 0xdcc6 + 0x1a, 4);
  put16(ram, 0xdcc6 + 0x1c, 2);
  ram[0xa7d0] = 9;
  put16(ram, 0xaa1a, 300);
  put16(ram, 0xaa1e, 40);
  return ram;
}

/** A store in memory that counts its writes and notices, and can be made to fail. */
function testStore(first: Record<string, Uint8Array> = {}) {
  const data = new Map<string, Uint8Array>(Object.entries(first));
  const s = {
    data,
    sets: [] as string[],
    told: 0,
    failGets: 0,
    failSets: 0,
    unreadable() {
      s.told++;
    },
    get: async (k: string) => {
      if (s.failGets > 0) {
        s.failGets--;
        throw new Error("the storage did not answer");
      }
      return data.get(k) ?? null;
    },
    set: async (k: string, b: Uint8Array) => {
      if (s.failSets > 0) {
        s.failSets--;
        throw new Error("the storage is full");
      }
      s.sets.push(k);
      data.set(k, b);
    },
    keys: async (p: string) => [...data.keys()].filter((k) => k.startsWith(p)).sort(),
  };
  return s;
}
type Store = ReturnType<typeof testStore>;
type Page = PageObserver<TidesViews> & { settled(): Promise<void> };
const open = async (store: Store, rom = madeRom()) =>
  (await pagePanels.observe!({ rom, store: store as PanelStore, now: () => 0 })) as unknown as Page;
const ROWS = [
  [7, 2, 0, 192, 0, 112, 0],
  [9, 1, 1, 32, 0, 216, 0],
];
const list = (key = "L"): HookEvent => ({
  frame: 0,
  kind: "ecco2_glyphs",
  fields: { key, count: "2" },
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
const [FIRST, BESIDE] = recordNames("");

test("a record that cannot be read is never written over: a new one begins beside it and the player is told", async () => {
  const good = JSON.stringify({ ecco2marks: 2, levels: { L: { epoch: 0, seen: [7], met: [7], heard: [], pin: null, pinRev: 0 } } });
  const cases: [string, Uint8Array][] = [
    ["cut short", bytes(good.slice(0, good.length - 9))],
    ["not JSON", bytes("these are not the marks")],
    ["empty", new Uint8Array(0)],
    ["null", bytes("null")],
    ["a list", bytes("[]")],
    ["another shape", bytes('{"levels":5}')],
    ["the first version's shape", bytes('{"levels":[["L",{"seen":[7],"met":[7],"pin":null,"heard":[]}]]}')],
    ["a newer version", bytes('{"ecco2marks":3,"levels":{"L":{"seen":[7],"new":true}}}')],
  ];
  for (const [name, was] of cases) {
    const store = testStore({ [FIRST]: was });
    const o = await open(store);
    o.take(1, madeRam(), [list()]);
    assert.deepEqual(marks(o), [], name);
    o.take(2, null, [met(9, "key")]);
    await o.settled();
    assert.deepEqual(store.data.get(FIRST), was, `${name}: the record is as it was`);
    assert.deepEqual(store.sets, [BESIDE], `${name}: one write, beside it`);
    assert.equal(store.told, 1, `${name}: the player is told once`);
    assert.equal(o.views().guide.trouble, true, name);
    // The next session reads the one beside it, and writes there.
    const later = await open(store);
    later.take(1, madeRam(), [list()]);
    assert.deepEqual(marks(later), ["key9+met"], name);
    later.take(2, null, [met(7, "barrier")]);
    await later.settled();
    assert.deepEqual(store.data.get(FIRST), was, name);
    assert.deepEqual(
      [...readRecord(store.data.get(BESIDE)!)!.get("L")!.met].sort((x, y) => x - y),
      [7, 0x109],
      name,
    );
  }
});

test("a read that fails is tried again; nothing is written meanwhile and nothing kept is lost", async () => {
  const good = bytes(
    JSON.stringify({
      ecco2marks: 2,
      levels: { L: { epoch: 0, seen: [7], met: [7], heard: [{ n: 6, part: 0, x: 1, y: 2, t: 1 }], pin: { x: 5, y: 6 }, pinRev: 1 } },
    }),
  );
  const store = testStore({ [FIRST]: good });
  store.failGets = 3;
  const o = await open(store);
  o.take(1, madeRam(), [list()]);
  o.take(2, null, [met(9, "key")]);
  await o.settled();
  assert.deepEqual(store.sets, [], "no write before a read has succeeded");
  assert.deepEqual(store.data.get(FIRST), good);
  assert.equal(store.told, 0, "a read that fails is not an unreadable record");
  assert.deepEqual(marks(o), ["key9+met"], "what this session met is shown meanwhile");
  // The store answers again: the record is read, joined and written whole.
  store.failGets = 0;
  for (let i = 0; i < 200; i++) o.take(3 + i, null, []);
  await o.settled();
  assert.deepEqual(marks(o), ["barrier7+met", "key9+met"]);
  assert.deepEqual(o.views().guide.pin, { x: 5, y: 6 });
  assert.equal(o.views().guide.clues.length, 1);
  const kept = readRecord(store.data.get(FIRST)!)!.get("L")!;
  assert.deepEqual(
    [...kept.met].sort((x, y) => x - y),
    [7, 0x109],
  );
  assert.deepEqual(kept.pin, { x: 5, y: 6 });
  // A write that fails is tried again too.
  store.failSets = 1;
  o.take(300, null, [heard(7, "30,30")]);
  await o.settled();
  for (let i = 0; i < 200; i++) o.take(301 + i, null, []);
  await o.settled();
  assert.deepEqual(
    readRecord(store.data.get(FIRST)!)!
      .get("L")!
      .heard.map((h) => h.n)
      .sort((x, y) => x - y),
    [6, 7],
  );
});

test("one bad entry is left out, not the record", async () => {
  const record = {
    ecco2marks: 2,
    levels: {
      L: {
        epoch: 0,
        seen: [7, "x", -1, null],
        met: "no",
        heard: [null, { n: 6, x: 1, y: 2 }, { n: "6" }, 5, { n: 7, part: 0, x: "a", y: 2, t: 2 }],
        pin: {},
        pinRev: "?",
      },
      M: 5,
      N: null,
      O: { seen: [7] },
    },
  };
  const store = testStore({ [FIRST]: bytes(JSON.stringify(record)) });
  const o = await open(store);
  o.take(1, madeRam(), [list()]);
  const g = o.views().guide;
  assert.deepEqual(
    g.marks.map((m) => [m.id, m.seen, m.met]),
    [
      [7, true, false],
      [9, false, false],
    ],
  );
  assert.deepEqual(
    g.clues.map((c) => [c.n, c.x, c.y]),
    [[6, 1, 2]],
  );
  assert.equal(g.pin, null);
  assert.equal(store.told, 0, "the record is readable");
  o.take(2, null, [met(9, "key")]);
  await o.settled();
  const kept = readRecord(store.data.get(FIRST)!)!;
  assert.deepEqual(
    kept.get("L")!.seen.sort((x, y) => x - y),
    [7, 0x109],
  );
  assert.deepEqual(kept.get("O")!.seen, [7], "another level's good entry is kept");
  assert.equal(kept.has("M"), false);
});

test("two pages on one record join their marks", async () => {
  const store = testStore();
  const a = await open(store);
  const b = await open(store);
  a.take(1, madeRam(), [list()]);
  b.take(1, madeRam(), [list()]);
  a.take(2, null, [met(7, "barrier")]);
  b.take(2, null, [met(9, "key"), heard(6, "10,10")]);
  await a.settled();
  await b.settled();
  await a.settled();
  // Both wrote at once; each read the record back and wrote again what the other's write had left out.
  assert.deepEqual(
    [...readRecord(store.data.get(FIRST)!)!.get("L")!.met].sort((x, y) => x - y),
    [7, 0x109],
  );
  a.take(3, null, [heard(7, "20,20")]);
  await a.settled();
  const kept = readRecord(store.data.get(FIRST)!)!.get("L")!;
  assert.deepEqual(
    [...kept.met].sort((x, y) => x - y),
    [7, 0x109],
  );
  assert.deepEqual(
    kept.heard.map((h) => h.n).sort((x, y) => x - y),
    [6, 7],
  );
  // The page that wrote last shows the other's marks too, and a third sees all of it.
  assert.deepEqual(marks(a), ["barrier7+met", "key9+met"]);
  const c = await open(store);
  c.take(1, madeRam(), [list()]);
  assert.deepEqual(marks(c), ["barrier7+met", "key9+met"]);
  assert.equal(c.views().guide.clues.length, 2);
});

test("joining two accounts of a level: everything either holds, the later forgetting whole, the mark set last", () => {
  const a = { epoch: 0, seen: [1, 2], met: [1], heard: [{ n: 6, part: 0, x: 1, y: 1, t: 1 }], pin: { x: 1, y: 1 }, pinRev: 1 };
  const b = { epoch: 0, seen: [2, 3], met: [3], heard: [{ n: 6, part: 0, x: 9, y: 9, t: 4 }, { n: 7, part: 1, x: 2, y: 2, t: 2 }], pin: null, pinRev: 2 }; // biome-ignore format: one account a line
  const j = joinLevel(a, b);
  assert.deepEqual([j.seen.sort((x, y) => x - y), j.met.sort((x, y) => x - y), j.pin, j.pinRev], [[1, 2, 3], [1, 3], null, 2]);
  assert.deepEqual(
    j.heard.map((h) => [h.n, h.part, h.x, h.t]),
    [
      [7, 1, 2, 2],
      [6, 0, 9, 4],
    ],
  );
  const forgotten = { epoch: 1, seen: [], met: [], heard: [], pin: null, pinRev: 3 };
  assert.deepEqual(joinLevel(a, forgotten), forgotten);
  assert.deepEqual(joinLevel(forgotten, b), forgotten);
});

const EARLIER_GOOD =
  '{"levels":[["L",{"seen":[7],"met":[7],"pin":{"x":5,"y":6},"heard":[{"n":6,"x":1,"y":2}]}],["OLD",{"seen":[1],"met":[],"pin":null,"heard":[]}]]}';

test("what an earlier version kept for the whole device is shown, and its record is never written", async () => {
  const was = bytes(EARLIER_GOOD);
  const store = testStore({ "map-marks.json": was });
  const o = await open(store);
  o.take(1, madeRam(), [list()]);
  assert.deepEqual(marks(o), ["barrier7+met"]);
  assert.deepEqual(o.views().guide.pin, { x: 5, y: 6 });
  assert.deepEqual(
    o.views().guide.clues.map((c) => [c.n, c.x, c.y]),
    [[6, 1, 2]],
  );
  o.take(2, null, [met(9, "key")]);
  o.act!({ type: "ecco2-unpin" });
  await o.settled();
  assert.deepEqual(store.data.get("map-marks.json"), was, "never written");
  assert.deepEqual(store.sets, [FIRST, FIRST].slice(0, store.sets.length), "only the new record is written");
  assert.ok(store.sets.length >= 1);
  // The new record holds the old marks as well, and the mark the player cleared stays cleared.
  const later = await open(store);
  later.take(1, madeRam(), [list()]);
  assert.deepEqual(marks(later), ["barrier7+met", "key9+met"]);
  assert.equal(later.views().guide.pin, null);
  assert.deepEqual(readRecord(store.data.get(FIRST)!)!.get("OLD")!.seen, [1], "another level's marks come along");
});

test("an earlier record with bad entries, or one that cannot be read, never stops the panels and is never written", async () => {
  // One bad entry is left out: the panels draw, and the rest is kept.
  const odd = bytes(
    '{"levels":[["L",{"seen":[7,null,"9"],"met":[7],"pin":{},"heard":[null,{"n":6,"x":1,"y":2},{"n":"7","x":1,"y":1},7]}],["M",5],null,[3,{}]]}',
  );
  const store = testStore({ "map-marks.json": odd });
  const o = await open(store);
  o.take(1, madeRam(), [list()]);
  const g = o.views().guide;
  assert.deepEqual(marks(o), ["barrier7+met"]);
  assert.deepEqual(
    g.clues.map((c) => c.n),
    [6],
  );
  assert.equal(g.pin, null);
  assert.equal(store.told, 0);
  for (const [name, text] of [
    ["cut short", EARLIER_GOOD.slice(0, 40)],
    ["not JSON", "marks"],
    ["empty", ""],
    ["null", "null"],
    ["another shape", '{"levels":5}'],
  ]) {
    const was = bytes(text);
    const s = testStore({ "map-marks.json": was });
    const p = await open(s);
    p.take(1, madeRam(), [list()]);
    p.take(2, null, [met(9, "key")]);
    await p.settled();
    assert.deepEqual(s.data.get("map-marks.json"), was, name);
    assert.deepEqual(s.sets, [FIRST], name);
    assert.equal(s.told, 1, `${name}: the player is told`);
    assert.equal(p.views().guide.trouble, true, name);
    assert.deepEqual(marks(p), ["key9+met"], name);
  }
});

test("an earlier record whose read fails is read later, never taken for nothing kept", async () => {
  const was = bytes(EARLIER_GOOD);
  const store = testStore({ "map-marks.json": was });
  store.failGets = 4;
  const o = await open(store);
  o.take(1, madeRam(), [list()]);
  assert.deepEqual(marks(o), []);
  store.failGets = 0;
  for (let i = 0; i < 200; i++) o.take(2 + i, null, []);
  await o.settled();
  assert.deepEqual(marks(o), ["barrier7+met"]);
  assert.equal(store.told, 0);
  assert.deepEqual(store.data.get("map-marks.json"), was);
});
