// Monster World IV wide view: in play, the room drawn past the console's picture from the
// foreground and background layers in work RAM, through the renderer's "map" source. Off on
// the title, demo, dark fades and full-screen menus. Pure. Never writes the game's memory.
//
// A door that stays lit keeps the bigger picture. The game first sets the priority bit of every
// cell of plane A, then drops bit 6 of both status bytes and replaces the foreground blocks in
// work RAM while the old room is still on screen, and last redraws the console's own part of the
// plane with the new room: as a circle growing from the door (one in the back wall) or closing on
// it from the picture's corners (a door towards the screen), about a cell a frame. The camera
// does not move. So the sides are drawn from a copy of work RAM taken when the door began, and
// from the new room where the same circle has passed: its radius is read off the console's
// picture every frame, and when a growing circle has left the picture it carries on over the
// sides a cell a frame. A closing circle is first seen when it enters the picture, so the
// sides' far ends change on that frame. Every frame is checked: each visible cell must be the
// old room's or the new one's, and the new cells must lie all nearer the door than the old ones or
// all farther (the circle's centre is the game's own, wherever in the door Asha stands). The two
// rooms may differ in size. If a frame fails, or the camera moves, the picture goes back to the
// console's until the door has ended, and that door keeps the console's picture from its start
// the next time, so that no door changes the picture's size twice.
//
// Each layer's record starts at $FFC716 (plane A, foreground) and $FFC71A (plane B, background;
// +4 bytes per field): status byte (+0: $C0 active in play, $80 during door fades; bits 0-1 on
// plane B mark horizontal parallax wrap), row shift byte (+1: stride = 8 << shift blocks),
// block-map pointer long (+$0C: $FFFF0000 for plane A, $FFFF3D00 for plane B), inclusive right
// and bottom pixel bounds (+$18, +$1A, biased by $1000), and camera X/Y words (+$24, +$30,
// biased by $1000). Screen shake offsets sit at $FFC782 and $FFC784.
// Each 16x16 block word holds a 10-bit index into the 4-tile metatile table at $FF4000 and
// bit 15 as the VDP priority bit. The top 32 lines (4 window rows) hold the status bar:
// hearts on the left (columns 0-16, 136 px) and Life Drops + gold on the right (columns 17-31).

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { PLANE_CELLS, SCREEN_HEIGHT } from "../../machine/src/render.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";

/** Grow on a fade or after half a second of matching play. */
const GROW_AFTER = 30;
/** Camera and room bounds are biased by this origin in pixel space. */
const CAMERA_ORIGIN = 0x1000;
/** Metatile table in work RAM: 4 name-table words (8 bytes) per 16x16 block. */
const METATILES = 0x4000;
/** Top status bar height in pixels (4 rows of 8-pixel cells). */
export const HUD_LINES = 32;
/** Column boundary in pixels between Hearts (left, 17 cells) and Life Drops + Gold (right, 15 cells). */
export const HUD_SPLIT = 136;

function signed(n: number): number {
  return n & 0x8000 ? n - 0x10000 : n;
}

function vramWord(vram: Uint8Array, at: number): number {
  return (vram[at] << 8) | vram[at + 1];
}

interface LayerInfo {
  base: number;
  stride: number;
  right: number;
  bottom: number;
  widthCells: number;
  heightCells: number;
  wraps: boolean;
  camX: number;
  camY: number;
}

/** True when a layer's record can be read. `away`: also while the layer is out of play during a door (status bit 6 clear). */
function usable(ram: Uint8Array, layer: number, away: boolean): boolean {
  const off = layer * 4;
  const status = ram[0xc716 + off];
  if (away ? (status & 0x80) === 0 : (status & 0xc0) !== 0xc0) return false;
  const shift = ram[0xc717 + off];
  if (shift > 7 || ram[0xc723 + off] !== 0xff) return false;
  const right = u16(ram, 0xc72e + off) - CAMERA_ORIGIN;
  const bottom = u16(ram, 0xc730 + off) - CAMERA_ORIGIN;
  if (right < 0 || bottom < 0) return false;
  const stride = 8 << shift;
  return (right >> 4) + 1 <= stride && stride * ((bottom >> 4) + 1) <= 8192;
}

