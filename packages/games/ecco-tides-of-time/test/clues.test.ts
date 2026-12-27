// Ecco: The Tides of Time's Clues: the messages the game has shown Ecco in a level, kept so they
// can be read again. Without a game file: the reading of a message on a made-up cartridge (our own
// words, never the game's), the watcher's hook, what the page keeps, the Clues panel and the map's
// mark, on the stand-in page. On the running game: test/clues-route.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Genesis } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { MAP_OFF } from "../../shared/eccomap.ts";
import type { EccoMapView } from "../../shared/eccomap.ts";
import { TALK, glyphWatch, messagePages, talks } from "../glyphs.ts";
import { NOTE_CLUE, noteFor } from "../companion/guide.ts";
import type { GuideView, TidesViews } from "../companion/guide.ts";
import { NO_CLUES, NO_CLUES_HERE, cluesPanel } from "../companion/cluespanel.ts";
import { tidesMap } from "../companion/mappanel.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { Part, SIZE, TOOLS, withPage } from "./standin.ts";

const put16 = (b: Uint8Array, at: number, v: number) => b.set([(v >> 8) & 255, v & 255], at);
const put32 = (b: Uint8Array, at: number, v: number) => b.set([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255], at);
const text = (b: Uint8Array, at: number, s: string) => b.set([...s].map((c) => c.charCodeAt(0)).concat(0), at);

/** A made-up cartridge with the words every reading checks, the talk routine's too, and four messages of our own. */
function madeRom(talk = true): Uint8Array {
  const rom = new Uint8Array(0x100000);
  const words: [number, number][] = [
    [0x9f19c, 0x08ea],
    [0x9f19e, 0x0005],
    [0x8543a, 0x08aa],
    [0x8543c, 0x0005],
    [0x9ea56, 0x1568],
    [0x9eab6, 0x116a],
    [0x96380, 0x48e7],
    [0x923f2, 0x7201],
  ];
  if (talk) words.push([0xbbe16, 0x41f9], [0xbbe18, 0x0000], [0xbbe1a, 0x6534], [0xbbe2e, 0x0038], [0xbbe30, 0x0070]);
  for (const [at, v] of words) put16(rom, at, v);
  const sorts = 0x4000;
  put32(rom, 0x5cba, sorts);
  for (let s = 0; s < 0x100; s++) rom[sorts + s * 0x20 + 0xc] = 4;
  for (const s of [0x13, 0x14]) {
    put32(rom, sorts + s * 0x20 + 4, 0xa6c4a);
    rom[sorts + s * 0x20 + 0xc] = 5;
    rom[sorts + s * 0x20 + 0xd] = 6;
  }
  // Messages 5 to 9: two pages with line breaks and a mark at the start; one line; no text; not text; nowhere.
  put32(rom, 0x6534 + 5 * 4, 0x7000);
  text(rom, 0x7000, "*\nthe RED door\nwants a song\r\n\nFIND IT   to the\neast");
  put32(rom, 0x6534 + 6 * 4, 0x7100);
  text(rom, 0x7100, "*ONE LINE OF OUR OWN");
  put32(rom, 0x6534 + 7 * 4, 0x7200);
  put32(rom, 0x6534 + 8 * 4, 0x7300);
  rom.set([0x41, 0x01, 0x42, 0x00], 0x7300);
  put32(rom, 0x6534 + 9 * 4, 0x00ffff00);
  return rom;
}

/** Work RAM with a level of 4 by 2 blocks that places nothing, and Ecco at 300,40. */
function madeRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  put32(ram, 0xdcbc, 0xffff1000);
  put32(ram, 0xdcc0, 0xffff1100);
  put16(ram, 0xdcc4, 8);
  put16(ram, 0xae52, 4);
  for (let i = 0; i < 8; i++) put16(ram, 0x1000 + i * 2, 0xffff);
  put16(ram, 0xdcc6 + 0x1a, 4);
  put16(ram, 0xdcc6 + 0x1c, 2);
  ram[0xa7d0] = 9;
  put16(ram, 0xaa1a, 300);
  put16(ram, 0xaa1e, 40);
  return ram;
}

