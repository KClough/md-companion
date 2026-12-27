// Speedball 2's wide picture: in a match, more of the pitch to the left and right of the console's own
// picture. The pitch is 640 pixels wide and the console shows 320. Pure. Never writes the game's memory.
//
// Measured on the US cartridge, in a match:
//   Plane B is the pitch: the game keeps all 80 x 144 cells in work RAM ($FF1106) and copies the 41 x 24
//   round the camera ($FF00A8, $FF00AA) to the plane's second row; the chip scrolls by the last three bits.
//   The window covers the whole screen in front of it: a black row on top, the status bar in rows 24 and
//   25, two black rows, and the television in the corner. The sides carry on its black rows.
//   Every man, the ball, coins and power-ups have their place in work RAM all the time, but the routine that
//   draws them ($D852) leaves out what lies outside the console's picture. So a copy of that routine, whose
//   edge is wider, is run on a processor of its own over a copy of work RAM, and what the console left
//   out is drawn in the sides with the tiles it asks for. Work RAM is read at
//   the moment the game sends the finished picture to the chip ($D68C), which is every other frame or later.
//   A replay holds only what the console showed: the sides are black while one runs.

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { PITCH, RAM, knownCartridge } from "./facts.ts";
import { screenOf } from "./screen.ts";

const WIDTH = 320;
const HEIGHT = 224;
const CELLS_X = PITCH.width / 8;
const CELLS_Y = PITCH.height / 8;
/** The pitch's cells in work RAM, and the plane the chip shows them from. */
const PITCH_CELLS = 0x1106;
const PLANE = 0xe000;
/** Black in front of everything, as the window has it. */
const BLACK_CELL = 0xc6e3;
/** The see-through tile the window is filled with: tile 0 is a piece of the wall. */
const EMPTY_CELL = 0x06e2;
/** Tiles from here on are loaded for what is in the picture (domes, coins, the ball): the sides take them from the bank. */
const LOADED_FROM = 0x608;
/** The men's tiles, always in video memory: 73 pictures of 16 tiles. */
const MEN_ROM = 0x35dca;
const MEN_VRAM = 0x2f00;
const MEN_BYTES = 0x490 * 32;
/** The routine that lists what to draw, and the places changed in the copy. */
const DRAW = 0xd852;
const LIST = 0x7000;
const LIST_MOST = 0x50;
const STACK = 0x7ff0;
const COUNT = 0xe8de;
const TILE_JOBS = 0xe8e0;
const TILE_JOBS_END = 0xe9e0;
const REPLAY_ON = 0x1084;
/** The routine that sends the finished picture to the chip, and where the replay calls it from. */
const SEND = 0xd68c;
const REPLAY_BACK = 0xdb9a;
/** The picture grows at a dark frame, or after this many frames of a match in a row. */
const GROW_AFTER = 30;
/** Cells of the plane that may differ from the pitch: one overlay the game draws late. */
const GRACE = 16;
/** Sides of the picture at most, so that the routine's sums stay in range. */
const SIDE_MOST = 160;

const put16 = (b: Uint8Array, at: number, v: number) => {
  b[at] = v >> 8;
  b[at + 1] = v;
};

/** The cartridge with the drawing routine's right edge at `right`, a longer list in free memory, and no writes to the chip. */
function widerRom(rom: Uint8Array, right: number): Uint8Array {
  const out = rom.slice();
  put16(out, 0xdd90, right);
  put16(out, 0xde62, LIST);
  put16(out, 0xde8c, LIST_MOST);
  // The multipliers on the walls are written to the chip at once: left out.
  put16(out, 0xd87c, 0x4e71);
  put16(out, 0xd87e, 0x4e71);
  return out;
}
/** Whether the routine is where it was checked. */
const sameRoutine = (rom: Uint8Array) =>
  u32(rom, 0xdd8e) === 0x0c410140 && u32(rom, 0xde5e) === 0x23fc00ff && u16(rom, 0xde62) === 0xe7da && u16(rom, 0xde8c) === 0x20;

