// ToeJam & Earl (US revision 00): off-screen people, elevator and presents for the wide view's
// margins. Pure.
//
// Active entities live in a 40-slot table at $FFA25A (stride $80); an entity outside the console's
// viewport keeps its world coordinates and ROM sprite descriptor pointer (+$22) but has no sprites
// (+$2F bit 1 clear). A freed record keeps everything but its +$2F bit 0. Unspawned ground presents,
// items and props live in three 32-slot tables
// at $FFDAE2, $FFDBE2 and $FFDCE6 (stride 8) until they come near the console's picture.
// Sprite pieces use a 4-column RLE stream (ROM $0259DA) when bit 7 of the piece flags byte is set, raw
// 4bpp tiles when bit 6 is ($025B24), or a plain RLE stream with neither ($025AAA). Decoded tiles
// are cached in a private 64 KB bank (`extraTiles`).

import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { STATUS_RAM } from "./status.ts";

/** Active entity table in work RAM (40 slots of 0x80 bytes). */
export const ENTITY_BASE = 0xa25a;
export const ENTITY_STRIDE = 0x80;
export const ENTITY_COUNT = 40;

/** Unspawned ground object tables in work RAM (32 slots of 8 bytes each). */
export const GROUND_TABLES = [0xdae2, 0xdbe2, 0xdce6] as const;
export const GROUND_COUNT = 32;
export const GROUND_STRIDE = 8;

/** ROM pointer tables mapping ground object kinds to sprite descriptors (US revision 00). */
export const PRESENT_DESC_TABLE = 0x0aaf34;
export const ITEM_DESC_TABLE = 0x0ab616;
export const PROP_DESC_TABLE = 0x0af02c;
const FIRST_ITEM = 0x40;
const FIRST_PROP = 0x51;

/**
 * The lifts (up to four; 8 bytes each: +0 X, +2 Y, +4 level, +5 state, +6 the entity it is now, 0 while
 * far away), and what a state looks like, front and back (10 bytes each: the order its pictures come
 * in, the pictures, and at +9 how far below the front the back stands). ROM $012A26 and $012664.
 */
export const LIFT_TABLE = 0xda4a;
const LIFT_COUNT = 4;
const LIFT_FRONTS = 0x0aee28;
const LIFT_BACKS = 0x0aeeaa;
const LIFT_NONE: readonly number[] = [0x0b, 0x0d];

const MAX_PIECES = 128;
const SAT_SPRITES = 80;
/** The game uses 40 of the chip's 80 sprites: at most this many come after the one the bar's lines cut at. */
const MAX_COPIES = 24;
/** Tiles for things out of the ROM; above them, room for a copy of each sprite the bar's lines cut off. */
const BANK_TILES = 2048 - MAX_COPIES * 16;
/** From this console line on (the last above the status bar) the game ends its sprite list after this sprite. */
const CUT_LINE = 183;
const CUT_AFTER = 23;
const LAST_LINE = 224;
const MAX_PIECE_PER_DESC = 8;
const PAD = 64;

function i8(b: number): number {
  return (b << 24) >> 24;
}

function i16(w: number): number {
  return (w << 16) >> 16;
}

function rom32(rom: Uint8Array, addr: number): number {
  if (addr < 0 || addr + 3 >= rom.length) return 0;
  return ((rom[addr] << 24) | (rom[addr + 1] << 16) | (rom[addr + 2] << 8) | rom[addr + 3]) >>> 0;
}

/**
 * Unpacks one sprite piece (either 4-column RLE from ROM $0259DA or raw 4bpp tiles) into `dst`
 * starting at byte offset `dstOff`. Returns false if the source stream runs out of bounds.
 */