test("a message is read as pages of plain words, and anything that is not a message is refused", () => {
  const rom = madeRom();
  assert.equal(talks(rom), true);
  assert.deepEqual(messagePages(rom, 5), ["THE RED DOOR WANTS A SONG", "FIND IT TO THE EAST"]);
  assert.deepEqual(messagePages(rom, 6), ["ONE LINE OF OUR OWN"]);
  assert.equal(messagePages(rom, 7), null, "no text");
  assert.equal(messagePages(rom, 8), null, "bytes that are not text");
  assert.equal(messagePages(rom, 9), null, "a pointer outside the cartridge");
  assert.equal(messagePages(rom, 300), null);
  assert.equal(messagePages(rom, -1), null);
  assert.equal(talks(madeRom(false)), false);
});

interface Fake {
  events: HookEvent[];
  hooks: Map<number, (m: Genesis) => void>;
  r: Uint32Array;
  watch: ReturnType<typeof glyphWatch>;
  talk(n: number, talker: number): HookEvent[];
}
function fake(rom: Uint8Array, ram: Uint8Array): Fake {
  const events: HookEvent[] = [];
  const hooks = new Map<number, (m: Genesis) => void>();
  const r = new Uint32Array(16);
  const machine = { rom, ram, cpu: { r }, onExec: (pc: number, fn: (m: Genesis) => void) => void hooks.set(pc, fn) } as unknown as Genesis;
  const watch = glyphWatch(machine, {
    push: (kind, fields, data) => events.push({ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  return {
    events,
    hooks,
    r,
    watch,
    talk(n, talker) {
      r[3] = 0xabcd00 | n;
      r[11] = talker;
      const before = events.length;
      hooks.get(TALK)?.(machine);
      return events.slice(before);
    },
  };
}

test("the watcher says which message the game is about to show and where the speaker is", () => {
  const rom = madeRom();
  const ram = madeRam();
  const f = fake(rom, ram);
  assert.deepEqual([...f.hooks.keys()], [TALK]);
  assert.deepEqual(f.talk(5, 0), [], "nothing before the level is known");
  f.watch.afterFrame();
  const level = f.events[0].fields.key;
  // A record speaks: its own place.
  const at = 0xb134 + 3 * 0x80;
  put16(ram, at + 0x24, 224);
  put16(ram, at + 0x28, 104);
  assert.deepEqual(
    f.talk(5, 0xffff0000 | at).map((e) => [e.kind, e.fields.key, e.fields.n, e.fields.at]),
    [["ecco2_heard", level, "5", "224,104"]],
  );
  // The speaker is not one of the records: Ecco's own place.
  assert.deepEqual(
    f.talk(6, 0xffffa000).map((e) => [e.fields.n, e.fields.at]),
    [["6", "300,40"]],
  );
  // Nothing in the game's memory was touched.
  assert.equal(ram[at + 0x15], 0);
  // A cartridge whose talk routine is elsewhere gets no hook at all.
  assert.deepEqual([...fake(madeRom(false), madeRam()).hooks.keys()], []);
});

function memoryStore(): PanelStore {
  const data = new Map<string, Uint8Array>();
  return {
    get: async (k) => data.get(k) ?? null,
    set: async (k, b) => void data.set(k, b),
    keys: async (p) => [...data.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}
const openPanels = async (rom: Uint8Array, store: PanelStore) =>
  (await pagePanels.observe!({ rom, store, now: () => 0 })) as unknown as PageObserver<TidesViews>;
const list = (key: string): HookEvent => ({ frame: 0, kind: "ecco2_glyphs", fields: { key, count: "0" }, data: new Uint8Array(0) });
const heard = (key: string, n: number, at: string): HookEvent => ({
  frame: 0,
  kind: "ecco2_heard",
  fields: { key, n: String(n), at },
  data: new Uint8Array(0),
});

test("the page keeps what was heard in each level, newest first, between sessions; what cannot be read is left out", async () => {
  const rom = madeRom();
  const ram = madeRam();
  const store = memoryStore();
  const o = await openPanels(rom, store);
  o.take(1, ram, [list("L")]);
  assert.deepEqual(o.views().guide.clues, []);
  o.take(2, null, [heard("L", 6, "224,104")]);
  o.take(3, null, [heard("L", 5, "40,30"), heard("L", 8, "1,1"), heard("M", 6, "9,9")]);
  assert.deepEqual(o.views().guide.clues, [
    { n: 5, x: 40, y: 30, pages: ["THE RED DOOR WANTS A SONG", "FIND IT TO THE EAST"] },
    { n: 6, x: 224, y: 104, pages: ["ONE LINE OF OUR OWN"] },
  ]);
  // Heard again (the same frames after a rewind, or the player sang again): once, at the top, at its new place.
  o.take(4, null, [heard("L", 6, "230,110")]);
  assert.deepEqual(
    o.views().guide.clues.map((c) => [c.n, c.x]),
    [
      [6, 230],
      [5, 40],
    ],
  );
  // A loaded position sends the list again: what was heard stays (the player did hear it).
  o.take(5, ram, [list("L")]);
  assert.equal(o.views().guide.clues.length, 2);
  // Another level has its own.
  o.take(6, ram, [list("M")]);
  assert.deepEqual(o.views().guide.clues, []);
  // A later session.
  const later = await openPanels(rom, store);
  later.take(1, ram, [list("L")]);
  assert.deepEqual(
    later.views().guide.clues.map((c) => c.n),
    [6, 5],
  );
  // The line under the map points at the Clues panel when a clue is all the map has to show.
  const g = later.views().guide;
  assert.equal(noteFor(g, 1, "met", "plain"), NOTE_CLUE);
  assert.equal(noteFor(g, 1, "off", "plain"), "plain");
});

const MAP: EccoMapView = {
  ...MAP_OFF,
  on: true,
  levelWidth: 512,
  levelHeight: 256,
  width: 64,
  height: 32,
  square: 8,
  colours: "135".repeat(64 * 32),
  at: { x: 256, y: 128, angle: 0 },
  screen: { x: 96, y: 16, width: 320, height: 224 },
};
const GUIDE: GuideView = {
  key: "L",
  marks: [],
  keyHeld: false,
  lastAir: null,
  pin: null,
  at: { x: 256, y: 128 },
  clues: [
    { n: 6, x: 224, y: 104, pages: ["ONE LINE OF OUR OWN"] },
    { n: 5, x: 40, y: 30, pages: ["THE RED DOOR WANTS A SONG", "FIND IT TO THE EAST"] },
  ],
};
const views = (map: EccoMapView, guide: GuideView): TidesViews => ({
  map,
  status: map.on ? { level: 9, name: "Two Tides", air: 1, health: 1 } : null,
  guide,
});

test("the Clues panel lists what was heard, newest first, and says so when there is nothing", () => {
  assert.equal(pagePanels.panels.length, 3);
  assert.deepEqual([pagePanels.panels[2].id, pagePanels.panels[2].title], ["clues", "Clues"]);
  withPage(null, () => {
    const root = new Part();
    const draw = (v: TidesViews) => cluesPanel.draw(root as unknown as HTMLElement, v, SIZE, TOOLS);
    draw(views(MAP, GUIDE));
    const rows = root.children[0].children.filter((c) => c.className === "clue");
    assert.deepEqual(
      rows.map((row) => row.children.map((p) => p.textContent)),
      [["ONE LINE OF OUR OWN"], ["THE RED DOOR WANTS A SONG", "FIND IT TO THE EAST"]],
    );
    // While the game's own message covers the picture the map is off: the list stays.
    draw(views(MAP_OFF, GUIDE));
    assert.equal(root.children[0].children.filter((c) => c.className === "clue").length, 2);
    draw(views(MAP, { ...GUIDE, clues: [] }));
    assert.deepEqual(
      root.children[0].children.map((c) => [c.className, c.textContent]),
      [["note", NO_CLUES]],
    );
    draw(views(MAP_OFF, { ...GUIDE, clues: [] }));
    assert.deepEqual(
      root.children[0].children.map((c) => [c.className, c.textContent]),
      [["note", NO_CLUES_HERE]],
    );
  });
});

test("the map marks where each clue was heard with a square, unless Map marks is Off", () => {
  const squares = (root: Part) => root.querySelector("canvas")!.calls.filter((c) => c[0] === "strokeStyle=" && c[1] === "#c9a2ff").length;
  withPage(null, () => {
    const root = new Part();
    tidesMap.draw(root as unknown as HTMLElement, views(MAP, GUIDE), SIZE, TOOLS);
    assert.equal(squares(root), 2);
    assert.equal(root.querySelector(".note")!.textContent, NOTE_CLUE);
  });
  withPage("off", () => {
    const root = new Part();
    tidesMap.draw(root as unknown as HTMLElement, views(MAP, GUIDE), SIZE, TOOLS);
    assert.equal(squares(root), 0);
  });
});
