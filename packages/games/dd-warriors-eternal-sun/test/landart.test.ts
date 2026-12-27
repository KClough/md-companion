// The land above ground as a picture for the Map panel: what the game sends in the castle and in the
// valley, by button presses from power-on, and what counts as seen. Skipped without the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { kingAndLaboratory, toHall, toValley } from "../bot/castle.ts";
import type { Book } from "../companion.ts";
import { sheetWindow, squareAt } from "../companion/floormap.ts";
import { landKeyOf } from "../companion/mapbook.ts";
import type { LandNow } from "../companion/mapbook.ts";
import { OPENS_ACROSS, SHRINK, UNSEEN_ALPHA } from "../companion/landmap.ts";
import { CASTLE_WALLS, LAND_PIXELS, LAND_SQUARES, SEEN_ROUND, SQUARE_PIXELS, decodeSeen, landOfKey, seenSquares } from "../landart.ts";
import { landTile } from "../wideview.ts";
import { Live, found } from "./live.ts";

const skip = found ? false : "the game is not here";
const shown = (g: Live) => (g.look(), g.views as unknown as { land: LandNow; book: Book });

test("what counts as seen: the walked squares and two round them, never beyond the land's edge", () => {
  const at = 5 * LAND_SQUARES + 0;
  const seen = seenSquares([at]);
  let n = 0;
  for (let i = 0; i < seen.length; i++) n += seen[i];
  assert.equal(n, (SEEN_ROUND + 1) * (2 * SEEN_ROUND + 1), "cut at the west edge");
  assert.equal(seen[at], 1);
  assert.equal(seen[5 * LAND_SQUARES + SEEN_ROUND], 1);
  assert.equal(seen[5 * LAND_SQUARES + SEEN_ROUND + 1], 0);
  assert.equal(seenSquares([]).some(Boolean), false, "nothing walked, nothing seen");
  // Two squares each way is what the console's picture shows round the party: 224 pixels across.
  assert.ok((2 * SEEN_ROUND + 1) * SQUARE_PIXELS >= 224);
  assert.equal(LAND_SQUARES * SQUARE_PIXELS, LAND_PIXELS);
});

test("the numbers a person may want to change are plain", () => {
  assert.ok(UNSEEN_ALPHA > 200 && UNSEEN_ALPHA < 255, "clearly dark, with a hint of the shapes");
  assert.equal(LAND_PIXELS / SHRINK, 3072);
  assert.ok(OPENS_ACROSS > 320, "the map opens on more than the console shows");
  assert.equal(landOfKey("castle#abc.1"), "castle");
  assert.equal(landOfKey("valley#abc.2"), "valley");
  assert.equal(landOfKey("12#abc.1"), null);
  for (const [l, t, r, b] of CASTLE_WALLS)
    assert.ok(l < r && t < b && r <= LAND_PIXELS && b <= LAND_PIXELS && l % SHRINK === 0 && t % SHRINK === 0);
});

test("in the castle the game sends the land's picture, and the sheet tells every walked square", { skip }, () => {
  const g = new Live({ render: true });
  g.play(toHall);
  const { land, book } = shown(g);
  assert.ok(land.art.castle, "a picture of the castle's land");
  assert.equal(land.art.valley, undefined);
  const pic = decodeArtMap(recallArtPicture(land.art.castle)!)!;
  assert.equal(pic.width, LAND_PIXELS);
  assert.equal(pic.height, LAND_PIXELS);
  assert.ok(pic.tileCount > 200, `many different tiles (${pic.tileCount})`);
  // The party's place in pixels is the record's own, and its square is among the walked ones the sheet gives.
  const ram = g.machine.ram;
  const px = (ram[0x914c] << 8) | ram[0x914d];
  const py = (ram[0x914e] << 8) | ram[0x914f];
  assert.deepEqual(land.at, { px, py });
  assert.equal(book.sheet?.key, "land");
  const square = Math.floor((py + 12) / SQUARE_PIXELS) * LAND_SQUARES + Math.floor((px + 12) / SQUARE_PIXELS);
  assert.equal(decodeSeen(book.sheet!.land!.seen)[square], 1, "the hall's square is seen");
  // Two cells that differ in the cartridge differ in the picture, and equal ones are the same tile.
  const cell = (x: number, y: number) => `${landTile(g.rom, 0, x, y)}/${landTile(g.rom, 1, x, y)}`;
  const cx = Math.floor(px / 8);
  const cy = Math.floor(py / 8);
  let same = 0;
  let other = 0;
  for (let dy = -12; dy < 12; dy++)
    for (let dx = -12; dx < 12; dx++) {
      const a = (cy + dy) * pic.cellsX + cx + dx;
      const b = cy * pic.cellsX + cx;
      if (cell(cx + dx, cy + dy) === cell(cx, cy)) same += Number(pic.grid[a] === pic.grid[b]);
      else other += Number(pic.grid[a] !== pic.grid[b]);
    }
  assert.ok(same > 0 && other > 100, `the picture follows the cartridge's cells (${same} alike, ${other} unlike)`);
  assert.equal(landKeyOf(book.sheet!), "Gold: the party, dark: not seen yet.");
});

