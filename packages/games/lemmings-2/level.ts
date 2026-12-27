// What Lemmings 2 keeps of the level being played, read from work RAM. The game's own map of the
// level holds blocks of 16 x 8 pixels, with every door, trap and hole in it as it is now; the
// console shows 320 x 160 of it. Pure, and it only looks.
import { u16, u32 } from "../shared/bytes.ts";

/** The part of the level the console shows, and the line of its picture it starts on. */
export const VIEW_W = 320;
export const VIEW_H = 160;
export const FIELD_Y = 8;
/** The furthest the hand goes. Its finger is 8 pixels right and down of it. */
export const HAND_MAX_X = 0x130;
/** Up to here down the hand is on the level; below it on the bar. */
export const FIELD_HAND_MAX_Y = 0x97;
export const TIP = 8;
export const BLOCK_W = 16;
export const BLOCK_H = 8;
/** A block's picture: two halves of 8 x 8 pixels, four bits a pixel. */
export const BLOCK_BYTES = 64;

/** The pad as the game keeps it, by the button of ours: the word it reads each frame. */
const PAD_READ = 0x0036;
const HAND_X = 0x003a;
const HAND_Y = 0x003c;
/** Frames each way of the hand was held without a pause, and which way it went last. */
const HELD_X = 0x003e;
const HELD_Y = 0x0040;
const WAY_X = 0x0042;
const WAY_Y = 0x0044;
/** Presses the game has not acted on yet, a byte a button. */
export const PRESSED = { A: 0x0048, B: 0x0049, C: 0x004a, Start: 0x004b, X: 0x004c, Y: 0x004d, Z: 0x004e } as const;
const PLAYING = 0x0051;
const LEMMINGS = 0x1858;
const LEMMING_BYTES = 30;
/** More than this many and the records would run into other things: not a level. */
const MOST = 64;
/** The pictures of blocks that were dug or built on, in work RAM; the others are in the cartridge. */
const CHANGED_BLOCKS = 0x9900;
const AIM_READY = 0x2874;
const AIMING = 0x2875;
const BOMBED = 0x287a;
const SKILL = 0x2884;
const OUT = 0x288c;
const FAN = 0x28a6;
const SIX_BUTTONS = 0x29c2;
const B_LATELY = 0x29c6;
/** The lemmings under the hand, up to five addresses. */
const UNDER = 0x29d8;
const PAUSED = 0x315f;
const BLOCK_PICTURES = 0x3160;
const LEFTMOST = 0x316a;
const TOPMOST = 0x316c;
const RIGHTMOST = 0x316e;
const BOTTOMMOST = 0x3170;
const FAST = 0x3cbb;
const VIEW_X = 0x3cda;
const VIEW_Y = 0x3cdc;
const COLOURS = 0x3cea;
const SAVED = 0x3dbc;
const MAP = 0x3fca;
const MAP_WIDTH = 0x3fd2;
const MAP_HEIGHT = 0x3fd4;
const MAP_ROW_BYTES = 0x3fd6;
const CAME_OUT = 0x3fe0;
const TRIBE = 0x3fe2;
const MINUTES = 0x3fe4;
const SECONDS = 0x3fe6;
const ENTRANCE_COUNT = 0x4004;
const ENTRANCES = 0x4010;
const SKILLS = 0x42b6;
const COUNTS = 0x42c6;
/** Where every level's map begins, and how many blocks there is room for. */
const MAP_START = 0x42f0;
const MAP_ROOM = 3091;
/** The game's table of which lemming takes which skill: 8 bytes for each thing a lemming can be doing. */
const TAKES = 0xc382;

const signed = (n: number) => (n << 16) >> 16;

export interface Lemming {
  /** Its place in the game's list (from 0). */
  at: number;
  /** Its feet, in level pixels. */
  x: number;
  y: number;
  /** What it is doing, the game's own number. */
  doing: number;
}

