// What stands in the sides. The game keeps everything alive up to 112 pixels left of the console's picture and 80 right
// of it, and writes all of it into its sprite list ($1FB02), but with nine bits for the place across: this reads the
// whole place of every piece again. What the stage's own list still holds further out stands in the first picture of
// its animation, as the game will start it. Nothing is written to the game.
import type { Genesis } from "../../machine/src/genesis.ts";
import { EDGE, s16, word } from "./map.ts";

/** The list is complete; and the list is sent to the chip, in the frame that shows it. */
const LISTED = 0x1fd8e;
const SENT = 0x1fa7a;
/** The list as the game builds it: it goes to the chip's entries from this one on. */
const LIST = 0x015e;
const FIRST = 11;
const ENTRIES = 69;

export const CAMERA_X = 0x0600;
export const CAMERA_Y = 0x05fe;
const FAR_X = 0x05f8;

/** The two rocks that are lying or carried, 58 bytes each; the stage's rocks, 8 bytes each. */
const ROCKS = [0x1f1c, 0x1f56];
const ROCKS_WAITING = 0x1f90;
const ROCK_COUNT = 8;
/** Four puffs of smoke or points: a word each of on, across, down. */
const PUFFS = 0x06e0;
/** Creatures: 24 of 90 bytes; those the stage's list holds, 8 bytes each. */
const THINGS = 0x1620;
const THING = 0x5a;
const THING_COUNT = 24;
const WAITING = 0x2094;
const WAITING_END = 0x2494;
/** Pointers: the creatures' pixels, frames, pieces by frame, tiles by picture, and the kinds. */
const PIXELS = 0x1e90;
const FRAMES = 0x1e94;
const TILES = 0x1e98;
const PIECES = 0x1e9c;
const KINDS = 0x1ea0;
const KIND = 24;
/** The game starts what comes between these distances from the camera, across; and what is not further down than this. */
const WAKES_FROM = 0x1f0;
const NEAR_DOWN = 0x170;
const EDGE_PIXELS = EDGE * 16;

/** The code this was read from. */
const CODE: readonly (readonly [number, number])[] = [
  [0x1fd8a, 0x3cfc0000],
  [0x1fa7a, 0x203cffff],
  [0x1fcda, 0xd2f20000],
  [0xecc8, 0x4df900c0],
  [0xf5e6, 0x3412e742],
  [0xf94a, 0x1412e742],
  [0xb3b2, 0x32106754],
  [0xbca6, 0xb05062ec],
  [0xbb48, 0xd4433631],
];

export const sameCode = (rom: Uint8Array): boolean =>
  CODE.every(([at, code]) => ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3]) >>> 0 === code);

/** An extra sprite's size with this bit takes its tiles from the bank. */
const FROM_BANK = 0x100;
const MAX = 200;

export interface Shown {
  cameraX: number;
  cameraY: number;
  farX: number;
  /** By list entry: its true place across, where the game's own is only its last nine bits. */
  readonly x: Int16Array;
  readonly y: Int16Array;
  readonly known: Uint8Array;
  /** What is not in the list: four numbers a piece, as MapSource.extraEntry. */
  readonly extra: Int16Array;
  count: number;
}

const blank = (): Shown => ({
  cameraX: 0,
  cameraY: 0,
  farX: 0,
  x: new Int16Array(80),
  y: new Int16Array(80),
  known: new Uint8Array(80),
  extra: new Int16Array(MAX * 4),
  count: 0,
});

