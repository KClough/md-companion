// The wide view of the stages that run along one floor: the ground on both sides from the tables the game keeps
// unpacked in work RAM, the far picture (loaded once, 512 pixels, going round) from its plane, and every enemy
// at its true place. The other stages (the train, the water, the falls and flights) turn, tilt or redraw
// their layers for the console's picture only, and keep it. Never writes the game's memory.
//
// From the fourth stage on a guardian's body is drawn on the far layer itself, a small picture at the layer's left end
// that the scroll moves about. The game leaves the whole scroll in the chip's table, more than the ten bits the chip
// takes, so the body's one true place is known and it is never shown a second time at the other side. In the fourth
// stage the far scenery moves to the near layer for the fight: rows 4 to 19 of it, with a scroll of their own.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { u16 as word } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { BLOCKS, BOSS_HEALTH, CAMERA_X, CAMERA_Y, CHUNKS, LAYOUT, SCENE, STAGE, STAGE_PLAY } from "./memory.ts";

const WIDTH = 320;
/** The status bar: four rows of the window plane over the top of the picture. */
const BAR_ROWS = 4;
const BAR_LINES = BAR_ROWS * 8;
/** Stages drawn from their tables from start to end, as the game counts them (from 0). */
const WIDE_STAGES = new Set([0, 1, 2, 3, 4, 5, 6]);
/** The far scenery of this stage does not go round: its two ends are never on the picture together. */
const OPEN_ENDED = 3;
/** In the stages after it the far layer holds a guardian's body and nothing else. */
const BODY_ONLY = 4;
/** The rows of the near layer above this one hold the far scenery in the fourth stage's fight. */
const BAND_END = 20;
/** That stage's floor ends two cells past its last picture: its last eight cells, one length of its pattern, go on. */
const FLOOR_END = 904;
/** Cells across a guardian's body, at the left end of its layer. */
const BODY = 12;
const PLANE = 64;
/** Cells of the picture that may differ from the tables: the column being drawn, and a word laid over the ground. */
const DIFFERENT = 60;
/** Frames in a row that may differ by more: the seventh stage's last hall is redrawn as it opens. */
const GRACE = 40;
/** The game lists a thing up to this far past the picture's edges (its builder's own test), so nothing wider is true. */
const FARTHEST = 96;
const CELLS = 1024;
const SPRITES = 80;
/** The list of pieces in work RAM, eight bytes each. */
const LIST = 0xe000;

/** The entry of the stage's cell, or 0 above and below the layout. */
export function stageEntry(ram: Uint8Array, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= CELLS || y >= CELLS) return 0;
  const chunk = ram[LAYOUT + (y >> 5) * 32 + (x >> 5)];
  const block = ram[CHUNKS + chunk * 64 + ((y >> 2) & 7) * 8 + ((x >> 2) & 7)];
  return word(ram, BLOCKS + block * 32 + (y & 3) * 8 + (x & 3) * 2);
}

/** The start of a new list of pieces, and the two places where a piece's place across is cut to nine bits. */
const LIST_START = [0x743f, 0x41f8, 0xbe04, 0x203c, 0x0000, 0xbe0a];
const CUT = [0x0240, 0x01ff, 0x6602, 0x7001];
function find(rom: Uint8Array, code: readonly number[]): number[] {
  const found: number[] = [];
  for (let at = 0x2000; at < 0x2800; at += 2) if (code.every((w, i) => word(rom, at + i * 2) === w)) found.push(at);
  return found;
}

