// What stands outside the console's picture. The game makes every flipper, enemy, emerald and ring of a table when the
// table begins and moves them wherever they are; only then it leaves out what its own picture does not show ($D7CCC, piece by
// piece). So the pieces it left out are laid out here in the same way, from the same lists.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";

/** 256 things of 64 bytes, and 256 pictures of 44 bytes, one for each (the thing's long word at $3A names it). */
const THINGS = 0xad24;
const RECORDS = 0x10a8;
const COUNT = 256;
/** 8 bytes a ring; how many; the ring's four stages of turning, their tiles and sideways steps. */
export const RINGS = 0xee80;
export const RING_COUNT = 0x9984;
const RING_STAGE = 0xf200;
const RING_ORDER = 0xd3b2a;
const RING_STEP = 0xd3b44;
const RING_TILES = 0xee74;
/** The camera the next picture is made for. */
const NEXT_X = 0x5754;
const NEXT_Y = 0x55aa;
const HIDDEN = 0x3fff;
/** The next picture is done and waits for the chip ($D845C). */
const DONE = 0xd84d8;
const MAX = 200;
/** An entry's tiles come from the view's own bank. */
const OWN_TILES = 0x100;

export function knownSprites(rom: Uint8Array): boolean {
  return u32(rom, DONE) === 0x7001b151 && u32(rom, 0xd7ccc) === 0x4e56ffe8;
}

/** One piece waiting for its picture: place, size, attribute without the tile, and where its pixels are in the cartridge. */
interface Piece {
  x: number;
  y: number;
  /** Bytes in a row of pixels, and rows. */
  bytes: number;
  rows: number;
  attr: number;
  pixels: number;
  order: number;
}
/** A ring's tiles are in video memory all the time: no pixels to unpack. */
const RING = -1;

