// The first-person map's arithmetic: what stands ahead, the way back over walked squares, the sheet
// turned to the way the party faces, and the window of a closer look. No game is needed.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACROSS,
  aheadOf,
  aheadWords,
  crawlKey,
  crawlView,
  drawCrawl,
  sheetWindow,
  squareAt,
  squareIn,
  turnBack,
  turnSheet,
  turnSquare,
  wayBack,
  wayWords,
} from "../crawlmap.ts";
import type { CrawlLook, CrawlSheet, CrawlSquare } from "../crawlmap.ts";

/** A sheet from rows of squares: "." walked, "s" only seen, " " nothing; sides are given apart. */
function sheet(rows: string[], sides: Record<string, string>, party: CrawlSheet["party"], stairs: [number, number][] = []): CrawlSheet {
  const squares: CrawlSquare[] = [];
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c !== " ") squares.push({ x, y, how: c === "s" ? "seen" : "walked", sides: sides[`${x},${y}`] ?? "oooo" });
    });
  });
  return { w: rows[0].length, h: rows.length, squares, party, stairs, pins: [], letters: [] };
}

test("ahead is the side the party faces, in plain words", () => {
  const s = sheet(["..."], { "1,0": "wdoh" }, { x: 1, y: 0, facing: 0 });
  assert.equal(aheadOf(s), "w");
  assert.equal(aheadWords(aheadOf(s)), "a wall");
  assert.equal(aheadWords(aheadOf({ ...s, party: { x: 1, y: 0, facing: 1 } })), "a door");
  assert.equal(aheadWords(aheadOf({ ...s, party: { x: 1, y: 0, facing: 2 } })), "open");
  assert.equal(aheadWords(aheadOf({ ...s, party: { x: 1, y: 0, facing: 3 } })), "a way through the wall");
  assert.equal(aheadOf({ ...s, party: null }), "");
  assert.equal(aheadOf({ ...s, party: { x: 2, y: 0, facing: 0 } }), "o");
  assert.equal(aheadWords(""), "");
});

test("the way back goes over walked squares only, never through a wall, and says when it needs a door", () => {
  // A corridor east with the stairs at its west end; a wall cuts the straight way, a door leads round.
  const s = sheet(
    ["....", ". s.", "...."],
    { "1,0": "owoo", "2,0": "ooow", "3,1": "oooo", "0,1": "oooo", "0,0": "oooo" },
    { x: 3, y: 0, facing: 3 },
    [[0, 0]],
  );
  const way = wayBack(s)!;
  // West along the top is walled between 1,0 and 2,0: down the east side, along the bottom, up the west.
  assert.equal(way.steps, 7);
  assert.deepEqual(way.path[0], [3, 0]);
  assert.deepEqual(way.path.at(-1), [0, 0]);
  assert.ok(!way.path.some(([x, y]) => x === 2 && y === 1), "a square only seen is no part of it");
  assert.equal(way.doors, 0);
  assert.equal(way.first, 2);
  assert.equal(wayWords(way, "the stairs"), "7 steps to the stairs, first south.");
  // The same wall as a door: the short way, and the door is told.
  const door = sheet(["....", ". s.", "...."], { "1,0": "odoo", "2,0": "oood" }, { x: 3, y: 0, facing: 3 }, [[0, 0]]);
  const short = wayBack(door)!;
  assert.equal(short.steps, 3);
  assert.equal(short.doors, 1);
  assert.equal(wayWords(short, "the stairs"), "3 steps to the stairs, first west, through 1 door, which may be locked.");
  // On the stairs already; no stairs known; no way over walked squares.
  assert.equal(wayWords(wayBack({ ...s, party: { x: 0, y: 0, facing: 0 } })!, "the stairs"), "You are at the stairs.");
  assert.equal(wayBack({ ...s, stairs: [] }), null);
  assert.equal(wayBack(sheet([". ."], {}, { x: 2, y: 0, facing: 0 }, [[0, 0]])), null);
  assert.equal(wayBack({ ...s, party: null }), null);
});

test("stairs behind a door that the party never stood on are still the end of the way", () => {
  const s = sheet([". ", ". "], { "0,1": "oodw" }, { x: 0, y: 0, facing: 2 }, [[0, 2]]);
  const way = wayBack({ ...s, h: 3 })!;
  assert.equal(way.steps, 2);
  assert.equal(way.doors, 1);
  assert.deepEqual(way.path.at(-1), [0, 2]);
});

