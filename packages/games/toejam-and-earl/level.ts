// ToeJam & Earl (Sega Genesis, US revision 00): level map, cover bits and player positions. Pure.

import { u16 } from "../shared/bytes.ts";

/** Dimensions of the per-level map grid in work RAM (19 columns by 26 rows). */
export const MAP_COLS = 19;
export const MAP_ROWS = 26;
export const MAP_CELLS = MAP_COLS * MAP_ROWS;

/** World pixels per map cell (16 by 8 VDP tiles); cell (0, 0) begins at (128, 64). */
export const CELL_W = 128;
export const CELL_H = 64;

/** Cover-block grid used by the game's own map screen: 8 columns by 7 rows per level. */
export const COVER_COLS = 8;
export const COVER_ROWS = 7;
export const COVER_X0 = 0x48;
export const COVER_Y0 = 8;
export const COVER_W = 0x140;
export const COVER_H = 0x100;
export const COVER_MAX_LEVEL = 25;

/** Console screen size in pixels, used to mark cells currently visible on screen. */
export const SCREEN_W = 320;
export const SCREEN_H = 224;

/** Work-RAM addresses (offsets from $FF0000), confirmed on US revision 00. */
export const RAM = {
  camX: 0x8002,
  camY: 0x8004,
  splitScreen: 0x8010,
  p1Map: 0x81aa,
  p2Map: 0x8586,
  p1MapLevel: 0x912c,
  p2MapLevel: 0x912e,
  highestLevel: 0x9132,
  levelSeeds: 0x9136,
  visitedCover: 0x91ec,
  revealedCover: 0x92a2,
  p1Active: 0xa248,
  p2Active: 0xa249,
  p1X: 0xa25a,
  p1Y: 0xa25c,
  p1Level: 0xa2a6,
  p2X: 0xa2da,
  p2Y: 0xa2dc,
  p2Level: 0xa326,
} as const;

/** Cell kinds sent to the Map panel: 0 unseen, 1 open space, 2 ground, 3 water. */
export const CELL_UNSEEN = 0;
export const CELL_VOID = 1;
export const CELL_GROUND = 2;
export const CELL_WATER = 3;

export interface PlayerPos {
  /** World coordinates in pixels. */
  x: number;
  y: number;
  /** Fractional coordinates in the 19 x 26 cell grid. */
  cellX: number;
  cellY: number;
  /** Level the player is currently on (0..26). */
  level: number;
  active: boolean;
}

export interface PlayState {
  level: number;
  p1: PlayerPos;
  p2: PlayerPos;
  camX: number;
  camY: number;
  splitScreen: boolean;
}

function i8(ram: Uint8Array, addr: number): number {
  return (ram[addr] << 24) >> 24;
}

/**
 * Classifies a raw 16-bit map cell word into open space, water, or ground. `$22` is the one empty
 * tile (the game's own map leaves it out, ROM $0079CC); `$52` to `$55` are plain water, the sea of
 * Level 1 and the lakes of the levels above alike. A path laid over a cell makes it ground.
 */
export function classifyTile(word: number): number {
  if ((word & 0x1f00) !== 0) return CELL_GROUND;
  const id = word & 0x7f;
  if (id === 0x22) return CELL_VOID;
  if (id >= 0x52 && id <= 0x55) return CELL_WATER;
  return CELL_GROUND;
}

/** Converts world pixel coordinates to fractional coordinates in the 19 x 26 map grid. */
export function worldToCell(x: number, y: number): { cellX: number; cellY: number } {
  return { cellX: x / CELL_W - 1, cellY: y / CELL_H - 1 };
}

/**
 * True when the centre of map cell `(col, row)` falls inside a cover block marked visited
 * (`$FF91EC`) or revealed (`$FF92A2`) for `level`.
 */
export function coverSeen(ram: Uint8Array, level: number, col: number, row: number): boolean {
  if (level < 0 || level > COVER_MAX_LEVEL) return false;
  const px = (col + 1) * CELL_W + (CELL_W >> 1);
  const py = (row + 1) * CELL_H + (CELL_H >> 1);
  const dx = px - COVER_X0;
  const dy = py - COVER_Y0;
  if (dx < 0 || dy < 0 || dx >= COVER_COLS * COVER_W || dy >= COVER_ROWS * COVER_H) return false;
  const coverRow = dy >> 8;
  const coverCol = Math.floor(dx / COVER_W);
  const mask = 0x80 >> coverCol;
  const off = level * COVER_ROWS + coverRow;
  return ((ram[RAM.visitedCover + off] | ram[RAM.revealedCover + off]) & mask) !== 0;
}

/** Count of set bits in a level's visited+revealed cover bytes (0..56). */
export function coverBitCount(ram: Uint8Array, level: number): number {
  if (level < 0 || level > COVER_MAX_LEVEL) return 0;
  let total = 0;
  const base = level * COVER_ROWS;
  for (let i = 0; i < COVER_ROWS; i++) {
    let b = ram[RAM.visitedCover + base + i] | ram[RAM.revealedCover + base + i];
    while (b) {
      total += b & 1;
      b >>>= 1;
    }
  }
  return total;
}

