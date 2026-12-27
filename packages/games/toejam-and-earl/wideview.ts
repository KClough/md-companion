// ToeJam & Earl (Sega Genesis, US revision 00): wide view from the 19 x 26 level map in work RAM
// ($FF81AA) and the game's own base/overlay metatile tables in ROM ($09849C / $09FE9C), plus the
// repeating parallax cloud/starfield plane in VRAM and off-screen objects (sprites.ts). Pure.
// Never writes the game's memory.

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { MISMATCH_LIMIT, SizeChooser, showSize } from "../shared/widesize.ts";
import { MAP_COLS, MAP_ROWS, RAM } from "./level.ts";
import { FarSprites } from "./sprites.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Height of the bottom status bar window (VDP reg 18 = $97 -> rows 23..27 = 40 pixels). */
const STATUS_BAR_HEIGHT = 40;
/** Its last lines, which the game leaves empty. */
const STATUS_BAR_BLANK = 8;
/** Visible playfield tile rows above the bottom status bar. */
const FIELD_ROWS = 23;
/** Split column for the bottom status bar so Player 1's center icon (x=152..167) stays whole. */
const STATUS_BAR_SPLIT = 168;
/** The plain sea tile the game puts beyond the 19 x 26 map on the levels that lie in the sea. */
const SEA_TILE = 0x0052;
/** Those levels (ROM $001758); on every other level the game leaves the plane empty there. */
const SEA_LEVELS: readonly number[] = [1, 26];
/** An empty plane cell as the game writes it: the blank tile 0, in front. */
const EMPTY_CELL = 0x8000;
/** Map squares that may differ from the plane: a hidden path appears square by square, a few cells a frame. */
const CHANGING_SQUARES = 2;
/** SAT slots reserved for the bottom status bar's HUD sprites (11..22). */
const HUD_SPRITE_FIRST = 11;
const HUD_SPRITE_END = 23;

/** ROM tables for 16 x 8 metatile VDP name entries (US revision 00; ROM $001612 and $001670). */
export const BASE_TILE_TABLE = 0x09849c;
export const OVERLAY_TILE_TABLE = 0x09fe9c;

function rom16(rom: Uint8Array, addr: number): number {
  return (rom[addr] << 8) | rom[addr + 1];
}

/** True when the VDP is in the standard 1-screen island play layout (320 wide, 64x32 planes, bottom bar). */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (r[12] & 1) !== 0 && r[16] === 0x01 && (r[11] & 7) === 0 && r[17] === 0 && r[18] === 0x97;
}

/** True when Player 1 is on an island level in single-screen play (not title, menus, map or split screen). */
export function inPlay(machine: Genesis): boolean {
  const level = machine.ram[RAM.p1MapLevel];
  if (level < 1 || level > 26) return false;
  if (machine.ram[RAM.splitScreen] !== 0) return false;
  return playLayout(machine);
}

/**
 * One 8 x 8 Plane A name-table entry for world tile `(cellX, cellY)`, from a level map (`map`, 19 x 26
 * words from `base`) and the ROM base/overlay tables (`$09849C`, `$09FE9C`). Matches the game's own
 * tile renderer at ROM `$01ED9A` / `$001612` / `$001670`, and what its row streamer (`$00183E`,
 * `$00188A`) puts past the map's border: the sea on the levels that lie in it, nothing elsewhere.
 */
function mapEntry(rom: Uint8Array, map: Uint8Array, base: number, level: number, cellX: number, cellY: number): number {
  const col = (cellX >> 4) - 1;
  const row = (cellY >> 3) - 1;
  let word = SEA_TILE;
  if (col >= 0 && col < MAP_COLS && row >= 0 && row < MAP_ROWS) word = u16(map, base + (row * MAP_COLS + col) * 2);
  else if (!SEA_LEVELS.includes(level)) return EMPTY_CELL;
  const subX = cellX & 15;
  const subY = cellY & 7;
  let entry = 0;
  const ov = (word & 0x1f00) >> 8;
  if (ov !== 0) {
    if ((ov & 0x10) !== 0) {
      const id = (ov & 0x0f) - 1;
      if (id >= 0) {
        entry = rom16(rom, OVERLAY_TILE_TABLE + (id << 8) + (subY << 5) + ((15 - subX) << 1));
        if (entry !== 0) entry ^= 0x0800;
      }
    } else {
      const id = ov - 1;
      entry = rom16(rom, OVERLAY_TILE_TABLE + (id << 8) + (subY << 5) + (subX << 1));
    }
  }
  if (entry === 0) {
    const tile = word & 0xff;
    if ((tile & 0x80) !== 0) {
      const id = tile & 0x7f;
      entry = rom16(rom, BASE_TILE_TABLE + (id << 8) + (subY << 5) + ((15 - subX) << 1)) ^ 0x0800;
    } else {
      entry = rom16(rom, BASE_TILE_TABLE + (tile << 8) + (subY << 5) + (subX << 1));
    }
  }
  return entry | 0x8000;
}

/** `mapEntry` for the level map in work RAM now. */
export function mapCellEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  return mapEntry(rom, ram, RAM.p1Map, ram[RAM.p1MapLevel], cellX, cellY);
}

/**
 * Counts Plane A mismatches against `mapCellEntry` across the 40 x 23 playfield cells above the status
 * bar. `squares`, when given, collects the map squares they lie in.
 */
