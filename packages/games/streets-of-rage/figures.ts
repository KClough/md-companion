// Whole figures in the wide view of the three Streets of Rage games.
//
// Each game builds its sprite list once a frame in one routine: it goes through the figures in
// their order of depth, works out where each piece of a figure lies, and drops the pieces outside
// the console's picture. A fighter who stands across the old edge so loses an arm or his head.
//
// That same routine is run once more, on a processor of its own over a copy of work RAM and a copy
// of the ROM in which nothing is dropped. Its list is the game's own with the missing pieces in
// their places, so depth, flips, palettes, blinking and hidden figures are the game's. Round the
// console's picture that list is drawn in place of the chip's.
//
// The chip shows a list one frame or more after it is built. So the last few are kept, and one is
// used only when each of its pieces that the game keeps is in the chip's sprite table, in order.
// Lists that were shown are remembered by the game's frame, for Rewind and for states loaded again.
// With no list that fits, the picture is drawn from the chip's table alone: for a frame or two
// after a state from another day is loaded. The game is only looked at.

import type { Genesis } from "../../machine/src/genesis.ts";
import { M68k, type Bus } from "../../machine/src/m68k.ts";
import { WideRenderer, type MapSource } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";

/** One test of the routine: its bytes, and where in them the branches are that drop a piece. */
interface Test {
  readonly bytes: string;
  readonly branches: readonly number[];
  /** How many of them the ROM holds. */
  readonly count: number;
}

/** Where a piece is complete but for its place across: about to be written through an address register. */
interface Write {
  readonly bytes: string;
  /** From the start of `bytes` to the instruction that writes the place across. */
  readonly offset: number;
  /** The data register that holds it. */
  readonly from: number;
  readonly count: number;
}

/** How one of the games builds its list. The bytes are the same in every release; the places are not. */
export interface FigureCode {
  /** The routine's first bytes. */
  readonly start: string;
  readonly tests: readonly Test[];
  readonly writes: readonly Write[];
  /** The address register that goes through the list. */
  readonly list: number;
  /** The list in work RAM. */
  readonly listAt: number;
  /** The count that ends the list at 80 pieces: where it is, how many bytes, and its value for an empty list. */
  readonly room: { readonly at: number; readonly bytes: 1 | 2; readonly empty: number };
}

const PICTURE = 320;
const NOP = 0x4e71;
/** Lists kept, the newest first. */
const KEPT = 3;
/** Pieces in one list at most. The games stop at 80. */
const MOST = 160;
/** The routine takes some thousands of steps; past this many it has gone astray. */
const STEPS = 60000;
/** A piece placed from here to there is one that every test of the three games lets through. */
const SHOWN = { left: 0x60, right: 0x1c0, top: 0x60, bottom: 0x170 };

function find(rom: Uint8Array, hex: string): number[] {
  const want = Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  const found: number[] = [];
  for (let at = rom.indexOf(want[0]); at >= 0; at = rom.indexOf(want[0], at + 1)) {
    if (at & 1) continue;
    let n = 1;
    while (n < want.length && rom[at + n] === want[n]) n++;
    if (n === want.length) found.push(at);
  }
  return found;
}

/** Words of remembered lists at most (8 MB): five minutes, the longest Rewind, of a full street. */
const REMEMBERED = 4 << 20;

/** One built list: four words a piece, as the chip keeps them (y, size, tile, x). */
interface PieceList {
  words: Uint16Array;
  count: number;
}

export class Figures {
  /** Where the routine begins, or -1 when this ROM is not one of the known releases. */
  readonly start: number;
  private readonly code: FigureCode;
  private readonly machine: Genesis;
  private readonly cpu: M68k;
  private readonly ram = new Uint8Array(0x10000);
  private readonly rom: Uint8Array;
  /** The register that holds a piece's place across, by the address of the instruction that writes it. */
  private readonly writes = new Map<number, number>();
  private readonly lists = Array.from({ length: KEPT }, (): PieceList => ({ words: new Uint16Array(MOST * 4), count: 0 }));
  /** Lists that were shown, the oldest first, by the frame they were shown in. */
  private readonly past = new Map<number, PieceList>();
  private pastWords = 0;
  private readonly inChip = new Uint8Array(80);
  private astray = false;
  private wanted = false;
  /** The list last shown: a game may build others before the chip gets a new one. */
  private last: PieceList | null = null;
  private frame = -1;

  constructor(machine: Genesis, code: FigureCode) {
    this.machine = machine;
    this.code = code;
    this.rom = machine.rom.slice();
    this.start = this.prepare();
    this.cpu = new M68k(this.bus());
    if (this.start >= 0) machine.onExec(this.start, (live) => this.build(live));
  }

  /** Before every frame: whether the wide view wants the pieces. */
  begin(wanted: boolean): void {
    this.wanted = wanted;
    const { frame } = this.machine;
    if (frame !== this.frame && frame !== this.frame + 1) {
      // Another moment of the game: what was just built does not belong to it.
      for (const list of this.lists) list.count = 0;
      this.last = null;
    }
    this.frame = frame;
  }