test("of two ways as long, the one without a door is taken", () => {
  const s = sheet(["..", ".."], { "1,1": "dooo", "1,0": "oodo" }, { x: 1, y: 1, facing: 0 }, [[0, 0]]);
  const way = wayBack(s)!;
  assert.equal(way.steps, 2);
  assert.equal(way.doors, 0);
  assert.deepEqual(way.path[1], [0, 1]);
});

test("the sheet turned to the way the party faces: places, sides and the facing go round together, and back", () => {
  const s = sheet(["...", "..."], { "2,0": "wooo" }, { x: 2, y: 0, facing: 1 }, [[0, 1]]);
  assert.deepEqual(turnSheet(s, 0), s);
  const t = turnSheet(s, 1);
  assert.equal(t.w, 2);
  assert.equal(t.h, 3);
  // Facing east, east is up: the party at the east edge stands at the top.
  assert.deepEqual(t.party, { x: 0, y: 0, facing: 0 });
  // Its north wall is now on its left.
  assert.equal(t.squares.find((q) => q.x === 0 && q.y === 0)!.sides, "ooow");
  assert.deepEqual(t.stairs, [[1, 2]]);
  for (let turn = 0; turn < 4; turn++)
    for (const [x, y] of [
      [0, 0],
      [2, 1],
      [1, 0],
    ]) {
      const at = turnSquare(x, y, 3, 2, turn);
      const [w, h] = turn % 2 ? [2, 3] : [3, 2];
      assert.ok(at.x >= 0 && at.y >= 0 && at.x < w && at.y < h);
      assert.deepEqual(turnBack(at.x, at.y, 3, 2, turn), { x, y });
    }
  // What is ahead and the way back do not depend on the turn.
  assert.equal(aheadOf(t), aheadOf(s));
  assert.equal(wayBack(t)!.steps, wayBack(s)!.steps);
});

test("a closer look: round the party, never past the edge, and a tap finds its square", () => {
  const fit = sheetWindow(20, 10, 24, { x: 3, y: 2 }, null);
  assert.deepEqual(fit, { cell: 24, centre: { x: 10, y: 5 }, zoomed: false });
  assert.deepEqual(sheetWindow(20, 10, 24, { x: 3, y: 2 }, { cell: 48, centre: null }), {
    cell: 48,
    centre: { x: 5, y: 2.5 },
    zoomed: true,
  });
  assert.deepEqual(sheetWindow(20, 10, 24, { x: 3, y: 2 }, { cell: 48, centre: { x: 30, y: 30 } }).centre, { x: 15, y: 7.5 });
  const near = sheetWindow(20, 10, 24, { x: 12, y: 6 }, { cell: 48, centre: null });
  assert.deepEqual(squareAt(near, 20, 10, 24, 240 + 48, 120 - 48), { x: 13, y: 5 });
});

test("drawing: unseen paper is far darker than walked ground, and seen ground lies between", () => {
  const filled: { style: string; x: number; y: number; w: number; h: number }[] = [];
  const ctx = {
    fillStyle: "",
    font: "",
    textAlign: "",
    textBaseline: "",
    fillRect(x: number, y: number, w: number, h: number) {
      filled.push({ style: this.fillStyle, x, y, w, h });
    },
    fillText() {},
  };
  const look: CrawlLook = {
    paper: "#05070b",
    line: "#101820",
    walked: "#486568",
    seen: "#1c2a30",
    layout: "#141d26",
    wall: "#efe4c7",
    faintWall: "#8d8a80",
    door: "#efab50",
    hidden: "#c79bf0",
    stairs: "#7fd6a2",
    pin: "#fc886a",
    party: "#ffdc62",
    letter: "#ffffff",
    way: "#ffdc62",
  };
  const s = sheet([".s "], { "0,0": "wdow" }, { x: 0, y: 0, facing: 1 }, [[1, 0]]);
  const way = wayBack(sheet(["..."], {}, { x: 2, y: 0, facing: 3 }, [[0, 0]]));
  drawCrawl(ctx as unknown as CanvasRenderingContext2D, s, look, 40, way);
  const light = (hex: string) => [1, 3, 5].reduce((n, i) => n + Number.parseInt(hex.slice(i, i + 2), 16), 0);
  assert.ok(light(look.walked) > (3 * light(look.seen)) / 2 && light(look.seen) > 2 * light(look.paper), "three plainly different shades");
  assert.deepEqual(filled[0], { style: look.paper, x: 0, y: 0, w: 120, h: 40 }, "the paper first, over the whole sheet");
  const at = (x: number, y: number) => filled.findLast((f) => f.x <= x && x < f.x + f.w && f.y <= y && y < f.y + f.h)!.style;
  assert.equal(filled.find((f) => f.x === 0 && f.y === 0 && f.w === 40 && f.h === 40)?.style, look.walked);
  assert.equal(filled.find((f) => f.x === 40 && f.y === 0 && f.w === 40 && f.h === 40)?.style, look.seen);
  assert.equal(at(100, 20), look.paper, "nothing is drawn on a square never seen");
  assert.equal(at(20, 1), look.wall, "the north wall");
  assert.equal(at(39, 20), look.door, "the door in the east side");
  assert.equal(at(39, 2), look.wall, "between its posts");
  assert.ok(
    filled.some((f) => f.style === look.stairs),
    "the stairs",
  );
  assert.ok(
    filled.some((f) => f.style === look.party),
    "the party's arrow",
  );
  assert.ok(filled.filter((f) => f.style === look.way).length >= 2, "the way back as steps");
});