/** Decode one layer's active record (0 = plane A foreground, 1 = plane B background). `away` as in `usable`. */
export function layerInfo(ram: Uint8Array, layer: number, away = false): LayerInfo | null {
  if (!usable(ram, layer, away)) return null;
  const off = layer * 4;
  const right = u16(ram, 0xc72e + off) - CAMERA_ORIGIN;
  const bottom = u16(ram, 0xc730 + off) - CAMERA_ORIGIN;
  const shakeX = layer === 0 ? signed(u16(ram, 0xc782)) : 0;
  const shakeY = layer === 0 ? signed(u16(ram, 0xc784)) : 0;
  return {
    base: u16(ram, 0xc724 + off),
    stride: 8 << ram[0xc717 + off],
    right,
    bottom,
    widthCells: ((right >> 4) + 1) * 2,
    heightCells: ((bottom >> 4) + 1) * 2,
    wraps: layer === 1 && (ram[0xc716 + off] & 3) !== 0,
    camX: u16(ram, 0xc73a + off) - CAMERA_ORIGIN + shakeX,
    camY: u16(ram, 0xc746 + off) - CAMERA_ORIGIN + shakeY,
  };
}

/**
 * One 8x8 name-table entry from the layer's block map in work RAM. Called for thousands of cells a frame, so it reads
 * the record's fields itself and makes no `LayerInfo`.
 */
export function layerEntry(ram: Uint8Array, layer: number, cellX: number, cellY: number, away = false): number {
  if (!usable(ram, layer, away)) return 0;
  const off = layer * 4;
  const right = u16(ram, 0xc72e + off) - CAMERA_ORIGIN;
  const bottom = u16(ram, 0xc730 + off) - CAMERA_ORIGIN;
  let cx = cellX;
  if (layer === 1 && (ram[0xc716 + off] & 3) !== 0) {
    const width = ((right >> 4) + 1) * 2;
    cx = ((cx % width) + width) % width;
  }
  const px = Math.max(0, Math.min(right, cx * 8));
  const py = Math.max(0, Math.min(bottom, cellY * 8));
  const block = (py >> 4) * (8 << ram[0xc717 + off]) + (px >> 4);
  const blk = u16(ram, (u16(ram, 0xc724 + off) + block * 2) & 0xffff);
  const pri = blk & 0x8000;
  const idx = blk & 0x03ff;
  const subX = (px >> 3) & 1;
  const subY = (py >> 3) & 1;
  return u16(ram, METATILES + (idx << 3) + subY * 4 + subX * 2) | pri;
}

/**
 * The far layer's most common entry in its top cell row (its plain sky): drawn above the layer's
 * top, where the console's status bar hides the picture, instead of the top row repeated.
 */
export function skyEntry(ram: Uint8Array, away = false): number {
  const info = layerInfo(ram, 1, away);
  if (!info) return 0;
  const count = new Map<number, number>();
  let best = 0;
  let most = 0;
  for (let x = 0; x < info.widthCells; x++) {
    const entry = layerEntry(ram, 1, x, 0, away);
    const n = (count.get(entry) ?? 0) + 1;
    count.set(entry, n);
    if (n > most) {
      most = n;
      best = entry;
    }
  }
  return best;
}

/** True when an entry's tile has no transparent pixel. */
export function solidTile(vram: Uint8Array, entry: number): boolean {
  const at = (entry & 0x7ff) << 5;
  for (let i = 0; i < 32; i++) {
    const b = vram[at + i];
    if ((b & 0xf0) === 0 || (b & 0x0f) === 0) return false;
  }
  return true;
}

/** True when a foreground cell lies past the room's side walls or below its floor. */
export function outsideRoom(ram: Uint8Array, cellX: number, cellY: number, away = false): boolean {
  if (!usable(ram, 0, away)) return true;
  const wide = ((u16(ram, 0xc72e) - CAMERA_ORIGIN) >> 4) + 1;
  const high = ((u16(ram, 0xc730) - CAMERA_ORIGIN) >> 4) + 1;
  return cellX < 0 || cellX >= wide * 2 || cellY >= high * 2;
}

