// What stands in the sides. The game keeps everything alive up to 112 pixels left of the console's picture and 80 right
// of it, but its list builder ($212C8) leaves out what is wholly outside the picture, and writes the place across with
// nine bits. Three things are done here, and none of them touches the game: the whole place of each piece is noted
// where the builder is about to cut it; what it leaves out is put together from the cartridge; and what the stage's own
// list still holds further out stands in the first picture of its animation, as the game will start it.
import type { Genesis } from "../../machine/src/genesis.ts";
import { EDGE, s16, word } from "./map.ts";

/** The list is complete; and the list is sent to the chip, in the frame that shows it. */
const LISTED = 0x21122;
const SENT = 0x218a2;
/** Where the builder cuts a place to nine bits, and the register that holds it. A6 is where it goes. */
const CUTS: readonly (readonly [number, number])[] = [
  [0x21492, 3],
  [0x21594, 4],
  [0x2165c, 4],
  [0x21704, 4],
];
/** The list as the game builds it, eight bytes an entry, and where its end is noted. */
const LIST = 0x538e;
const LIST_END = 0x04e6;
/** It goes to the chip's entries from this one on; from a later one where a guardian has sprites of its own. */
const FIRST = 11;
const FIRST_LATE = 45;
const ENTRIES = 69;
const LATE = 0x04f6;

export const CAMERA_X = 0x0b2c;
export const CAMERA_Y = 0x0b2a;
const FAR_Y = 0x0b34;

/** Creatures and things: 24 of 214 bytes; those the stage's list holds, 8 bytes each. */
const THINGS = 0x0cf0;
const THING = 0xd6;
const THING_COUNT = 24;
const WAITING = 0x5a6e;
const WAITING_END = 0x5cc6;
/** Pointers: the tiles by picture, the pieces by frame, the pieces, the pixels, and the kinds. */
const TILES = 0x0a50;
const FRAMES = 0x0a54;
const PIECES = 0x0a58;
const PIXELS = 0x0a5c;
const KINDS = 0x0aac;
const KIND = 60;
/** The game starts what comes between the camera's block and this far on. */
const WAKES_ACROSS = 0x1f0;
const WAKES_DOWN = 0x170;
const EDGE_PIXELS = EDGE * 16;

/** An extra sprite's size with this bit takes its tiles from the bank. */
const FROM_BANK = 0x100;
const MAX = 200;

/** The code this was read from. */
const CODE: readonly (readonly [number, number])[] = [
  [0x21122, 0x49ed0cf0],
  [0x218a2, 0xc6d0022],
  [0x21492, 0x24301ff],
  [0x21594, 0x24401ff],
  [0x2165c, 0x24401ff],
  [0x21704, 0x24401ff],
  [0x214c6, 0x4a6c0042],
  [0x202d2, 0x286d03e2],
  [0x2016a, 0x286d03e2],
  [0x28962, 0x45faffa4],
  [0x29940, 0x226d0aac],
  [0x29904, 0xbc680002],
];

export const sameCode = (rom: Uint8Array): boolean =>
  CODE.every(([at, code]) => ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3]) >>> 0 === code);

