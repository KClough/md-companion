// The things beside the console's picture. The game keeps a thing alive for a while past its picture, but lists
// sprites only for what is within about 64 pixels of it. Each frame a thing asks to be listed; the ones that were too
// far away are drawn here from the same record, by the list builder's own sums.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s8, u16, u32 } from "../shared/bytes.ts";
import type { Code } from "./code.ts";

/** Where a thing asks: enemies and items, shots, sparks, two that ask by themselves. A1 is the thing. */
const ASKS = [0xe196, 0xe30e, 0xe38e, 0xe40c, 0x1c7aa, 0x1c7ec];
/** The list is begun; a thing's sprites are listed (A1 the thing, D6 the sprites so far). */
const BEGIN = 0x104fa;
const LIST = 0x10b0c;
/** Not 0 while the second list is made. */
const WHICH = 0xf764;
/** The camera the list is made with. */
const CAMERA_X = 0xe4b8;
const CAMERA_Y = 0xe4ba;
const MAX = 160;
const LOWEST = 288;
const HIGHEST = -96;

class List {
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
  /** For a sprite of the game's own whose place does not fit the chip's nine bits: its whole place, or 0. */
  readonly whole = new Int16Array(80);
  clear(): void {
    this.count = 0;
    this.whole.fill(0);
  }
}

export class Things {
  private readonly lists = [new List(), new List()];
  /** What belongs to the picture being shown. */
  shown = this.lists[0];
  private readonly asked = new Set<number>();
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;

  constructor(machine: Genesis, { moved, sent }: Code) {
    const { ram, rom, cpu } = machine;
    this.ram = ram;
    this.rom = rom;
    for (const at of ASKS) machine.onExec(at + moved, () => void this.asked.add(cpu.r[9] & 0xffff));
    machine.onExec(BEGIN + moved, () => {
      const list = this.making();
      list.clear();
      // Not listed ($24 is 0): too far away.
      for (const thing of this.asked) if (ram[thing + 8] && !ram[thing + 0x24]) this.add(list, thing, -1);
      this.asked.clear();
    });
    machine.onExec(LIST + moved, () => this.add(this.making(), cpu.r[9] & 0xffff, cpu.r[6] & 0xff));
    for (const i of [0, 1]) machine.onExec(sent[i], () => void (this.shown = this.lists[i]));
  }

  private making(): List {
    return this.lists[this.ram[WHICH] ? 1 : 0];
  }

  /** After a jump to a saved moment the lists are another moment's. */
  forget(): void {
    for (const list of this.lists) list.clear();
    this.asked.clear();
  }

  /** `first`: the number the game gives the thing's first sprite, or -1 when it does not list it. */
  private add(list: List, thing: number, first: number): void {
    const { ram, rom } = this;
    const frame = ram[thing + 0xe];
    if (frame & 0x80) return;
    const x = ((u16(ram, thing) - u16(ram, CAMERA_X)) << 16) >> 16;
    const y = 240 - (((u16(ram, thing + 4) - u16(ram, CAMERA_Y)) << 16) >> 16);
    // The game leaves out a listed thing that is more than 64 pixels to a side.
    const own = first >= 0 && x >= -32 && x < 416;
    const pictures = u32(ram, thing + 0x30) & 0xffffff;
    if (pictures < 0x200 || pictures + 0x200 > rom.length || y > LOWEST || y < HIGHEST) return;
    let base = u16(rom, pictures);
    let flags = ram[thing + 9];
    if (base & 0x800) {
      base &= ~0x800;
      flags ^= 0x80;
    }
    let at = pictures + ((u16(rom, pictures + 2 + frame * 2) << 16) >> 16);
    if (at < 0x200 || at + 0x200 > rom.length) return;
    const turned = (flags & 0x80 ? 0x800 : 0) | (flags & 0x10 ? 0x1000 : 0);
    for (let n = 0, pieces = rom[at++]; n < pieces; n++, at += 5) {
      const size = rom[at + 1];
      let dy = s8(rom, at);
      let dx = s8(rom, at + 4);
      if (flags & 0x10) dy = -dy - ((size & 3) + 1) * 8;
      if (flags & 0x80) dx = -dx - (((size >> 2) & 3) + 1) * 8;
      const px = x - 32 + dx;
      if (own) {
        if ((px < -128 || px >= 384) && first + n < 80) list.whole[first + n] = px;
      } else if (list.count < MAX) {
        list.entries.set([px, y + dy, size, ((u16(rom, at + 2) + base) & 0xffff) ^ turned], list.count++ * 4);
      }
    }
  }
}
