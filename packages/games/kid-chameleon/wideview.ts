// Kid Chameleon's widescreen: in play, both layers and everything the game keeps there, drawn past the console's
// picture through the renderer's "map" source. Off everywhere else, including the title, the attract demo and the
// tally at the flag. Pure. Never writes the game's memory.
//
// The addresses and formats are those of the public disassembly (sonicretro/kid-chameleon-disasm), confirmed on the
// running game:
//   game mode word $FFFBCA ($0C in play, $10 the demo, $2C the title, $08 a level card);
//   camera x/y the high words of the 16.16 longs at $FFF81C and $FFF820;
//   layout at $FFA652, one word a 16x16 block, row by row, width and height in blocks at
//   $FFF89E and $FFF8A4. Low byte: which 16x16. Bit 15 set: the four name-table words are in
//   work RAM at $FF503A (8 bytes each). Bit 15 clear: they are in the ROM at the long
//   $FFF8AE, and bit 8 sets priority except during a prize bounce. Order: top-left, top-right,
//   bottom-left, bottom-right.
// The far picture is made of rows of 8 pixels, each with a speed of its own from a list per level. Half of the themes
// lay it out whole in a buffer of tile bytes; the others choose each row from three stored pictures of 64 cells.
// Everything is read where the game sends its finished frame to the chip, so that it goes with the picture shown.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { s16 as ramWord, u16 as word, u32 as long } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { before } from "../bubsy/wideview.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Cells that may differ from the plan (the pause's box, a block that breaks), and for how many frames more. */
const DIFFERENT = 200;
const GRACE = 8;

export const GAME_MODE = 0xfbca;
export const MODE_PLAY = 0x0c;
export const CAMERA_X = 0xf81c;
export const CAMERA_Y = 0xf820;
export const LEVEL = 0xfc44;
export const LAYOUT = 0xa652;
/** Long: ROM address of the header of the map the level uses; and which map each level uses. */
export const HEADER = 0xfbd4;
export const MAP_ORDER = 0x4043e;
export const BLOCKS = 0x503a;
/** 81 patterns, 8 bytes each: the block graphics, as opposed to the theme's. */
const BLOCK_BYTES = 0x288;
export const WIDTH_BLOCKS = 0xf89e;
export const HEIGHT_BLOCKS = 0xf8a4;
/** Long: ROM address of the current theme's 16x16 patterns. */
export const THEME = 0xf8ae;

/** Plane A's horizontal scroll. One value when every line agrees; -1 when they do not. */
function planeAScroll(machine: Genesis): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const table = (v.reg[13] & 0x3f) << 10;
  const lines = mode === 3 ? 224 : mode === 2 ? 28 : 1;
  const step = mode === 3 ? 4 : mode === 2 ? 32 : 0;
  let scroll = -1;
  const vram = v.vram;
  for (let i = 0; i < lines; i++) {
    const at = table + i * step;
    const value = ((vram[at] << 8) | vram[at + 1]) & 0x3ff;
    if (scroll < 0) scroll = value;
    else if (value !== scroll) return -1;
  }
  return scroll;
}

/**
 * World pixel at screen pixel `px` (0 at the left). Horizontal scroll is subtracted; the
 * 512-pixel plane page is the camera's.
 */
function worldX(cam: number, scroll: number, px: number): number {
  let x = (cam & ~511) + ((px - scroll) & 511);
  const want = cam + px;
  if (x - want > 256) x -= 512;
  if (want - x > 256) x += 512;
  return x;
}

/** World pixel at screen pixel `py`. Vertical scroll is added; the page is 256 pixels. */
function worldY(cam: number, scroll: number, py: number): number {
  let y = (cam & ~255) + ((py + scroll) & 255);
  const want = cam + py;
  if (y - want > 128) y -= 256;
  if (want - y > 128) y += 256;
  return y;
}

/**
 * The name-table entry of world cell (cellX, cellY), or 0 outside the layout and where the
 * pattern would be read past the table that holds it.
 */
