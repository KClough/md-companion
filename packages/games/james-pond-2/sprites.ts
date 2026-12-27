// What stands outside the console's picture. The game keeps up to 32 creatures and 32 loose pieces of the level near the
// camera and moves them wherever they are, and only then leaves out what its own picture does not show. Everything further
// off waits in a list, with its place. All of it is laid out here in the game's own way, with its pictures from the cartridge.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, s8, u16, u32 } from "../shared/bytes.ts";
import { blockCell, blockWord, CAMERA_X, CAMERA_Y, turnedOver } from "./level.ts";

const COUNT = 32;
export const LOOSE_COUNT = COUNT;
/** Awake creatures, 44 bytes each: kind at 1 (negative: none), place at 2 and 6, step of the movement at $18, movement at $16. */
const CREATURES = 0x9c36;
const CREATURE = 44;
/** What the game knows of each kind, 64 bytes, and the lists of pictures of the movements. */
const KINDS = 0xdb16;
const MOVEMENTS = 0xeed6;
/** Loose pieces and things to pick up, 40 bytes each: what at 0 (0: none), place at 2 and 6. */
export const LOOSE = 0x9734;
export const LOOSE_SIZE = 40;
/** The pictures of things to pick up, 128 bytes each. */
const THINGS = 0x3a600;
/** What still sleeps: place and kind, six bytes each; $FFFF for a kind is awake, a negative place ends the list. */
const ASLEEP = 0xb4f6;
const PLACES = 84;
/** Where the ground lies in a block, four columns to a long word. */
const GROUND = 0x90b8;
/** 1 from the moment a picture is complete until the game begins the next ($458, $484). */
const BEGINS = 0x458;
const DONE = 0x484;

const MAX = 400;
/** An entry's tiles come from the view's own bank. */
const OWN_TILES = 0x100;