export class FarSprites {
  /** Four numbers a piece, as MapSource.extraEntry, for the picture about to be drawn. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Their tiles, laid out as in video memory. */
  readonly tiles = new Uint8Array(0x10000);
  /** Pixels round the console's picture. */
  left = 0;
  right = 0;
  top = 0;
  bottom = 0;
  private readonly held = new Map<number, number>();
  private used = 1;
  private pieces: Piece[] = [];
  private frame = -2;
  private wide = false;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    machine.onExec(DONE, () => this.collect());
  }

  /** Before each frame. `coming`: the interrupt that begins it takes the picture that waits. After a jump (a load, a rewind) the list belongs to another moment, and in a picture that has just grown there is none. */
  step(coming: boolean): void {
    const { frame } = this.machine;
    const wide = this.left + this.right + this.top + this.bottom !== 0;
    const grown = wide && !this.wide;
    this.wide = wide;
    if (grown || frame !== this.frame + 1) {
      this.collect();
      this.take();
    } else if (coming) this.take();
    this.frame = frame;
  }

  private near(x: number, y: number, width: number, height: number): boolean {
    return x < 320 + this.right && x + width > -this.left && y < 224 + this.bottom && y + height > -this.top;
  }

  private collect(): void {
    this.pieces = [];
    if (this.left + this.right + this.top + this.bottom === 0) return;
    const { ram, rom } = this.machine;
    const cameraX = s16(ram, NEXT_X);
    const cameraY = s16(ram, NEXT_Y);
    for (let at = THINGS, n = 0; n < COUNT; n++, at += 64) {
      const flags = u16(ram, at + 0x22);
      // Awake, or asleep because the camera is not in its part of the table ($D61EA).
      if (!(u16(ram, at + 0x24) & 0xa000) || flags & 0x8000) continue;
      const picture = u16(ram, at + 0x3c);
      const art = u32(ram, picture + 10);
      const frame = u16(ram, picture + 8);
      if (art === 0 || art >= rom.length || frame === HIDDEN || (frame & HIDDEN) >= u16(rom, art)) continue;
      // Some things hang on another one ($D656E).
      const on = THINGS + ram[at + 6] * 64;
      const x = flags & 0x400 ? s16(ram, on + 8) + s16(ram, at + 0x12) : s16(ram, at + 8);
      const y = flags & 0x400 ? s16(ram, on + 10) + s16(ram, at + 0x14) : s16(ram, at + 10);
      const aside = s16(ram, at + 0x1e);
      this.picture(art, frame, picture, x + (flags & 0x40 ? -aside : aside) - cameraX, y + s16(ram, at + 0x20) - cameraY);
    }
    this.rings(cameraX, cameraY);
    // In front as the game's own list has it: the higher number first.
    this.pieces.sort((a, b) => b.order - a.order);
  }

  /** Rings turn all together, on a list of their own ($FE784). */
  private rings(cameraX: number, cameraY: number): void {
    const { ram, rom } = this.machine;
    const stage = ram[RING_STAGE] & 3;
    const attr = u16(ram, RING_TILES + rom[RING_ORDER + stage] * 2);
    const aside = s16(rom, RING_STEP + stage * 2) - 8;
    for (let n = 0, at = RINGS; n < ram[RING_COUNT] && n < 81; n++, at += 8) {
      const record = RECORDS + ram[at] * 44;
      if (ram[at + 6] !== 0 || ram[record + 14] !== 0xff) continue;
      const x = s16(ram, at + 2) - cameraX + aside;
      const y = s16(ram, at + 4) - cameraY - 16;
      if (this.near(x, y, 16, 16)) this.pieces.push({ x, y, bytes: 8, rows: 16, attr, pixels: RING, order: s16(ram, record + 4) });
    }
  }

  private picture(art: number, frame: number, record: number, x: number, y: number): void {
    const { ram, rom } = this.machine;
    const index = frame & HIDDEN;
    const list = art + (rom[art + 3] & 2 ? u32(rom, art + 4 + index * 4) : u16(rom, art + 4 + index * 2));
    const pieces = u16(rom, list);
    let pixels = list + 4 + pieces * 6;
    const attr = ((u16(ram, record + 6) << 13) | ((frame & 0xc000) >> (frame & 0x8000 ? 4 : 2))) & 0xf800;
    for (let i = 0, at = list + 4; i < pieces && i < 20 && at + 6 <= rom.length; i++, at += 6) {
      const rows = rom[at + 4];
      const bytes = rom[at + 5];
      const width = ((bytes * 2 + 7) >> 3) * 8;
      const px = x + (frame & 0x8000 ? -s16(rom, at) - width : s16(rom, at));
      const py = y + s16(rom, at + 2);
      // A piece with a sprite of its own is in the console's list already.
      if (ram[record + 14 + i] === 0xff && this.near(px, py, width, rows))
        this.pieces.push({ x: px, y: py, bytes, rows, attr, pixels, order: s16(ram, record + 4) });
      pixels += rows * bytes;
    }
  }

  /** The place of a piece's tiles in the bank, unpacked from the cartridge's plain rows of pixels when first wanted. */
  private tile(piece: Piece): number {
    const known = this.held.get(piece.pixels);
    if (known !== undefined) return known;
    const across = (piece.bytes * 2 + 7) >> 3;
    const down = (piece.rows + 7) >> 3;
    if (this.used + across * down > 0x800) return -1;
    const first = this.used;
    this.used += across * down;
    const { rom } = this.machine;
    this.tiles.fill(0, first * 32, this.used * 32);
    for (let y = 0; y < piece.rows; y++)
      for (let b = 0; b < piece.bytes; b++)
        this.tiles[(first + (b >> 2) * down + (y >> 3)) * 32 + (y & 7) * 4 + (b & 3)] = rom[piece.pixels + y * piece.bytes + b];
    this.held.set(piece.pixels, first);
    return first;
  }

  private take(): void {
    if (!this.lay()) {
      // The bank is full: begin it again with what this picture needs.
      this.held.clear();
      this.used = 1;
      this.lay();
    }
  }

  private lay(): boolean {
    this.count = 0;
    let whole = true;
    for (const piece of this.pieces) {
      const ring = piece.pixels === RING;
      const tile = ring ? 0 : this.tile(piece);
      if (tile < 0) {
        whole = false;
        continue;
      }
      const size = (ring ? 0 : OWN_TILES) | ((((piece.bytes * 2 + 7) >> 3) - 1) << 2) | (((piece.rows + 7) >> 3) - 1);
      if (this.count < MAX) this.entries.set([piece.x, piece.y, size, piece.attr | tile], this.count++ * 4);
    }
    return whole;
  }
}