  /** Take the tests out of the copy of the ROM. */
  private prepare(): number {
    const { start, tests, writes } = this.code;
    const starts = find(this.rom, start);
    if (starts.length !== 1) return -1;
    for (const { bytes, offset, from, count } of writes) {
      const at = find(this.rom, bytes);
      if (at.length !== count) return -1;
      for (const place of at) this.writes.set(place + offset, from);
    }
    for (const { bytes, branches, count } of tests) {
      const at = find(this.rom, bytes);
      if (at.length !== count) return -1;
      for (const place of at) {
        for (const branch of branches) {
          this.rom[place + branch] = NOP >> 8;
          this.rom[place + branch + 1] = NOP & 0xff;
        }
      }
    }
    return starts[0];
  }

  /** The copies alone: no chip, no sound, no pads. The routine needs none of them. */
  private bus(): Bus {
    const { rom, ram } = this;
    const read = (at: number): number => {
      const place = at & 0xffffff;
      if (place >= 0xe00000) return ram[place & 0xffff];
      if (place < rom.length) return rom[place];
      this.astray = true;
      return 0;
    };
    const write = (at: number, value: number): void => {
      if ((at & 0xffffff) >= 0xe00000) ram[at & 0xffff] = value;
      else this.astray = true;
    };
    return {
      read8: read,
      read16: (at) => (read(at) << 8) | read(at + 1),
      write8: write,
      write16: (at, value) => {
        write(at, value >> 8);
        write(at + 1, value & 0xff);
      },
    };
  }

  /** The game is about to build its list: build the whole one from the same memory. */
  private build(live: Genesis): void {
    if (!this.wanted) return;
    const { cpu, ram, writes } = this;
    const { list, listAt, room } = this.code;
    const built = this.lists.pop() as PieceList;
    this.lists.unshift(built);
    built.count = 0;
    ram.set(live.ram);
    cpu.setSR(0x2700);
    cpu.r.set(live.cpu.r);
    // The way back is to address 0, from a stack below the game's.
    const stack = ((live.cpu.r[15] & 0xffff) - 0x40) & 0xfffe;
    ram.fill(0, stack, stack + 4);
    cpu.r[15] = 0xffff0000 | stack;
    cpu.pc = this.start;
    this.astray = false;
    const reg = 8 + list;
    for (let step = 0; cpu.pc !== 0; step++) {
      if (step > STEPS || cpu.halted || this.astray) {
        built.count = 0;
        return;
      }
      const from = writes.get(cpu.pc);
      if (from !== undefined) {
        const at = cpu.r[reg] & 0xffff;
        if (built.count < MOST) {
          const n = built.count++ * 4;
          built.words[n] = u16(ram, at - 6);
          built.words[n + 1] = ram[at - 4] & 15;
          built.words[n + 2] = u16(ram, at - 2);
          built.words[n + 3] = cpu.r[from];
        }
        // Each piece goes over the last: the list never fills, and never runs into what follows it.
        cpu.r[reg] = 0xffff0000 | (listAt + 6);
        if (room.bytes === 2) ram[room.at] = room.empty >> 8;
        ram[room.at + room.bytes - 1] = room.empty & 0xff;
      }
      cpu.step();
    }
  }

  /**
   * Whether `list` is the one the chip shows: its pieces that the game keeps are all in the sprite
   * table, in order. Marks the table's entries that are among its pieces.
   */
  private shown(list: PieceList): boolean {
    const { reg, vram } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    this.inChip.fill(0);
    if (list.count === 0) return false;
    let next = 0;
    let used = 0;
    for (let index = 0; used < 80; used++) {
      const at = table + index * 8;
      let n = next;
      while (
        n < list.count &&
        (list.words[n * 4 + 3] !== u16(vram, at + 6) ||
          list.words[n * 4] !== u16(vram, at) ||
          list.words[n * 4 + 2] !== u16(vram, at + 4) ||
          list.words[n * 4 + 1] !== (vram[at + 2] & 15))
      )
        n++;
      if (n < list.count) {
        for (let k = next; k < n; k++) if (this.kept(list, k)) return false;
        this.inChip[index] = 1;
        next = n + 1;
      }
      index = vram[at + 3] & 0x7f;
      if (index === 0 || index >= 80) break;
    }
    // A full table may have left the last ones out.
    if (used < 79) for (let k = next; k < list.count; k++) if (this.kept(list, k)) return false;
    return true;
  }

  private remember(frame: number, { words, count }: PieceList): PieceList {
    const kept = { words: words.slice(0, count * 4), count };
    this.pastWords += kept.words.length - (this.past.get(frame)?.words.length ?? 0);
    this.past.delete(frame);
    this.past.set(frame, kept);
    for (const [old, list] of this.past) {
      if (this.pastWords <= REMEMBERED) break;
      this.past.delete(old);
      this.pastWords -= list.words.length;
    }
    return kept;
  }

  private kept(list: PieceList, n: number): boolean {
    const x = list.words[n * 4 + 3];
    const y = list.words[n * 4];
    return x >= SHOWN.left && x < SHOWN.right && y >= SHOWN.top && y < SHOWN.bottom;
  }