export function unpackPieceTiles(
  rom: Uint8Array,
  srcAddr: number,
  tiles: number,
  compressed: boolean,
  dst: Uint8Array,
  dstOff: number,
): boolean {
  const bytes = tiles * 32;
  if (srcAddr < 0 || srcAddr >= rom.length || dstOff + bytes > dst.length) return false;
  if (!compressed) {
    if (srcAddr + bytes > rom.length) return false;
    dst.set(rom.subarray(srcAddr, srcAddr + bytes), dstOff);
    return true;
  }
  let p = srcAddr;
  const rows = tiles * 8;
  for (let col = 0; col < 4; col++) {
    let out = dstOff + col;
    let rem = rows;
    while (rem > 0) {
      if (p >= rom.length) return false;
      let d4 = i8(rom[p++]);
      if (d4 < 0) {
        let val = 0;
        if (d4 & 0x40) {
          if (p >= rom.length) return false;
          val = rom[p++];
        } else {
          d4 = i8(d4 | 0x40);
        }
        const count = -d4;
        if (count <= 0 || count > rem) return false;
        for (let i = 0; i < count; i++) {
          dst[out] = val;
          out += 4;
        }
        rem -= count;
      } else if (d4 & 0x40) {
        const count = d4 & 0x1f;
        if (count <= 0 || count > rem) return false;
        if (d4 & 0x20) {
          if (p >= rom.length) return false;
          const v1 = rom[p++];
          const v2 = ((v1 << 4) | (v1 >>> 4)) & 0xff;
          for (let i = 0; i < count; i++) {
            dst[out] = i & 1 ? v2 : v1;
            out += 4;
          }
        } else {
          for (let i = 0; i < count; i++) {
            dst[out] = 0xff;
            out += 4;
          }
        }
        rem -= count;
      } else {
        const count = d4;
        if (count <= 0 || count > rem || p + count > rom.length) return false;
        for (let i = 0; i < count; i++) {
          dst[out] = rom[p++];
          out += 4;
        }
        rem -= count;
      }
    }
  }
  return true;
}

/** Unpacks one sprite piece held as a plain run-length stream, byte after byte (ROM $025AAA). False as above. */
export function unpackRuns(rom: Uint8Array, srcAddr: number, tiles: number, dst: Uint8Array, dstOff: number): boolean {
  const end = dstOff + tiles * 32;
  if (srcAddr < 0 || end > dst.length) return false;
  let p = srcAddr;
  let out = dstOff;
  while (out < end) {
    if (p >= rom.length) return false;
    const c = i8(rom[p++]);
    // Below 0: a run of a byte that follows, or of blanks; from $40: a run of $FF; else that many bytes as they are.
    const plain = c >= 0 && c < 0x40;
    const count = plain ? c : c < 0 ? ((c & 0x40) !== 0 ? -c : -i8(c | 0x40)) : c & 0x3f;
    if (count === 0 || out + count > end || (plain && p + count > rom.length)) return false;
    if (plain) {
      dst.set(rom.subarray(p, p + count), out);
      p += count;
    } else dst.fill(c >= 0 ? 0xff : (c & 0x40) !== 0 ? rom[p++] : 0, out, out + count);
    out += count;
  }
  return true;
}

/** Looks up the ROM sprite descriptor pointer for an unspawned ground object kind. */
export function groundDescriptor(rom: Uint8Array, ram: Uint8Array, kind: number): number {
  if (kind < FIRST_ITEM) {
    if (kind > 27) return 0;
    const wrap = ram[STATUS_RAM.presentTable + kind * 2];
    return rom32(rom, PRESENT_DESC_TABLE + wrap * 4);
  }
  if (kind < FIRST_PROP) {
    return rom32(rom, ITEM_DESC_TABLE + (kind - FIRST_ITEM) * 4);
  }
  return rom32(rom, PROP_DESC_TABLE + (kind - FIRST_PROP) * 4);
}

