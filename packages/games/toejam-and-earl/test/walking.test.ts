// ToeJam & Earl wide view while the players walk: a list of buttons played from power-on, every frame
// looked at beside the console's own picture. The buttons walk Level 1 from west to east, open the map
// screen, take the lift to Level 2 and end at that level's east edge.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { CELL_VOID, CELL_WATER, MAP_COLS, MAP_ROWS, RAM } from "../level.ts";
import { game } from "../module.ts";
import { observer } from "../panels.ts";
import {
  ENTITY_BASE,
  ENTITY_COUNT,
  ENTITY_STRIDE,
  GROUND_COUNT,
  GROUND_STRIDE,
  GROUND_TABLES,
  groundDescriptor,
  LIFT_TABLE,
  unpackPieceTiles,
  unpackRuns,
} from "../sprites.ts";
import { inPlay, overlapMismatches, type ToeJamWideView } from "../wideview.ts";

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
const skip = !romFile ? "no ToeJam & Earl (US REV00) ROM" : false;

const WIDTH = 480;
const HEIGHT = 270;
const LEFT = (WIDTH - 320) / 2;
const TOP = (HEIGHT - 224) >> 1;
/** The console's lines above its status bar. */
const FIELD = 184;

/** Frames and the buttons held for them, from power-on, one player. */
const WALK: readonly (readonly [number, string])[] = `
  600, 5 Start, 60, 5 Start, 60, 5 Down, 20, 5 Start, 60, 5 Start, 120, 120 Left, 24 Up+Left, 48 Up+Right, 24 Right,
  24 Up, 24 Left, 24 Down, 24 Down+Left, 48 Left, 5 C, 70, 5 C, 70, 192 Right, 24 Down+Right, 48 Right, 48 Down+Right,
  24 Down+Left, 24 Down, 72 Right, 72 Left, 24 Up+Right, 72 Up, 24 Up+Left, 24 Up, 24 Up+Right, 24 Right, 24 Up+Right,
  72 Right, 24 Up+Right, 96 Right, 40, 100 Up, 1213, 230 Down, 48 Up, 24 Left, 24 Up, 72 Left, 72 Up+Left, 48 Right,
  120 Up+Right, 24 Up+Left, 24 Up, 24 Left, 72 Right, 24 Down+Right, 24 Right, 24 Down+Right, 24 Right, 72 Down+Right,
  24 Right, 24 Down+Right, 24 Right, 24 Down+Right, 168 Right, 24 Down+Right, 264 Right, 24 Down+Right, 720 Right, 30`
  .split(",")
  .map((step) => step.trim().split(" "))
  .map(([frames, buttons]) => [Number(frames), buttons ?? ""]);

function i8(b: number): number {
  return (b << 24) >> 24;
}

function rom32(rom: Uint8Array, a: number): number {
  return ((rom[a] << 24) | (rom[a + 1] << 16) | (rom[a + 2] << 8) | rom[a + 3]) >>> 0;
}

/** The entry Plane A holds for a cell of the world, from the chip's own scroll and name table. */
function planeEntry(m: Genesis, cellX: number, cellY: number): number {
  const at = ((m.vdp.reg[2] & 0x38) << 10) + ((cellY & 31) * 64 + (cellX & 63)) * 2;
  return u16(m.vdp.vram, at);
}

/** True when the lines above the status bar are the console's own, dot for dot, in the middle of the big picture. */
function centreIsTheConsoles(plain: Genesis, m: Genesis): boolean {
  const own = plain.renderer!.pixels;
  const big = m.renderer!.pixels;
  for (let y = 0; y < FIELD; y++) {
    const at = (TOP + y) * WIDTH + LEFT;
    for (let x = 0; x < 320; x++) if (((own[y * 320 + x] ^ big[at + x]) & 0xffffff) !== 0) return false;
  }
  return true;
}

interface Seen {
  /** Presents and other ground things looked at outside the console's field, and those not drawn as they are. */
  looked: number;
  wrong: string[];
}

