// Landstalker's wide view: in play, the current room drawn past the console's picture from the
// two block grids in work RAM, through the renderer's "map" source. Off on the title, in the
// demo and in the menus, and while the picture is not this room. Pure. Never writes the game's
// memory.
//
// Addresses are the public disassembly's (LandstalkerCentral/LSUSDISASM, lsconst.asm and
// mapengine.asm) and the placement is the public editor's (lordmir/landstalker_editor, the isometric
// block position), confirmed here against the console's own planes.
//
//   room number, one word, at $FF1204 (the first room reached is 139, the next 140);
//   the block camera, one byte each, at $FF1124 and $FF1125, and the nametable cursor at $FF1184;
//   the foreground grid at $FF7C02 and the background grid at $FFA6CA, each 74 by 74 words,
//   row by row, low address first; a word's low 10 bits pick a block;
//   the blocks at $FF5C02, 8 bytes each, four name-table words in order top-left, top-right,
//   bottom-left, bottom-right.
// The background sits two tiles to the right of the foreground. Of two blocks that cover one
// tile, the one further down the diagonal is in front. The camera words at $FF0100 and $FF0500
// are the game's own copy of the scroll; the planes were read with the chip's scroll.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { u16 as word } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { STRIP, STRIP_EMPTY, STRIP_IN_PLAY, jumpShadow } from "./status.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of the room in a row. */
const GROW_AFTER = 60;
const GRID = 74;
/** The game refreshes the picture in strips, so a room can disagree by a strip and still be that
 * room. A room change disagrees by far more (seen in two rooms). */
const REDRAW_LIMIT = 3 * 40;

export const ROOM = 0x1204;
const CAMERA_X = 0x1124;
const CAMERA_Y = 0x1125;
const CURSOR = 0x1184;
const FOREGROUND = 0x7c02;
const BACKGROUND = 0xa6ca;
const BLOCKS = 0x5c02;
/** The cursor word indexes this table; the result indexes the one below. Both are constant. */
const CURSOR_TABLE = 0xb77e;
const CELL_TABLE = 0xa77e;

interface Placement {
  hs: number;
  vs: number;
  addX: number;
  addY: number;
}

/** The scroll the chip is using, and where the room's grid sits in that scroll's tiles. */
function placement(machine: Genesis): Placement {
  const v = machine.vdp;
  const table = (v.reg[13] & 0x3f) << 10;
  const hs = word(v.vram, table) & 0x3ff;
  const vs10 = v.vsram[0] & 0x3ff;
  const vs = vs10 >= 512 ? vs10 - 1024 : vs10;
  const gx = machine.ram[CAMERA_X] - 11;
  const gy = machine.ram[CAMERA_Y];
  const index = word(machine.ram, CURSOR);
  const cursor = word(machine.rom, CURSOR_TABLE + index * 2);
  const off = (word(machine.rom, CELL_TABLE + cursor * 8) & 0x3fff) >> 1;
  const col = off & 63;
  const row = (off >> 6) & 31;
  let sx = 0;
  for (let s = -8; s < 48; s++)
    if (((s * 8 - hs) & 511) >> 3 === col) {
      sx = s;
      break;
    }
  let sy = 0;
  for (let s = -8; s < 40; s++)
    if (((s * 8 + vs) & 255) >> 3 === row) {
      sy = s;
      break;
    }
  return {
    hs,
    vs,
    addX: ((hs + sx * 8) >> 3) - (gx - gy) * 2,
    addY: ((vs + sy * 8) >> 3) - (gx + gy),
  };
}

/**
 * The block index drawn at world tile (wx, wy) of a layer, or 0 where the grid has none, with the tile's place in the
 * block (0 to 3) above its ten bits. The background layer is the one two tiles to the right. A block is two tiles
 * square, and only one can hold a given tile: `tx`, its column in the block, is the parity of the tile's x, and `ty`,
 * its row, the parity of half that x plus the tile's y.
 */