export class SpeedballWideView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = HEIGHT;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  readonly coverRgb = new Uint8Array(6);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(LIST_MOST * 4);
  /** Tiles as video memory would hold them if everything in the sides were in the picture. */
  readonly mapTiles = new Uint8Array(0x10000);
  readonly extraTiles = this.mapTiles;
  /** The pitch's cells with the coins and power-ups the console left out laid on them. */
  private cells: Uint8Array | null = null;
  private wider: { side: number; run: ReturnType<typeof scratchCpu> } | null = null;
  /** The width of each side now wanted; 0 outside a match. */
  private side = 0;
  private on = false;
  private waited = 0;
  private replay = false;
  /** Pictures in a row that were not the pitch where we thought it was. */
  private wrong = 0;
  /** Cells that differed on the last check (for tests). */
  mismatches = 0;
  private readonly machine: Genesis;
  private readonly known: boolean;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.known = knownCartridge(machine.rom) && sameRoutine(machine.rom);
    if (!this.known) return;
    this.mapTiles.set(machine.rom.subarray(MEN_ROM, MEN_ROM + MEN_BYTES), MEN_VRAM);
    machine.onExec(SEND, () => {
      if (!this.side) return;
      this.replay = u32(machine.ram, machine.cpu.r[15]! & 0xfffe) === REPLAY_BACK;
      if (!this.replay) this.look(this.side);
      this.place();
    });
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= CELLS_X || cellY >= CELLS_Y ? 1 : 0;
  }
  ready(_renderer: WideRenderer): boolean {
    return this.on && this.cells !== null && this.wrong < 2 && !this.replay;
  }
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) return cellY <= 0 || cellY >= 24 ? BLACK_CELL : EMPTY_CELL;
    if (!this.cells || this.cover(cellX, cellY)) return 0;
    const entry = u16(this.cells, PITCH_CELLS + (cellY * CELLS_X + cellX) * 2);
    return (entry & 0x7ff) >= LOADED_FROM ? 0x10000 | entry : entry;
  }

  /** Cells of the console's plane that are not the pitch's at the place last read. */
  private differ(): number {
    const { vram } = this.machine.vdp;
    const [x, y] = [this.originX[1]! >> 3, (this.originY[1]! + 8) >> 3];
    let bad = 0;
    for (let cy = 0; cy < 23; cy += 2)
      for (let cx = 0; cx < 40; cx++) {
        const shown = u16(vram, PLANE + ((cy + 1) * 64 + cx) * 2);
        const kept = u16(this.cells!, PITCH_CELLS + ((y + cy) * CELLS_X + x + cx) * 2);
        // What lies on the pitch is laid and lifted a picture at a time: its cells are no part of the check.
        if (shown !== kept && (shown & 0x7ff) < LOADED_FROM && (kept & 0x7ff) < LOADED_FROM) bad++;
      }
    return bad;
  }

  /** Runs the wider drawing routine over a copy of work RAM; what the console leaves out goes into the extra list. */
  private look(side: number): void {
    const { ram, rom } = this.machine;
    if (this.wider?.side !== side) this.wider = { side, run: scratchCpu(widerRom(rom, WIDTH + 2 * side)) };
    const { cpu, bytes } = this.wider.run;
    bytes.set(ram);
    put16(bytes, RAM.cameraX, u16(ram, RAM.cameraX) - side);
    put16(bytes, REPLAY_ON, 0);
    // A return address no routine has: where the run ends.
    bytes.fill(0, STACK, STACK + 4);
    cpu.r[15] = 0xffff0000 | STACK;
    cpu.pc = DRAW;
    for (let n = 0; cpu.pc !== 0 && n < 60000; n++) cpu.step();
    this.cells = bytes;
    this.extraCount = 0;
    if (cpu.pc !== 0) return;
    for (let at = TILE_JOBS; at < TILE_JOBS_END && at < u16(bytes, TILE_JOBS_END + 2); at += 8) {
      const from = u32(bytes, at);
      const size = u16(bytes, at + 6) * 32;
      if (from + size <= rom.length) this.mapTiles.set(rom.subarray(from, from + size), Math.min(u16(bytes, at + 4), 0x10000 - size));
    }
    const count = Math.min(LIST_MOST, u16(bytes, COUNT));
    for (let i = 0; i < count; i++) {
      const at = LIST + i * 8;
      const x = u16(bytes, at + 6) - 0x80 - side;
      const size = bytes[at + 2]!;
      if (x > -((((size >> 2) & 3) + 1) * 8) && x < WIDTH) continue;
      this.extraEntry.set([x, u16(bytes, at) - 0x80, size, u16(bytes, at + 4)], this.extraCount++ * 4);
    }
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const { ram, cpu } = this.machine;
    const side = Math.min(SIDE_MOST, Math.max(0, this.viewWidth - WIDTH) >> 1);
    const playing = this.known && !this.forceConsole && side > 0 && screenOf(ram, cpu.r[15]! >>> 0) === "match";
    const dark = isDark(this.machine);
    this.side = playing ? side : 0;
    if (!playing) {
      this.on = this.replay = false;
      this.waited = this.wrong = 0;
      this.cells = null;
    } else {
      // The picture sent since the last look must be the pitch where we thought it was.
      if (this.cells && !this.replay) {
        this.mismatches = this.differ();
        this.wrong = this.mismatches <= GRACE ? 0 : this.wrong + 1;
      }
      // The result is drawn inside the match's own routine, on a screen gone dark: the size goes back there.
      if (dark && this.wrong > 1) {
        this.on = false;
        this.cells = null;
      }
      if (!this.on && this.cells && this.wrong < 2 && (dark || ++this.waited > GROW_AFTER)) this.on = true;
    }
    this.scene = this.on ? "match" : "console";
    renderer.around = this.on ? "map" : "none";
    renderer.map = this.on ? this : null;
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    return renderer.setView(side, side, 0, 0);
  }

  /** The camera of the picture being sent: the one the copy was read with. */
  private place(): void {
    if (!this.cells) return;
    const x = (u16(this.cells, RAM.cameraX) + this.wider!.side) & 0xffff;
    const y = u16(this.cells, RAM.cameraY);
    this.originX.set([0, x]);
    this.originY.set([0, y - 8]);
    this.scrollX.fill(-(x & 7) & 0x3ff);
    this.scrollY.fill(y & 7);
  }
}

export const wideView = (machine: Genesis): SpeedballWideView => new SpeedballWideView(machine);