/** Origin and matching VDP scroll for one layer, by its record in `ram` (the game's own, or a copy of it). */
function viewOrigin(
  machine: Genesis,
  layer: number,
  away = false,
  ram: Uint8Array = machine.ram,
): { x: number; y: number; scroll: number; vs: number } | null {
  const info = layerInfo(ram, layer, away);
  if (!info) return null;
  const reg = machine.vdp.reg;
  const sizeX = PLANE_CELLS[reg[16] & 3] * 8;
  const sizeY = PLANE_CELLS[(reg[16] >> 4) & 3] * 8;
  if (info.wraps) {
    return { x: 0, y: info.camY, scroll: 0, vs: info.camY & (sizeY - 1) };
  }
  return {
    x: info.camX,
    y: info.camY,
    scroll: -info.camX & (sizeX - 1),
    vs: info.camY & (sizeY - 1),
  };
}

/**
 * Count cells in the console's visible playfield (below the window) that disagree with
 * our RAM block-map reader. Works with per-line horizontal scroll (reg 11 = 3).
 */
export function planeMismatches(machine: Genesis, layer: number, limit = 1): number {
  return planeDiffers(machine, layer, limit, machine.ram, false, false, 0xffff);
}

/**
 * As planeMismatches, against the block map in `ram` (the game's own, or a copy of it). `door`:
 * the camera is read although a door has the layer out of play. `away`: the same for the layer's
 * record in `ram`. Only the bits of `mask` are compared (without the priority bit: the picture,
 * whichever way the door has set that bit). `place`: where the camera is read, the machine's own
 * record unless a copy is given.
 */
function planeDiffers(
  machine: Genesis,
  layer: number,
  limit: number,
  ram: Uint8Array,
  door: boolean,
  away: boolean,
  mask: number,
  place: Uint8Array = machine.ram,
): number {
  const at = viewOrigin(machine, layer, door, place);
  if (!at) return limit;
  const vdp = machine.vdp;
  const reg = vdp.reg;
  const cols = reg[12] & 1 ? 40 : 32;
  const rows = reg[1] & 8 ? 30 : 28;
  const winRows = reg[17] === 0 && reg[18] < 0x80 ? reg[18] & 0x1f : 0;
  if (winRows >= rows - 4) return limit;
  const planeW = PLANE_CELLS[reg[16] & 3];
  const planeH = PLANE_CELLS[(reg[16] >> 4) & 3];
  const sizeX = planeW * 8;
  const sizeY = planeH * 8;
  const maskX = sizeX - 1;
  const maskY = sizeY - 1;
  const nameTable = layer ? (reg[4] & 0x07) << 13 : (reg[2] & 0x38) << 10;
  const hMode = reg[11] & 3;
  const hBase = (reg[13] & 0x3f) << 10;
  const vScroll = vdp.vsram[layer] & 0x3ff;
  const oy = at.y + (((vScroll - at.vs + (sizeY >> 1)) & maskY) - (sizeY >> 1));
  let bad = 0;
  const yStart = vScroll & 7 ? winRows + 1 : winRows;
  const yEnd = vScroll & 7 ? rows - 1 : rows;
  for (let ty = yStart; ty < yEnd; ty++) {
    const line = ty * 8;
    const hRow = hMode === 0 ? 0 : hMode === 3 ? line : line & ~7;
    const hScroll = vramWord(vdp.vram, hBase + hRow * 4 + layer * 2) & 0x3ff;
    const ox = at.x + (((at.scroll - hScroll + (sizeX >> 1)) & maskX) - (sizeX >> 1));
    const xStart = -hScroll & 7 ? 1 : 0;
    const xEnd = -hScroll & 7 ? cols - 1 : cols;
    const cellY = (oy + line) >> 3;
    const py = ((line + vScroll) & maskY) >> 3;
    const rowBase = nameTable + py * planeW * 2;
    for (let tx = xStart; tx < xEnd; tx++) {
      const px = ((tx * 8 - hScroll) & maskX) >> 3;
      const actual = vramWord(vdp.vram, rowBase + px * 2);
      const expected = layerEntry(ram, layer, (ox + tx * 8) >> 3, cellY, away);
      if (((actual ^ expected) & mask) !== 0 && ++bad >= limit) return bad;
    }
  }
  return bad;
}

