// The level's own two layers, as the plane-filling routines at $271C and $2AE2 read them: a grid of 32-pixel blocks, a
// table with the first block of every row, and sixteen tile entries a block. They lie in the cartridge or, unpacked, in work RAM.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";

interface Record {
  grid: number;
  rows: number;
  blocks: number;
  width: number;
  height: number;
  /** Added to every entry. */
  attr: number;
  camera: [number, number];
  /** How far the plane has been turned while a level that goes round jumped back. */
  turn: [number, number];
  on: number;
}

const A: Record = {
  grid: 0xba4a,
  rows: 0xba5c,
  blocks: 0xba46,
  width: 0xba60,
  height: 0xba56,
  attr: 0xba64,
  camera: [0xfec0, 0xfebe],
  turn: [0xfe86, 0xfe84],
  on: 0xba6e,
};
const B: Record = {
  grid: 0xba42,
  rows: 0xba58,
  blocks: 0xba3e,
  width: 0xba54,
  height: 0xba52,
  attr: 0xba62,
  camera: [0xfe92, 0xfe90],
  turn: [0xfe82, 0xfe80],
  on: 0xba6c,
};
/** The far layer is drawn once and goes round. */
const FIXED = 0xfea0;

export class Layer {
  /** In blocks. */
  width = 0;
  height = 0;
  /** True when the plane holds all there is, and goes round. */
  fixed = false;
  x = 0;
  y = 0;
  turnX = 0;
  turnY = 0;
  private bytes: Uint8Array;
  private grid = 0;
  private rows = 0;
  private art: Uint8Array;
  private blocks = 0;
  private attr = 0;
  private readonly machine: Genesis;
  private readonly at: Record;
  private readonly plane: number;

  constructor(machine: Genesis, plane: 0 | 1) {
    this.machine = machine;
    this.plane = plane;
    this.at = plane ? B : A;
    this.bytes = this.art = machine.ram;
  }

  private bank(pointer: number): Uint8Array {
    return pointer >= 0xff0000 ? this.machine.ram : this.machine.rom;
  }

  /** Reads the record; false when the game has no such layer up. */
  read(): boolean {
    const { ram } = this.machine;
    const { at } = this;
    this.x = u16(ram, at.camera[0]);
    this.y = u16(ram, at.camera[1]);
    this.turnX = u16(ram, at.turn[0]);
    this.turnY = u16(ram, at.turn[1]);
    this.fixed = this.plane === 1 && (ram[at.on] === 0 || ram[FIXED] !== 0);
    if (this.fixed) return true;
    if (ram[at.on] === 0) return false;
    this.width = u16(ram, at.width);
    this.height = u16(ram, at.height);
    const long = (a: number): number => (ram[a + 1] << 16) | u16(ram, a + 2);
    const grid = long(at.grid);
    const blocks = long(at.blocks);
    this.bytes = this.bank(grid);
    this.art = this.bank(blocks);
    this.grid = grid & (this.bytes.length === 0x10000 ? 0xffff : 0xffffff);
    this.blocks = blocks & (this.art.length === 0x10000 ? 0xffff : 0xffffff);
    this.rows = u16(ram, at.rows + 2);
    this.attr = u16(ram, at.attr);
    return this.width > 0 && this.width <= 1024 && this.height > 0 && this.height <= 1024 && this.width * this.height <= 0x4000;
  }

  /** The entry of an 8-pixel cell. */
  entry(x: number, y: number): number {
    const { ram, vdp } = this.machine;
    if (this.fixed) return u16(vdp.vram, (this.plane ? 0xe000 : 0xc000) + (y & 31) * 128 + (x & 63) * 2);
    // The far layer goes round, as the chip shows it where its lines run at speeds of their own.
    if (this.plane) x = ((x % (this.width * 4)) + this.width * 4) % (this.width * 4);
    if (x < 0 || y < 0 || x >= this.width * 4 || y >= this.height * 4) return 0;
    const block = u16(this.bytes, this.grid + (u16(ram, this.rows + (y >> 2) * 2) + (x >> 2)) * 2);
    const bx = block & 0x100 ? 3 - (x & 3) : x & 3;
    const by = block & 0x200 ? 3 - (y & 3) : y & 3;
    const tile = u16(this.art, this.blocks + (block & 255) * 32 + by * 8 + bx * 2) ^ ((block & 0x300) << 3);
    const front = (block & 0xfc00) === 0x7c00 ? 0x8000 : 0;
    // Plane B's palette and priority are turned over, not added ($2584).
    if (this.plane) return ((tile ^ ((this.attr ^ front) & 0xe000)) + (this.attr & 0x1fff)) & 0xffff;
    return (tile + (this.attr ^ front)) & 0xffff;
  }
}
