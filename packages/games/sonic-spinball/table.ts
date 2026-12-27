// The four tables, as the routines at $D8D0E (a row) and $D8E12 (a column) read them: for each layer a grid of
// 32-pixel blocks and sixteen tile entries a block, all in the cartridge. Where these lists lie was first written down
// by the authors of cheviman/spinball-decomp (BSD 3-Clause); every one was compared with the running game.
import { u16, u32 } from "../shared/bytes.ts";

export const TABLES = ["Toxic Caves", "Lava Powerhouse", "The Machine", "Showdown"] as const;

/** Work RAM. What is played ($3CB4, a long word): 1 a table's opening, 2 the table. */
export const MODE = 0x3cb6;
export const TABLE = 0x75b0;
/** The camera as the last vertical interrupt gave it to the chip. */
export const CAMERA_X = 0x0008;
export const CAMERA_Y = 0x000a;

/** Two places take turns: one is shown while the game works at the other ($D845C). Its number, the waiting ones as bits, and the cameras. */
const TURN = 0x9986;
const WAITING = 0x559e;
const HELD = 0x3f3a;
const CAMERAS_X = 0x5494;
const CAMERAS_Y = 0x5488;

/** Whether the interrupt that begins the next frame takes a waiting picture ($D4F2A). */
export function comes(ram: Uint8Array): boolean {
  return (u16(ram, WAITING) & 6) !== 0 && ram[HELD] === 0;
}

/** Where the camera is in the frame about to begin. */
export function comingCamera(ram: Uint8Array): [x: number, y: number] {
  if (!comes(ram)) return [u16(ram, CAMERA_X), u16(ram, CAMERA_Y)];
  const at = (1 - (u16(ram, TURN) & 1)) * 2;
  return [u16(ram, CAMERAS_X + at), u16(ram, CAMERAS_Y + at)];
}

/** One pointer for each table. */
const TILES = 0xbfbe0;
const GRID = [0xbfc00, 0xbfc10];
const BLOCKS = [0xbfc20, 0xbfc30];
/** Blocks in a row, a word for each table. */
const WIDTHS = 0xd8d04;
const SHOWDOWN = 3;

/** The table's size in pixels. */
export const HEIGHT = 2048;
/** Rows of 8 pixels of Showdown's sky, which moves slower than the table until the camera is low. */
const SKY_ROWS = 48 * 4;
const SKY_LOW = 0x5a0;
const SKY_BEHIND = 0x200;

/** The far layer's height for a camera height ($D4EFE). */
export function farY(table: number, cameraY: number): number {
  if (table !== SHOWDOWN) return cameraY;
  return cameraY >= SKY_LOW ? cameraY - SKY_BEHIND : Math.trunc((cameraY * 0x1d) / 0x2d);
}

/** The cartridge holds the lists and the two routines that read them where this file expects them. */
export function knownTables(rom: Uint8Array): boolean {
  return (
    rom.length >= 0x100000 &&
    u32(rom, 0xd8d0e) === 0x48e73f38 &&
    u32(rom, 0xd8d34) === 0x45faffce &&
    u32(rom, GRID[0]) === 0x49ea0 &&
    u32(rom, BLOCKS[0]) === 0x3e800
  );
}

export class Table {
  id = -1;
  /** In pixels. */
  width = 0;
  private readonly grid = [0, 0];
  private readonly blocks = [0, 0];
  private readonly first = [0, 0];
  private readonly rom: Uint8Array;

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  /** Points at table `id` (0 to 3); false for any other number. */
  open(id: number): boolean {
    if (id > SHOWDOWN) return false;
    if (id === this.id) return true;
    const { rom } = this;
    this.id = id;
    this.width = u16(rom, WIDTHS + id * 2) * 32;
    for (const layer of [0, 1]) {
      this.grid[layer] = u32(rom, GRID[layer] + id * 4);
      this.blocks[layer] = u32(rom, BLOCKS[layer] + id * 4);
    }
    // The far layer's tiles lie behind the table's own in video memory.
    this.first[1] = u16(rom, u32(rom, TILES + id * 4));
    return true;
  }

  /** The entry of an 8-pixel cell: layer 0 the table, 1 what lies behind it. */
  entry(layer: number, x: number, y: number): number {
    if (layer === 1 && this.id === SHOWDOWN) {
      // Above the sky's first row it goes on as its own reflection.
      if (y < 0) y = -1 - y;
      if (y >= SKY_ROWS) return 0;
    }
    if (x < 0 || y < 0 || x * 8 >= this.width || y * 8 >= HEIGHT) return 0;
    const { rom } = this;
    const block = u16(rom, this.grid[layer] + ((y >> 2) * (this.width >> 5) + (x >> 2)) * 2);
    const bx = block & 0x800 ? 3 - (x & 3) : x & 3;
    const by = block & 0x1000 ? 3 - (y & 3) : y & 3;
    return ((u16(rom, this.blocks[layer] + (block & 0x7ff) * 32 + by * 8 + bx * 2) + this.first[layer]) ^ (block & 0x1800)) & 0xffff;
  }
}