/** True on a screen that can be play: not interlaced, not the demonstration, no window over the whole picture. */
function playScreen(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[12] & 6) !== 0) return false;
  if ((reg[11] & 4) !== 0) return false;
  if (machine.ram[0x96c1] !== 0) return false;
  return !(reg[17] === 0 && reg[18] < 0x80 && (reg[18] & 0x1f) >= 24);
}

/** True while the game is in active play and our foreground reader matches plane A. */
export function inPlay(machine: Genesis): boolean {
  if (!playScreen(machine)) return false;
  if (machine.ram[0xc716] !== 0xc0) return false;
  return planeMismatches(machine, 0, 1) === 0;
}

/** The record's fields that say where a layer is looked at: a door keeps them, whatever the size of the room behind it. */
function samePlace(a: LayerInfo | null, b: LayerInfo | null): boolean {
  return !!a && !!b && a.base === b.base && a.camX === b.camX && a.camY === b.camY;
}

/** A door under way: the room being left, and how far the new one has got at the sides. */
interface Door {
  /** Work RAM as it was when the door began: the old room's blocks and both layers' records. */
  old: Uint8Array;
  /** The machine's frame count at the next look; another count means a loaded state or a rewind. */
  frame: number;
  /** The centre of the game's wipe, in cells: the door's own, wherever in it Asha stands. */
  x: number;
  y: number;
  /** 0 while the console's picture shows only the old room; 1 once the new room grows from the door, -1 once it closes on it. */
  wipe: number;
  /** The wipe's radius in cells: the new room is inside it (growing) or outside it (closing). */
  radius: number;
  /** Free play is back: only the sides beyond a growing wipe still show the old room. */
  resumed: boolean;
  /** Which room the far layer is drawn from. */
  far: Uint8Array | null;
  /** By cell row (low six bits): $8000 where the game has changed the priority bit of the old room's cells in that row. */
  priority: Uint16Array;
  /** Where the console's picture lies in plane A, for reading a cell of it. */
  ox: number;
  oy: number;
  /** Which door this is: the room it leads to and the cell it was taken from. */
  key: string;
}
/** Cells a frame by which the new room spreads over the sides once the console's picture is all new: the game's own rate at the door. */
const SPREAD = 1;
/**
 * Cells by which old and new cells may overlap in distance from the wipe's centre (measured: under
 * one and a half, by the door's own cells at the end of a closing wipe).
 */
const RAGGED = 2;

/** True for the game's top-bar masking sprites or HUD icon sprites that move with the corner bar. */
function isTopBarSprite(vram: Uint8Array, at: number): boolean {
  const y = (vramWord(vram, at) & 0x3ff) - 128;
  const x = (vramWord(vram, at + 6) & 0x3ff) - 128;
  const sz = vram[at + 2] & 0x0f;
  const attr = vramWord(vram, at + 4);
  // Masking pair behind the status bar: attribute 0, 1x4 cells, at screen x = -128 or -118, y = 0.
  if (attr === 0 && sz === 3 && y === 0 && (x === -128 || x === -118)) return true;
  // Dummy spacer sprite at (128, 0) with attribute 0.
  if (attr === 0 && sz === 0 && y === 0 && x === 128) return true;
  // High-priority Life Drop and Gold icon sprites sitting inside the right side of the top bar.
  if ((attr & 0x8000) !== 0 && y >= 0 && y < HUD_LINES && x >= HUD_SPLIT) return true;
  return false;
}

