// Light Crusader: everyone and everything in the room for the wide view's margins, in the game's own
// order from back to front.
//
// Read from the ROM (US addresses; every release holds the same routine, found by its first bytes):
//   $17A4 walks the room's objects, sorted from front to back ($FFCA04, a pointer and a depth each;
//   four times their number at $FFCB90), and builds the sprite list at $FFC000, which the next
//   vertical blank sends to the chip. Two sprites at the list's head hide the lines behind the
//   status strip.
//   An object stands at x - y across and x/2 + y/2 - z down, less the camera ($FFC8BC, $FFC8BE).
//   It is left out when that is not between 0 and $240 across and 0 and $1E0 down, counted as the
//   chip does (128 is the picture's edge), and the place across keeps only nine bits: past 383 a
//   sprite comes back at the far left.
//   Its picture at +$1A, a piece at a time: size, a spare byte (in the first piece: how many there are),
//   attribute, place down and across. With bit 7 of the first size set, the attribute also holds the address of the piece's tiles, which
//   are sent to the chip for each frame ($1A10). With bit 8 of +$06 set, the picture is one of five
//   kinds made by code: a single sprite (0 and $10), an icon, a figure or a line of text.
// The objects the game drew are taken from its own list, with the lost bits put back; those it left
// out are built here the same way. `test/sprites.test.ts` proves the second way on the first.

import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";

/** The routine's first instructions, and from there: before the first object, after each, the end. */
const START = [0x47, 0xf8, 0xca, 0x04, 0x18, 0x38, 0xc6, 0xe0, 0x38, 0x78, 0xc6, 0xe4];
const NEXT = 0xd0,
  END = 0xf6;
/** Work RAM: the list being built, the camera (less 128), the next free tile for pieces sent each frame. */
export const LIST = 0xc000;
const CAMERA_X = 0xc8bc,
  CAMERA_Y = 0xc8be;
/** Tiles in a piece, by its size byte (the game's table at $1A84). */
const cells = (size: number) => (((size >> 2) & 3) + 1) * ((size & 3) + 1);
const ROOM = 512;
const wrap = (n: number) => (n << 16) >> 16;

/** Where the routine begins in this copy, or -1. */
export function builderAt(rom: Uint8Array): number {
  let found = -1;
  for (let at = 0x200; at < 0x4000; at += 2) {
    if (START.every((b, i) => rom[at + i] === b)) {
      if (found >= 0) return -1;
      found = at;
    }
  }
  return found;
}

/** An object's place in the chip's coordinates. */
export function placeOf(ram: Uint8Array, at: number): { x: number; y: number } {
  const x = s16(ram, at + 10),
    y = s16(ram, at + 14);
  return { x: wrap(x - y - u16(ram, CAMERA_X)), y: wrap((x >> 1) + (y >> 1) - u16(ram, at + 18) - u16(ram, CAMERA_Y)) };
}
/** Whether the game draws an object there. */
export const drawn = (p: { x: number; y: number }) => p.x >= 0 && p.x <= 0x240 && p.y >= 0 && p.y <= 0x1e0;

export interface Piece {
  x: number;
  y: number;
  size: number;
  attr: number;
  /** For tiles sent to the chip each frame: where they are in the cartridge. */
  tiles?: number;
}

/** An object's pieces as the game's routine makes them, or none for a kind it makes from cached icons or letters. */
export function build(rom: Uint8Array, ram: Uint8Array, at: number): Piece[] {
  const out: Piece[] = [];
  const flags = u16(ram, at + 6);
  if (!(flags & 0x8000)) return out;
  const place = placeOf(ram, at);
  const s8 = (n: number) => (n << 24) >> 24;
  if (flags & 0x100) {
    const kind = u16(ram, at + 0x1a);
    if (kind === 0 || kind === 16)
      out.push({
        x: place.x + s8(ram[at + 0x16]),
        y: place.y + s8(ram[at + 0x17]),
        size: ram[at + 0x1c],
        attr: u16(ram, at + 0x1e),
      });
    return out;
  }
  const look = u16(ram, at + 0x1e);
  let p = u32(ram, at + 0x1a) & 0xffffff;
  if (p < 0x200 || p + 2 > rom.length) return out;
  const head = u16(rom, p);
  const sent = (head & 0x8000) !== 0;
  for (let n = head & 0xff; n > 0 && p + 8 <= rom.length; n--) {
    const size = rom[p];
    const attr = sent ? (u16(rom, p + 2) ^ look) & 0xf800 : u16(rom, p + 2) ^ look;
    const tiles = sent ? u32(rom, p + 2) & 0xffffff : undefined;
    p += sent ? 6 : 4;
    const dy = s8(rom[p]),
      dx = s8(rom[p + 1]);
    p += 2;
    out.push({ x: place.x + (look & 0x800 ? -dx - (((size << 1) & 0x18) + 8) : dx), y: place.y + dy, size, attr, tiles });
  }
  return out;
}