export function overlapMismatches(machine: Genesis, camX: number, camY: number, limit = MISMATCH_LIMIT, squares?: Set<number>): number {
  const vdp = machine.vdp;
  const planeA = (vdp.reg[2] & 0x38) << 10;
  const hscroll = (vdp.reg[13] & 0x3f) << 10;
  const hsA = (vdp.vram[hscroll] << 8) | vdp.vram[hscroll + 1];
  const vsA = vdp.vsram[0];
  const baseCellX = camX >> 3;
  const baseCellY = camY >> 3;
  const vdpBaseX = (-hsA >> 3) & 63;
  const vdpBaseY = (vsA >> 3) & 31;
  let bad = 0;
  for (let dy = 0; dy < FIELD_ROWS; dy++) {
    const vdpY = (vdpBaseY + dy) & 31;
    const worldY = baseCellY + dy;
    for (let dx = 0; dx < 40; dx++) {
      const vdpX = (vdpBaseX + dx) & 63;
      const at = planeA + (vdpY * 64 + vdpX) * 2;
      const got = (vdp.vram[at] << 8) | vdp.vram[at + 1];
      if (got !== mapCellEntry(machine.rom, machine.ram, baseCellX + dx, worldY)) {
        squares?.add((worldY >> 3) * 64 + ((baseCellX + dx) >> 4));
        if (++bad > limit) return bad;
      }
    }
  }
  return bad;
}

/** True when Plane A shows the level map at the camera, but for a map square or two the game is still drawing. */
function showsMap(machine: Genesis, camX: number, camY: number): boolean {
  const squares = new Set<number>();
  return overlapMismatches(machine, camX, camY, CHANGING_SQUARES * 128, squares) <= MISMATCH_LIMIT || squares.size <= CHANGING_SQUARES;
}

export class ToeJamWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  readonly topPanelSplit = STATUS_BAR_SPLIT;
  /** In the corners the bar stands on the edge of the picture, without the empty lines under it. */
  readonly bottomPanelBlank = STATUS_BAR_BLANK;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array([0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry: Int16Array;
  readonly extraTiles: Uint8Array;

  private readonly machine: Genesis;
  private readonly chooser = new SizeChooser();
  private readonly far: FarSprites;
  private on = false;
  /** The game's status bar is up, settled once a picture: at a split the game takes it away in the middle of one. */
  private bar = false;
  private level = 0;
  private readonly mapSnap = new Uint8Array(MAP_COLS * MAP_ROWS * 2);

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new FarSprites(machine.rom);
    this.extraEntry = this.far.entries;
    this.extraTiles = this.far.tiles;
  }

  get bottomPanel(): number | undefined {
    return this.panelsAtEdges && this.bar ? STATUS_BAR_HEIGHT : undefined;
  }

  beforeFrame(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer) return false;
    const play = inPlay(m);
    this.on = play;
    this.bar = playLayout(m);
    const want = play && showsMap(m, u16(m.ram, RAM.camX), u16(m.ram, RAM.camY)) ? "wide" : "console";
    const size = this.chooser.step(want, isDark(m));
    const resized = showSize(this, m, renderer, size);
    this.extraCount = 0;
    if (size !== "console" && !this.forceConsole && play) renderer.map = this;
    return resized;
  }

  /**
   * Asked as the picture's first line is drawn. The game moves its camera, its things and the chip's
   * scroll in the vertical blank just before, so this is the moment to read them: a frame starts with
   * that blank, and what is read before it belongs to the picture before.
   */
  ready(_renderer: WideRenderer): boolean {
    const m = this.machine;
    this.bar = playLayout(m);
    if (!this.on || isDark(m) || !inPlay(m)) return false;
    const camX = u16(m.ram, RAM.camX);
    const camY = u16(m.ram, RAM.camY);
    if (!showsMap(m, camX, camY)) return false;
    this.level = m.ram[RAM.p1MapLevel];
    this.mapSnap.set(m.ram.subarray(RAM.p1Map, RAM.p1Map + this.mapSnap.length));

    // Layer 0 (Plane A): island map. originX + scrollX = 0 and originY - scrollY = 0 (multiples of 8).
    this.originX[0] = camX;
    this.originY[0] = camY;
    this.scrollX[0] = -camX;
    this.scrollY[0] = camY;

    // Layer 1 (Plane B): repeating 64 x 32 parallax sky/clouds read directly from VRAM.
    const hscroll = (m.vdp.reg[13] & 0x3f) << 10;
    const hsB = u16(m.vdp.vram, hscroll + 2);
    const vsB = m.vdp.vsram[1];
    this.originX[1] = -hsB;
    this.originY[1] = vsB;
    this.scrollX[1] = hsB;
    this.scrollY[1] = vsB;

    const wide = Math.max(SCREEN_WIDTH, this.viewWidth | 0);
    const high = Math.max(SCREEN_HEIGHT, this.viewHeight | 0);
    const left = (wide - SCREEN_WIDTH) >> 1;
    const top = (high - SCREEN_HEIGHT) >> 1;
    this.far.take(m, this.level, camX, camY, left, wide - SCREEN_WIDTH - left, top, high - SCREEN_HEIGHT - top);
    this.extraCount = this.far.count;

    // Left out of the surroundings: the status bar's own sprites (11..22), which belong to the bar alone,
    // and those the game has put away just above its picture, where a tall view would show them.
    for (let i = 0; i < this.spriteSet.length; i++) {
      const out = (i >= HUD_SPRITE_FIRST && i < HUD_SPRITE_END) || this.far.listed[i] === 0;
      this.spriteSet[i] = out ? 1 : 0;
      if (out) this.spriteEntry[i * 4 + 1] = -1024;
    }
    return true;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) return mapEntry(this.machine.rom, this.mapSnap, 0, this.level, cellX, cellY);
    // Layer 1 (Plane B): repeating 64 x 32 parallax sky/clouds from VRAM.
    const vdp = this.machine.vdp;
    const planeB = (vdp.reg[4] & 0x07) << 13;
    return u16(vdp.vram, planeB + ((cellY & 31) * 64 + (cellX & 63)) * 2);
  }

  cover(): number {
    return 0;
  }
}