export class MonsterWorld4WideView implements WideViewRules, MapSource {
  viewWidth = 256;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  topPanel = 0;
  readonly topPanelSplit = HUD_SPLIT;
  /** The three grey panels float over the room: the black round them shows the map. */
  readonly topPanelFloat = true;
  topPanelInMiddle = false;
  topPanelBelow = 0;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private far = false;
  /** The far layer is read although a door still has it out of play (its status lags the foreground's by two frames). */
  private farAway = false;
  private sky = 0;
  private door: Door | null = null;
  /**
   * Doors whose frames could not all be checked: the picture went back to the console's part of
   * the way through. Such a door keeps the console's picture from its start the next time, so
   * that it changes size once and not in the middle of the wipe.
   */
  private readonly unsure = new Set<string>();
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  /** Black past the room's walls and below its floor: in a door, those of the room shown at that cell. */
  cover(cellX: number, cellY: number): number {
    const door = this.door;
    if (!door) return outsideRoom(this.machine.ram, cellX, cellY) ? 1 : 0;
    const passed = this.wipePassed(door, cellX, cellY < 0 ? 0 : cellY) || this.pastNewWall(door, cellX, cellY);
    return outsideRoom(passed ? this.machine.ram : door.old, cellX, cellY, passed) ? 1 : 0;
  }

  /** A state was put into the machine: a door that was under way belongs to another moment. */
  stateLoad(_text: string | null): void {
    this.door = null;
  }

  ready(): boolean {
    this.hideTopBarSprites();
    return this.on;
  }