/** True when a live thing other than `self` stands close enough to a place on the map to hide what lies there. */
function behindSomething(m: Genesis, x: number, y: number, self: number): boolean {
  for (let i = 0; i < ENTITY_COUNT; i++) {
    const base = ENTITY_BASE + i * ENTITY_STRIDE;
    if (i === self || (m.ram[base + 0x2f] & 1) === 0 || m.ram[base + 0x4c] !== m.ram[RAM.p1MapLevel]) continue;
    if (Math.abs(u16(m.ram, base) - x) < 40 && Math.abs(u16(m.ram, base + 2) - y) < 60) return true;
  }
  return false;
}

/**
 * The still ground things the game has not made yet, or has made and not begun to move: are they in the
 * picture, at their place, in their own colours? Only what lies round the console's field is judged.
 */
function lookAtThings(m: Genesis, camX: number, camY: number, frame: number, into: Seen): void {
  const renderer = wideRenderer(m)!;
  const level = m.ram[RAM.p1MapLevel];
  const rom = m.rom;
  const colours = (renderer as unknown as { rgb: Uint32Array }).rgb;
  for (const table of GROUND_TABLES) {
    for (let i = 0; i < GROUND_COUNT; i++) {
      const a = table + i * GROUND_STRIDE;
      if (m.ram[a] === 0xff || m.ram[a + 1] !== level) continue;
      const desc = groundDescriptor(rom, m.ram, m.ram[a]);
      if (desc < 0x10000 || rom[desc] !== 1) continue;
      const o = desc + 4;
      const w = rom[o];
      const h = rom[o + 1];
      const flags = rom[o + 5];
      const tiles = new Uint8Array(w * h * 32);
      const src = rom32(rom, o + 6);
      if ((flags & 0xc0) === 0) unpackRuns(rom, src, w * h, tiles, 0);
      else unpackPieceTiles(rom, src, w * h, (flags & 0x80) !== 0, tiles, 0);
      if (behindSomething(m, u16(m.ram, a + 4), u16(m.ram, a + 6), m.ram[a + 2])) continue;
      const x0 = u16(m.ram, a + 4) - camX + i8(rom[o + 2]);
      const y0 = u16(m.ram, a + 6) - camY + i8(rom[o + 3]);
      let dots = 0;
      let right = 0;
      for (let y = 0; y < h * 8; y++) {
        for (let x = 0; x < w * 8; x++) {
          const inField = x0 + x >= 0 && x0 + x < 320 && y0 + y >= 0 && y0 + y < FIELD;
          const px = LEFT + x0 + x;
          const py = TOP + y0 + y;
          // Under the bar's two halves in the corners nothing of the map shows.
          const underBar = py >= HEIGHT - 40 && (px < 168 || px >= WIDTH - 152);
          if (inField || underBar || px < 0 || px >= WIDTH || py < 0 || py >= HEIGHT) continue;
          const byte = tiles[((x >> 3) * h + (y >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
          const c = x & 1 ? byte & 15 : byte >> 4;
          if (c === 0) continue;
          dots++;
          if (((renderer.pixels[py * WIDTH + px] ^ colours[(flags & 3) * 16 + c]) & 0xffffff) === 0) right++;
        }
      }
      if (dots < 40) continue;
      into.looked++;
      if (right < dots * 0.9) into.wrong.push(`frame ${frame}: thing at ${x0},${y0}, ${right} of ${dots} dots`);
    }
  }
}

test("live ROM: walking keeps the margins drawn, true to the ground and whole to the level's edge", { skip }, async () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const plain = new Genesis(rom, { sound: false, render: true });
  const m = new Genesis(rom, { sound: false, render: drawWide });
  const wv = game.wideView!(m) as ToeJamWideView;
  wv.viewWidth = WIDTH;
  wv.viewHeight = HEIGHT;
  const renderer = wideRenderer(m)!;
  const panels = await observer({ get: async () => null, set: async () => {}, keys: async () => [] } as never, () => 0);

  const black: number[] = [];
  const centre: number[] = [];
  const memory: number[] = [];
  const ground: string[] = [];
  const things: Seen = { looked: 0, wrong: [] };
  /** Cells drawn in the margins, until the console's own field shows them. */
  const drawn = new Map<number, number>();
  let walked = 0;
  let compared = 0;
  let lastCell = -1;
  let lastCam = -1;
  let level = 0;
  let frame = 0;
  const cells: Record<number, string> = {};

  for (const [count, names] of WALK) {
    const buttons = buttonMask(names);
    plain.setButtons(0, buttons);
    m.setButtons(0, buttons);
    for (let i = 0; i < count; i++, frame++) {
      plain.runFrame();
      wv.beforeFrame();
      m.runFrame();
      if (Buffer.compare(plain.ram, m.ram) !== 0) memory.push(frame);
      if (renderer.outWidth !== WIDTH) continue;
      if (!centreIsTheConsoles(plain, m)) centre.push(frame);
      const camX = u16(m.ram, RAM.camX);
      const camY = u16(m.ram, RAM.camY);
      const moved = camX * 65536 + camY !== lastCam;
      lastCam = camX * 65536 + camY;
      const lit = (m.vdp.reg[1] & 0x40) !== 0; // off while the map screen opens: the whole picture is black
      if (!lit || !inPlay(m) || overlapMismatches(m, camX, camY) !== 0) continue;
      if (!renderer.mapDrawn) {
        black.push(frame);
        continue;
      }
      if (moved) walked++;
      if (level !== m.ram[RAM.p1MapLevel]) {
        level = m.ram[RAM.p1MapLevel];
        drawn.clear();
      }
      if (frame % 10 === 0) {
        lookAtThings(m, camX, camY, frame, things);
        panels.take(frame, m.ram, []);
        cells[level] = panels.views().cells;
      }
      const cellX = camX >> 3;
      const cellY = camY >> 3;
      if (cellX * 65536 + cellY === lastCell) continue;
      lastCell = cellX * 65536 + cellY;
      for (let y = 0; y < FIELD / 8; y++) {
        for (let x = -LEFT / 8; x < 40 + LEFT / 8; x++) {
          const key = (cellY + y) * 1024 + cellX + x;
          if (x < 0 || x >= 40) drawn.set(key, wv.tile(0, cellX + x, cellY + y));
          else {
            const was = drawn.get(key);
            if (was === undefined) continue;
            compared++;
            drawn.delete(key);
            const now = planeEntry(m, cellX + x, cellY + y);
            if (was !== now) ground.push(`frame ${frame}: cell ${cellX + x},${cellY + y} was ${was.toString(16)}, is ${now.toString(16)}`);
          }
        }
      }
    }
  }

  assert.deepEqual(memory, [], "work memory as without the wide view");
  assert.deepEqual(centre, [], "the console's part as the console draws it");
  assert.deepEqual(black.slice(0, 20), [], `${black.length} frames with black margins while the ground was there`);
  assert.ok(walked > 1200, `walked ${walked} frames`);
  assert.ok(compared > 3000, `compared ${compared} cells of ground`);
  assert.deepEqual(ground.slice(0, 5), [], "the ground in the margins is the ground the console then shows");
  assert.ok(things.looked > 150, `looked at ${things.looked} things`);
  assert.deepEqual(things.wrong.slice(0, 5), [], `${things.wrong.length} of ${things.looked} things in the margins missing or wrong`);

  // At Level 2's east edge: still wide, and past the map's border only space.
  assert.equal(level, 2);
  assert.equal(renderer.outWidth, WIDTH);
  assert.equal(renderer.mapDrawn, true);
  const firstPast = (MAP_COLS + 1) * 16;
  assert.ok((u16(m.ram, RAM.camX) + 320 + LEFT) >> 3 > firstPast, "the right margin reaches past the map");
  for (let x = firstPast; x < firstPast + 20; x++) assert.equal(wv.tile(0, x, u16(m.ram, RAM.camY) >> 3), 0x8000);

  // The Map panel: Level 1 lies in the sea, Level 2 in space; nothing is marked as seen at the far corner.
  const count = (l: number, kind: number) => [...cells[l]].filter((c) => c.charCodeAt(0) - 48 === kind).length;
  assert.equal(cells[1].length, MAP_COLS * MAP_ROWS);
  assert.ok(count(1, CELL_WATER) > 20);
  assert.equal(count(1, CELL_VOID), 0);
  assert.ok(count(2, CELL_VOID) > 10);
  assert.equal(count(2, CELL_WATER), 0, "Level 2 has no lake here");
  assert.equal(cells[1][0], "0", "the map's corner is not seen at the start");
});

test("live ROM: two players walking on one screen keep the margins drawn, to the moment it splits", { skip }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const plain = new Genesis(rom, { sound: false, render: true });
  const m = new Genesis(rom, { sound: false, render: drawWide });
  const wv = game.wideView!(m) as ToeJamWideView;
  wv.viewWidth = WIDTH;
  wv.viewHeight = HEIGHT;
  const renderer = wideRenderer(m)!;
  const black: number[] = [];
  const centre: number[] = [];
  let walked = 0;
  let frame = 0;
  let last = -1;
  const list = [
    [600, "", ""],
    ...[60, 60, 60, 320].flatMap((n) => [
      [5, "Start", ""],
      [n, "", ""],
    ]),
    [150, "Left", "Left"],
    [100, "Up", "Up"],
    [200, "Right", "Right"],
    [500, "Left", ""],
  ];
  for (const [count, one, two] of list as [number, string, string][]) {
    for (const g of [plain, m]) {
      g.setButtons(0, buttonMask(one));
      g.setButtons(1, buttonMask(two));
    }
    for (let i = 0; i < count; i++, frame++) {
      plain.runFrame();
      wv.beforeFrame();
      m.runFrame();
      if (renderer.outWidth === WIDTH && !centreIsTheConsoles(plain, m)) centre.push(frame);
      const camX = u16(m.ram, RAM.camX);
      const camY = u16(m.ram, RAM.camY);
      if (renderer.outWidth !== WIDTH || !inPlay(m) || overlapMismatches(m, camX, camY) !== 0) continue;
      if (!renderer.mapDrawn) black.push(frame);
      else if (camX * 65536 + camY !== last) walked++;
      last = camX * 65536 + camY;
    }
  }
  assert.ok(walked > 100, `walked ${walked} frames`);
  assert.deepEqual(black, []);
  assert.equal(m.ram[RAM.splitScreen], 1, "the screen split at the end");
  assert.deepEqual(centre, [], "the console's part as the console draws it, the splitting frame too");
});

test("live ROM: in a very big view a far lift still stands, and nobody put away by the game floats above", { skip }, () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { sound: false, render: drawWide });
  const wv = game.wideView!(m) as ToeJamWideView;
  wv.viewWidth = 960;
  wv.viewHeight = 540;
  let frame = 0;
  const playTo = (end: number) => {
    let start = 0;
    for (const [count, names] of WALK) {
      m.setButtons(0, buttonMask(names));
      for (; frame < Math.min(start + count, end); frame++) {
        wv.beforeFrame();
        m.runFrame();
      }
      start += count;
    }
  };
  playTo(1100);
  assert.equal(m.ram[LIFT_TABLE + 4], 1, "the lift of Level 1");
  assert.equal(m.ram[LIFT_TABLE + 6], 0, "put away");
  const x = u16(m.ram, LIFT_TABLE) - u16(m.ram, RAM.camX);
  const y = u16(m.ram, LIFT_TABLE + 2) - u16(m.ram, RAM.camY);
  assert.ok(x > 480 && x < 640, `the lift stands at ${x}`);
  // Its top piece is 32 dots square, 17 left of and 44 above where it stands.
  let found = 0;
  for (let i = 0; i < wv.extraCount * 4; i += 4) {
    if (wv.extraEntry[i] === x - 17 && wv.extraEntry[i + 1] === y - 44 && wv.extraEntry[i + 2] === 15) found++;
  }
  assert.equal(found, 1);

  // ToeJam waits inside the lift: the game keeps his sprite just above its own picture.
  playTo(2600);
  assert.equal(wv.scene, "map");
  const slot = m.ram[ENTITY_BASE + 0x30];
  assert.equal(u16(m.vdp.sat, slot * 8) & 0x1ff, 1, "put away");
  assert.equal(wv.spriteSet[slot], 1, "left out of the picture round the console's");
});