/** The colours in play: four lines of 16, the same on every level but for the water's turning (ROM). */
const PALETTE = 0x0980c8;
/** The pictures of the 28 wrappings, each on a square of this many pixels. */
export const WRAP_SIDE = 24;
const WRAPPINGS = 28;
const PALETTE_BYTES = 64 * 3;

/**
 * The wrappings' pictures for the panels: first the 64 colours (red, green, blue), then for each
 * wrapping WRAP_SIDE x WRAP_SIDE bytes, a colour's number or 0 for nothing.
 */
export function wrapPictures(rom: Uint8Array): Uint8Array {
  const out = new Uint8Array(PALETTE_BYTES + WRAPPINGS * WRAP_SIDE * WRAP_SIDE);
  for (let i = 0; i < 64; i++) {
    const c = u16(rom, PALETTE + i * 2);
    out.set(
      [(c >> 1) & 7, (c >> 5) & 7, (c >> 9) & 7].map((v) => v * 34),
      i * 3,
    );
  }
  const tiles = new Uint8Array(16 * 32);
  for (let n = 0; n < WRAPPINGS; n++) {
    const o = rom32(rom, PRESENT_DESC_TABLE + n * 4) + 4;
    const [w, h, flags, src] = [rom[o], rom[o + 1], rom[o + 5], rom32(rom, o + 6)];
    if (w < 1 || w > 3 || h < 1 || h > 3) continue;
    const plain = (flags & 0xc0) === 0;
    if (!(plain ? unpackRuns(rom, src, w * h, tiles, 0) : unpackPieceTiles(rom, src, w * h, (flags & 0x80) !== 0, tiles, 0))) continue;
    const left = (WRAP_SIDE - w * 8) >> 1;
    const top = (WRAP_SIDE - h * 8) >> 1;
    for (let y = 0; y < h * 8; y++)
      for (let x = 0; x < w * 8; x++) {
        const b = tiles[((x >> 3) * h + (y >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
        const c = x & 1 ? b & 15 : b >> 4;
        if (c) out[PALETTE_BYTES + (n * WRAP_SIDE + top + y) * WRAP_SIDE + left + x] = (flags & 3) * 16 + c;
      }
  }
  return out;
}

/** Hands each run of one colour in a wrapping's picture to `fill`, in the picture's pixels. */
export function wrapRuns(pictures: Uint8Array, n: number, fill: (x: number, y: number, w: number, colour: string) => void): void {
  for (let y = 0; y < WRAP_SIDE; y++)
    for (let x = 0; x < WRAP_SIDE; ) {
      const at = PALETTE_BYTES + (n * WRAP_SIDE + y) * WRAP_SIDE;
      const c = pictures[at + x];
      const from = x;
      while (x < WRAP_SIDE && pictures[at + x] === c) x++;
      if (c) fill(from, y, x - from, `rgb(${pictures[c * 3]},${pictures[c * 3 + 1]},${pictures[c * 3 + 2]})`);
    }
}

interface Thing {
  desc: number;
  x: number;
  y: number;
  flipped: boolean;
  /** How far in front: its place down the map for a standing thing, -1 for one lying flat. */
  front: number;
}

/** Collects off-screen sprites into a private tile bank for `MapSource.extraEntry`. */
export class FarSprites {
  readonly tiles = new Uint8Array(2048 * 32);
  readonly entries = new Int16Array(MAX_PIECES * 4);
  count = 0;
  private nextTile = 1;
  private readonly found: Thing[] = [];
  /** Per sprite number: 1 when it is in the chip's list and not put away. */
  readonly listed = new Uint8Array(SAT_SPRITES);
  private readonly cache = new Map<number, number>();
  private readonly rom: Uint8Array;

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  private alloc(srcAddr: number, tileCount: number, flags: number): number {
    const key = srcAddr * 4 + (flags >> 6);
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    if (this.nextTile + tileCount > BANK_TILES) {
      this.cache.clear();
      this.nextTile = 1;
    }
    const base = this.nextTile;
    const unpacked =
      (flags & 0xc0) === 0
        ? unpackRuns(this.rom, srcAddr, tileCount, this.tiles, base * 32)
        : unpackPieceTiles(this.rom, srcAddr, tileCount, (flags & 0x80) !== 0, this.tiles, base * 32);
    if (!unpacked) return -1;
    this.nextTile += tileCount;
    this.cache.set(key, base);
    return base;
  }

  private emitDescriptor(desc: number, x: number, y: number, camX: number, camY: number, flipped: boolean): void {
    const rom = this.rom;
    if (desc < 0x10000 || desc + 14 > rom.length) return;
    const pieceCount = rom[desc];
    if (pieceCount === 0 || pieceCount > MAX_PIECE_PER_DESC) return;
    if (desc + 4 + pieceCount * 10 > rom.length) return;
    for (let p = 0; p < pieceCount && this.count < MAX_PIECES; p++) {
      const o = desc + 4 + p * 10;
      const w = rom[o];
      const h = rom[o + 1];
      if (w < 1 || w > 4 || h < 1 || h > 4) continue;
      const dx = flipped ? i8(rom[o + 4]) : i8(rom[o + 2]);
      const dy = i8(rom[o + 3]);
      const flags = rom[o + 5];
      const src = rom32(rom, o + 6);
      const bankTile = this.alloc(src, w * h, flags);
      if (bankTile < 0) continue;
      const size = ((w - 1) << 2) | (h - 1);
      const pal = flags & 3;
      const attr = 0x8000 | (pal << 13) | (flipped ? 0x0800 : 0) | bankTile;
      const i = this.count++ * 4;
      this.entries[i] = x - camX + dx;
      this.entries[i + 1] = y - camY + dy;
      this.entries[i + 2] = size;
      this.entries[i + 3] = attr;
    }
  }

  /**
   * Walks the chip's sprite list as it stands at the picture's first line: notes which sprites it
   * shows, and copies those that reach below the line where the game will cut the list off. The
   * console hides them behind its status bar there; the wide view shows the map.
   */
  private takeList(machine: Genesis): void {
    const { vram, sat, reg } = machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    this.listed.fill(0);
    let cut = false;
    let copies = 0;
    let index = 0;
    for (let n = 0; n < SAT_SPRITES; n++) {
      const at = index * 8;
      const wordY = u16(sat, at) & 0x1ff;
      const size = sat[at + 2] & 0x0f;
      if (wordY > 1) this.listed[index] = 1; // the game puts a sprite away at 0 or 1
      const y = wordY - 128;
      if (cut && copies < MAX_COPIES && wordY > 1 && y < LAST_LINE && y + ((size & 3) + 1) * 8 > CUT_LINE) {
        const attr = u16(vram, table + at + 4);
        const from = (attr & 0x7ff) * 32;
        const tile = BANK_TILES + copies++ * 16;
        this.tiles.set(vram.subarray(from, from + ((size >> 2) + 1) * ((size & 3) + 1) * 32), tile * 32);
        const i = this.count++ * 4;
        this.entries[i] = i16(u16(vram, table + at + 6)) - 128;
        this.entries[i + 1] = y;
        this.entries[i + 2] = size;
        this.entries[i + 3] = (attr & 0xf800) | tile;
      }
      if (index === CUT_AFTER) cut = true;
      index = sat[at + 3] & 0x7f;
      if (index === 0 || index >= SAT_SPRITES) break;
    }
  }

  /** Notes a thing to draw. The game puts standing things first, the lowest on the screen in front, then what lies flat. */
  private add(desc: number, x: number, y: number, high: number, flipped: boolean, stands: boolean): void {
    this.found.push({ desc, x, y: y - high, flipped, front: stands ? y : -1 });
  }

  /** Notes one picture of an animation: `order` is the list of picture numbers (bit 7: mirrored), `step` the place in it. */
  private addPicture(order: number, pictures: number, step: number, x: number, y: number, high: number, stands: boolean): void {
    const at = order + step;
    if (order < 0x10000 || at >= this.rom.length || pictures < 0x10000) return;
    const picture = this.rom[at];
    if (picture >= 0xfe) return; // the end of the list
    this.add(rom32(this.rom, pictures + (picture & 0x7f) * 4), x, y, high, (picture & 0x80) !== 0, stands);
  }

  /** Populates `entries` and `count` for everything in the expanded viewport that the chip's own list will not show there. */
  take(machine: Genesis, level: number, camX: number, camY: number, left: number, right: number, top: number, bottom: number): void {
    const ram = machine.ram;
    this.count = 0;
    this.found.length = 0;
    this.takeList(machine);
    const minX = camX - left - PAD;
    const maxX = camX + 320 + right + PAD;
    const minY = camY - top - PAD;
    const maxY = camY + 224 + bottom + PAD;

    // 1. Active entities on this level without a sprite on the chip (e.g. elevator, off-screen people).
    for (let i = 0; i < ENTITY_COUNT; i++) {
      const base = ENTITY_BASE + i * ENTITY_STRIDE;
      const state = ram[base + 0x2f];
      if ((state & 1) === 0 || i8(ram[base + 0x4c]) !== level) continue;
      if ((ram[base + 0x4d] & 0x40) !== 0) continue; // the game is hiding it
      if ((state & 2) !== 0 && this.listed[ram[base + 0x30] & 0x7f] !== 0) continue;
      const x = u16(ram, base);
      const y = u16(ram, base + 2);
      const high = i16(u16(ram, base + 4)); // off the ground
      const stands = (ram[base + 0x4d] & 1) !== 0;
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      const desc = rom32(ram, base + 0x22);
      if (desc >= 0x10000) this.add(desc, x, y, high, (ram[base + 0x2c] & 0x08) !== 0, stands);
      else {
        // Not drawn by the game yet: the picture its animation is about to show.
        const step = ram[base + 0x26];
        this.addPicture(rom32(ram, base + 0x1a), rom32(ram, base + 0x1e), step === 0xff ? 0 : step, x, y, high, stands);
      }
    }

    // 2. Unspawned ground presents, items and props on this level.
    for (const table of GROUND_TABLES) {
      for (let i = 0; i < GROUND_COUNT; i++) {
        const a = table + i * GROUND_STRIDE;
        const kind = ram[a];
        if (kind === 0xff) continue;
        if (ram[a + 1] !== level) continue;
        if (ram[a + 2] !== 0) continue;
        const x = u16(ram, a + 4);
        const y = u16(ram, a + 6);
        if (x < minX || x > maxX || y < minY || y > maxY) continue;
        const desc = groundDescriptor(this.rom, ram, kind);
        this.add(desc, x, y, 0, false, kind >= FIRST_PROP); // props stand, presents and items lie
      }
    }

    // 3. Lifts the game has put away because they are far off.
    for (let i = 0; i < LIFT_COUNT; i++) {
      const a = LIFT_TABLE + i * 8;
      const state = ram[a + 5];
      if (i8(ram[a + 4]) !== level || ram[a + 6] !== 0 || LIFT_NONE.includes(state)) continue;
      const x = u16(ram, a);
      const y = u16(ram, a + 2);
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      const front = LIFT_FRONTS + state * 10;
      const back = LIFT_BACKS + state * 10;
      this.addPicture(rom32(this.rom, front), rom32(this.rom, front + 4), 0, x, y, 0, true);
      this.addPicture(rom32(this.rom, back), rom32(this.rom, back + 4), 0, x, y + i8(this.rom[back + 9]), 0, true);
    }

    this.found.sort((a, b) => b.front - a.front);
    for (const t of this.found) this.emitDescriptor(t.desc, t.x, t.y, camX, camY, t.flipped);
  }
}
