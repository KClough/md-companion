// What stands beside the console's picture. The game moves every thing of a level each frame wherever it is, but has a
// thing draw itself only while it touches the picture. A thing's own routine puts lines on a list in work RAM: a place on
// the sheet, a picture in the cartridge, its size. Here the routines of the things beside the picture are run on a copy
// of the work RAM, and the lines they make are drawn from the cartridge. The game itself is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { A_PART, CAMERA_X, CAMERA_Y, PART, THING, THINGS } from "./memory.ts";

/** The list: 31 lines of 16 bytes, a line that begins with 0 ends it. Where the next line goes. */
const LIST = 0x0fc6;
const LINES = 31;
const LINE = 16;
const NEXT = 0x0faa;
/** The routines by kind, six bytes each; what the caller leaves in RAM for them. */
const ROUTINES = 0x1aaac;
const HEIGHT_NOW = 0x0f8c;
/** The routines that draw a line of the list, by its first word. */
const DRAWERS = 0x1adf2;
const DRAWER_KINDS = 27;
/** The things' colours, a row of sixteen for each group; the chip holds one group's at a time, in its second row. */
const GROUPS = 0x1cb4;
const GROUP_COUNT = 16;
/** The longest routine met takes 427 instructions. */
const STEPS = 3000;
/** The sheet's place 16 is the picture's place 0. */
const SHIFT = 16;
const MAX = 200;
const BANK_TILES = 0x800;

export class Sprites {
  readonly extra = new Int16Array(MAX * 4);
  readonly tiles = new Uint8Array(BANK_TILES * 32);
  extraCount = 0;
  /** The margins, in pixels. */
  left = 0;
  right = 0;
  private bank = 1;
  private readonly machine: Genesis;
  private readonly scratch: ReturnType<typeof scratchCpu>;
  /** For each colour of a group the nearest of those the chip holds. */
  private readonly near = new Uint8Array(16);
  private nearFor = "";

  constructor(machine: Genesis) {
    this.machine = machine;
    this.scratch = scratchCpu(machine.rom);
  }

  /** Lays out what the picture about to be drawn needs beside the console's. */
  step(): void {
    this.extraCount = 0;
    this.bank = 1;
    const { ram } = this.machine;
    const { bytes } = this.scratch;
    const x = u16(ram, CAMERA_X);
    const y = u16(ram, CAMERA_Y);
    // The things in the picture that reach out of it are on the game's own list.
    this.list(ram, x, y, -1);
    if (!this.left && !this.right) return;
    const first = THINGS + (ram[PART] & 1) * A_PART * THING;
    let copied = false;
    for (let i = 0; i < A_PART; i++) {
      const at = first + i * THING;
      // The game's own walk along the things ends at the first empty place.
      if (!u16(ram, at)) break;
      const kind = u16(ram, at + 0x28);
      const from = s16(ram, at) - SHIFT - x;
      const to = from + u16(ram, at + 4);
      const top = s16(ram, at + 2) - y;
      if (!kind || top > 192 || top + u16(ram, at + 6) < 0) continue;
      if ((from <= 320 && to >= 0) || from > 320 + this.right || to < -this.left) continue;
      if (!copied) bytes.set(ram);
      copied = true;
      if (this.run(at, kind, i)) this.list(bytes, x, y, ram[at + 9]);
    }
  }

  /** One thing draws itself on the copy. */
  private run(at: number, kind: number, i: number): boolean {
    const { cpu, bytes, ok } = this.scratch;
    bytes.fill(0, LIST, LIST + LINES * LINE);
    bytes.fill(0, NEXT, NEXT + 4);
    bytes[HEIGHT_NOW] = bytes[at + 0x32];
    bytes[HEIGHT_NOW + 1] = bytes[at + 0x33];
    // It comes back to address 2, where no code is.
    const stack = 0x100 - 4;
    bytes.fill(0, stack, stack + 4);
    bytes[stack + 3] = 2;
    cpu.r[7] = i << 8;
    cpu.r[8] = (0xff0000 + at) | 0;
    cpu.r[15] = (0xff0000 + stack) | 0;
    cpu.pc = ROUTINES + (kind - 1) * 6;
    for (let n = 0; n < STEPS; n++) {
      if (cpu.pc === 2) return ok();
      cpu.step();
    }
    return false;
  }

