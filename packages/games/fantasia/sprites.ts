// What stands outside the console's picture. The game keeps up to 30 things awake, from 64 pixels to the left of its
// picture to 24 to the right, and gives the chip those that begin left of its right edge. Everything further off waits
// in the part's list. Both are laid out here in the game's own way, with pictures unpacked from the cartridge.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import { CAMERA_X, CAMERA_Y, PART, partSize, WORLD } from "./level.ts";
import { DOOR, STONE, things } from "./things.ts";

/** Which of the places is taken ($FF: none), and the things there, 16 bytes each: place at 0 and 2, how it acts at 4, moves at 5, kind at 6, step at 7. */
const TAKEN = 0x25a;
const AWAKE = 0xe200;
const COUNT = 30;
/** Bits of a thing's byte 13: not hidden; to be taken away. */
const THERE = 0x04;
const LEAVES = 0x40;
/** Two addresses for each kind: what it looks like, and the pictures of its steps ($795E). In work RAM from power-on; read in the cartridge. */
const LOOKS = 0x9b2;
/** Where the cartridge has the first content of work RAM. */
const WORK = 0x7c000;
/** The picture of a stone in each part of each world. */
const STONES = 0xd5d8;
/** The paths some things follow ($7BF4). */
const PATHS = 0x8f2;
/** The sprite list just made ($8666), and what the status display at its head is made of ($1C64): only then is there play. */
export const MADE = 0x1eb8;
export const DISPLAY_Y = [0x148, 0x149];
export const DISPLAY = 0xa000;
/** The game has laid out a picture and put it by for the next interrupt ($86D4); not 0 until that has taken it. */
const LAID = 0x86d4;
/** A part is about to be loaded: until its first picture is laid out, the chip shows it where the camera is. */
const LOADS = 0x1582;
const WAITS = 0x1e9c;

/** Kinds that never turn round ($79EE). */
const ONE_WAY = [0x10, 0x1f, 0x25, 0x26, 0x33, 0x3f];
/** Kinds with a palette of their own ($7A2E); all others use the third. */
const PALETTE = new Map([[0x37, 0], ...[0x1e, 0x2c, 0x43, 0x44, 0x45].map((kind): [number, number] => [kind, 0x2000])]);
const SPIDER = 0x2e;
const SNAKE = 0x3b;
const BUBBLE = 0x3f;
/** Acts of a thing that is not drawn, and of one that looks to the left from the start. */
const UNSEEN = 0x0f;
const LOOKS_LEFT = [0x0c, 0x81, 0x82];

const MAX = 300;
/** An entry's tiles come from the view's own bank. */
const OWN_TILES = 0x100;

interface Part {
  x: number;
  y: number;
  /** The chip's size bits: across and down, less one. */
  size: number;
  attr: number;
  kind: number;
  /** The first of its tiles among those of its kind. */
  tile: number;
}

/** An address of the cartridge's own, or of work RAM as it is after power-on. */
const source = (at: number): number => (at >>> 16 === 0xff ? WORK + (at & 0xffff) : at);

const kinds = new WeakMap<Uint8Array, Map<number, Uint8Array>>();

/** The tiles of a kind, 32 bytes each ($AB7C): as they are, or runs of one colour along the rows or down the columns. */
export function kindTiles(rom: Uint8Array, kind: number): Uint8Array {
  let known = kinds.get(rom);
  if (!known) kinds.set(rom, (known = new Map()));
  const had = known.get(kind);
  if (had) return had;
  const tiles: number[] = [];
  let at = u32(rom, source(u32(rom, WORK + LOOKS + kind * 8)) + 8);
  while (at < rom.length && rom[at] !== 0 && tiles.length < 0x10000) {
    const packed = rom[at++];
    if (packed === 2) {
      for (let i = 0; i < 32; i++) tiles.push(rom[at++]);
      continue;
    }
    const pixels: number[] = [];
    do {
      const run = rom[at++];
      for (let i = run >> 4; i > 0; i--) pixels.push(run & 15);
    } while ((rom[at] & 0xf0) !== 0);
    const pixel = (i: number): number => pixels[packed === 4 ? (i & 7) * 8 + (i >> 3) : i] ?? 0;
    for (let i = 0; i < 64; i += 2) tiles.push((pixel(i) << 4) | pixel(i + 1));
  }
  const bytes = Uint8Array.from(tiles);
  known.set(kind, bytes);
  return bytes;
}

