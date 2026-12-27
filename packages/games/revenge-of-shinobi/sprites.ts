// The things beside the console's picture. The game keeps a thing alive up to 128 pixels left of the picture and 192
// right of it, and starts it about that far ahead on the right, but lists sprites only for what is within 64 pixels.
// Here its builder ($7A10 in the checked cartridge) is watched: what it leaves out for being too far to a side is
// listed too, and a piece whose place does not fit the chip's nine bits gets its whole place.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, word } from "./map.ts";

/** Places in the builder's code in revision 03. */
const BUILD = 0x79be;
const LEFT_OUT = 0x7ae0;
const PIECE = 0x7b52;
const PIECE_MIRRORED = 0x7bb4;
const BUILT = 0x79ee;
/**
 * Each revision: how much further on the builder and the camera's code lie, and where the list goes to the chip. That
 * is one routine in revision 03; the ones before it have the same code written out at its five callers.
 */
const REVISIONS: readonly { builder: number; camera: number; sent: readonly number[] }[] = [
  { builder: 0, camera: 0, sent: [0x8b5c] }, // 03, and the Steam copy
  { builder: -0x100, camera: -0xd0, sent: [0x8918, 0x896c, 0x89d0, 0x8a28, 0x8a78] }, // 02
  { builder: -0x114, camera: -0x242, sent: [0x8904, 0x8958, 0x89bc, 0x8a14, 0x8a64] }, // 01
  { builder: 0x2fe, camera: 0x1ba, sent: [0x8d16, 0x8d6a, 0x8dce, 0x8e26, 0x8e7e] }, // 00
];
/** The number of the piece just listed, from 1. */
const COUNT = 0xe001;
const MAX = 128;

/** The code this was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [part: "builder" | "camera", at: number, code: number])[] = [
  ["builder", BUILD, 0x11fc0000],
  ["builder", LEFT_OUT, 0x08e80006],
  ["builder", PIECE, 0x024001ff],
  ["builder", PIECE_MIRRORED, 0x024001ff],
  ["builder", BUILT, 0x2078e020],
  // The camera's places and the reader of the plans.
  ["camera", 0xc73e, 0x48c048c1],
  ["camera", 0xc7a8, 0x4df8d800],
  ["camera", 0xc81c, 0x2038e090],
];
const long = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const revisionOf = (rom: Uint8Array) =>
  rom.length < 0x80000
    ? undefined
    : REVISIONS.find(
        (own) =>
          CODE.every(([part, at, code]) => long(rom, at + own[part]) === code) && own.sent.every((at) => long(rom, at) === 0x33fc0100),
      );
export const sameCode = (rom: Uint8Array): boolean => revisionOf(rom) !== undefined;

class List {
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
  /** By piece of the game's own list: its whole place across, plus the chip's 128. */
  readonly across = new Int16Array(80);
  clear(): void {
    this.count = 0;
    this.across.fill(0);
  }
}

export class Pieces {
  private making = new List();
  private made = new List();
  /** The lists that belong to the picture being shown. */
  shown = new List();

  constructor(machine: Genesis) {
    const { ram, rom, cpu } = machine;
    const { builder, sent } = revisionOf(rom) ?? REVISIONS[0];
    machine.onExec(BUILD + builder, () => this.making.clear());
    machine.onExec(LEFT_OUT + builder, () => this.leftOut(ram, rom, cpu.r));
    const piece = (): void => {
      this.making.across[(ram[COUNT] + 79) % 80] = s16(cpu.r[0]);
    };
    machine.onExec(PIECE + builder, piece);
    machine.onExec(PIECE_MIRRORED + builder, piece);
    machine.onExec(BUILT + builder, () => {
      [this.making, this.made] = [this.made, this.making];
    });
    for (const at of sent)
      machine.onExec(at, () => {
        const { made, shown } = this;
        shown.count = made.count;
        shown.entries.set(made.entries);
        shown.across.set(made.across);
      });
  }

  /** After a jump to a saved moment the lists are another moment's. */
  forget(): void {
    for (const l of [this.making, this.made, this.shown]) l.clear();
  }

  /** The builder's own sums, for a thing too far to a side: A0 the thing, A1 its pictures, D4 and D3 its place. */
  private leftOut(ram: Uint8Array, rom: Uint8Array, r: ArrayLike<number>): void {
    const thing = r[8] & 0xffff;
    const x = s16(r[4]);
    const y = s16(r[3]);
    if (ram[thing + 2] & 4 || (x >= 0x40 && x < 0x200) || y < 0x40 || y >= 0x1a0) return;
    const { making } = this;
    const byte = (at: number): number => (at < rom.length ? rom[at] : 0);
    const s8 = (v: number): number => (v << 24) >> 24;
    const picture = long(rom, (r[9] & 0xffffff) + ram[(thing + 0xb) & 0xffff] * 4);
    const mirrored = picture >>> 31 === 1;
    let at = picture & 0xffffff;
    const pieces = s8(byte(at));
    at += 6;
    for (let n = 0; n <= pieces && making.count < MAX; n++, at += 5) {
      const size = byte(at + 1);
      const tile = ((byte(at + 2) ^ (mirrored ? 8 : 0)) << 8) | byte(at + 3);
      const dx = byte(at + 4);
      const across = mirrored ? s8(-(dx + ((size * 2 + 8) & 0xf8))) : s8(dx);
      making.entries.set([x + across - 128, y + s8(byte(at)) - 128, size, tile + word(ram, thing + 4)], making.count++ * 4);
    }
  }
}