export class StageView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = 224;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  maskLeft = 0;
  parkedY = 0;
  readonly coverRgb = new Uint8Array(6);
  readonly spriteSet = new Uint8Array(SPRITES);
  readonly spriteEntry = new Int16Array(SPRITES * 4);
  private readonly machine: Genesis;
  private wide = false;
  /** The near layer's upper rows hold the far scenery now. */
  private band = false;
  private frame = -2;
  private misses = 0;
  /** The bar as the console drew it in this frame. */
  private readonly bar = new Uint32Array(WIDTH * BAR_LINES);
  /** The whole place across of each piece past nine bits, in the list being made and the one before; 0 for none. */
  private making = new Int16Array(SPRITES);
  private made = new Int16Array(SPRITES);

  constructor(machine: Genesis) {
    this.machine = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (line) => {
      draw(line);
      if (renderer.map !== this || renderer.outWidth === WIDTH) return;
      const from = line * renderer.outWidth + renderer.left;
      if (line < BAR_LINES) this.bar.set(renderer.pixels.subarray(from, from + WIDTH), line * WIDTH);
      if (line === machine.vdp.pictureLines - 1) this.placeBar(renderer);
    };
    for (const at of find(machine.rom, LIST_START))
      machine.onExec(at, () => {
        [this.making, this.made] = [this.made, this.making];
        this.making.fill(0);
      });
    for (const at of find(machine.rom, CUT))
      machine.onExec(at, () => {
        const { r } = machine.cpu;
        const across = (r[0] << 16) >> 16;
        const index = ((r[11] & 0xffff) - LIST) >> 3;
        if (across > 511 && index >= 0 && index < SPRITES) this.making[index] = across;
      });
  }

  /** The bar stays in the middle, whole, on a black strip as wide as the picture: what lies behind it is not the stage. */
  private placeBar(renderer: WideRenderer): void {
    if (this.machine.vdp.reg[18] !== BAR_ROWS) return;
    const { pixels, outWidth, outHeight, left, seenHeight } = renderer;
    const top = seenHeight < outHeight ? Math.ceil((outHeight - seenHeight) / 2) : 0;
    const black = this.bar[0];
    pixels.fill(black, 0, (top + BAR_LINES) * outWidth);
    for (let y = 0; y < BAR_LINES; y++) pixels.set(this.bar.subarray(y * WIDTH, (y + 1) * WIDTH), (top + y) * outWidth + left);
  }

  cover(x: number, _y: number): number {
    return x < 0 || x >= CELLS ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    if (layer === 0) {
      if (this.band && y < BAND_END) return this.far(0, x, y);
      if (x >= FLOOR_END && y >= BAND_END && word(this.machine.ram, STAGE) >> 1 === OPEN_ENDED) x = FLOOR_END - 8 + (x & 7);
      return stageEntry(this.machine.ram, x, y);
    }
    if (this.band) return x >= 0 && x < BODY ? this.plane(1, x, y) : 0;
    const stage = word(this.machine.ram, STAGE) >> 1;
    if (stage >= BODY_ONLY) return x >= 0 && x < PLANE && word(this.machine.ram, BOSS_HEALTH) !== 0 ? this.plane(1, x, y) : 0;
    return stage === OPEN_ENDED ? this.far(1, x, y) : this.plane(1, x, y);
  }

  private plane(layer: number, x: number, y: number): number {
    const { vram, reg } = this.machine.vdp;
    return word(vram, (layer ? (reg[4] & 7) << 13 : (reg[2] & 0x38) << 10) + (y & 31) * 128 + (x & (PLANE - 1)) * 2);
  }

  /** Scenery with two ends: while neither is on the console's picture, it goes on past them as its own reflection. */
  private far(layer: number, x: number, y: number): number {
    const from = (-this.scroll(layer, layer ? 0 : 100) & 511) >> 3;
    if (from + WIDTH / 8 > PLANE) return this.plane(layer, x, y);
    const middle = from + WIDTH / 16;
    const at = middle + ((((x - middle) & (PLANE - 1)) + PLANE / 2) & (PLANE - 1)) - PLANE / 2;
    if (at >= 0 && at < PLANE) return this.plane(layer, at, y);
    return this.plane(layer, at < 0 ? -1 - at : 2 * PLANE - 1 - at, y) ^ 0x0800;
  }

  /** The whole sideways scroll the game wrote for a layer on a line of the picture. */
  private scroll(layer: number, line: number): number {
    const { vram, reg } = this.machine.vdp;
    const value = word(vram, ((reg[13] & 0x3f) << 10) + ((reg[11] & 3) === 0 ? 0 : line * 4) + layer * 2);
    return (value << 16) >> 16;
  }

  /**
   * The chip shows the stage as these rules expect it (forty cells, planes of 64 by 32, no scroll by columns), and the
   * ground on the picture is what the tables say.
   */
  private matches(): boolean {
    const { ram, vdp } = this.machine;
    const { vram, reg } = vdp;
    if ((reg[1] & 0x40) === 0 || (reg[12] & 0x81) !== 0x81 || (reg[11] & 4) !== 0 || reg[16] !== 1) return false;
    const table = (reg[2] & 0x38) << 10;
    let bad = 0;
    for (let y = this.band ? BAND_END : (this.originY[0] + BAR_LINES + 7) >> 3; y < (this.originY[0] + 224) >> 3; y++)
      for (let x = (this.originX[0] + 7) >> 3; x < (this.originX[0] + WIDTH) >> 3; x++)
        if (stageEntry(ram, x, y) !== word(vram, table + (y & 31) * 128 + (x & 63) * 2) && ++bad > DIFFERENT) return false;
    return true;
  }

  ready(): boolean {
    this.place();
    this.misses = this.matches() ? 0 : this.misses + 1;
    if (this.misses > GRACE) return false;
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    this.spriteSet.fill(0);
    for (let n = 0; n < SPRITES; n++) {
      const at = table + n * 8;
      const held = word(vram, at + 6) & 511;
      // The chip has the list before the one being made, or that one when the game is quick.
      const across = [this.made[n], this.making[n]].find((x) => x !== 0 && (x & 511 || 1) === held);
      if (across === undefined) continue;
      this.spriteSet[n] = 1;
      this.spriteEntry.set([across - 128, (word(vram, at) & 511) - 128, vram[at + 2], word(vram, at + 4)], n * 4);
    }
    return true;
  }

  /** Where each layer stands at the picture's top left, by the chip's own scroll. */
  private place(): void {
    const { ram, vdp } = this.machine;
    const near = (camera: number, scroll: number, page: number): number =>
      camera + (((scroll - camera + page / 2) & (page - 1)) - page / 2);
    const ground = this.scroll(0, 200);
    this.band = this.scroll(0, 100) !== ground;
    this.originX[0] = near(word(ram, CAMERA_X), -ground, 512);
    this.scrollX[0] = ground & 0x3ff;
    // A bending body has a scroll for each line: from halfway between the outermost, each line finds its own place.
    let [least, most] = [this.scroll(1, 0), this.scroll(1, 0)];
    if ((vdp.reg[11] & 3) !== 0)
      for (let line = 0; line < 224; line += 2) {
        const value = this.scroll(1, line);
        least = Math.min(least, value);
        most = Math.max(most, value);
      }
    const far = (least + most) >> 1;
    this.originX[1] = -far;
    this.scrollX[1] = far & 0x3ff;
    for (let layer = 0; layer < 2; layer++) this.scrollY[layer] = vdp.vsram[layer] & 0x3ff;
    this.originY[0] = near((word(ram, CAMERA_Y) << 16) >> 16, this.scrollY[0], 256);
    this.originY[1] = this.scrollY[1] & 255;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    this.place();
    renderer.map = this;
    // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
    const loaded = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const dark = isDark(machine);
    if (loaded || dark) {
      this.misses = 0;
      const known = word(machine.ram, SCENE) === STAGE_PLAY && WIDE_STAGES.has(word(machine.ram, STAGE) >> 1);
      this.wide = known && (dark || this.matches());
    }
    const wide = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = wide ? "stage" : "console";
    renderer.around = wide ? "map" : "none";
    if (!wide) return renderer.setView(0, 0, 0, 0);
    const room = Math.min(this.viewWidth - WIDTH, FARTHEST * 2);
    // At a stage's start all the room lies ahead.
    const left = Math.max(0, Math.min(room >> 1, this.originX[0]));
    return renderer.setView(left, room - left, 0, 0);
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
