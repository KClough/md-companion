// This file holds spoilers: it names how the game's pages split and join.
//
// The six pages as read from the ROM: the same on every release, each exit leading somewhere, and
// the first page's panels and things where play found them.

import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGES, type Panel, pageTable, readPage, surelyVisited } from "../pages.ts";
import { copies } from "./copies.ts";

/** A page's ways as text: for each panel, where each of its exits leads ("r1" right to panel 1, "d7", "l4", "r-" the page's end). */
const ways = (rom: Uint8Array, index: number): string => {
  const page = readPage(rom, index);
  assert.ok(page);
  return page.panels.map((p) => p.exits.map((e) => e.way[0] + (e.to ?? "-")).join("+") || ".").join(" ");
};

/** True when two records frame the same place on the page: one lies inside the other. */
const samePlace = (a: Panel, b: Panel): boolean => {
  const [inner, outer] = (a.bottom - a.top) * (a.right - a.left) <= (b.bottom - b.top) * (b.right - b.left) ? [a, b] : [b, a];
  return inner.left >= outer.left - 8 && inner.right <= outer.right + 8 && inner.top >= outer.top - 8 && inner.bottom <= outer.bottom + 8;
};

test("a ROM with no page table gives no pages", () => {
  const blank = new Uint8Array(0x200000);
  assert.equal(pageTable(blank), -1);
  assert.equal(readPage(blank, 0), null);
  assert.equal(readPage(new Uint8Array(0x100), 0), null);
});

test("every release holds the same six pages", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    assert.ok(pageTable(copy.rom) > 0, `${copy.name}: the table of pages`);
    assert.equal(readPage(copy.rom, PAGES), null);
    const pages = [...Array(PAGES)].map((_, i) => readPage(copy.rom, i));
    for (const [i, page] of pages.entries()) {
      assert.ok(page, `${copy.name}: page ${i}`);
      assert.deepEqual([page.width, page.height], [832, 960], `${copy.name}: page ${i} is 104 by 120 tiles`);
      for (const p of page.panels) {
        assert.ok(
          p.left < p.right && p.top < p.bottom && p.right <= page.width && p.bottom <= page.height,
          `${copy.name}: page ${i} panel ${p.index} lies on the page`,
        );
        for (const e of p.exits)
          assert.ok(e.to === null || (e.to !== p.index && e.to < page.panels.length), `${copy.name}: page ${i} panel ${p.index}`);
      }
      // No two panels overlap by more than their borders, but for a second record of the same place.
      const list: Panel[] = page.panels;
      for (const a of list)
        for (const b of list) {
          if (a.index >= b.index || samePlace(a, b)) continue;
          const w: number = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const h: number = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          assert.ok(w <= 16 || h <= 16, `${copy.name}: page ${i} panels ${a.index} and ${b.index} overlap`);
        }
      // Exactly one arrow ends each page but the last of an episode's boss pages, which end in a fight.
      const ends = page.panels.flatMap((p) => p.exits).filter((e) => e.to === null).length;
      assert.ok(ends <= 1, `${copy.name}: page ${i} has ${ends} ways out`);
    }
    assert.deepEqual(
      pages.map((page) => page?.panels.length),
      [10, 10, 12, 10, 11, 13],
      copy.name,
    );
    // The same panels, ways and items everywhere; the Europe and Japan releases only moved the items
    // of two panels by a few pixels (the sixth panel of page 2 and the last of page 4, counted from 0).
    const shape = (rom: Uint8Array) =>
      [...Array(PAGES)].map((_, i) =>
        readPage(rom, i)?.panels.map((p) => [p.left, p.top, p.right, p.bottom, p.exits, p.items.map((item) => item.kind)]),
      );
    assert.deepEqual(shape(copy.rom), shape(found[0].rom), `${copy.name}: the same pages as ${found[0].name}`);
    // What can be picked up, by kind, over the six pages; the crates and ropes whose shapes stand
    // just before the items' in the game's table are scenery and are not counted.
    const counts = new Map<number, number>();
    for (const page of pages)
      for (const p of page?.panels ?? []) for (const item of p.items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    assert.deepEqual(
      [...counts].sort((a, b) => a[0] - b[0]),
      [
        [2, 5],
        [3, 3],
        [4, 5],
        [5, 7],
        [6, 4],
        [7, 6],
      ],
      `${copy.name}: items by kind`,
    );
    // Some of them are hidden: the game draws nothing there and Down picks nothing up.
    assert.deepEqual(
      pages.map((page) => page?.panels.flatMap((p) => p.items.filter((item) => item.hidden).map((item) => `${p.index}:${item.kind}`))),
      [["3:5"], ["0:2", "6:4"], ["0:3", "2:2", "10:6"], ["1:7", "4:2", "8:5"], ["2:3", "7:5"], ["8:5"]],
      `${copy.name}: hidden items, by page, as panel:kind`,
    );
    const moved: string[] = [];
    for (let i = 0; i < PAGES; i++)
      for (const p of readPage(copy.rom, i)?.panels ?? [])
        if (JSON.stringify(p.items) !== JSON.stringify(readPage(found[0].rom, i)?.panels[p.index].items)) moved.push(`${i}:${p.index}`);
    assert.deepEqual(
      moved,
      copy.name === found[0].name ? [] : ["2:6", "4:10"],
      `${copy.name}: where items lie elsewhere than on ${found[0].name}`,
    );
  }
});