export function layoutEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  const width = word(ram, WIDTH_BLOCKS);
  const height = word(ram, HEIGHT_BLOCKS);
  const bx = cellX >> 1;
  const by = cellY >> 1;
  if (width === 0 || bx < 0 || by < 0 || bx >= width || by >= height) return 0;
  const entry = word(ram, LAYOUT + (by * width + bx) * 2);
  const sub = ((cellY & 1) << 1) | (cellX & 1);
  const skin = entry & 0xff;
  if (entry & 0x8000) {
    const at = BLOCKS + skin * 8 + sub * 2;
    if (skin * 8 + 8 > BLOCK_BYTES) return 0;
    return word(ram, at);
  }
  const theme = long(ram, THEME);
  const at = theme + skin * 8 + sub * 2;
  if (at < 0 || at + 1 >= rom.length) return 0;
  const pattern = word(rom, at);
  // During a prize bounce $6Fxx shows the uncovered theme without priority.
  // All four cells otherwise disagree for the duration of the bounce.
  return entry & 0x100 && (entry & 0xff00) !== 0x6f00 ? pattern | 0x8000 : pattern;
}

/**
 * A pattern whose 32 bytes are all zero (every pixel see-through), or 0 when there is none.
 * Pattern 0 is not blank in this game (plane A sits there in the woods), so the empty far layer
 * must point at one of these. `keep` is kept while it is still blank; otherwise the search runs
 * down from the top, past the patterns `inTable` marks, because the low patterns are the game's
 * sprite art, rewritten every few frames.
 */
export function blankPattern(vram: Uint8Array, inTable: (tile: number) => boolean = () => false, keep = -1): number {
  const blank = (tile: number): boolean => {
    if (inTable(tile)) return false;
    const at = tile << 5;
    for (let k = 0; k < 32; k++) if (vram[at + k] !== 0) return false;
    return true;
  };
  if (keep > 0 && keep < 2048 && blank(keep)) return keep;
  for (let tile = 2047; tile > 0; tile--) if (blank(tile)) return tile;
  return 0;
}

/** Whether a pattern number lies in one of the chip's tables (the planes, sprites, line scroll). */
function tables(machine: Genesis): (tile: number) => boolean {
  const reg = machine.vdp.reg;
  const plane = [32, 64, 32, 128][reg[16] & 3] * [32, 64, 32, 128][(reg[16] >> 4) & 3] * 2;
  const spans: [number, number][] = [
    [(reg[2] & 0x38) << 10, plane],
    [(reg[4] & 7) << 13, plane],
    [(reg[3] & 0x3e) << 10, 0x1000],
    [(reg[5] & 0x7f) << 9, 640],
    [(reg[13] & 0x3f) << 10, 1024],
  ];
  return (tile) => {
    const at = tile << 5;
    return spans.some(([start, size]) => at + 32 > start && at < start + size);
  };
}

/** Where the flag stands, in level pixels, or null in a level without one. Some levels have rows of blocks put above the map. */
export function flagPlace(ram: Uint8Array): [number, number] | null {
  const x = word(ram, 0xfc2e),
    y = word(ram, 0xfc30);
  if (!x || !y || x >= word(ram, WIDTH_BLOCKS) * 16 || y >= word(ram, HEIGHT_BLOCKS) * 16) return null;
  return [x, y + ram[0xfad2] * 16];
}

function planeEntry(machine: Genesis, sx: number, sy: number, scroll: number, vs: number): number {
  const v = machine.vdp;
  const col = ((sx * 8 - scroll) & 511) >> 3;
  const row = ((sy * 8 + vs) & 255) >> 3;
  const base = (v.reg[2] & 0x38) << 10;
  const at = base + (row * 64 + col) * 2;
  return (v.vram[at] << 8) | v.vram[at + 1];
}

/**
 * How many plane A cells wholly on the console's picture differ from the layout. The picture
 * is 40 by 28 cells. A negative scroll means the lines do not share one value, so every cell
 * is counted as a difference.
 */
export function contradictions(machine: Genesis, layout = machine.ram): number {
  const scroll = planeAScroll(machine);
  if (scroll < 0) return 40 * 28;
  const vs = machine.vdp.vsram[0] & 0x3ff;
  const camX = ramWord(machine.ram, CAMERA_X);
  const camY = ramWord(machine.ram, CAMERA_Y);
  const originX = worldX(camX, scroll, 0);
  const originY = worldY(camY, vs, 0);
  let bad = 0;
  for (let sy = 0; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      const built = layoutEntry(machine.rom, layout, (originX + sx * 8) >> 3, (originY + sy * 8) >> 3);
      if (built !== planeEntry(machine, sx, sy, scroll, vs)) bad++;
    }
  }
  return bad;
}