  /**
   * With the status bar in the top corners, hide its masking sprites and right-side icon sprites
   * from the map's middle pass so they do not cut or duplicate across the open top gap. The
   * console's own lines keep them so the corner panels copy them whole.
   */
  private hideTopBarSprites(): void {
    this.spriteSet.fill(0);
    if (!this.on || this.topPanel === 0 || this.topPanelInMiddle) return;
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7f) << 9;
    let index = 0;
    for (let n = 0; n < 64; n++) {
      const at = table + index * 8;
      if (isTopBarSprite(vdp.vram, at)) {
        this.spriteSet[index] = 1;
        this.spriteEntry.set([0, -4096, 3, 0], index * 4);
      }
      index = vdp.vram[at + 3] & 0x7f;
      if (index === 0 || index >= 64) break;
    }
  }

  /** Layer 0 is the room. Layer 1 is the far layer while it agrees with plane B. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer !== 0 && !this.far) return 0;
    if (layer !== 0 && cellY < 0) return this.sky;
    const door = this.door;
    if (door && layer !== 0) return layerEntry(door.far ?? this.machine.ram, 1, cellX, cellY, true);
    const entry = door ? this.doorCell(door, cellX, cellY) : layerEntry(this.machine.ram, layer, cellX, cellY, layer !== 0 && this.farAway);
    // Above the room's top, only solid tiles (a ceiling) repeat; see-through ones (stars) let the sky show.
    if (cellY < 0 && this.far && !solidTile(this.machine.vdp.vram, entry)) return 0;
    return entry;
  }

  /** One cell of plane A as video memory has it, or -1 for a cell that is not on the console's picture. */
  private planeCell(door: Door, cellX: number, cellY: number): number {
    const vdp = this.machine.vdp;
    const reg = vdp.reg;
    const x = cellX * 8 - door.ox;
    const line = cellY * 8 - door.oy;
    if (x <= -8 || line <= -8 || x >= (reg[12] & 1 ? 320 : 256) || line >= (reg[1] & 8 ? 240 : SCREEN_HEIGHT)) return -1;
    const planeW = PLANE_CELLS[reg[16] & 3];
    const planeH = PLANE_CELLS[(reg[16] >> 4) & 3];
    const hMode = reg[11] & 3;
    const row = line < 0 ? 0 : line;
    const hRow = hMode === 0 ? 0 : hMode === 3 ? row : row & ~7;
    const hScroll = vramWord(vdp.vram, ((reg[13] & 0x3f) << 10) + hRow * 4) & 0x3ff;
    const px = ((x - hScroll) & (planeW * 8 - 1)) >> 3;
    const py = ((line + (vdp.vsram[0] & 0x3ff)) & (planeH * 8 - 1)) >> 3;
    return vramWord(vdp.vram, ((reg[2] & 0x38) << 10) + (py * planeW + px) * 2);
  }

  /** During a door: true for a cell past the console's picture where the new room is shown already. */
  private wipePassed(door: Door, cellX: number, row: number): boolean {
    const far = Math.hypot(cellX - door.x, row - door.y);
    return door.wipe > 0 ? far <= door.radius : door.wipe < 0 && far > door.radius;
  }

  /**
   * During a door into a smaller room: true past that room's wall or floor from the moment a growing
   * circle reaches it. All turns black there at once, where the circle alone would leave a strip of
   * the old room beyond a black gap. The console's picture ends before that wall.
   */
  private pastNewWall(door: Door, cellX: number, cellY: number): boolean {
    if (door.wipe <= 0) return false;
    const room = layerInfo(this.machine.ram, 0, true);
    if (!room) return false;
    return (
      (cellX >= room.widthCells && door.radius >= room.widthCells - door.x) ||
      (cellY >= room.heightCells && door.radius >= room.heightCells - door.y)
    );
  }

  /** During a door: a foreground cell as the console shows it, or as it would show it past its edges. */
  private doorCell(door: Door, cellX: number, cellY: number): number {
    const ram = this.machine.ram;
    const row = cellY < 0 ? 0 : cellY;
    const shown = door.resumed ? -1 : this.planeCell(door, cellX, row);
    if (shown >= 0 && cellY >= 0) return shown;
    const fresh = layerEntry(ram, 0, cellX, cellY, true);
    const stale = layerEntry(door.old, 0, cellX, cellY);
    if (fresh === stale) return fresh;
    let isNew: boolean;
    if (shown >= 0) isNew = ((shown ^ layerEntry(ram, 0, cellX, row, true)) & 0x7fff) === 0;
    else isNew = this.wipePassed(door, cellX, row);
    return isNew ? fresh : stale ^ door.priority[row & 63];
  }

  /** Was wide a frame ago and is not in play now: true when that is a door beginning, with the old room still whole in memory. */
  private beginDoor(): boolean {
    const m = this.machine;
    if (!playScreen(m) || m.ram[0xc716] !== 0xc0) return false;
    if (planeDiffers(m, 0, 1, m.ram, false, false, 0x7fff) !== 0) return false;
    const x = (u16(m.ram, 0xa122) - CAMERA_ORIGIN) >> 3;
    const y = (u16(m.ram, 0xa226) - CAMERA_ORIGIN) >> 3;
    const key = `${u16(m.ram, 0xcbb2)}/${u16(m.ram, 0xcbb4)}/${x}/${y}`;
    if (this.unsure.has(key)) return false;
    this.door = {
      old: m.ram.slice(),
      frame: m.frame,
      x: 0,
      y: 0,
      wipe: 0,
      radius: 0,
      resumed: false,
      far: null,
      priority: new Uint16Array(64),
      ox: 0,
      oy: 0,
      key,
    };
    return true;
  }

  /**
   * One frame of a door. False ends the door, and the picture goes back to the console's: on a
   * loaded state or a rewind, when another door or a talk begins before the last wipe has crossed
   * the sides, and on a frame that cannot be checked (that door is then remembered).
   */
  private followDoor(door: Door, plain: boolean): boolean {
    if (this.machine.frame !== door.frame) return false;
    if (door.resumed && !plain) return false;
    if (this.checkDoor(door, plain)) return true;
    this.unsure.add(door.key);
    return false;
  }

  /**
   * Checks that the console's picture is made of the two rooms only and says how far the new one
   * has got.
   */
  private checkDoor(door: Door, plain: boolean): boolean {
    const m = this.machine;
    door.frame = m.frame + 1;
    const vdp = m.vdp;
    const reg = vdp.reg;
    const cols = reg[12] & 1 ? 40 : 32;
    const rows = reg[1] & 8 ? 30 : 28;
    if (!plain && !door.resumed) {
      // The game's own centre, in pixels: the corner where four cells meet, so half a cell from the middle of each.
      door.x = ((u16(m.ram, 0xcc4a) - CAMERA_ORIGIN) >> 3) - 0.5;
      door.y = ((u16(m.ram, 0xcc4c) - CAMERA_ORIGIN) >> 3) - 0.5;
    }
    // The farthest a picture of that place and size reaches from the door, in cells.
    const reach = (px: number, py: number, wide: number, high: number) =>
      Math.hypot(
        Math.max(Math.abs(Math.floor(px / 8) - door.x), Math.abs(Math.ceil((px + wide) / 8) - door.x)),
        Math.max(Math.abs(Math.floor(py / 8) - door.y), Math.abs(Math.ceil((py + high) / 8) - door.y)),
      );
    if (plain || door.resumed) {
      // Free play again: the console's picture is the new room's. A growing wipe goes on to the bigger picture's corners.
      door.resumed = true;
      door.far = null;
      door.radius += SPREAD;
      const marginX = Math.max(0, this.viewWidth - cols * 8 + 1) >> 1;
      const marginY = Math.max(0, this.viewHeight - rows * 8 + 1) >> 1;
      if (
        door.wipe <= 0 ||
        door.radius >= reach(this.originX[0] - marginX, this.originY[0] - marginY, this.viewWidth + 1, this.viewHeight + 1)
      )
        this.door = null;
      return true;
    }
    if (!playScreen(m)) return false;
    const now = layerInfo(m.ram, 0, true);
    if (!samePlace(now, layerInfo(door.old, 0))) return false;
    const at = viewOrigin(m, 0, true)!;
    const winRows = reg[17] === 0 && reg[18] < 0x80 ? reg[18] & 0x1f : 0;
    const planeW = PLANE_CELLS[reg[16] & 3];
    const planeH = PLANE_CELLS[(reg[16] >> 4) & 3];
    const sizeX = planeW * 8;
    const sizeY = planeH * 8;
    const nameTable = (reg[2] & 0x38) << 10;
    const hMode = reg[11] & 3;
    const hBase = (reg[13] & 0x3f) << 10;
    const vScroll = vdp.vsram[0] & 0x3ff;
    const oy = at.y + (((vScroll - at.vs + (sizeY >> 1)) & (sizeY - 1)) - (sizeY >> 1));
    door.priority.fill(0);
    // Each cell that differs between the rooms, by its distance from the door (the wipe is a circle).
    let oldNear = 1 << 20;
    let oldFar = -1;
    let newNear = 1 << 20;
    let newFar = -1;
    let x0 = 0;
    for (let ty = winRows; ty < rows; ty++) {
      const line = ty * 8;
      const hRow = hMode === 0 ? 0 : hMode === 3 ? line : line & ~7;
      const hScroll = vramWord(vdp.vram, hBase + hRow * 4) & 0x3ff;
      const ox = at.x + (((at.scroll - hScroll + (sizeX >> 1)) & (sizeX - 1)) - (sizeX >> 1));
      if (ty === winRows) x0 = ox;
      else if (ox !== x0) return false;
      const cellY = (oy + line) >> 3;
      const rowBase = nameTable + (((line + vScroll) & (sizeY - 1)) >> 3) * planeW * 2;
      let known = false;
      for (let tx = 0; tx < cols; tx++) {
        const actual = vramWord(vdp.vram, rowBase + (((tx * 8 - hScroll) & (sizeX - 1)) >> 3) * 2);
        const cellX = (ox + tx * 8) >> 3;
        const stale = layerEntry(door.old, 0, cellX, cellY);
        const fresh = layerEntry(m.ram, 0, cellX, cellY, true);
        const isOld = ((actual ^ stale) & 0x7fff) === 0;
        if (isOld && !known) {
          door.priority[cellY & 63] = (actual ^ stale) & 0x8000;
          known = true;
        }
        if (!isOld && ((actual ^ fresh) & 0x7fff) !== 0) return false;
        if (((stale ^ fresh) & 0x7fff) === 0) continue;
        const far = Math.hypot(cellX - door.x, cellY - door.y);
        if (isOld) {
          if (far < oldNear) oldNear = far;
          if (far > oldFar) oldFar = far;
        } else {
          if (far < newNear) newNear = far;
          if (far > newFar) newFar = far;
        }
      }
    }
    door.ox = x0;
    door.oy = oy;
    // The far layer: the old room's from the copy while plane B shows it (on the frame the status
    // bytes change, the game's own record reads without its wrap bits for the first lines of the
    // picture), else the game's own when plane B shows that, else no door.
    door.far = null;
    if (layerInfo(m.ram, 1, true)) {
      if (
        samePlace(layerInfo(m.ram, 1, true), layerInfo(door.old, 1)) &&
        planeDiffers(m, 1, 1, door.old, false, false, 0xffff, door.old) === 0
      )
        door.far = door.old;
      else if (planeDiffers(m, 1, 1, m.ram, true, true, 0xffff) !== 0) return false;
    }
    if (oldFar < 0) {
      // Nothing of the old room is on the console's picture. A closing wipe has ended. A growing
      // one goes on outwards, and so does a change seen whole at once, from the picture's corners.
      // Where the rooms do not differ yet (before the blocks are replaced, which happens in the
      // middle of a frame) the sides stay with the copy.
      if (door.wipe < 0) door.radius = -1;
      else if (door.wipe > 0) door.radius += SPREAD;
      else if (newFar >= 0) {
        door.wipe = 1;
        door.radius = reach(x0, oy, cols * 8, rows * 8);
      }
    } else if (newFar < 0) door.wipe = 0;
    else if (oldFar <= newNear + RAGGED) {
      door.wipe = -1;
      door.radius = oldFar;
    } else if (newFar <= oldNear + RAGGED) {
      door.wipe = 1;
      door.radius = newFar;
    } else return false;
    return true;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const reg = this.machine.vdp.reg;
    const pictureW = reg[12] & 1 ? 320 : 256;
    const pictureH = reg[1] & 8 ? 240 : SCREEN_HEIGHT;
    const want = !this.forceConsole && (this.viewWidth > pictureW || this.viewHeight > pictureH);
    const display = (reg[1] & 0x40) !== 0;
    const plain = want && display && inPlay(this.machine);
    let good = plain;
    if (this.door) {
      good = this.on && want && display && this.followDoor(this.door, plain);
      if (!good) this.door = null;
    }
    // Was wide and is out of play: a door beginning (also straight after the last one), or a reason to go back to the console's picture.
    if (!this.door && this.on && !plain && want && display && this.beginDoor()) good = this.followDoor(this.door!, false);
    if (!good) this.door = null;
    if (!good) {
      this.on = false;
      this.waited = want && !display && isDark(this.machine) ? GROW_AFTER : 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) {
      return renderer.setView(0, 0, 0, 0);
    }
    this.place();
    const rows = reg[17] === 0 && reg[18] >= 4 && reg[18] < 0x80 ? reg[18] & 0x1f : 0;
    this.topPanelInMiddle = !this.panelsAtEdges;
    this.topPanel = this.topPanelInMiddle ? rows << 3 : rows >= HUD_LINES >> 3 ? HUD_LINES : 0;
    this.topPanelBelow = this.topPanelInMiddle || rows < HUD_LINES >> 3 ? 0 : (rows << 3) - HUD_LINES;
    const w = Math.max(0, this.viewWidth - pictureW);
    const h = Math.max(0, this.viewHeight - pictureH);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  private place(): void {
    const away = !!this.door;
    const ram = this.machine.ram;
    // After a door the far layer comes back into play two frames after the room: it is drawn
    // meanwhile too, checked against plane B like on any other frame.
    this.farAway = away || (ram[0xc71a] & 0xc0) === 0x80;
    for (let layer = 0; layer < 2; layer++) {
      const from = layer && this.door?.far ? this.door.far : ram;
      const at = viewOrigin(this.machine, layer, layer ? this.farAway : away, from) ?? viewOrigin(this.machine, 0, away);
      if (!at) continue;
      this.originX[layer] = at.x;
      this.originY[layer] = at.y;
      this.scrollX[layer] = at.scroll;
      this.scrollY[layer] = at.vs;
    }
    if (away) {
      // followDoor has checked plane B against the room it is drawn from.
      const from = this.door!.far ?? ram;
      this.far = layerInfo(from, 1, true) !== null;
      this.sky = this.far ? skyEntry(from, true) : 0;
      return;
    }
    this.far =
      viewOrigin(this.machine, 1, this.farAway) !== null && planeDiffers(this.machine, 1, 1, ram, this.farAway, this.farAway, 0xffff) === 0;
    this.sky = this.far ? skyEntry(ram, this.farAway) : 0;
  }
}

export function wideView(machine: Genesis): MonsterWorld4WideView {
  return new MonsterWorld4WideView(machine);
}
