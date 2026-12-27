// Small faults of the panels, each as a made-up case: the pictures, the work RAM, the panels'
// sizes and the frame counts here are built by hand, not taken from play. Nothing runs the game.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import type { ArtMapPicture } from "../../shared/artmap.ts";
import { observer } from "../companion/observer.ts";
import { movesParts, pagePanels, plainFont, plainHeight, slotWords } from "../companion/pagepanels.ts";
import { markSpot } from "../companion/pagepicture.ts";
import { PageTracker } from "../companion/pagetracker.ts";
import { HERO, PAGE, PANEL, REC } from "../memory.ts";
import { mergeArt } from "../pageart.ts";
import { readPage, surelyVisited } from "../pages.ts";
import { copies } from "./copies.ts";
import { Part, standIn } from "./standin.ts";

const tools: PanelTools = { store: null as never, act: () => {}, redraw: () => {}, show: () => {} };

test("Moves fits the one-screen pop-up: its letters give way until the last line is in sight", (t) => {
  standIn(t);
  // Made up: no game runs, and the pad is called a six-button one, the taller of the two layouts.
  const blank = observer(null, null).views();
  const views = { ...blank, card: { ...blank.card, pad: "six" as const } };
  const moves = pagePanels.panels.find((panel) => panel.id === "moves");
  assert.ok(moves);
  // The pop-up's room on a 1920 by 1080 screen and on a 1280 by 800 one, and the page's unit there.
  for (const [width, height, unit] of [
    [1891, 965, 9.08],
    [1258, 715, 6.72],
  ]) {
    const root = new Part("div");
    moves.draw(root as unknown as HTMLElement, views, { width, height, mm: unit }, tools);
    const host = root.children[0];
    const font = Number.parseFloat(host.style.fontSize) / unit;
    assert.ok(font >= 3.7 && font < 5, `${width} by ${height}: letters of ${font} units`);
    const parts = movesParts(views.card);
    assert.ok(plainHeight(parts, font, { width, height, mm: unit }) <= height, `${width} by ${height}: fits at ${font}`);
    // The reckoning is not kinder than the letters really are: a browser measured 1098 and 813 pixels at 5 units.
    assert.ok(
      plainHeight(parts, 5, { width, height, mm: unit }) >= (width > 1500 ? 1098 : 813) - 12,
      `${width}: ${plainHeight(parts, 5, { width, height, mm: unit })}`,
    );
  }
  // Where there is room the letters stay at 5 units; in a tall narrow column they stop at the smallest and the panel scrolls.
  assert.equal(plainFont([{ head: "Moves" }, { note: "One line." }], { width: 1200, height: 800, mm: 8 }), 5);
  assert.equal(plainFont(Array(40).fill({ note: "A long list of lines." }), { width: 400, height: 300, mm: 8 }), 3.7);
});

/** A made-up picture: `drawn` cells, each in one plain colour, the rest not seen yet. */
function plain(cellsX: number, cellsY: number, colour: (cell: number) => number | null): ArtMapPicture {
  const cram = new Uint16Array(64);
  const tiles = [new Uint8Array(64)];
  const grid = new Uint16Array(cellsX * cellsY);
  const known = new Map<number, number>();
  for (let cell = 0; cell < grid.length; cell++) {
    const c = colour(cell);
    if (c === null) continue;
    if (!known.has(c)) {
      known.set(c, known.size + 1);
      cram[known.size] = c;
      tiles.push(new Uint8Array(64).fill(known.size));
    }
    grid[cell] = known.get(c) ?? 0;
  }
  const all = new Uint8Array(tiles.length * 64);
  tiles.forEach((tile, i) => void all.set(tile, i * 64));
  return {
    key: "made-up",
    width: cellsX * 8,
    height: cellsY * 8,
    cellsX,
    cellsY,
    cram,
    tiles: all,
    tileCount: tiles.length,
    grid,
    shadowHighlight: false,
  };
}
const colours = (picture: ArtMapPicture): number[] =>
  [...picture.grid].map((tile) => (tile ? picture.cram[picture.tiles[tile * 64]] & 0xeee : -1));

test("an old dark picture and a new bright one are never joined: no strip of yesterday beside today", () => {
  const DARK = 0x222;
  const BRIGHT = 0xaaa;
  // Yesterday: the whole frame, in the rain. Today: the same frame, bright, seen as far as its fourth column.
  const kept = plain(6, 4, () => DARK);
  const fresh = plain(6, 4, (cell) => (cell % 6 < 4 ? BRIGHT : null));
  assert.equal(mergeArt(kept, fresh), kept, "the kept one stays whole while the new one has fewer cells");
  const grown = plain(6, 4, () => BRIGHT);
  assert.equal(mergeArt(kept, grown), grown, "and gives way once the new one has as many");
  // Where the two mostly agree (one cell differs: a figure stood there), the new one fills the gaps as before.
  const same = plain(6, 4, (cell) => (cell % 6 >= 4 ? null : cell === 7 ? 0xe00 : DARK));
  assert.deepEqual(
    colours(mergeArt(kept, same)),
    colours(kept).map((c, cell) => (cell === 7 ? 0xe00 : c)),
  );
});