export interface Shown {
  cameraX: number;
  cameraY: number;
  farY: number;
  /** By the chip's entry: its true place across, where the game's own is only its last nine bits. */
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
  farY: 0,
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
  /** Tiles of what the game has not sent to the chip, copied from the cartridge. */
  readonly bank = new Uint8Array(0x10000);
  private readonly banked = new Map<number, number>();
  private used = 1;
  /** By entry of the list under way: the whole place across, or 0. */
  private readonly whole = new Int32Array(ENTRIES);
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const { r } = machine.cpu;
    for (const [at, register] of CUTS) {
      machine.onExec(at, () => {
        const entry = ((r[14] & 0xffff) - LIST) >> 3;
        // Marked, so that 0 means that nothing was noted.
        if (entry >= 0 && entry < ENTRIES) this.whole[entry] = 0x10000 | (r[register] & 0xffff);
      });
    }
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
    this.whole.fill(0);
    this.read(this.now);
    this.read(this.next);
    this.pending = false;
  }

  /** A word at a full address, in the cartridge or in work RAM. */
  private at(address: number): number {
    const { ram, rom } = this.machine;
    const a = address & 0xffffff;
    if (a >= 0xff0000) return word(ram, a);
    return a + 1 < rom.length ? (rom[a] << 8) | rom[a + 1] : 0;
  }

  private long(address: number): number {
    return ((this.at(address) << 16) | this.at(address + 2)) >>> 0;
  }

  private pointer(at: number): number {
    return this.long(0xff0000 | at);
  }

  private read(out: Shown): void {
    const { ram } = this.machine;
    Object.assign(out, { cameraX: word(ram, CAMERA_X), cameraY: s16(word(ram, CAMERA_Y)), farY: word(ram, FAR_Y), count: 0 });
    out.known.fill(0);
    const first = word(ram, LATE) === 0x22 ? FIRST_LATE : FIRST;
    const end = Math.min(80 - first, ENTRIES, (word(ram, LIST_END + 2) - LIST) >> 3);
    for (let i = 0; i < end; i++) {
      const at = LIST + i * 8;
      // Entries with no height are put away.
      if (word(ram, at) === 0) continue;
      const n = first + i;
      out.known[n] = 1;
      out.x[n] = s16(this.whole[i] !== 0 ? this.whole[i] & 0xffff : word(ram, at + 6)) - 128;
      out.y[n] = s16(word(ram, at)) - 128;
    }
    this.whole.fill(0);
    const fineX = out.cameraX & 15;
    const fineY = out.cameraY & 15;
    for (let i = 0, at = THINGS; i < THING_COUNT; i++, at += THING) {
      if (word(ram, at) === 0) continue;
      let frame = s16(word(ram, at + 0x42));
      if (frame < 0) {
        // Just started and not yet stepped, which can last while it stands at the edge of what the game keeps.
        if (word(ram, at + 0x72) !== 0 || word(ram, at + 0x74) !== 0) continue;
        frame = this.firstFrame(this.pointer(at + 0x6e));
      } else if (word(ram, at + 0x32) !== 0 || (word(ram, at + 2) & 0x4800) !== 0) continue;
      const x = s16(word(ram, at + 4)) + s16(word(ram, at + 0x26)) - fineX - EDGE_PIXELS;
      const y = s16(word(ram, at + 8)) - s16(word(ram, at + 0x28)) - fineY - EDGE_PIXELS;
      this.stand(out, frame, x, y, word(ram, at + 0x2e));
    }
    this.waiting(out);
  }

  private add(out: Shown, x: number, y: number, size: number, attribute: number): void {
    if (out.count >= MAX || x < -512 || x > 832 || y < -160 || y > 384) return;
    out.extra.set([x, y, size, attribute], out.count++ * 4);
  }

  /** The creatures of the stage's list that the game has not started and that stand further out than it looks. */
  private waiting(out: Shown): void {
    const { ram } = this.machine;
    const blockX = out.cameraX & 0xfff0;
    const blockY = out.cameraY & 0xfff0;
    for (let at = WAITING; at < WAITING_END && word(ram, at) !== 0xffff; at += 8) {
      if (ram[at + 6] !== 0) continue;
      const x = word(ram, at) - blockX;
      const y = word(ram, at + 2) - s16(blockY);
      if (x > 832 || x < -512 || (x >= 0 && x <= WAKES_ACROSS && y >= 0 && y <= WAKES_DOWN)) continue;
      const kind = this.pointer(KINDS) + word(ram, at + 4) * KIND;
      // A figure of several things, or with parts that move on their own, is made by the game only.
      if (this.long(kind + 0x32) !== 0 || this.at(kind + 0x36) !== 0) continue;
      const frame = this.firstFrame(this.long(kind + 0x1a));
      this.stand(out, frame, word(ram, at) - out.cameraX - EDGE_PIXELS, word(ram, at + 2) - out.cameraY - EDGE_PIXELS, this.at(kind + 2));
    }
  }

  /** The frame an animation begins with, as $28962 steps through it. */
  private firstFrame(animation: number): number {
    let p = animation;
    for (let i = 0; i < 12; i++) {
      const step = this.at(p);
      if (step === 0) return s16(this.at(p + 4));
      if (step === 4) p += 4;
      else if (step === 8) p = this.at(p + 2) === 1 ? p + 8 : this.long(p + 4);
      else if (step === 0xc) p = this.long(p + 2);
      else if (step === 0x14 || step === 0x18) p += 6;
      else return -1;
    }
    return -1;
  }

  /** The pieces of a frame, as $214C6 lists them. `look` holds the priority. */
  private stand(out: Shown, frame: number, x: number, y: number, look: number): void {
    if (frame < 0) return;
    if (frame >= 0x4000) {
      // One of the ground's own tiles.
      this.add(out, x, y, 5, (look & 0x8000) | ((frame & 0x3000) << 1) | (frame & 0x7ff));
      return;
    }
    const tiles = this.pointer(TILES);
    let p = this.pointer(PIECES) + s16(this.at(this.pointer(FRAMES) + frame * 2));
    const count = this.at(p);
    const bytes = this.at(p + 2);
    if (count === 0 || count > 40 || bytes > 0x4000) return;
    p += 4;
    const left = x + (s16(this.at(p)) >> 8);
    const top = y + (s16(this.at(p + 2)) >> 8);
    let tile = this.tiles((this.pointer(PIXELS) + (this.at(tiles + this.at(p + 4) * 4) << 5)) >>> 0, bytes >> 5);
    for (let k = 0; k < count; k++, p += 6) {
      const shape = this.at(tiles + this.at(p + 4) * 4 + 2);
      const attribute = (look & 0x8000) | ((shape & 0x300) << 5) | ((shape >> 3) & 0x1800) | (tile & 0x7ff);
      this.add(out, left + (this.at(p) & 255), top + (this.at(p + 2) & 255), ((shape >> 10) & 15) | FROM_BANK, attribute);
      tile += shape & 0x1f;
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