test("out of the gate the valley's picture comes too, and below ground the party is on no land", { skip }, () => {
  const g = new Live({ render: true });
  g.play(toHall);
  let under = false;
  for (const [frames, button] of kingAndLaboratory) {
    g.press(frames, button);
    const { land, book } = shown(g);
    if (book.here !== null && book.here !== "land" && !under) {
      under = true;
      assert.equal(land.at, null, "no place on the land in the laboratory");
      assert.ok(land.art.castle, "the castle's picture is kept while below ground");
    }
  }
  assert.ok(under, "the route went below ground");
  g.play(toValley);
  g.press(120);
  const { land, book } = shown(g);
  assert.ok(land.art.valley, "a picture with the valley's tiles");
  assert.ok(land.art.castle, "and the castle's still, to lay inside its walls");
  assert.notEqual(land.art.valley, land.art.castle);
  assert.equal(g.machine.ram[0x8f3d], 1);
  assert.ok(land.at && land.at.py < CASTLE_WALLS[0][1], "the party stands north of the castle's walls");
  assert.ok(decodeSeen(book.sheet!.land!.seen).filter(Boolean).length > 20);
});

test("a floor's sheet looked at closer: round the party, never past the edge, and a tap finds its square", () => {
  // A floor of 20 by 10 squares that fits at 24 pixels a square.
  const fit = sheetWindow(20, 10, 24, { x: 3, y: 2 }, null);
  assert.deepEqual(fit, { cell: 24, centre: { x: 10, y: 5 }, zoomed: false });
  assert.equal(sheetWindow(20, 10, 24, null, { cell: 24, centre: null }).zoomed, false, "no closer than the fit is the fit");
  // Twice as close: half the squares each way, round the party, held at the west and north edges.
  assert.deepEqual(sheetWindow(20, 10, 24, { x: 3, y: 2 }, { cell: 48, centre: null }), {
    cell: 48,
    centre: { x: 5, y: 2.5 },
    zoomed: true,
  });
  assert.deepEqual(sheetWindow(20, 10, 24, { x: 12, y: 6 }, { cell: 48, centre: null }).centre, { x: 12.5, y: 6.5 });
  // Dragged somewhere: it stays there, whatever the party does, and never past the far corner.
  assert.deepEqual(sheetWindow(20, 10, 24, { x: 3, y: 2 }, { cell: 48, centre: { x: 30, y: 30 } }).centre, { x: 15, y: 7.5 });
  // The canvas is 480 by 240; its middle is the window's middle, and 48 pixels on is one square on.
  const near = sheetWindow(20, 10, 24, { x: 12, y: 6 }, { cell: 48, centre: null });
  assert.deepEqual(squareAt(near, 20, 10, 24, 240, 120), { x: 12, y: 6 });
  assert.deepEqual(squareAt(near, 20, 10, 24, 240 + 48, 120 - 48), { x: 13, y: 5 });
  assert.deepEqual(squareAt(fit, 20, 10, 24, 0, 0), { x: 0, y: 0 });
  assert.deepEqual(squareAt(fit, 20, 10, 24, 479, 239), { x: 19, y: 9 });
});