export interface MapShape {
  columns: number;
  rows: number;
}
export function mapShape(r: Uint8Array): MapShape | null {
  const columns = u16(r, MAP_WIDTH),
    rows = u16(r, MAP_HEIGHT);
  if (u16(r, MAP + 2) !== MAP_START || u16(r, MAP_ROW_BYTES) !== columns * 4) return null;
  return columns * BLOCK_W >= VIEW_W && rows * BLOCK_H >= VIEW_H && columns * rows <= MAP_ROOM ? { columns, rows } : null;
}
export const inLevel = (r: Uint8Array): boolean => r[PLAYING] !== 0 && u16(r, CAME_OUT) <= MOST && mapShape(r) !== null;

export const paused = (r: Uint8Array) => r[PAUSED] !== 0;
export const fast = (r: Uint8Array) => r[FAST] !== 0;
export const fan = (r: Uint8Array) => r[FAN] !== 0;
export const bombed = (r: Uint8Array) => r[BOMBED] !== 0;
/** A lemming is getting ready to shoot, or waits for a place to shoot at: no skill is given meanwhile. */
export const aiming = (r: Uint8Array) => r[AIMING] !== 0;
export const aimReady = (r: Uint8Array) => r[AIM_READY] !== 0;
export const sixButtons = (r: Uint8Array) => u16(r, SIX_BUTTONS) !== 0;
/** The first B of the two that mean "fast forward" to the game is still remembered. */
export const bLately = (r: Uint8Array) => u16(r, B_LATELY) !== 0;
/** Whether the game last saw B (0x40) or another button held: its own bits. */
export const padRead = (r: Uint8Array) => u16(r, PAD_READ);
export const skill = (r: Uint8Array) => u16(r, SKILL) & 7;
export const kindOf = (r: Uint8Array, place: number) => u16(r, SKILLS + place * 2);
export const countOf = (r: Uint8Array, place: number) => u16(r, COUNTS + place * 2);
export const view = (r: Uint8Array) => ({ x: u16(r, VIEW_X), y: u16(r, VIEW_Y) });
/** How far the view goes. It begins 16 pixels in, where the level's own picture does. */
export const viewLimits = (r: Uint8Array) => ({
  left: Math.max(16, u16(r, LEFTMOST)),
  top: Math.max(16, u16(r, TOPMOST)),
  right: u16(r, RIGHTMOST),
  bottom: u16(r, BOTTOMMOST),
});
export const hand = (r: Uint8Array) => ({ x: u16(r, HAND_X), y: u16(r, HAND_Y) });

/** The game's own speeds of the hand: pixels a frame after so many frames of holding one way. */
const SPEED = [2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 2, 3, 2, 3, 3, 3, 3, 4, 3, 3, 4, 3, 4, 4, 4, 5, 4, 4, 5, 4, 5, 5, 4, 5, 5, 5];
export const FASTEST = 5;
/** How far the hand goes in the next frame, held that way (-1 left or up, 1 right or down). */
export function nextStep(r: Uint8Array, down: boolean, way: number): number {
  const last = signed(u16(r, down ? WAY_Y : WAY_X));
  if (last < 0 !== way < 0) return SPEED[0];
  return SPEED[Math.min(SPEED.length - 1, u16(r, down ? HELD_Y : HELD_X))];
}

export function lemming(r: Uint8Array, at: number): Lemming | null {
  if (at < 0 || at >= Math.min(u16(r, CAME_OUT), MOST)) return null;
  const a = LEMMINGS + at * LEMMING_BYTES;
  if (r[a + 14] & 1) return null; // gone: home or dead
  return { at, x: signed(u16(r, a + 8)), y: signed(u16(r, a + 10)), doing: u16(r, a + 6) };
}
export function lemmings(r: Uint8Array): Lemming[] {
  const all: Lemming[] = [];
  for (let i = 0; i < Math.min(u16(r, CAME_OUT), MOST); i++) {
    const one = lemming(r, i);
    if (one) all.push(one);
  }
  return all;
}
/** Whether the game has any lemming under the hand. */
export function underHand(r: Uint8Array): boolean {
  for (let i = 0; i < 5; i++) if (u16(r, UNDER + i * 4 + 2)) return true;
  return false;
}
/** Whether the game lets a lemming take a kind of skill while it does what it is doing: the game's own table. */
export function canTake(rom: Uint8Array, doing: number, kind: number): boolean {
  const bits = u32(rom, TAKES + doing * 8 + (kind < 32 ? 4 : 0));
  return kind > 0 && ((bits >>> (kind & 31)) & 1) !== 0;
}