/** Reads the active gameplay state from work RAM, or null on the title screen and menus. */
export function readPlayState(ram: Uint8Array): PlayState | null {
  if (ram.length < 0x10000) return null;
  const p1Active = i8(ram, RAM.p1Active) >= 0;
  const p2Active = i8(ram, RAM.p2Active) >= 0;
  if (!p1Active && !p2Active) return null;
  const level = ram[RAM.p1MapLevel];
  if (level > 26) return null;
  // On the title and menu screens the level map is still zeroed.
  if (u16(ram, RAM.p1Map) === 0) return null;
  const p1X = u16(ram, RAM.p1X);
  const p1Y = u16(ram, RAM.p1Y);
  const p2X = u16(ram, RAM.p2X);
  const p2Y = u16(ram, RAM.p2Y);
  if (p1Active && p1X === 0 && p1Y === 0) return null;
  const p1c = worldToCell(p1X, p1Y);
  const p2c = worldToCell(p2X, p2Y);
  return {
    level,
    p1: { x: p1X, y: p1Y, cellX: p1c.cellX, cellY: p1c.cellY, level: i8(ram, RAM.p1Level), active: p1Active },
    p2: { x: p2X, y: p2Y, cellX: p2c.cellX, cellY: p2c.cellY, level: i8(ram, RAM.p2Level), active: p2Active },
    camX: u16(ram, RAM.camX),
    camY: u16(ram, RAM.camY),
    splitScreen: ram[RAM.splitScreen] !== 0,
  };
}

/** Returns the inclusive cell bounds currently visible inside Player 1's viewport. */
export function viewportCells(camX: number, camY: number, splitScreen: boolean): { x0: number; y0: number; x1: number; y1: number } {
  const viewH = splitScreen ? SCREEN_H >> 1 : SCREEN_H;
  const x0 = Math.max(0, Math.floor(camX / CELL_W) - 1);
  const y0 = Math.max(0, Math.floor(camY / CELL_H) - 1);
  const x1 = Math.min(MAP_COLS - 1, Math.floor((camX + SCREEN_W - 1) / CELL_W) - 1);
  const y1 = Math.min(MAP_ROWS - 1, Math.floor((camY + viewH - 1) / CELL_H) - 1);
  return { x0, y0, x1, y1 };
}

/** Reads the raw terrain kind (space, ground, or water) for cell `(col, row)` of Player 1's map. */
export function cellKind(ram: Uint8Array, col: number, row: number): number {
  return classifyTile(u16(ram, RAM.p1Map + (row * MAP_COLS + col) * 2));
}

/** What a small square of 8 x 8 pixels is on the drawn map. The rim is the rock under an island's edge. */
export const LAND = { space: 0, grass: 1, sand: 2, road: 3, rim: 4, water: 5, none: 6 } as const;
/** Small squares to one square of the level's map. */
export const FINE_W = CELL_W / 8;
export const FINE_H = CELL_H / 8;
export const FINE = FINE_W * FINE_H;
/** The drawn map in small squares. */
export const PLAN_W = MAP_COLS * FINE_W;
export const PLAN_H = MAP_ROWS * FINE_H;

const GROUND_TILES = 0x09849c;
const ROAD_TILES = 0x09fe9c;
/** One byte for each of the 2048 tiles: what walking on it is like (ROM $00E8BC). */
const TILE_LAND = 0x0adf8e;
const SHAPES = 128;
const ROADS = 16;

function landOf(rom: Uint8Array, tile: number): number {
  const k = rom[TILE_LAND + (tile & 0x7ff)];
  if (k >= 0x90) return LAND.space;
  if (k >= 0x80) return LAND.water;
  if (k >= 0x40) return LAND.rim;
  return k >= 0x30 ? LAND.road : k >= 0x20 ? LAND.sand : LAND.grass;
}

/** The land of every kind of map square, small square by small square: the 128 grounds, then the 16 roads laid over them. */
export function landShapes(rom: Uint8Array): Uint8Array {
  const out = new Uint8Array((SHAPES + ROADS) * FINE);
  for (let i = 0; i < SHAPES * FINE; i++) out[i] = landOf(rom, u16(rom, GROUND_TILES + i * 2));
  out.fill(LAND.none, SHAPES * FINE);
  for (let i = FINE; i < ROADS * FINE; i++) {
    const tile = u16(rom, ROAD_TILES + (i - FINE) * 2);
    if (tile) out[SHAPES * FINE + i] = landOf(rom, tile);
  }
  return out;
}

/** The land of one small square of a map word (bit 7 and bit 12 mirror the ground and the road). */
export function fineLand(shapes: Uint8Array, word: number, x: number, y: number): number {
  const road = (word >> 8) & 15;
  if (road) {
    const over = shapes[(SHAPES + road) * FINE + y * FINE_W + (word & 0x1000 ? FINE_W - 1 - x : x)];
    if (over !== LAND.none) return over;
  }
  return shapes[(word & 0x7f) * FINE + y * FINE_W + (word & 0x80 ? FINE_W - 1 - x : x)];
}

/** Set in the word of a square whose path is hidden until a player steps on its start. */
export const HIDDEN_PATH = 0x4000;

/**
 * The hole that leads to Level 0, in the game's pixels: in the island in the bottom left corner of
 * Level 1, which is the same in every game.
 */
export const LEVEL_ZERO_HOLE = { x: 384, y: 1592 } as const;

export function levelName(level: number): string {
  if (level === 0) return "Secret Level 0";
  if (level === 26) return "Funkotron";
  return `Level ${level}`;
}
