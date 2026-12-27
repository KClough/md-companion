// Widescreen in the stages with a map. The game unpacks the near layer's whole map into work RAM and reads the far one's
// from the cartridge (or draws it once, 512 pixels, going round), so the sides are the game's own ground. Some rows of a
// layer scroll slower or faster than the rest: those repeat every 512 pixels, as the chip's plane does. Never writes the
// game's memory.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer } from "../../wideview/render.ts";
import { s16, u16 as word, u32 as long } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { CAMERA_X, CAMERA_Y, SCENE, STAGE_PLAY } from "./memory.ts";
import { type Pieces as PiecesType, Pieces, type Places } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
const SPRITES = 80;
/** Not zero when the near layer, or the far one, is drawn from a map as the camera moves. */
const NEAR_MAP = 0xe314;
const FAR_MAP = 0xdb0e;
/** The near map: 256 blocks of four entries, its size in sixteens of blocks, then a byte a block. */
const NEAR_BLOCKS = 0x0000;
const NEAR_SIZE = 0x0a00;
const NEAR_LAYOUT = 0x0a04;
/** The far map: where its layout and blocks lie in the cartridge, and its width and all of it, less one. */
const FAR_LAYOUT = 0xc836;
const FAR_BLOCKS = 0xc83a;
const FAR_SHIFT = 0xc83e;
const FAR_WIDTH = 0xc842;
const FAR_ALL = 0xc844;
const FAR_X = 0xc80a;
/** How far left and right the camera may go. */
const LEAST_X = 0xc84a;
const MOST_X = 0xc84e;
/** Cells that may differ from the maps: ground being blown up, a word laid over it. For so many frames in a row more may. */
const DIFFERENT = 60;
const GRACE = 40;
/** The camera moves this far between two pictures at most. */
const MOST_STEP = 16;
/** Farther than any picture reaches. */
const ROUND = 4096;
/** The heat gauge's place, as the chip counts. */
const GAUGE_X = 0x198;
const GAUGE_Y = 0x13e;

/** Pixels of the sides that go to the left: the picture stays inside the stage; a stage narrower than it stands in the middle. */
export function before(spare: number, length: number, at: number): number {
  const view = WIDTH + spare;
  const left = length <= view ? ((view - length) >> 1) + at : Math.max(at + view - length, Math.min(spare >> 1, at));
  return Math.max(0, Math.min(spare, left));
}