test("the view: the party in the middle with large squares, the whole floor by a pinch out, the player's own place kept", () => {
  // A canvas of 990 by 700 pixels on a floor of 16 by 16: the whole floor fits at 43 pixels a square.
  const view = (party: { x: number; y: number } | null, zoom: Parameters<typeof crawlView>[5]) => crawlView(16, 16, 990, 700, party, zoom);
  assert.equal(ACROSS, 11);
  // Nothing chosen yet: about eleven squares across, the party's square in the very middle, also at the floor's edge.
  const open = view({ x: 15, y: 1 }, undefined);
  assert.equal(open.cell, 90);
  assert.deepEqual(open.centre, { x: 15.5, y: 1.5 });
  assert.equal(open.zoomed, true);
  // Pinched right out (the zoom code's "no zoom"): the whole floor, in the middle of the canvas.
  const whole = view({ x: 15, y: 1 }, null);
  assert.deepEqual(whole, { cell: 43, centre: { x: 8, y: 8 }, zoomed: false });
  // A place the player dragged to stays, held at the floor's edge.
  assert.deepEqual(view({ x: 15, y: 1 }, { cell: 90, centre: { x: 3, y: 30 } }).centre, { x: 5.5, y: 16 - 700 / 90 / 2 });
  // A scale the player chose is kept while the view follows the party.
  assert.deepEqual(view({ x: 4, y: 4 }, { cell: 60, centre: null }), { cell: 60, centre: { x: 4.5, y: 4.5 }, zoomed: true });
  // A floor smaller than the opening view is not blown up past the largest square.
  assert.equal(crawlView(3, 3, 990, 700, { x: 1, y: 1 }, undefined).cell, 90);
  // A tap: the canvas's middle is the party's square; a square's width on is the next.
  assert.deepEqual(squareIn(open, 990, 700, 495, 350), { x: 15, y: 1 });
  assert.deepEqual(squareIn(open, 990, 700, 495 - 90, 350 + 90), { x: 14, y: 2 });
  assert.deepEqual(squareIn(whole, 990, 700, 495 - 8 * 43 + 1, 350 - 8 * 43 + 1), { x: 0, y: 0 });
});

test("the key names only what is on the sheet", () => {
  const plain = sheet(["..."], {}, { x: 0, y: 0, facing: 1 });
  assert.equal(crawlKey(plain, null), "");
  const doors = sheet([".s."], { "0,0": "odoo", "2,0": "ooho" }, { x: 0, y: 0, facing: 1 }, [[2, 0]]);
  assert.equal(
    crawlKey(doors, null),
    "Amber: a door, which may be locked. Violet: a way through a wall. Green: stairs. Darker: seen, not walked.",
  );
  const way = wayBack(sheet(["..."], {}, { x: 2, y: 0, facing: 3 }, [[0, 0]]));
  assert.equal(
    crawlKey(sheet(["..."], {}, { x: 2, y: 0, facing: 3 }, [[0, 0]]), way, "the exit"),
    "Green: the exit. Gold dots: the way back.",
  );
  assert.equal(crawlKey({ ...plain, pins: [{ x: 1, y: 0 }] }, null), "Red: your pins.");
});