  private list(ram: Uint8Array, x: number, y: number, group: number): void {
    const { rom } = this.machine;
    for (let i = 0, at = LIST; i < LINES; i++, at += LINE) {
      const drawer = u16(ram, at);
      if (!drawer) return;
      if (drawer > DRAWER_KINDS) continue;
      const art = u32(ram, at + 6) & 0xffffff;
      const flip = ram[at + 6] >= 0x80;
      const left = s16(ram, at + 2) - SHIFT - x;
      const top = s16(ram, at + 4) - y;
      const [wide, high] = drawer < 3 ? [16, 16] : drawer < 5 ? [32, 32] : [u16(ram, at + 10), u16(ram, at + 12)];
      if (drawer < 7 || drawer === 13) {
        this.thing(art, flip, left, top, wide, high, 0, high, drawer === 13 ? 2 : 1, group);
        continue;
      }
      // A thing that comes up out of the ground or down from above: as much of it as is out.
      const routine = u32(rom, DRAWERS + (drawer - 1) * 6 + 2);
      for (let c = routine; c < routine + 0x60; c += 2) {
        if (u16(rom, c) !== 0x30fc || u16(rom, c + 4) !== 0x30fc) continue;
        const whole = s16(rom, c + 6);
        const width = u16(rom, c + 2);
        if (whole > 0) this.thing(art, flip, left, top, width, whole, 0, high, 1, group);
        else this.thing(art, flip, left, top + high + whole, width, -whole, -whole - high, -whole, 1, group);
        break;
      }
    }
  }

  /**
   * A picture cut into the chip's sprites as the game cuts it ($10A8E): columns of 32 pixels from its first edge, each in
   * pieces of 32 from the top, tile after tile. Rows outside `from` to `to` are left out.
   */
  private thing(
    art: number,
    flip: boolean,
    x: number,
    y: number,
    wide: number,
    high: number,
    from: number,
    to: number,
    palette: number,
    group: number,
  ): void {
    if (!art || wide > 256 || high > 256) return;
    // Nothing of it beside the picture: the game has drawn all there is.
    if (x >= 0 && x + wide <= 320) return;
    const tall = (high + 7) & ~7;
    const colours = group >= 0 && palette === 1 ? this.colours(group) : null;
    for (let column = 0; column < wide; column += 32) {
      const w = Math.min(32, (wide - column + 7) & ~7);
      const across = flip && wide > 32 ? x + wide - column - w : x + column;
      for (let row = 0; row < tall; row += 32) {
        const h = Math.min(32, tall - row);
        const tiles = (w * h) >> 6;
        if (this.extraCount === MAX || this.bank + tiles > BANK_TILES) return;
        this.copy(art, tiles, h, row, from, to, colours);
        this.extra.set(
          [across, y + row, ((w / 8 - 1) << 2) | (h / 8 - 1), (palette << 13) | (flip ? 0x800 : 0) | this.bank],
          this.extraCount++ * 4,
        );
        this.bank += tiles;
        art += tiles * 32;
      }
    }
  }

  private copy(art: number, tiles: number, h: number, row: number, from: number, to: number, colours: Uint8Array | null): void {
    const { rom } = this.machine;
    const at = this.bank * 32;
    for (let i = 0; i < tiles * 32; i += 4) {
      const line = row + ((i >> 2) % h);
      const shown = line >= from && line < to;
      for (let b = i; b < i + 4; b++) {
        const two = shown ? (rom[art + b] ?? 0) : 0;
        this.tiles[at + b] = colours ? (colours[two >> 4] << 4) | colours[two & 15] : two;
      }
    }
  }

  /** The chip holds the colours of the group last met. A thing of another group gets the nearest of them. */
  private colours(group: number): Uint8Array | null {
    const { rom, vdp } = this.machine;
    if (group >= GROUP_COUNT) return null;
    const own = GROUPS + group * 32;
    let same = true;
    for (let i = 1; i < 16 && same; i++) same = (u16(rom, own + i * 2) & 0xeee) === (vdp.cram[16 + i] & 0xeee);
    if (same) return null;
    const key = `${group} ${vdp.cram.subarray(16, 32).join()}`;
    if (key === this.nearFor) return this.near;
    this.nearFor = key;
    for (let i = 1; i < 16; i++) {
      const want = u16(rom, own + i * 2);
      let best = 1;
      let least = Number.POSITIVE_INFINITY;
      for (let j = 1; j < 16; j++) {
        const have = vdp.cram[16 + j];
        const apart = [1, 5, 9].reduce((sum, bit) => sum + (((want >> bit) & 7) - ((have >> bit) & 7)) ** 2, 0);
        if (apart < least) [best, least] = [j, apart];
      }
      this.near[i] = best;
    }
    return this.near;
  }
}