export class StageView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  /** Per layer, by row of the plane: 1 where it scrolls at another speed than its map. */
  private readonly ownSpeed = new Uint8Array(64);
  readonly primary = 0;
  readonly maskLeft = 0;
  readonly parkedY = -1;
  readonly coverRgb = new Uint8Array(6);
  readonly spriteSet = new Uint8Array(SPRITES);
  readonly spriteEntry = new Int16Array(SPRITES * 4);
  /** Cells of the last picture that were not the maps'. */
  differed = 0;
  private readonly machine: Genesis;
  private readonly pieces: PiecesType;
  private wide = false;
  private left = 0;
  /** The camera of the picture shown. */
  private camera = 0;
  private frame = -2;
  private misses = 0;

  constructor(machine: Genesis, places: Places) {
    this.machine = machine;
    this.pieces = new Pieces(machine, places);
  }

  get extraCount(): number {
    return this.pieces.count;
  }
  get extraEntry(): Int16Array {
    return this.pieces.entries;
  }

  /** The first and the last pixel across, plus one, that the stage's picture may show. */
  private ends(): [number, number] {
    const { ram } = this.machine;
    const start = word(ram, LEAST_X);
    const end = word(ram, MOST_X) + WIDTH;
    // A room whose camera stands still at 0, in a map longer than the picture: its wall goes round with the plane.
    return start === 0 && end === WIDTH && word(ram, NEAR_MAP) && ram[NEAR_SIZE] === 2 ? [-ROUND, ROUND] : [start, end];
  }

  /** Black past the ends of a room smaller than the picture. In a longer stage the picture stops at the ends. */
  cover(x: number, _y: number): number {
    const [start, end] = this.ends();
    if (end - start > this.viewWidth) return 0;
    const at = x * 8 - this.originX[0] + this.camera;
    return at < start || at >= end ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    const { ram, rom, vdp } = this.machine;
    if (word(ram, layer ? FAR_MAP : NEAR_MAP) === 0) {
      const base = layer ? (vdp.reg[4] & 7) << 13 : (vdp.reg[2] & 0x38) << 10;
      return word(vdp.vram, base + (y & 31) * 128 + (x & 63) * 2);
    }
    // Far scenery left of its map's start, which only the sides ever show; and rows with a speed of their own, which
    // repeat every 64 cells: from the second stretch of their map, as big things of the ground stand in the first.
    if (this.ownSpeed[layer * 32 + (y & 31)]) x = (x & 63) + 64;
    else if (x < 0) x &= 63;
    const cell = (y & 1) * 4 + (x & 1) * 2;
    if (layer === 0) {
      const across = ram[NEAR_SIZE] * 16;
      const down = ram[NEAR_SIZE + 1] * 16;
      const at = ((y >> 1) & (down - 1)) * across + ((x >> 1) & (across - 1));
      return word(ram, NEAR_BLOCKS + ram[NEAR_LAYOUT + at] * 8 + cell);
    }
    const at = (((y >> 1) << word(ram, FAR_SHIFT)) + ((x >> 1) & word(ram, FAR_WIDTH))) & word(ram, FAR_ALL);
    const block = rom[(long(ram, FAR_LAYOUT) + at) % rom.length];
    return word(rom, (long(ram, FAR_BLOCKS) + block * 8 + cell) % rom.length);
  }

  /** The chip's sideways scroll of a layer on a line of the picture. */
  private scroll(layer: number, line: number): number {
    const { vram, reg } = this.machine.vdp;
    const mode = reg[11] & 3;
    return word(vram, ((reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + layer * 2) & 0x3ff;
  }

  /**
   * Where each layer stands: the place nearest the camera that the chip's own scroll allows, on the lines that go with the
   * camera.
   */
  private place(): void {
    const { ram, vdp } = this.machine;
    const near = (camera: number, scroll: number, page: number): number =>
      camera + (((scroll - camera + page / 2) & (page - 1)) - page / 2);
    for (let layer = 0; layer < 2; layer++) {
      const map = word(ram, layer ? FAR_MAP : NEAR_MAP) !== 0;
      const across = map ? s16(ram, layer ? FAR_X : CAMERA_X) : 0;
      this.scrollY[layer] = vdp.vsram[layer] & 0x3ff;
      this.originY[layer] = near(map ? s16(ram, layer ? FAR_X + 2 : CAMERA_Y) : 0, this.scrollY[layer], 256);
      let off = Number.POSITIVE_INFINITY;
      for (let line = HEIGHT - 4; line > 0; line -= 8) {
        const scroll = this.scroll(layer, line);
        const at = near(across, -scroll, 512);
        if (Math.abs(at - across) >= off) continue;
        off = Math.abs(at - across);
        this.scrollX[layer] = scroll;
        this.originX[layer] = at;
      }
      for (let row = 0; row <= HEIGHT / 8; row++) {
        const y = (this.originY[layer] >> 3) + row;
        const line = Math.max(0, Math.min(HEIGHT - 1, y * 8 + 4 - this.originY[layer]));
        this.ownSpeed[layer * 32 + (y & 31)] = map && this.scroll(layer, line) !== this.scrollX[layer] ? 1 : 0;
      }
      // The near layer that goes with the camera says where the picture shown stands; one stage's runs ahead of it.
      if (layer === 0) this.camera = off <= MOST_STEP ? this.originX[0] : across;
    }
  }

  /** The chip shows a stage as these rules expect it, and its two layers hold what the maps say. */
  private matches(): boolean {
    const { ram, vdp } = this.machine;
    const { reg, vram } = vdp;
    if (!(reg[1] & 0x40) || reg[2] !== 0x30 || reg[4] !== 7 || reg[11] & 4 || (reg[12] & 0x81) !== 0x81 || reg[16] !== 1) return false;
    if (word(ram, NEAR_MAP) === 0 || !ram[NEAR_SIZE] || !ram[NEAR_SIZE + 1]) return false;
    this.place();
    this.differed = 0;
    for (let layer = 0; layer < 2; layer++) {
      if (layer && word(ram, FAR_MAP) === 0) continue;
      const base = layer ? 0xe000 : 0xc000;
      for (let row = (this.originY[layer] + 7) >> 3; row * 8 + 8 <= this.originY[layer] + HEIGHT; row++) {
        if (this.ownSpeed[layer * 32 + (row & 31)]) continue;
        const scroll = this.scroll(layer, row * 8 - this.originY[layer] + 3);
        const from = this.originX[layer] + (((this.scrollX[layer] - scroll + 256) & 511) - 256);
        for (let x = (from + 7) >> 3; x * 8 + 8 <= from + WIDTH; x++)
          if (this.tile(layer, x, row) !== word(vram, base + (row & 31) * 128 + (((x * 8 - from - scroll) >> 3) & 63) * 2)) this.differed++;
      }
    }
    return this.differed <= DIFFERENT;
  }

  ready(): boolean {
    this.misses = this.matches() ? 0 : this.misses + 1;
    if (this.misses > GRACE) return false;
    this.placeSprites();
    return true;
  }

  /** The status display goes to the corners of the stage's picture; its radar and any words stay over the middle. */
  private placeSprites(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    this.pieces.show();
    this.spriteSet.fill(0);
    const { left } = this;
    const right = this.viewWidth - WIDTH - left;
    const middle = (right - left) >> 1;
    const [start, end] = this.ends();
    const farLeft = this.panelsAtEdges ? Math.min(left, this.camera - start) : -middle;
    const farRight = this.panelsAtEdges ? Math.min(right, end - this.camera - WIDTH) : middle;
    // The game makes the display first, always in one order; the heat gauge ends it.
    let last = 0;
    for (let n = 1; n < SPRITES && last === 0; n++) if (this.isAt(table + n * 8, GAUGE_X, GAUGE_Y)) last = n;
    if (last === 0) return;
    for (let n = 1; n < SPRITES; n++) {
      const at = table + n * 8;
      if (n > last && !this.isDisplay(at)) continue;
      const x = (word(vram, at + 6) & 511) - 128;
      const y = (word(vram, at) & 511) - 128;
      let move = middle;
      if (x < 112 && (y < 80 || y > 180)) move = -farLeft;
      else if (y > 180 || (x > 208 && y < 80)) move = farRight;
      this.spriteSet[n] = 2;
      this.spriteEntry.set([x + move, y, vram[at + 2], word(vram, at + 4)], n * 4);
    }
  }

  private isAt(entry: number, x: number, y: number): boolean {
    const { vram } = this.machine.vdp;
    return (word(vram, entry + 6) & 511) === x && (word(vram, entry) & 511) === y;
  }
  /** Pieces of the display that other parts of the game add: marks and arrows of the radar, PAUSE, a guardian's bar. */
  private isDisplay(entry: number): boolean {
    const { vram } = this.machine.vdp;
    const look = word(vram, entry + 4) & 0xe7ff;
    if ((look >= 0xc5cf && look <= 0xc5d4) || look === 0xc5b7 || look === 0xc5bb) return true;
    return vram[entry + 2] === 0x0c && (this.isAt(entry, 0x160, 0x90) || this.isAt(entry, 0x160, 0x98) || this.isAt(entry, 0x180, 0x98));
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    renderer.map = this;
    // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    if (jumped || isDark(machine)) {
      this.misses = 0;
      this.wide = machine.ram[SCENE] === STAGE_PLAY && this.matches();
    }
    const on = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = on ? "stage" : "console";
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const spare = this.viewWidth - WIDTH;
    const [start, end] = this.ends();
    this.left = before(spare, end - start, this.camera - start);
    return renderer.setView(this.left, spare - this.left, 0, 0);
  }
}