test("the first page: its panels where play found them, a split at the second panel and a join at the fifth", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  const rom = found[0].rom;
  const page = readPage(rom, 0);
  assert.ok(page);
  // The four panels of the written route, as the game's camera limits showed them in play.
  assert.deepEqual(
    page.panels.slice(0, 4).map((p) => [p.left, p.top, p.right, p.bottom]),
    [
      [0, 0, 240, 192],
      [240, 0, 576, 192],
      [576, 0, 824, 200],
      [576, 200, 824, 760],
    ],
  );
  // Iced tea, knife and dynamite on the first panel's floor, as picked up in play.
  assert.deepEqual(
    page.panels[0].items.map((i) => [i.x, i.kind]),
    [
      [64, 4],
      [96, 5],
      [128, 2],
    ],
  );
  assert.equal(ways(rom, 0), "r1 r2+d7 d3 l4 l5 r6 r- l8 d9 d4");
  // Standing in the fifth panel, either branch may have been taken; the panels before the split are sure.
  assert.deepEqual(surelyVisited(page, 4), [0, 1, 4]);
  assert.deepEqual(surelyVisited(page, 3), [0, 1, 2, 3]);
  assert.deepEqual(surelyVisited(page, 9), [0, 1, 7, 8, 9]);
  assert.deepEqual(surelyVisited(page, 0), [0]);
});

test("every panel of every page can be reached from its first, and every page's ways are as read", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  const rom = found[0].rom;
  const all = [...Array(PAGES)].map((_, i) => ways(rom, i));
  for (const [i, text] of all.entries()) {
    const page = readPage(rom, i);
    assert.ok(page);
    const reached = new Set([0]);
    for (let round = 0; round < page.panels.length; round++)
      for (const p of page.panels) if (reached.has(p.index)) for (const e of p.exits) if (e.to !== null) reached.add(e.to);
    // The last page keeps its last room twice (the fight there ends in one of two ways): one record has no way in.
    const apart = page.panels.filter((p) => !reached.has(p.index));
    assert.deepEqual(
      apart.map((p) => p.index),
      i === 5 ? [12] : [],
      `page ${i}: ${text}`,
    );
    for (const p of apart) assert.ok(page.panels.some((other) => reached.has(other.index) && samePlace(p, other)));
  }
  assert.deepEqual(all, [
    "r1 r2+d7 d3 l4 l5 r6 r- l8 d9 d4",
    "r1 d2 l3 l4+r8 d5 d6 r7 . d9 l5",
    "r1 r2 d3 l4+d7 d5 r6+d9 d9 d8 l9 d10 r11 r-",
    "r1 d2 l3+d7 d4 r9 r6 . r8 l9 d5",
    "r1 d2 l3 r4+d10 r5 d6 l7 d8 r9 r- d8",
    "r1+d3 d2 d11 l4+r2 d5 r6 d7 d8 r9 r10 . l6 .",
  ]);
});