/** A level in memory with the usual display modes. */
export function levelReady(machine: Genesis): boolean {
  if (word(machine.ram, GAME_MODE) !== MODE_PLAY) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 6) !== 0) return false;
  if ((reg[11] & 4) !== 0) return false;
  if ((reg[12] & 1) === 0) return false;
  // A zero size, or no theme pointer yet, is the level still being built: an empty plane would
  // otherwise match an empty reading and the picture would grow before the level exists.
  const width = word(machine.ram, WIDTH_BLOCKS);
  const height = word(machine.ram, HEIGHT_BLOCKS);
  const theme = long(machine.ram, THEME);
  if (width === 0 || height === 0) return false;
  if (theme < 0x200 || theme >= machine.rom.length) return false;
  // During the tally the level still matches, but the game deliberately
  // slides the counters off the screen and parks them in the margins.
  const sat = (reg[5] & 126) << 9;
  if (word(machine.vdp.vram, sat + 4) === 0x8231 && word(machine.vdp.vram, sat + 6) > 128 + 289) return false;
  return true;
}

export function inPlay(machine: Genesis): boolean {
  return levelReady(machine) && contradictions(machine) === 0;
}

/** Where the game sends the finished frame to the chip, at the start of a blank, and the code that stands there. */
const SENT = 0xa5c;
const SENT_CODE = [0x2e38, 0xf832, 0x0c87, 0xffff];
/** The things: a list of records, and what each holds. */
const THINGS = 0xf858;
const SHOWN = 0x13;
const LEFT_OUT = 0x19;
/** The table of pictures the things name theirs in. */
const PICTURES = 0xa09fe;
const PLATFORMS = 0xfa8e;
const EXTRAS = 160;
/** The wall that chases Kid from the left: its place, its picture's number and the four pictures. */
const WALL = 0xfac1;
const WALL_X = 0xfac4;
const WALL_PICTURE = 0xfabf;
const WALL_PICTURES = 0x5dfa;
/** The far picture. */
const FAR_WIDTH = 0xf8a6;
const FAR_HEIGHT = 0xf8a8;
const FAR_THEME = 0xf8ac;
const DESERT = 5;
const FAR_STORED = 0xfb48;
const FAR_STILL = 0xfb4a;
const FAR_BUFFER = 0x87b2;
const FAR_SPEEDS = 0x7392;
/** The tile bytes' name-table words, and the list of row speeds per map. */
const FAR_ENTRIES = 0x309b8;
const FAR_ROWS = 0x7b1ec;
const FAR_PLANE = 0xe000;
const MAX_ROWS = 160;

/** The far picture as it goes with the frame sent. */
class Far {
  /** Right in this frame; otherwise its plane is repeated. */
  known = false;
  y = 0;
  private stored = false;
  private width = 0;
  private height = 0;
  private list = 0;
  /** Per row: whole planes (64 cells) its scroll has gone past what the chip's nine bits hold. */
  private readonly turns = new Int16Array(MAX_ROWS);
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;

  constructor(machine: Genesis) {
    this.rom = machine.rom;
    this.ram = machine.ram;
  }

  take(): void {
    const { ram, rom } = this;
    this.known = false;
    this.y = ram[FAR_STILL] ? 0 : ramWord(ram, CAMERA_Y) >> 2;
    this.stored = ram[FAR_STORED] !== 0;
    this.width = this.stored ? 64 : word(ram, FAR_WIDTH);
    this.height = Math.min(MAX_ROWS, word(ram, FAR_HEIGHT));
    const header = long(ram, HEADER);
    if (ram[FAR_STILL] || !this.width || !this.height || header < 0x200 || header + 28 > rom.length) return;
    this.list = long(rom, header + 0x14) + (word(ram, FAR_THEME) === DESERT ? 2 : 1);
    const speeds = long(rom, FAR_ROWS + rom[MAP_ORDER + word(ram, LEVEL)] * 4);
    if (speeds < 0x200 || speeds + this.height > rom.length || this.list + this.height > rom.length) return;
    for (let row = 0; row < this.height; row++) {
      const speed = rom[speeds + row];
      // The list ends where the console's picture can no longer reach.
      if (speed === 0xff) {
        this.height = row;
        break;
      }
      this.turns[row] = (word(ram, FAR_SPEEDS + 4 + speed) + 256) >> 9;
    }
    this.known = this.height > 27;
  }

