// The wide view of a round: more of the land on both sides, both layers from the lists the game draws them from, with
// the things that stand there. At the start and the end of a run the console's picture stands nearer that end. The
// status bar's two halves go to the corners on the black band they have on the console. Title, map and menus keep
// the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { CAMERA_X, CAMERA_Y, Round, s16, word } from "./map.ts";
import { Things } from "./things.ts";

const WIDTH = 320;
const HEIGHT = 224;
const BAR_ROWS = 6;
const BAR_LINES = BAR_ROWS * 8;
/** The first player's half of the bar ends here. */
const SPLIT = 160;
/** Cells of a layer that may differ from the lists: a box of words stands over the ground. */
const DIFFERENT = 200;

/** Pixels before the console's picture, `spare` wider, `at` pixels into a run `length` long: the picture stays inside the run. */
export function before(spare: number, length: number, at: number): number {
  return Math.max(0, Math.min(spare, Math.max(at + WIDTH + spare - length, Math.min(spare >> 1, at))));
}

export class RoundView implements WideViewRules, MapSource {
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
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  /** Cells that differed in the last picture. */
  differed = 0;
  private readonly machine: Genesis;
  private readonly round: Round;
  private readonly things: Things;
  /** The bar as the console drew it in this picture. */
  private readonly bar = new Uint32Array(WIDTH * BAR_LINES);
  private wide = false;
  private dark = false;
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.round = new Round(machine.ram, machine.rom);
    this.things = new Things(machine);
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (line) => {
      draw(line);
      if (renderer.map !== this || !renderer.mapDrawn || this.dark || machine.vdp.reg[18] !== BAR_ROWS) return;
      const from = line * renderer.outWidth + renderer.left;
      if (line < BAR_LINES) this.bar.set(renderer.pixels.subarray(from, from + WIDTH), line * WIDTH);
      if (line === machine.vdp.pictureLines - 1) this.placeBar(renderer);
    };
  }

  get extraCount(): number {
    return this.dark ? 0 : this.things.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.things.shown.entries;
  }

  /** The band goes across the whole picture, black between the halves: the game keeps nothing behind it that belongs to the view. */
  private placeBar(renderer: WideRenderer): void {
    const { pixels, outWidth, outHeight, left } = renderer;
    const cut = (seen: number, whole: number): number => (seen < whole ? Math.ceil((whole - seen) / 2) : 0);
    const top = cut(renderer.seenHeight, outHeight);
    const side = Math.min(cut(renderer.seenWidth, outWidth), (outWidth - WIDTH) >> 1);
    const first = this.panelsAtEdges ? side : Math.max(side, Math.min(left, outWidth - side - WIDTH));
    const second = this.panelsAtEdges ? outWidth - side - (WIDTH - SPLIT) : first + SPLIT;
    pixels.fill(this.bar[0], 0, (top + BAR_LINES) * outWidth);
    for (let y = 0; y < BAR_LINES; y++) {
      const row = (top + y) * outWidth;
      pixels.set(this.bar.subarray(y * WIDTH, y * WIDTH + SPLIT), row + first);
      pixels.set(this.bar.subarray(y * WIDTH + SPLIT, (y + 1) * WIDTH), row + second);
    }
  }

  /** Black past the ends of a run, and while the console shows nothing. */
  cover(x: number, _y: number): number {
    const { width } = this.round;
    return this.dark || (width && (x < 0 || x >= width)) ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    return this.round.entry(layer, x, y);
  }

  ready(renderer: WideRenderer): boolean {
    this.place();
    const { reg } = this.machine.vdp;
    this.dark = (reg[1] & 0x40) === 0;
    if (this.dark) return true;
    if (!this.shown()) return false;
    this.differed = renderer.mapMismatches(this, 0, DIFFERENT) + renderer.mapMismatches(this, 1, DIFFERENT);
    if (this.differed > DIFFERENT) return false;
    this.wholePlaces();
    return true;
  }

  private shown(): boolean {
    const { reg } = this.machine.vdp;
    return (reg[12] & 0x81) === 0x81 && reg[16] === 1 && (reg[11] & 7) === 0 && reg[2] === 0x30 && this.round.read(true);
  }

  /** Where the layers stand, by the chip: the game's own words may be a picture ahead. */
  private place(): void {
    const { ram, vdp } = this.machine;
    const table = (vdp.reg[13] & 0x3f) << 10;
    const near = (chip: number, own: number): number => own + ((((chip - own) & 1023) + 512) & 1023) - 512;
    for (let p = 0; p < 2; p++) {
      this.originX[p] = near(-word(vdp.vram, table + p * 2), word(ram, CAMERA_X[p]));
      this.originY[p] = near(vdp.vsram[p], s16(word(ram, CAMERA_Y[p])));
      this.scrollX[p] = -this.originX[p];
      this.scrollY[p] = this.originY[p];
    }
  }

  /** The chip keeps nine bits of a place across: what stands far to the right would come out at the far left. */
  private wholePlaces(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    this.spriteSet.fill(0);
    for (let n = 0; n < 80; n++) {
      const at = table + n * 8;
      const across = word(vram, at + 6);
      if (across < 512 || across >= 1024) continue;
      this.spriteSet[n] = 1;
      this.spriteEntry.set([across - 128, (word(vram, at) & 511) - 128, vram[at + 2], word(vram, at + 4)], n * 4);
    }
  }

  beforeFrame(): boolean {
    const { machine, round, things } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const loaded = machine.frame !== this.frame + 1;
    if (loaded) things.forget();
    this.frame = machine.frame;
    // The size changes only while nothing is shown. A loaded state may begin in the middle of a round.
    if (loaded || (machine.vdp.reg[1] & 0x40) === 0) this.wide = round.read();
    const on = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = on ? "round" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    const spare = on ? this.viewWidth - WIDTH : 0;
    const left = round.width ? before(spare, round.width * 8, word(machine.ram, CAMERA_X[0])) : spare >> 1;
    things.left = left;
    things.right = spare - left;
    return renderer.setView(left, spare - left, 0, 0);
  }
}

export function wideView(machine: Genesis): RoundView {
  return new RoundView(machine);
}