  /**
   * As a wide picture starts: the pieces for the renderer, the first in front, in place of the
   * chip's own entries round the console's picture. Returns how many, or 0 to leave it to the chip.
   */
  place(map: FigureMap): number {
    const { frame } = this.machine;
    const list = [...this.lists, this.last, this.past.get(frame)].find((one) => one && this.shown(one));
    if (!list) return 0;
    this.last = this.remember(frame, list);
    for (let n = 0; n < 80; n++) {
      if (!this.inChip[n]) continue;
      map.spriteSet[n] = 1;
      map.spriteEntry[n * 4 + 1] = 0x4000;
    }
    const side = (map.viewWidth - PICTURE) >> 1;
    let count = 0;
    for (let n = 0; n < list.count; n++) {
      const [y, size, tile, x] = list.words.subarray(n * 4, n * 4 + 4);
      const left = ((x << 16) >> 16) - 128;
      if (left <= -side - 32 || left >= PICTURE + side + 1) continue;
      map.extraEntry.set([left, y - 128, size, tile], count++ * 4);
    }
    return count;
  }
}

/** What a wide view that draws whole figures has. */
export interface FigureMap extends MapSource {
  readonly viewWidth: number;
  extraCount: number;
  readonly extraEntry: Int16Array;
}

export const figureEntries = (): Int16Array => new Int16Array(MOST * 4);

/** The renderer's own sprite line, with the pieces above in it. A static adapter: no renderer of its own. */
export class FigureLines extends WideRenderer {
  /** Figures on line `y` over the black past a map's end, output columns `start` to `end`. */
  static over(renderer: FigureLines, map: MapSource, y: number, start: number, end: number): void {
    // Drawing the rows above and below can reuse the sprite line before we see it.
    if (renderer.top || renderer.bottom) {
      renderer.spriteMap = map;
      renderer.drawSprites(y, PICTURE, start, end, false);
      renderer.spriteMap = null;
    }
    const row = (renderer.top + y) * renderer.outWidth;
    for (let x = start; x < end; x++) {
      const pixel = renderer.sprites[x];
      if (pixel & 15) renderer.pixels[row + x] = renderer.rgb[pixel & 63];
    }
  }
}

/** Streets of Rage, World revisions 00 and 01. */
export const FIGURES_1: FigureCode = {
  start: "11fc0000fa0211fc004ffa03",
  tests: [
    { bytes: "0c400060650a0c4001806404", branches: [4, 10], count: 1 },
    { bytes: "0c400060650a0c4001e06404", branches: [4, 10], count: 1 },
  ],
  writes: [{ bytes: "34c05338fa03", offset: 0, from: 0, count: 2 }],
  list: 2,
  listAt: 0xda00,
  room: { at: 0xfa03, bytes: 1, empty: 0x4f },
};

/** Streets of Rage 2: figures, their shadows, and the sparks of a blow. */
export const FIGURES_2: FigureCode = {
  start: "4a38fc17660000044e75",
  tests: [
    { bytes: "0c40006065360c4001c064300c410060652a0c4101706424", branches: [4, 10, 16, 22], count: 1 },
    { bytes: "0c40006065380c4001c064320c410060652c0c4101c06426", branches: [4, 10, 16, 22], count: 1 },
    { bytes: "0c40006065220c4001c0641c0c41006065160c4101706410", branches: [4, 10, 16, 22], count: 1 },
  ],
  writes: [
    { bytes: "36c136c236c336c0", offset: 6, from: 0, count: 2 },
    { bytes: "36c136c236c736c0", offset: 6, from: 0, count: 1 },
  ],
  list: 3,
  listAt: 0xec80,
  room: { at: 0xfc14, bytes: 2, empty: 0 },
};

/** Streets of Rage 3: figures facing right, facing left, shadows, sparks. */
export const FIGURES_3: FigureCode = {
  start: "4a38f518675245f8f200",
  tests: [
    { bytes: "0c4000606d3a0c4001706e34", branches: [4, 10], count: 1 },
    { bytes: "0c4100606d260c4101c06e20", branches: [4, 10], count: 1 },
    { bytes: "0c400060654e0c4001706448", branches: [4, 10], count: 1 },
    { bytes: "0c410060652a0c4101c06424", branches: [4, 10], count: 1 },
    { bytes: "0c40006065420c4001c0643c0c41006065360c4101706430", branches: [4, 10, 16, 22], count: 1 },
    { bytes: "0c40006065220c4001c0641c0c41006065160c4101706410", branches: [4, 10, 16, 22], count: 1 },
  ],
  writes: [
    { bytes: "d068000a36c036c1", offset: 6, from: 1, count: 2 },
    { bytes: "36c136c236c336c0", offset: 6, from: 0, count: 1 },
    { bytes: "36c136c236c636c0", offset: 6, from: 0, count: 1 },
  ],
  list: 3,
  listAt: 0xf200,
  room: { at: 0xf606, bytes: 2, empty: 0 },
};