function blockAt(machine: Genesis, layer: number, wx: number, wy: number, place: Placement): number {
  const dx = wx - place.addX - (layer === 0 ? 0 : 2);
  const tx = dx & 1;
  const half = (dx - tx) >> 1;
  const down = wy - place.addY;
  const ty = (half + down) & 1;
  const gx = (down - ty + half) >> 1;
  const gy = (down - ty - half) >> 1;
  if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID) return 0;
  const index = word(machine.ram, (layer === 0 ? FOREGROUND : BACKGROUND) + (gy * GRID + gx) * 2) & 0x3ff;
  return index === 0 ? 0 : index | ((tx + ty * 2) << 10);
}

function entry(machine: Genesis, index: number, sub: number): number {
  return word(machine.ram, BLOCKS + index * 8 + sub * 2);
}

/**
 * The name-table word at screen cell (sx, sy) of a layer. Where the room has nothing it is
 * block 0's word, which is 0 in most rooms but $8800 (pattern 0 with the priority bit) in some:
 * the dark cave of room 141 is drawn that way, and with 0 here every empty cell disagreed.
 */
function roomEntry(machine: Genesis, layer: number, sx: number, sy: number, place: Placement): number {
  const hs = layer === 0 ? place.hs : word(machine.vdp.vram, ((machine.vdp.reg[13] & 0x3f) << 10) + 2) & 0x3ff;
  const vs10 = machine.vdp.vsram[layer] & 0x3ff;
  const vs = layer === 0 ? place.vs : vs10 >= 512 ? vs10 - 1024 : vs10;
  const wx = (hs + sx * 8) >> 3;
  const wy = (vs + sy * 8) >> 3;
  const block = blockAt(machine, layer, wx, wy, place);
  return entry(machine, block & 0x3ff, block >> 10);
}

function planeWord(machine: Genesis, layer: number, sx: number, sy: number, place: Placement): number {
  const v = machine.vdp;
  const base = layer === 0 ? (v.reg[2] & 0x38) << 10 : (v.reg[4] & 0x07) << 13;
  const hs = layer === 0 ? place.hs : word(v.vram, ((v.reg[13] & 0x3f) << 10) + 2) & 0x3ff;
  const vs = v.vsram[layer] & 0x3ff;
  const col = ((sx * 8 - hs) & 511) >> 3;
  const row = ((sy * 8 + vs) & 255) >> 3;
  return word(v.vram, base + (row * 64 + col) * 2);
}

/**
 * How many of plane A's cells on the console's picture differ from the room. The picture is 40
 * by 28 cells. A screen the room is not on (the title, a menu, a room change) disagrees in the
 * hundreds; the strip the game is redrawing disagrees in under three rows.
 */
export function contradictions(machine: Genesis): number {
  const place = placement(machine);
  let bad = 0;
  for (let sy = 0; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      if (roomEntry(machine, 0, sx, sy, place) !== planeWord(machine, 0, sx, sy, place)) bad++;
    }
  }
  return bad;
}

/** Play, in a room, with the picture showing that room. False on the title, in the demo and the menus. */
export function inPlay(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[11] & 7) !== 0) return false;
  if ((reg[12] & 1) === 0) return false;
  if ((reg[16] & 0x33) !== 1) return false;
  if (word(machine.ram, ROOM) === 0) return false;
  return contradictions(machine) < REDRAW_LIMIT;
}

/**
 * Whether the window's first three rows are one and the same tile all over: the opening keeps the
 * status strip like that, a plain black bar, and so it stays under the talk there.
 */
function emptyStrip(machine: Genesis): boolean {
  const { reg, vram } = machine.vdp;
  if (word(machine.ram, STRIP) !== STRIP_EMPTY || (reg[18] & 0x1f) < 3) return false;
  const base = (reg[3] & 0x3c) << 10;
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 40; col++) if (word(vram, base + (row * 64 + col) * 2) !== STRIP_EMPTY) return false;
  return true;
}