export interface LevelStatus {
  out: number;
  toCome: number;
  saved: number;
  minutes: number;
  seconds: number;
  skill: number;
  /** The eight places of the bar: the kind (0: empty) and how many are left. */
  kinds: number[];
  counts: number[];
  paused: boolean;
  fast: boolean;
  fan: boolean;
  aim: boolean;
}
export function status(r: Uint8Array): LevelStatus {
  const places = [0, 1, 2, 3, 4, 5, 6, 7];
  return {
    out: u16(r, OUT),
    toCome: Math.max(0, u16(r, TRIBE) - u16(r, CAME_OUT)),
    saved: u16(r, SAVED),
    minutes: u16(r, MINUTES),
    seconds: u16(r, SECONDS),
    skill: skill(r),
    kinds: places.map((i) => kindOf(r, i)),
    counts: places.map((i) => countOf(r, i)),
    paused: paused(r),
    fast: fast(r),
    fan: fan(r),
    aim: aiming(r),
  };
}

export interface Place {
  x: number;
  y: number;
}
export function entrances(r: Uint8Array): Place[] {
  const all: Place[] = [];
  for (let i = 0; i < Math.min(4, u16(r, ENTRANCE_COUNT)); i++)
    all.push({ x: signed(u16(r, ENTRANCES + i * 8)), y: signed(u16(r, ENTRANCES + i * 8 + 2)) });
  return all;
}

const blockAt = (r: Uint8Array, shape: MapShape, column: number, row: number) => u32(r, MAP_START + (row * shape.columns + column) * 4);
/** The exits: every block that takes a lemming home (the kind of its square in bits 11, 12 and 22 to 27). */
export function exits(r: Uint8Array): Place[] {
  const shape = mapShape(r);
  const all: Place[] = [];
  if (!shape) return all;
  for (let row = 0; row < shape.rows; row++)
    for (let column = 0; column < shape.columns; column++) {
      const block = blockAt(r, shape, column, row);
      if ((block & 0x0fc01800) !== 0x1000) continue;
      const at = { x: column * BLOCK_W + ((block >>> 13) & 15), y: row * BLOCK_H + ((block >>> 17) & 7) };
      if (!all.some((one) => Math.abs(one.x - at.x) <= 32 && Math.abs(one.y - at.y) <= 16)) all.push(at);
    }
  return all;
}

/** The part of the level the view can show, in blocks. */
export function shownPart(r: Uint8Array, shape: MapShape): { column: number; row: number; columns: number; rows: number } {
  const edge = viewLimits(r);
  const column = edge.left >> 4,
    row = edge.top >> 3;
  return {
    column,
    row,
    columns: Math.min(shape.columns, Math.ceil((edge.right + VIEW_W) / BLOCK_W)) - column,
    rows: Math.min(shape.rows, Math.ceil((edge.bottom + VIEW_H) / BLOCK_H)) - row,
  };
}
/** A block's place among pictures: its number, with this bit where the picture is in work RAM. */
export const CHANGED = 0x400;
export const pictureOf = (r: Uint8Array, shape: MapShape, column: number, row: number) => blockAt(r, shape, column, row) & 0x7ff;
/** The bytes a block's picture is in, and where. */
export function picturePlace(r: Uint8Array, rom: Uint8Array, picture: number): { from: Uint8Array; at: number } {
  const own = (picture & CHANGED) !== 0;
  const at = (picture & 0x3ff) * BLOCK_BYTES;
  if (own) return { from: r, at: CHANGED_BLOCKS + at };
  const base = u32(r, BLOCK_PICTURES);
  return base >= 0xff0000 ? { from: r, at: (base & 0xffff) + at } : { from: rom, at: base + at };
}
/** The level's sixteen colours as 0xRRGGBB. */
export function colours(r: Uint8Array): number[] {
  return Array.from({ length: 16 }, (_, i) => {
    const c = u16(r, COLOURS + i * 2);
    const part = (shift: number) => ((c >> shift) & 7) * 0x24;
    return (part(1) << 16) | (part(5) << 8) | part(9);
  });
}
