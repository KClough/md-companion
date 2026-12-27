// The things beside the console's picture. The game keeps a thing alive up to 352 pixels left of the picture and 480
// right of it, and starts it at least 192 pixels ahead on the right, but lists sprites only for what is within 32
// pixels. Its list builder ($3912 in the checked cartridge) is watched here: what it leaves out for being too far to a
// side is listed too.
import type { Genesis } from "../../machine/src/genesis.ts";
import { word } from "./map.ts";

/** The test of the place across: D4 is it less $60, D2 and D3 the place down and across, A0 the thing, A1 its pieces. */
const TEST = 0x3944;
const NEAR = 0x180;
/** The builder has gone through everything. */
const BUILT = 0x3976;
/** The list goes to the chip. */
const SENT = 0x3706;
const MAX = 128;

const s8 = (v: number): number => (v << 24) >> 24;
const s16 = (v: number): number => (v << 16) >> 16;

class List {
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
}

export class Pieces {
  private making = new List();
  private made = new List();
  /** What belongs to the picture being shown: four numbers a piece, x, y, size and the chip's entry. */
  shown = new List();

  constructor(machine: Genesis) {
    const { ram, rom, cpu } = machine;
    machine.onExec(TEST, () => {
      const r = cpu.r;
      if ((r[4] & 0xffff) <= NEAR) return;
      const { making } = this;
      const bytes = r[9] & 0xffffff;
      const from = bytes < rom.length ? rom : ram;
      let at = from === rom ? bytes : bytes & 0xffff;
      for (let n = r[1] & 0xffff; n >= 0 && making.count < MAX && at + 5 <= from.length; n--, at += 5) {
        const entry = word(from, at + 2) | (ram[(r[8] + 0x13) & 0xffff] << 8);
        making.entries.set([s16(r[3]) + s8(from[at + 4]) - 128, s16(r[2]) + s8(from[at]) - 128, from[at + 1], entry], making.count++ * 4);
      }
    });
    machine.onExec(BUILT, () => {
      [this.making, this.made] = [this.made, this.making];
      this.making.count = 0;
    });
    machine.onExec(SENT, () => {
      this.shown.count = this.made.count;
      this.shown.entries.set(this.made.entries);
    });
  }

  /** After a jump to a saved moment the lists are another moment's. */
  forget(): void {
    for (const l of [this.making, this.made, this.shown]) l.count = 0;
  }
}