export class LandstalkerWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  readonly movesPanels = true;
  panelsAtEdges = false;
  topPanel = 0;
  // The hearts and gold share a continuous frame. Keep the strip intact.
  readonly topPanelSplit = SCREEN_WIDTH;
  // The strip is a 296 x 18 framed bar on black: the black outside the frame shows the room.
  readonly topPanelFloat = true;
  // In play the game turns the display off from line 186 (its line interrupt at 184) to load
  // graphics, which leaves a black band under the room: the room's own map is drawn there.
  readonly blankBandFrom = 186;
  /** A picture aid, off unless chosen: the player draws its mark on its own layer, never into the game's picture. */
  readonly aid = {
    id: "jump-shadow",
    label: "Jump shadow",
    normal: "Original",
    changed: "Diamond",
    more: [{ value: "shadow", label: "Shadow" }],
    hint: "While Nigel is in the air, a diamond or a shadow shows the ground straight under him. The original game shows nothing there.",
  };
  aidOn = false;
  aidChoice = "off";
  // Where the mark goes on the console's picture. The picture a frame shows was drawn from the
  // frame before, so this is read before each frame runs.
  private shadow: { x: number; y: number } | null = null;
  pointer(): { x: number; y: number; kind: "key" | "shadow" }[] {
    if (!this.aidOn || !this.shadow) return [];
    const renderer = wideRenderer(this.machine);
    const x = this.shadow.x + (renderer?.left ?? 0);
    const y = this.shadow.y + (renderer?.top ?? 0);
    // Ground that is off the picture gets no mark: the player would turn it into an arrow at the edge.
    if (x < 0 || y < 0 || x >= (renderer?.outWidth ?? SCREEN_WIDTH) || y >= (renderer?.outHeight ?? SCREEN_HEIGHT)) return [];
    return [{ x, y, kind: this.aidChoice === "shadow" ? "shadow" : "key" }];
  }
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
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private place: Placement = { hs: 0, vs: 0, addX: 0, addY: 0 };
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  cover(cellX: number, cellY: number): number {
    const wx = (this.place.hs + cellX * 8) >> 3;
    const wy = (this.place.vs + cellY * 8) >> 3;
    if (blockAt(this.machine, 0, wx, wy, this.place) !== 0) return 0;
    if (blockAt(this.machine, 1, wx, wy, this.place) !== 0) return 0;
    return 1;
  }

  ready(): boolean {
    return this.on;
  }

  /** Layer 0 is the foreground, layer 1 the background two tiles to its right. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer > 1) return 0;
    return roomEntry(this.machine, layer, cellX, cellY, this.place);
  }

  beforeFrame(): boolean {
    this.shadow = this.aidOn ? jumpShadow(this.machine.ram) : null;
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && inPlay(this.machine);
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "room" : "console";
    const reg = this.machine.vdp.reg;
    const filled = this.panelsAtEdges && reg[18] === 3 && word(this.machine.ram, STRIP) === STRIP_IN_PLAY;
    // An empty strip is all padding: as a floating panel nothing of it is left, and the room shows.
    this.topPanel = this.on && reg[17] === 0 && (filled || emptyStrip(this.machine)) ? 24 : 0;
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    this.place = placement(this.machine);
    this.placeLayers();
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** The console's top-left is world cell 0, and the scroll stored is the one the chip has now. */
  private placeLayers(): void {
    const v = this.machine.vdp;
    const table = (v.reg[13] & 0x3f) << 10;
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = 0;
      this.originY[layer] = 0;
      this.scrollX[layer] = word(v.vram, table + layer * 2) & 0x3ff;
      this.scrollY[layer] = v.vsram[layer] & 0x3ff;
    }
  }
}

export function wideView(machine: Genesis): LandstalkerWideView {
  return new LandstalkerWideView(machine);
}