interface Built {
  /** The game's list as built, to be found again in the chip's table. */
  list: Uint8Array;
  entries: Int16Array;
  count: number;
  tiles: Uint8Array | null;
}

/** Follows the game's routine and hands over each frame's objects once the chip has that frame's list. */
export class RoomObjects {
  extraCount = 0;
  extraEntry: Int16Array = new Int16Array(4 * ROOM);
  mapTiles: Uint8Array | undefined;
  /** Whether the routine was found, so the lists can be followed. */
  readonly found: boolean;
  /** Called with each finished object, for the tests. */
  onObject: ((at: number, from: number, to: number) => void) | null = null;
  private readonly machine: Genesis;
  private now: Built | null = null;
  private last: Built[] = [];
  private from = 0;
  private free = 1;

  constructor(machine: Genesis) {
    this.machine = machine;
    const start = builderAt(machine.rom);
    this.found = start >= 0;
    if (!this.found) return;
    machine.onExec(start, () => {
      this.now = { list: new Uint8Array(0), entries: new Int16Array(4 * ROOM), count: 0, tiles: null };
      this.from = u16(machine.ram, 0xc6e4);
      this.free = 1;
    });
    machine.onExec(start + NEXT, (m) => this.object(m.cpu.r[13] & 0xffff, m.cpu.r[12] & 0xffff));
    machine.onExec(start + END, (m) => {
      if (!this.now) return;
      this.now.list = m.ram.slice(LIST, m.cpu.r[12] & 0xffff);
      this.now.list[this.now.list.length - 5] = 0; // the last one's link, cleared next
      this.last = [this.now, ...this.last.slice(0, 1)];
      this.now = null;
    });
  }

  private add(b: Built, x: number, y: number, size: number, attr: number) {
    if (b.count < ROOM) b.entries.set([x - 128, y - 128, size, attr], 4 * b.count++);
  }

  private object(at: number, to: number) {
    const b = this.now;
    if (!b) return;
    const { ram, rom } = this.machine;
    const from = this.from;
    this.from = to;
    this.onObject?.(at, from, to);
    const place = placeOf(ram, at);
    if (to > from) {
      for (let p = from; p < to; p += 8) {
        const x = u16(ram, p + 6);
        this.add(b, x > 0x1ff ? wrap(x) : x + 512 * Math.round((place.x - x) / 512), s16(ram, p), ram[p + 2], u16(ram, p + 4));
      }
      return;
    }
    if (drawn(place)) return;
    for (const piece of build(rom, ram, at)) {
      if (piece.tiles === undefined) this.add(b, piece.x, piece.y, piece.size, piece.attr);
      else {
        const n = cells(piece.size);
        if (this.free + n > 0x800 || piece.tiles + n * 32 > rom.length) continue;
        b.tiles ??= new Uint8Array(0x10000);
        b.tiles.set(rom.subarray(piece.tiles, piece.tiles + n * 32), this.free * 32);
        this.add(b, piece.x, piece.y, piece.size | 0x100, piece.attr | this.free);
        this.free += n;
      }
    }
  }

  /**
   * Finds the list the chip holds now, the newest one or the one before (its last sprite aside: the
   * eightieth does not always reach the chip). False when neither is there (just after a state load).
   */
  show(): boolean {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    const b = this.last.find(({ list }) => list.length > 16 && list.every((v, i) => v === vram[table + i] || i >= list.length - 8));
    this.extraCount = b?.count ?? 0;
    this.extraEntry = b?.entries ?? this.extraEntry;
    this.mapTiles = b?.tiles ?? undefined;
    return b !== undefined;
  }
}
