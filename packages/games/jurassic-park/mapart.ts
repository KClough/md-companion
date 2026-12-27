// What the Map page's picture is made with. Two things differ from the console's picture. The jungle and the power station
// load some tiles only while a part of the level is on the screen, over others: the whole level needs them all. And the
// far layer moves at a speed of its own, so it cannot be in a map: one colour from it stands behind the ground instead.
import type { Genesis } from "../../machine/src/genesis.ts";
import { cramPaletteRgb } from "../shared/artmap.ts";
import type { Layer } from "./map.ts";
import { LEVEL, shift, u16, u32 } from "./memory.ts";

/** Sets of 200 tiles: where each is in the cartridge, then its place in video memory (the game's routine at $50BE). */
const SETS = 0x46030;
const SET_TILES = 200;
/** By level: the sets that belong to it. */
const WANTED: Record<number, readonly number[]> = { 0: [7], 1: [0, 1, 2], 3: [2] };
/** The wrecked car over the jungle's first steps has a set of its own, in the place of the rest of the jungle's. */
const CAR = { level: 0, set: 8, columns: 20, rows: 24 };
/** Cells of the far layer looked at for its colour. */
const LOOKED = { columns: 40, rows: 28 };

export class MapArt {
  /** The machine as the map's builder should see it. */
  readonly machine: Genesis;
  private readonly tiles = new Uint8Array(0x10000);
  private readonly regs = new Uint8Array(32);
  private backdrop = 0;
  private readonly real: Genesis;

  constructor(real: Genesis) {
    this.real = real;
    const vdp = Object.create(real.vdp, {
      vram: { get: () => this.tiles },
      reg: {
        get: () => {
          this.regs.set(real.vdp.reg);
          this.regs[7] = this.backdrop;
          return this.regs;
        },
      },
    });
    this.machine = Object.create(real, { vdp: { value: vdp } });
  }

  /** Before a picture is made. */
  prepare(far: Layer): void {
    const { rom, ram, vdp } = this.real;
    const level = ram[LEVEL];
    this.tiles.set(vdp.vram);
    for (const set of WANTED[level] ?? []) this.load(set, u16(rom, this.entry(set) + 4));
    // The planes' own part of video memory holds no tiles.
    if (level === CAR.level) this.load(CAR.set, 0);
    this.backdrop = farColour(far, vdp.vram, vdp.cram);
  }

  /** A cell's entry with its tile where `prepare` put it. */
  cell(near: Layer, x: number, y: number): number {
    const word = near.entry(x, y);
    if (this.real.ram[LEVEL] !== CAR.level || x >= CAR.columns || y >= CAR.rows) return word;
    const tile = (word & 0x7ff) - (u16(this.real.rom, this.entry(CAR.set) + 4) >> 5);
    return tile >= 0 && tile < SET_TILES ? (word & 0xf800) | tile : word;
  }

  private entry(set: number): number {
    return SETS + shift(this.real.rom) + set * 6;
  }

  private load(set: number, to: number): void {
    const from = u32(this.real.rom, this.entry(set));
    this.tiles.set(this.real.rom.subarray(from, from + SET_TILES * 32), to);
  }
}

/** The colour number nearest to the far layer's average where the console shows it now. */
function farColour(far: Layer, vram: Uint8Array, cram: Uint16Array): number {
  far.read();
  if (!far.width) return 0;
  const rgb = cramPaletteRgb(cram);
  const sum = [0, 0, 0];
  let dots = 0;
  for (let y = 0; y < LOOKED.rows; y++)
    for (let x = 0; x < LOOKED.columns; x++) {
      const word = far.entry((far.x >> 3) + x, (far.y >> 3) + y);
      const line = ((word >> 13) & 3) * 16;
      for (let i = 0; i < 32; i++) {
        const two = vram[(word & 0x7ff) * 32 + i];
        for (const dot of [two >> 4, two & 15]) {
          for (let c = 0; c < 3; c++) sum[c] += rgb[(dot ? line + dot : 0) * 3 + c];
          dots++;
        }
      }
    }
  let best = 0;
  let least = Infinity;
  for (let n = 0; n < 64; n++) {
    const away = sum.reduce((d, s, c) => d + (s / dots - rgb[n * 3 + c]) ** 2, 0);
    if (away < least) [least, best] = [away, n];
  }
  return best;
}
