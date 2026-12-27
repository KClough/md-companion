// Ecco Jr.'s task boxes in the wide view: moved from the console picture's top corners to the wide
// picture's, in our drawing only. Nothing is written: the chip's sprite table is read and
// the renderer is told where to draw those sprites instead (shared/statussprites.ts).
//
// A box is an object of kind $F0 (tasks.ts). The game puts it at the camera plus the box's own
// offset, the high words of the longs at +$5C and +$60 (ROM $99A62), so that offset is the box's
// middle on the console's picture. Its sprites are the frame, always 15 pixels left of the middle and 12
// above it, and right after it in the chip's list the picture in it. Fish can come before and after.
// The box of a thing just found slides from the left corner to the right one, its picture blinking.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { movePiece } from "../shared/statussprites.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { LIST, RECORD_FLAGS, RECORD_KIND } from "./objects.ts";
import { BOX_KIND } from "./tasks.ts";

const OFFSET_X = 0x5c;
const OFFSET_Y = 0x60;
/** The frame's place from the box's middle, and its size: 32 by 32. */
const FRAME_X = -15;
const FRAME_Y = -12;
const FRAME_SIZE = 15;
/** A sliding box is 2 pixels a frame ahead in memory of what the chip shows. */
const AHEAD = 4;
/** What the frame encloses. */
const INSIDE = 32;
/** Up to here a box stands in the left corner, and from there on in the right one: four boxes wide each, 34 pixels a box. */
const LEFT_UNTIL = 134;
const RIGHT_FROM = 186;
const MAX_RECORDS = 128;
const MAX_SPRITES = 80;

/** The middles of the task boxes on the console's picture. */
export function boxMiddles(ram: Uint8Array): [number, number][] {
  const out: [number, number][] = [];
  let p = long(ram, LIST);
  for (let n = 0; p >>> 16 === 0xffff && n < MAX_RECORDS; n++) {
    const at = p & 0xffff;
    if (at + 0x80 > ram.length) break;
    if (ram[at + RECORD_KIND] === BOX_KIND && word(ram, at + RECORD_FLAGS) !== 0)
      out.push([word(ram, at + OFFSET_X), word(ram, at + OFFSET_Y)]);
    p = long(ram, at);
  }
  return out;
}

export interface BoxPiece {
  /** The sprite's number in the chip's table, its place on the console's picture, size and attribute word. */
  index: number;
  x: number;
  y: number;
  size: number;
  attr: number;
  /** The middle of its box across the console's picture, as the chip shows it. */
  middle: number;
}

/** The sprites of the chip's list that belong to the task boxes. */
export function boxPieces(ram: Uint8Array, vram: Uint8Array, table: number): BoxPiece[] {
  const boxes = boxMiddles(ram);
  const out: BoxPiece[] = [];
  if (boxes.length === 0) return out;
  let frame: { x: number; y: number } | null = null;
  for (let i = 0, n = 0; n < MAX_SPRITES; n++) {
    const at = table + i * 8;
    if (at + 8 > vram.length) break;
    const size = vram[at + 2] & 15;
    const x = (word(vram, at + 6) & 511) - 128;
    const y = (word(vram, at) & 511) - 128;
    const right = x + (((size >> 2) & 3) + 1) * 8;
    const bottom = y + ((size & 3) + 1) * 8;
    if (size === FRAME_SIZE && boxes.some(([bx, by]) => Math.abs(x - bx - FRAME_X) <= AHEAD && y === by + FRAME_Y)) frame = { x, y };
    // The picture is wider than the frame by a few clear pixels.
    else if (frame && !(x >= frame.x && right <= frame.x + INSIDE + 8 && y >= frame.y && bottom <= frame.y + INSIDE)) frame = null;
    if (frame) out.push({ index: i, x, y, size, attr: word(vram, at + 4), middle: frame.x - FRAME_X });
    i = vram[at + 3] & 127;
    if (i === 0) break;
  }
  return out;
}

/** How far right of its place from the left edge a box belongs, `room` being what the picture is wider by. */
export function shift(middle: number, room: number): number {
  return Math.round(Math.max(0, Math.min(1, (middle - LEFT_UNTIL) / (RIGHT_FROM - LEFT_UNTIL))) * room);
}

/** Puts the task boxes as far from the wide picture's top corners as the game has them from the console picture's. */
export function moveBoxes(machine: Genesis, map: MapSource, r: WideRenderer): void {
  const { reg, vram } = machine.vdp;
  // In front of the rocks: in the corner of a level there is often some before them.
  for (const p of boxPieces(machine.ram, vram, (reg[5] & 0x7e) << 9))
    movePiece(map, p.index, p.x - r.left + shift(p.middle, r.left + r.right), p.y - r.top, p.size, p.attr | 0x8000);
}