interface Sprite {
  x: number;
  y: number;
  /** In tiles. */
  across: number;
  down: number;
  attr: number;
  /** Where its pixels are in the cartridge, or -1 for tiles that are in video memory. */
  pixels: number;
  order: number;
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
  /** False while the game works on a picture it has not finished: then the last one stays. */
  private done = true;
  private readonly held = new Map<number, number>();
  private used = 1;
  private sprites: Sprite[] = [];
  private cameraX = 0;
  private cameraY = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    machine.onExec(BEGINS, () => {
      this.done = false;
    });
    machine.onExec(DONE, () => {
      this.done = true;
    });
  }

  /** Before each frame. `fresh`: the picture before this one belongs to another moment. */
  step(fresh: boolean): void {
    if (this.left + this.right + this.top + this.bottom === 0) {
      this.count = 0;
      return;
    }
    if (!this.done && !fresh) return;
    const { ram } = this.machine;
    this.cameraX = s16(ram, CAMERA_X);
    this.cameraY = s16(ram, CAMERA_Y);
    this.sprites = [];
    this.asleep();
    this.pieces();
    this.creatures();
    // In front as in the game's own list: the lower number, and of two the same the later one.
    this.sprites.reverse().sort((a, b) => a.order - b.order);
    if (turnedOver(ram))
      for (const s of this.sprites) {
        s.y = 224 - s.y - s.down * 8;
        s.attr ^= 0x1000;
      }
    if (!this.lay()) {
      // The bank is full: begin it again with what this picture needs.
      this.held.clear();
      this.used = 1;
      this.lay();
    }
  }

  /** The game itself shows a piece of this size here ($6316, $632A). */
  private shown(x: number, y: number, width: number, height: number): boolean {
    return x > -width && x < 0x150 && y > -height && y < 0xe8;
  }

  private near(x: number, y: number, width: number, height: number): boolean {
    const [top, bottom] = turnedOver(this.machine.ram) ? [this.bottom, this.top] : [this.top, this.bottom];
    return x < 320 + this.right && x + width > -this.left && y < 224 + bottom && y + height > -top;
  }

  /** The four quarters of a block that has come loose; its tiles are in video memory like the level's. */
  private block(word: number, x: number, y: number, order: number, shown: boolean): void {
    x -= this.cameraX;
    y -= this.cameraY;
    if ((shown && this.shown(x, y, 16, 16)) || !this.near(x, y, 16, 16)) return;
    const { rom, ram } = this.machine;
    for (let n = 0; n < 4; n++) {
      const attr = blockCell(rom, ram, word & 0x1ff, n >> 1, n & 1);
      this.sprites.push({ x: x + (n >> 1) * 8, y: y + (n & 1) * 8, across: 1, down: 1, attr, pixels: -1, order });
    }
  }

  private thing(kind: number, x: number, y: number, shown: boolean): void {
    x -= this.cameraX;
    y -= this.cameraY;
    if ((shown && this.shown(x, y, 16, 16)) || !this.near(x, y, 16, 16)) return;
    this.sprites.push({ x, y, across: 2, down: 2, attr: 0, pixels: THINGS + (kind & 0xff) * 128, order: 4 });
  }

  private pieces(): void {
    const { ram } = this.machine;
    for (let n = 0, at = LOOSE; n < COUNT; n++, at += LOOSE_SIZE) {
      const what = u16(ram, at);
      if (what === 0) continue;
      const x = s16(ram, at + 2);
      const y = s16(ram, at + 6);
      if (what >= 0xe000) {
        this.thing(what, x, y + s16(ram, at + 0x22), true);
        continue;
      }
      // Two by two, a row, or a column ($8DA2).
      const shape = ram[at + 0x1f];
      const order = what >= 0xd000 && !(what & 0x800) ? 4 : 0;
      for (let i = 0; i < (shape === 1 ? 8 : 4); i++) {
        const word = u16(ram, at + 10 + i * 2);
        if (word === 0) break;
        const dx = shape === 1 ? i : shape === 0 ? i & 1 : 0;
        const dy = shape === 1 ? 0 : shape === 0 ? i >> 1 : i;
        this.block(word, x + dx * 16, y + dy * 16, order, true);
      }
    }
  }

  private creatures(): void {
    const { rom, ram } = this.machine;
    const from = this.cameraX & ~15;
    for (let n = 0, at = CREATURES; n < COUNT; n++, at += CREATURE) {
      if (ram[at + 1] & 0x80) continue;
      const kind = KINDS + ram[at + 1] * 64;
      // Beaten, or sent home; a guardian stays while it falls to pieces.
      if (ram[at + 11] & 0x80 && rom[kind + 0x3e] === 0) continue;
      const x = s16(ram, at + 2);
      const y = s16(ram, at + 6);
      const down = y - this.cameraY;
      const whole = x - from > -u16(rom, kind + 0x1e) && x - from <= 0x150 && down > -u16(rom, kind + 0x20) && down <= 0xe8;
      const blink = ram[at + 12];
      this.creature(kind, x, y, ram[at + 0x16], ram[at + 0x18], (ram[at + 0x2a] & 8) !== 0, blink !== 0 && !(blink & 8), whole);
    }
  }

  /** `shown`: the game draws the parts of this one that its own picture has room for. */
  private creature(kind: number, x: number, y: number, move: number, step: number, round: boolean, blink: boolean, shown: boolean): void {
    const { rom } = this.machine;
    const list = MOVEMENTS + u16(rom, kind + 0x14 + move * 2);
    let next = u16(rom, list + step);
    if (next === 0xffff) next = u16(rom, list);
    if (next & 0x8000) return;
    let part = list + next;
    let order = s16(rom, kind + 0x22);
    for (let n = 0; n < 16 && !(u16(rom, part) & 0x8000); n++, part += 20) {
      if (!(u16(rom, part + 20) & 0x8000)) order = 3;
      const units = Math.max(1, s8(rom, part + 18));
      const height = rom[part + 19];
      const turned = u32(rom, part + 8);
      const dx = s8(rom, part + 16);
      const swap = round && turned !== 0;
      const pixels = swap ? turned : u32(rom, part);
      const px = (swap ? x + u16(rom, kind + 0x1e) - units * 16 - dx : x + dx) - this.cameraX;
      const py = y + s8(rom, part + 17) - this.cameraY;
      if ((shown && this.shown(px, py, units * 16, height)) || !this.near(px, py, units * 16, height)) continue;
      const attr = (blink ? 0x4000 : rom[part + 4] << 8) ^ ((pixels >>> 24) & 1 ? 0x800 : 0) ^ ((pixels >>> 24) & 2 ? 0x1000 : 0);
      this.picture(pixels & 0xffffff, attr, px, py, units, height, order & 15);
    }
  }

  /** Rows of up to 32 lines, each from pieces of up to 32 pixels; turned round, the first piece is the last ($26A2, $10D2, $F26, $FE8). */
  private picture(pixels: number, attr: number, x: number, y: number, units: number, height: number, order: number): void {
    for (let row = 0; row < height; row += 32) {
      const down = ((Math.min(32, height - row) - 8) >> 3) + 1;
      if (down <= 0) return;
      for (let unit = 0; unit < units; unit += 2) {
        const wide = Math.min(2, units - unit);
        const px = attr & 0x800 ? x + (units - unit - wide) * 16 : x + unit * 16;
        this.sprites.push({ x: px, y: y + row, across: wide * 2, down, attr, pixels, order });
        pixels += wide * 2 * down * 32;
      }
    }
  }

  /** What the game has not woken yet, where it will stand once it has ($6452, $64E0, $927C). Pieces of the level are still in the map. */
  private asleep(): void {
    const { ram } = this.machine;
    for (let n = 0, at = ASLEEP; n < PLACES; n++, at += 6) {
      const kind = u16(ram, at + 4);
      if (ram[at] & 0x80) return;
      if (kind === 0xffff || kind < 0xe000) continue;
      const x = u16(ram, at);
      const y = u16(ram, at + 2);
      if (kind < 0xf000) this.thing(kind, x, y, false);
      else this.creature(KINDS + (kind & 0xff) * 64, ...this.home(kind, x, y), 0, 0, false, false, false);
    }
  }

  /** Where a creature with this place in the list stands once it is awake. */
  private home(kind: number, x: number, y: number): [number, number] {
    const { rom } = this.machine;
    const own = KINDS + (kind & 0xff) * 64;
    const width = u16(rom, own + 0x1e);
    const height = u16(rom, own + 0x20);
    if (!(rom[own + 0x35] & 0x80)) {
      x -= (width - 16) >> 1;
      y -= height - 16;
    }
    if (u16(rom, own + 0x24) !== 1) y = this.standing(x + (width >> 1), y, height) || y;
    return [x, y];
  }

  /** The height at which something this tall stands on the ground under it, or 0 ($6640). */
  private standing(x: number, y: number, height: number): number {
    const { ram } = this.machine;
    const foot = (y + height) & 0xfff0;
    if (foot & 0x8000) return 0;
    const [col, row] = [x >> 4, foot >> 4];
    const ground = (word: number): number => {
      let line = u32(ram, GROUND + (word & 0x1ff) * 4);
      if (word & 0x200) line = ((~line << 16) | (~line >>> 16)) >>> 0;
      return ((line & 0xffff) >> (~x & 12)) & 15;
    };
    const above = blockWord(ram, col, row - 1);
    const at = blockWord(ram, col, row);
    const own = at & 0xe000 ? foot - height + ground(at) : 0;
    if (own !== 0 && above & 0xe000) return own;
    const under = blockWord(ram, col, row + 1);
    return own === 0 && under & 0xe000 ? foot - height + 16 + ground(under) : own;
  }

  /** The place of a sprite's tiles in the bank, taken from the cartridge when first wanted. */
  private tile(s: Sprite): number {
    const size = s.across * s.down;
    const key = s.pixels * 16 + size - 1;
    const known = this.held.get(key);
    if (known !== undefined) return known;
    if (this.used + size > 0x800) return -1;
    const first = this.used;
    this.used += size;
    this.tiles.set(this.machine.rom.subarray(s.pixels, s.pixels + size * 32), first * 32);
    this.held.set(key, first);
    return first;
  }

  private lay(): boolean {
    this.count = 0;
    let whole = true;
    for (const s of this.sprites) {
      const own = s.pixels >= 0;
      const tile = own ? this.tile(s) : 0;
      if (tile < 0) {
        whole = false;
        continue;
      }
      if (this.count < MAX)
        this.entries.set([s.x, s.y, (own ? OWN_TILES : 0) | ((s.across - 1) << 2) | (s.down - 1), s.attr | tile], this.count++ * 4);
    }
    return whole;
  }
}