test("an item's mark stays inside its own frame", () => {
  // Made up after the fifth page's fourth frame: its top is at 192, two of its items at 184.
  const frame = { left: 300, top: 192, right: 560, bottom: 380 };
  assert.deepEqual(markSpot(frame, { x: 400, y: 184 }), { x: 400, y: 200 });
  assert.deepEqual(markSpot(frame, { x: 400, y: 300 }), { x: 400, y: 294 }, "a mark well inside stands where it stood");
  assert.deepEqual(markSpot(frame, { x: 298, y: 400 }), { x: 308, y: 372 });
});

test("slot names in a narrow column: smaller letters before a cut word", () => {
  // A PC column 480 wide with Normal letters, and 360 wide with Small: a slot's room for its name and the letters.
  for (const [room, font] of [
    [98, 30.1],
    [74, 22.2],
    [137, 37],
  ])
    for (const name of ["Dynamite", "Grenade", "Mystery item", "Super-hero fist", "Iced tea"]) {
      const words = slotWords(name, room, font);
      // A browser measured "Dynamite" at 131 pixels in letters of 30.1: 0.544 of the size for each letter.
      assert.ok(words.text.length * 0.55 * words.font <= room, `${name} in ${room}: ${JSON.stringify(words)}`);
      assert.ok(words.font >= 12, `${name}: letters of ${words.font} pixels`);
    }
});

/** Made-up work RAM: the hero in a panel of the first page, and one more record. */
function madeUp(panel: number, x: number, y: number, other?: { kind: number; x: number; y: number }): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const put = (address: number, value: number) => {
    ram[address] = (value >> 8) & 0xff;
    ram[address + 1] = value & 0xff;
  };
  const record = (at: number, kind: number, rx: number, ry: number) => {
    put(at, 0xffff);
    put(at + 0x16, 0xffff);
    put(at + 0x18, 0x5000);
    put(at + 0x10, 1);
    for (const o of [REC.x, 0x1a]) put(at + o, rx);
    for (const o of [REC.y, 0x1c]) put(at + o, ry);
    put(at + REC.kind, kind);
  };
  put(PAGE, 0);
  put(PANEL, panel);
  put(HERO - 2, 0xffff);
  put(HERO, 0x6000);
  record(0x6000, 0x0001, x, y);
  if (other) record(0x6100, other.kind, other.x, other.y);
  return ram;
}

test("the note of a hidden item goes when the game no longer holds one in the frame", (t) => {
  const copy = copies()[0];
  if (!copy) return t.skip("no Comix Zone ROM here");
  const layout = readPage(copy.rom, 0);
  assert.ok(layout);
  const frame = layout.panels[3];
  const tracker = new PageTracker(copy.rom);
  const x = frame.left + 40;
  const y = frame.top + 100;
  assert.equal(tracker.view(madeUp(3, x, y, { kind: 0x3001, x: frame.right - 40, y: frame.bottom - 40 })).hidden, true);
  assert.equal(
    tracker.view(madeUp(3, x, y, { kind: 0x3005, x: frame.right - 40, y: frame.bottom - 40 })).hidden,
    false,
    "found: a knife now",
  );
  assert.equal(tracker.view(madeUp(3, x, y)).hidden, false, "taken");
  assert.equal(tracker.view(madeUp(3, x, y, { kind: 0x3001, x: frame.left - 200, y: frame.top })).hidden, false, "another frame's");
});

test("a short Rewind keeps the way walked; a state from elsewhere keeps only what must be true", (t) => {
  const copy = copies()[0];
  if (!copy) return t.skip("no Comix Zone ROM here");
  const layout = readPage(copy.rom, 0);
  assert.ok(layout);
  const jump = { frame: 0, kind: "jump", fields: {}, data: new Uint8Array(0) };
  // The fifth frame is reached by two ways (0,1,2,3,4 and 0,1,7,8,9,4). The long way, a look every fourth frame.
  const walk = (tracker: PageTracker) => {
    let frame = 1000;
    for (const panel of [0, 1, 2, 3, 4])
      for (let step = 0; step < 50; step++, frame += 4) tracker.view(madeUp(panel, 100 + step * 2, 700), frame);
    return frame - 4;
  };
  const tracker = new PageTracker(copy.rom);
  const last = walk(tracker);
  assert.deepEqual(tracker.view(madeUp(4, 198, 700), last).trail, [0, 1, 2, 3, 4]);
  // Two seconds back, still in the fifth frame, between two looks.
  tracker.event(jump);
  assert.deepEqual(tracker.view(madeUp(4, 139, 700), last - 118).trail, [0, 1, 2, 3, 4], "a short Rewind");
  // Further back, into the fourth frame: the trail as it stood then.
  tracker.event(jump);
  assert.deepEqual(tracker.view(madeUp(3, 150, 700), 1000 + 3 * 200 + 100).trail, [0, 1, 2, 3]);
  // A state that is not this sitting's past: another place at that time, a later time, or no time given.
  for (const [what, x, frame] of [
    ["the hero stood elsewhere then", 400, last - 118],
    ["later than anything seen", 139, last + 5000],
    ["no frame count", 139, undefined],
  ] as const) {
    const other = new PageTracker(copy.rom);
    walk(other);
    other.event(jump);
    assert.deepEqual(other.view(madeUp(4, x, 700), frame).trail, surelyVisited(layout, 4), what);
  }
});