export class Sprites {
  /** What the picture now drawn shows, and what the game has made ready for the next one. */
  now = blank();
  next = blank();
  /** True between the making of a list and its sending. */
  pending = false;
  /** Tiles of what waits, copied from the cartridge. */
  readonly bank = new Uint8Array(0x10000);
  private readonly banked = new Map<number, number>();
  private used = 1;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    machine.onExec(LISTED, () => {
      this.read(this.next);
      this.pending = true;
    });
    machine.onExec(SENT, () => {
      if (!this.pending) return;
      [this.now, this.next] = [this.next, this.now];
      this.pending = false;
    });
  }

  /** After a load: the memory is that of a finished list, on the screen or about to be. */
  reread(): void {
    this.read(this.now);
    this.read(this.next);
    this.pending = false;
  }

  private long(at: number): number {
    const { ram } = this.machine;
    return ((word(ram, at) << 16) | word(ram, at + 2)) >>> 0;
  }

  /** A word at a full address, in the cartridge or in work RAM. */
  private at(address: number): number {
    const { ram, rom } = this.machine;
    const a = address & 0xffffff;
    if (a >= 0xff0000) return word(ram, a);
    return a + 1 < rom.length ? (rom[a] << 8) | rom[a + 1] : 0;
  }

  private read(out: Shown): void {
    const { ram } = this.machine;
    const cameraX = word(ram, CAMERA_X);
    const cameraY = word(ram, CAMERA_Y);
    const fine = cameraX & 15;
    Object.assign(out, { cameraX, cameraY, farX: word(ram, FAR_X), count: 0 });
    out.known.fill(0);
    let n = 2;
    const place = (x: number): void => {
      if (n < ENTRIES) {
        const e = LIST + n * 8;
        // Entries with no height are put away.
        if (word(ram, e) !== 0) {
          out.known[FIRST + n] = 1;
          out.x[FIRST + n] = x - fine - 96;
          out.y[FIRST + n] = s16(word(ram, e)) - 128;
        }
      }
      n++;
    };
    for (const at of ROCKS) place(s16(word(ram, at + 8)));
    for (let i = 6; i >= 0; i -= 2) place(s16(word(ram, PUFFS + 8 + i)));
    for (let i = 0, at = THINGS; i < THING_COUNT; i++, at += THING) {
      const frame = s16(word(ram, at + 0x1e));
      if (word(ram, at) === 0) continue;
      if (frame < 0) {
        // Just started and not yet stepped, which can last while it stands at the edge of what the game keeps.
        const first = word(ram, at + 0x3e) === 0 ? this.firstFrame(this.long(at + 0x3a)) : -1;
        if (first >= 0) this.stand(out, first, s16(word(ram, at + 4)) - fine - 96, s16(word(ram, at + 8)) - (cameraY & 15) - EDGE_PIXELS);
        continue;
      }
      let p = this.pieces(frame);
      const count = this.at(p);
      if (count > 80) return;
      p += 4;
      for (let k = 0; k < count; k++, p += 6) place(s16(word(ram, at + 4)) + s16(this.at(p)));
    }
    this.rocks(out);
    this.waiting(out);
  }

  private pieces(frame: number): number {
    return this.long(PIECES) + s16(this.at(this.long(FRAMES) + frame * 2));
  }

  private add(out: Shown, x: number, y: number, size: number, attribute: number): void {
    if (out.count >= MAX || x < -512 || x > 832 || y < -160 || y > 384) return;
    out.extra.set([x, y, size, attribute], out.count++ * 4);
  }

  private rocks(out: Shown): void {
    const { ram } = this.machine;
    for (let i = 0, at = ROCKS_WAITING; i < ROCK_COUNT; i++, at += 8) {
      if (word(ram, at + 6) !== 0) continue;
      const x = word(ram, at) - out.cameraX;
      const y = word(ram, at + 2) - out.cameraY;
      if (x >= 0x10 && x <= WAKES_FROM && y >= 0x10 && y <= NEAR_DOWN) continue;
      const tall = word(ram, at + 4) === 0x20;
      this.add(out, x - EDGE_PIXELS, y - EDGE_PIXELS, tall ? 0x0f : 0x0d, tall ? 0x67b9 : 0x67c9);
    }
  }

  /** The creatures of the stage's list that the game has not started and that stand further out than it looks. */
  private waiting(out: Shown): void {
    const { ram } = this.machine;
    const blockX = out.cameraX & 0xfff0;
    const blockY = out.cameraY & 0xfff0;
    if (word(ram, 0x05be) !== 0) return;
    for (let at = WAITING; at < WAITING_END && word(ram, at) !== 0xffff; at += 8) {
      if (ram[at + 6] !== 0) continue;
      const x = word(ram, at) - blockX;
      const y = word(ram, at + 2) - blockY;
      if (x > 832 || x < -512 || (x >= 0 && x <= WAKES_FROM && y >= 0 && y <= NEAR_DOWN)) continue;
      const kind = this.long(KINDS) + word(ram, at + 4) * KIND;
      const frame = this.firstFrame(((this.at(kind + 10) << 16) | this.at(kind + 12)) >>> 0);
      if (frame < 0) continue;
      this.stand(out, frame, word(ram, at) - out.cameraX - EDGE_PIXELS, word(ram, at + 2) - out.cameraY - EDGE_PIXELS);
    }
  }

  /** The frame an animation begins with, as $B3A8 steps through it. */
  private firstFrame(animation: number): number {
    let p = animation;
    for (let i = 0; i < 8; i++) {
      const v = this.at(p);
      if (v !== 0 && v < 0x8000) return s16(this.at(p + 2));
      if (v === 0x8000) p += 4;
      else if (v === 0xffff) p += 6;
      else p = ((this.at(p + 2) << 16) | this.at(p + 4)) >>> 0;
    }
    return -1;
  }

  private stand(out: Shown, frame: number, x: number, y: number): void {
    let p = this.pieces(frame);
    const count = this.at(p);
    const bytes = this.at(p + 2);
    if (count === 0 || count > 40 || bytes > 0x4000) return;
    p += 4;
    let tile = this.tiles((this.long(PIXELS) + (this.at(this.long(TILES) + this.at(p + 4) * 4) << 5)) >>> 0, bytes >> 5);
    for (let k = 0; k < count; k++, p += 6) {
      const shape = this.at(this.long(TILES) + this.at(p + 4) * 4 + 2);
      const size = (shape >> 10) & 15;
      const attribute = 0x4000 | ((shape >> 3) & 0x1800) | (tile & 0x7ff);
      this.add(out, x + s16(this.at(p)), y + s16(this.at(p + 2)), size | FROM_BANK, attribute);
      tile += shape & 0x3ff;
    }
  }

  /** The bank's number for tiles of the cartridge. */
  private tiles(from: number, count: number): number {
    const known = this.banked.get(from);
    if (known !== undefined) return known;
    if (this.used + count > 0x800) {
      this.banked.clear();
      this.used = 1;
    }
    const at = this.used;
    this.bank.set(this.machine.rom.subarray(from, from + count * 32), at * 32);
    this.banked.set(from, at);
    this.used += count;
    return at;
  }
}