  /** Column `x` counts from the row's own scroll on the chip, so that a row's cells need no more than that. */
  entry(x: number, y: number): number {
    const { ram, rom } = this;
    const first = this.y >> 3;
    const row = Math.max(0, Math.min(this.height - 1, y));
    // Rows past the picture go at the speed of its first and last.
    const turns = this.turns[Math.max(first, Math.min(this.height - 1, first + 27, row))];
    if (this.stored) {
      const which = rom[this.list + row];
      const column = x & 63;
      return word(
        ram,
        FAR_BUFFER +
          (which >= 28 || column < 32 ? 0 : 0x700 - 64) +
          (which >= 28 ? 0x700 : 0) +
          which * 64 +
          (which >= 28 ? column & 31 : column) * 2,
      );
    }
    const column = (((x + turns * 64) % this.width) + this.width) % this.width;
    return word(rom, FAR_ENTRIES + ram[FAR_BUFFER + row * this.width + column] * 2);
  }
}

export class KidWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  aid = {
    id: "exitpointer",
    label: "Exit pointer",
    normal: "Off",
    changed: "On",
    hint: "Point to the level flag. A teleporter may be needed to reach it.",
  };
  aidOn = false;

  pointer(): { x: number; y: number; kind: "exit" }[] {
    const r = this.machine.ram;
    if (!this.aidOn || !levelReady(this.machine) || isDark(this.machine)) return [];
    const flag = flagPlace(r);
    if (!flag) return [];
    const renderer = wideRenderer(this.machine);
    return [
      { x: flag[0] - ramWord(r, CAMERA_X) + (renderer?.left ?? 0), y: flag[1] - ramWord(r, CAMERA_Y) + (renderer?.top ?? 0), kind: "exit" },
    ];
  }
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array(6);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(EXTRAS * 4);
  /** Cells that differed in the last picture, ground and far. */
  differed = 0;
  farDiffered = 0;
  /** The game's memory as it was with the frame sent. */
  private readonly sent = new Uint8Array(65536);
  private readonly far: Far;
  private readonly hooked: boolean;
  private frame = -2;
  private wide = false;
  private misses = 0;
  private blank = 0;
  private left = 0;
  private top = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new Far(machine);
    this.hooked = SENT_CODE.every((w, i) => word(machine.rom, SENT + i * 2) === w);
    if (this.hooked) machine.onExec(SENT, () => this.take());
  }

  /** Black past the ends of the level. */
  cover(x: number, y: number): number {
    return x < 0 || y < 0 || x >= word(this.sent, WIDTH_BLOCKS) * 2 || y >= word(this.sent, HEIGHT_BLOCKS) * 2 ? 1 : 0;
  }

  private take(): void {
    this.sent.set(this.machine.ram);
    this.far.take();
    this.things();
  }

  /** What the game keeps but leaves out of its list, because it is too far outside the console's picture. */
  private things(): void {
    const { sent: ram } = this;
    const { rom } = this.machine;
    this.extraCount = 0;
    if (word(ram, GAME_MODE) !== MODE_PLAY) return;
    const [cameraX, cameraY] = [ramWord(ram, CAMERA_X), ramWord(ram, CAMERA_Y)];
    if (ram[WALL]) this.wall(cameraX, cameraY);
    let at = word(ram, PLATFORMS);
    for (let n = 0; n < 18 && at !== 0; n++) {
      if (at > 0xffd0) break;
      this.platform(at, cameraX, cameraY);
      at = word(ram, at);
    }
    at = long(ram, THINGS);
    for (let n = 0; n < 90 && at !== 0; n++) {
      const thing = at & 0xffff;
      if (thing > 0xffb0) break;
      at = long(ram, thing);
      if (ram[thing + SHOWN] === 0 || ram[thing + LEFT_OUT] === 0 || ram[thing + 0x12] !== 0) continue;
      const which = word(ram, thing + 0x22);
      const picture = which & 0x8000 ? 0 : long(rom, PICTURES + which);
      if (picture < 0x200 || picture + 8 > rom.length) continue;
      const front = ram[thing + 0x10] === 1 || (ram[thing + 0x10] === 2 && ram[0xf896] !== 0);
      const entry = (((ram[thing + 0x11] & 3) << 13) | (front ? 0x8000 : 0)) + word(rom, picture) + word(ram, thing + 0x24);
      const flip = ram[thing + 0x16] !== 0;
      const [dx, dy] = [(rom[picture + 2] << 24) >> 24, (rom[picture + 3] << 24) >> 24];
      const [width, height] = [word(rom, picture + 4), word(rom, picture + 6)];
      if (width > 256 || height > 256) continue;
      const x = ramWord(ram, thing + 0x1a) - cameraX + (flip ? dx : -dx);
      this.piece(x, ramWord(ram, thing + 0x1e) - cameraY - height + dy, width, height, entry | (flip ? 0x800 : 0), flip);
    }
  }

  /** One picture in sprites of at most 32 by 32, their tiles one after the other. */
  private piece(x: number, y: number, width: number, height: number, entry: number, flip: boolean): void {
    let tile = entry;
    for (let py = 0; py < height; py += 32) {
      const h = Math.min(4, (height - py + 7) >> 3);
      for (let px = 0; px < width; px += 32) {
        const w = Math.min(4, (width - px + 7) >> 3);
        this.extra(flip ? x - px - w * 8 : x + px, y + py, ((w - 1) << 2) | (h - 1), tile);
        tile += w * h;
      }
    }
  }

  private extra(x: number, y: number, size: number, entry: number): void {
    if (this.extraCount < EXTRAS) this.extraEntry.set([x, y, size, entry], this.extraCount++ * 4);
  }

  /** Two columns of 24 pixels. The game lists them only while they reach into the console's picture, and no lower than it. */
  private wall(cameraX: number, cameraY: number): void {
    const { sent: ram } = this;
    const x = ramWord(ram, WALL_X) - cameraX;
    const entry = word(this.machine.rom, WALL_PICTURES + (ram[WALL_PICTURE] & 3) * 2);
    const first = -(cameraY % 48);
    for (let row = -2; row < 16; row++) {
      if (x > -48 && row >= 0 && row < 12) continue;
      for (let column = 0; column < 2; column++) {
        this.extra(x + column * 24, first + row * 24, 10, entry + (row & 1) * 9 + column * 18);
      }
    }
  }

  /** A moving platform. The game lists one only while part of it is in the console's picture. */
  private platform(at: number, cameraX: number, cameraY: number): void {
    const { sent: ram } = this;
    const x = ramWord(ram, at + 2) - cameraX;
    const y = ramWord(ram, at + 6) - cameraY;
    const [width, height] = [word(ram, at + 0x1a), word(ram, at + 0x1c)];
    if (x < 320 && x + width >= 0 && y < 224 && y + height >= 0) return;
    const entry = 0x8000 + word(ram, at + 0x18);
    const [across, down] = [width >> 4, height >> 4];
    const kind = (ram[at + 0x1f] & 0x7f) >> 1;
    if (kind === 0) for (let n = 0; n <= across; n++) this.extra(x + n * 16, y - 2, 7, entry);
    else if (kind === 1 || kind === 2) {
      const last = kind === 1 ? across : down;
      for (let n = 0; n <= last; n++) {
        this.extra(x + (kind === 1 ? n * 16 : 0), y + (kind === 2 ? n * 16 : 0), 5, entry + (n === 0 ? 0 : n === last ? 8 : 4));
      }
    } else if (kind === 3) {
      for (let row = 0; row <= down; row++) for (let n = 0; n <= across; n++) this.extra(x + n * 16, y + row * 16, 5, entry);
    } else if (kind === 4) this.extra(x, y, 4, entry);
  }

  // The list starts with the life icon, numbers, diamond and health pips.
  // Keep each group together at the same fractional inset. Stop before the
  // high-priority particles ($8228) that can immediately follow the last pip.
  private moveCounters() {
    const { vram, reg } = this.machine.vdp;
    const base = (reg[5] & 126) << 9;
    if (word(vram, base + 4) !== 0x8231) return;
    const w = Math.max(SCREEN_WIDTH, this.viewWidth),
      h = Math.max(SCREEN_HEIGHT, this.viewHeight);
    const { left, top } = this;
    for (let i = 0, n = 0; n < 80; n++) {
      const at = base + i * 8;
      const attr = word(vram, at + 4);
      const x = (word(vram, at + 6) & 511) - 128,
        y = (word(vram, at) & 511) - 128;
      if (y < 13 || y > 36) break;
      const number = attr >= 0x86ba && attr <= 0x86c5;
      if (!number && attr !== 0x8231 && attr !== 0x86f2 && (attr < 0x822d || attr > 0x822f)) break;
      const right = x >= 272;
      if (!right && (x < 16 || x > 128)) break;
      const dx = right ? w - 305 - Math.round((15 * w) / SCREEN_WIDTH) : Math.round((16 * w) / SCREEN_WIDTH) - 16;
      const dy = Math.round(((right ? 13 : 16) * h) / SCREEN_HEIGHT) - (right ? 13 : 16);
      this.spriteEntry.set([x + dx - left, y + dy - top, vram[at + 2], attr], 4 * i);
      this.spriteSet[i] = 2;
      i = vram[at + 3] & 127;
      if (!i) break;
    }
  }

  tile(layer: number, cellX: number, cellY: number): number {
    // Outside the level layoutEntry returns zero, the first words of plane A.
    if (layer === 0) return layoutEntry(this.machine.rom, this.sent, cellX, cellY) || this.blank;
    return this.far.known ? this.far.entry(cellX, cellY) : this.farPlane(cellX, cellY);
  }

  private farPlane(x: number, y: number): number {
    const { vram, reg } = this.machine.vdp;
    return word(vram, ((reg[4] & 7) << 13) + (y & 31) * 128 + (x & 63) * 2);
  }

  ready(renderer: WideRenderer): boolean {
    const m = this.machine;
    this.spriteSet.fill(0);
    this.differed = contradictions(m, this.sent);
    this.misses = this.differed <= DIFFERENT || isDark(m) ? 0 : this.misses + 1;
    if (this.misses > GRACE) return false;
    // In a storm every other picture shows the hail, on a plane of its own that goes with the camera.
    if ((m.vdp.reg[4] & 7) << 13 !== FAR_PLANE) this.far.known = false;
    this.farDiffered = 0;
    if (this.far.known) {
      for (let y = 1; y < 27; y += 5) {
        const row = (this.far.y >> 3) + y;
        const line = y * 8 - (this.far.y & 7);
        const scroll = word(m.vdp.vram, ((m.vdp.reg[13] & 63) << 10) + line * 4 + 2);
        const first = (((-scroll + 256) & 511) - 256 + 7) >> 3;
        for (let x = first; x < first + 39; x++) if (this.far.entry(x, row) !== this.farPlane(x, row)) this.farDiffered++;
      }
      if (this.farDiffered > 24) this.far.known = false;
    }
    this.left = renderer.left;
    this.top = renderer.top;
    if (this.panelsAtEdges) this.moveCounters();
    return true;
  }

  beforeFrame(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer) return false;
    const loaded = m.frame !== this.frame + 1;
    this.frame = m.frame;
    if (loaded || !this.hooked) this.take();
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    // The tally at the flag has a picture of its own, no wider than the console's.
    // A picture that fades away after a fall stays as it was until it is black.
    const leaving = this.wide && !loaded && word(m.ram, GAME_MODE) !== MODE_PLAY && word(this.sent, GAME_MODE) === MODE_PLAY && !isDark(m);
    if (leaving) this.misses = 0;
    else if (!levelReady(m) || m.ram[FAR_STILL]) this.wide = false;
    else if (!this.wide && (loaded || isDark(m)) && contradictions(m, this.sent) <= DIFFERENT) {
      this.wide = true;
      this.misses = 0;
    } else if (this.misses > GRACE) this.wide = false;
    const on = want && this.wide;
    this.scene = on ? "level" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    this.blank = blankPattern(m.vdp.vram, tables(m), this.blank);
    const { sent } = this;
    // The ground goes with the camera. The far picture's place across is the chip's, line by line.
    const [x, y] = [ramWord(sent, CAMERA_X), ramWord(sent, CAMERA_Y)];
    this.originX.set([x, 0]);
    this.originY.set([y, this.far.y]);
    this.scrollX.set([-x, 0]);
    this.scrollY.set([y, this.far.y]);
    // At an end of the level the console's picture stands nearer that end, so that the whole width shows the level.
    const [w, h] = [Math.max(SCREEN_WIDTH, this.viewWidth), Math.max(SCREEN_HEIGHT, this.viewHeight)];
    const left = before(w, SCREEN_WIDTH, 0, word(sent, WIDTH_BLOCKS) * 16, x);
    const top = before(h, SCREEN_HEIGHT, 0, word(sent, HEIGHT_BLOCKS) * 16, y);
    return renderer.setView(left, w - SCREEN_WIDTH - left, top, h - SCREEN_HEIGHT - top);
  }
}

export function wideView(machine: Genesis): KidWideView {
  return new KidWideView(machine);
}