export class FarSprites {
  /** Four numbers a sprite, as MapSource.extraEntry. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Their tiles, laid out as in video memory. */
  readonly tiles = new Uint8Array(0x10000);
  /** Pixels round the console's picture. */
  left = 0;
  right = 0;
  top = 0;
  bottom = 0;
  /** The camera of the picture now shown, and of the one that waits for the interrupt. */
  camera: [number, number] = [0, 0];
  waiting: [number, number] = [0, 0];
  private parts: Part[] = [];
  private laid = true;
  private readonly held = new Map<number, number>();
  private used = 1;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    machine.onExec(LAID, () => {
      this.laid = true;
      this.look();
    });
    machine.onExec(LOADS, () => {
      this.laid = false;
      this.parts = [];
    });
  }

  /** A picture is laid out and goes up with the next interrupt. */
  waits(): boolean {
    return this.laid && u16(this.machine.ram, WAITS) !== 0;
  }

  /** The camera of what the chip shows before the next interrupt, where no picture has been laid out for it. */
  follow(fresh: boolean): void {
    if (fresh) this.laid = true;
    if (!fresh && this.laid) return;
    const { ram } = this.machine;
    this.camera = this.waiting = [s16(ram, CAMERA_X), s16(ram, CAMERA_Y)];
    this.count = 0;
  }

  /** Before each frame, which begins with the interrupt. `fresh`: the picture before this one belongs to another moment. */
  step(fresh: boolean): void {
    if (fresh) this.look();
    else if (!this.waits()) return;
    this.camera = this.waiting;
    if (this.lay()) return;
    // The bank is full: begin it again with what this picture needs.
    this.held.clear();
    this.used = 1;
    this.lay();
  }

  /** The game shows its things: not while a part comes up out of the dark, or stands still behind another screen. */
  private inPlay(): boolean {
    const { ram } = this.machine;
    const list = u32(ram, MADE) & 0xffff;
    return DISPLAY_Y.includes(u16(ram, list) & 0x1ff) && (u16(ram, list + 4) & 0xe000) === DISPLAY;
  }

  private look(): void {
    const { rom, ram } = this.machine;
    this.waiting = [s16(ram, CAMERA_X), s16(ram, CAMERA_Y)];
    this.parts = [];
    if (this.left + this.right + this.top + this.bottom === 0 || !partSize(rom, ram) || !this.laid || !this.inPlay()) return;
    this.awake();
    this.asleep();
  }

  private awake(): void {
    const { rom, ram } = this.machine;
    for (let n = 0, at = AWAKE; n < COUNT; n++, at += 16) {
      if (ram[TAKEN + n] === 0xff || !(ram[at + 13] & THERE) || ram[at + 13] & LEAVES) continue;
      const act = ram[at + 4] & 0x9f;
      const kind = ram[at + 6];
      const x = s16(ram, at) - this.waiting[0];
      const y = s16(ram, at + 2) - this.waiting[1];
      // The rest the game gives the chip itself, also what is left of its picture.
      if (kind === DOOR || act === UNSEEN || (x < 320 && y < 304)) continue;
      const steps = source(u32(rom, WORK + LOOKS + kind * 8 + 4));
      const picture = kind === BUBBLE ? (u16(ram, at + 8) === 0xffff ? 1 : 0) : rom[steps + ram[at + 7]];
      this.thing(kind, picture, x, y, this.looksLeft(act, ram[at + 5], ram[at + 10] & 0x3f));
    }
  }

  /** What the game has not brought out yet, where it will stand once it has. */
  private asleep(): void {
    const { rom, ram } = this.machine;
    for (const t of things(rom, ram)) {
      if (t.awake || t.gone || t.hidden || t.type === DOOR || t.act === UNSEEN) continue;
      const x = t.x - this.waiting[0];
      const y = t.y - this.waiting[1];
      // Inside its picture the game waits until nobody sees the place.
      if (x > -16 && x < 320 && y > 0 && y < 224) continue;
      const steps = source(u32(rom, WORK + LOOKS + t.type * 8 + 4));
      this.thing(t.type, t.type === BUBBLE ? 0 : rom[steps], x, y, this.looksLeft(t.act, t.move, 0));
    }
  }

  /** Which way a thing looks ($7B7E): the game's 4, to the left of how it was drawn. */
  private looksLeft(act: number, move: number, step: number): boolean {
    const how = move >> 6;
    if (how === 0) return LOOKS_LEFT.includes(act);
    if (how === 1) return (move & 0x1f) >> 3 === 1;
    if (how === 3) return false;
    const { rom, ram } = this.machine;
    const path = u32(rom, u32(ram, PATHS) + (move & 15) * 4);
    for (let at = step * 2; at >= 0; at -= 2) {
      const go = u16(rom, path + at);
      if (go === 0x8080 || go < 0x100) continue;
      return (go & 0xff) !== 0 && !(go & 0x80);
    }
    return false;
  }

  private thing(kind: number, picture: number, x: number, y: number, left: boolean): void {
    const { rom, ram } = this.machine;
    if (kind >= 0x47) return;
    if (kind === STONE) picture = rom[STONES + ram[WORLD] * 8 + ram[PART]];
    if (kind === SNAKE) picture = 0;
    const turned = left && !ONE_WAY.includes(kind);
    this.picture(kind, picture, x, y, turned);
    if (kind !== SPIDER) return;
    // Its leg goes up to the top of the part.
    this.picture(kind, 0, x, y, false);
    const high = y + this.waiting[1] - 16;
    for (let n = 0; n < high >> 5; n++) this.picture(kind, 5, x, y - n * 32, false);
  }

  /** One picture of a kind ($83C0): its pieces, counted from its left and its foot. */
  private picture(kind: number, picture: number, x: number, y: number, turned: boolean): void {
    if (x < -400 || x > 720 || y < -400 || y > 720) return;
    const { rom } = this.machine;
    const look = source(u32(rom, WORK + LOOKS + kind * 8));
    if (picture >= u16(rom, look)) return;
    const across = u16(rom, look + 16);
    let at = source(u32(rom, look + 20 + picture * 4));
    const count = u16(rom, at);
    const first = u16(rom, at + 6);
    const own = (PALETTE.get(kind) ?? 0x4000) | (turned ? 0x800 : 0);
    at += 2;
    for (let n = 0; n < Math.min(count, 40); n++, at += 8) {
      const size = rom[at + 2] & 15;
      const entry = u16(rom, at + 4);
      const wide = ((size >> 2) + 1) * 8;
      const px = s16(rom, at + 6);
      this.parts.push({
        x: turned ? x + across - px - wide : x + px,
        y: y - s16(rom, at),
        size,
        attr: (own + entry - (first & 0x7ff)) & 0xf800,
        kind,
        tile: entry & 0x7ff,
      });
    }
  }

  /** The place of a piece's tiles in the bank, unpacked from the cartridge when first wanted. */
  private tile(p: Part, size: number): number {
    const key = (p.kind << 16) | (p.tile << 4) | (size - 1);
    const known = this.held.get(key);
    if (known !== undefined) return known;
    if (this.used + size > 0x800) return -1;
    const first = this.used;
    this.used += size;
    this.tiles.set(kindTiles(this.machine.rom, p.kind).subarray(p.tile * 32, (p.tile + size) * 32), first * 32);
    this.held.set(key, first);
    return first;
  }

  private lay(): boolean {
    this.count = 0;
    let whole = true;
    for (const p of this.parts) {
      const wide = (p.size >> 2) + 1;
      const high = (p.size & 3) + 1;
      if (p.x >= 320 + this.right || p.x + wide * 8 <= -this.left || p.y >= 224 + this.bottom || p.y + high * 8 <= -this.top) continue;
      const tile = this.tile(p, wide * high);
      if (tile < 0) whole = false;
      else if (this.count < MAX) this.entries.set([p.x, p.y, OWN_TILES | p.size, p.attr | tile], this.count++ * 4);
    }
    return whole;
  }
}
