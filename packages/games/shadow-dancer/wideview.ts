// The wide view of a stage: more of it on both sides, both layers from the pages the game draws them from, with every
// thing the game keeps alive there. At an end of the stage the console's picture stands nearer that end, so that the
// whole width shows the stage. The title, the cards, the story and the falling bonus stage keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { Layer, stageEnds, stageNumber, word } from "./map.ts";
import { Pieces } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** 3 while the stage itself is shown, 1 for the round's map and the stage's card, 0 while the screen is black. */
const SHOWN = 0xcb0;
/** By round: the routine that moves the layers in each stage. */
const MOVERS = 0x11048;
/** Those that never draw the far layer anew: it is what the plane holds, going round. */
const STILL = new Set([0x1133a, 0x11334, 0x111aa, 0x11150, 0x11240]);
/** Cells of the picture that may differ from the pages: a crate that breaks, a door that opens. */
const DIFFERENT = 80;
/** Frames the sides may go on after the last picture that matched. */
const GRACE = 4;

/**
 * Pixels before the console's picture, `spare` wider, `at` pixels into a stage `length` long: the picture stays inside
 * the stage, and a stage smaller than the picture stands in its middle.
 */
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
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  /** Cells that differed in the last picture. */
  differed = 0;
  /** The stage's ends, in pixels of the near layer. */
  start = 0;
  end = 0;
  private readonly machine: Genesis;
  private readonly layers: readonly Layer[];
  private readonly pieces: Pieces;
  private still = false;
  /** The stage the wide size was chosen for, or -1. */
  private wide = -1;
  private left = 0;
  private matched = -1000;
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.layers = [new Layer(machine.rom, machine.ram, 0), new Layer(machine.rom, machine.ram, 1)];
    this.pieces = new Pieces(machine);
  }

  get extraCount(): number {
    return this.pieces.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.pieces.shown.entries;
  }

  /** The tiles of enemies whose tiles are not in video memory. */
  get mapTiles(): Uint8Array {
    return this.pieces.tiles.bytes;
  }

  /** Black past the stage's ends. */
  cover(x: number, _y: number): number {
    return x * 8 < this.start || x * 8 >= this.end ? 1 : 0;
  }

  tile(plane: number, x: number, y: number): number {
    if (plane === 0 || !this.still) return this.layers[plane].entry(x, y);
    return word(this.machine.vdp.vram, 0xe000 + (y & 31) * 128 + (x & 63) * 2);
  }

  /** The stage under way as one number, or -1: the title, the cards, the bonus stage. */
  private stage(): number {
    const { ram } = this.machine;
    if ((ram[SHOWN] & 3) === 1) return -1;
    return stageNumber(ram);
  }

  /** What the cartridge says of the stage: how its far layer moves and where the camera stops. */
  private readStage(stage: number): void {
    const { rom } = this.machine;
    const list = MOVERS + word(rom, MOVERS + (stage >> 3) * 2);
    this.still = STILL.has(list + word(rom, list + (stage & 7) * 2));
    [this.start, this.end] = stageEnds(rom, stage);
  }

  ready(): boolean {
    const { vdp, frame } = this.machine;
    const { reg, vsram } = vdp;
    if (!(reg[1] & 0x40) || reg[2] !== 0x30 || reg[4] !== 7 || reg[11] !== 3 || reg[12] !== 0x81 || reg[13] !== 0x3c || reg[16] !== 1)
      return false;
    for (let p = 0; p < 2; p++) {
      const layer = this.layers[p];
      const fixed = p === 1 && this.still;
      this.originX[p] = fixed ? 0 : layer.x;
      this.scrollX[p] = fixed ? 0 : layer.scrollX;
      this.originY[p] = fixed ? vsram[p] & 255 : layer.y;
      this.scrollY[p] = fixed ? vsram[p] & 255 : layer.scrollY;
    }
    if (this.matches()) this.matched = frame;
    else if (frame < this.matched || frame > this.matched + GRACE) return false;
    this.placeSprites();
    return true;
  }

  /** Compares the cells in the console's picture with the pages. */
  private matches(): boolean {
    const { vram } = this.machine.vdp;
    this.differed = 0;
    for (let p = 0; p < (this.still ? 1 : 2); p++) {
      const layer = this.layers[p];
      if (!layer.width || !layer.height) return false;
      const base = p ? 0xe000 : 0xc000;
      const x0 = (layer.x + 7) >> 3;
      const y0 = (layer.y + 7) >> 3;
      const dx = (layer.x + layer.scrollX) >> 3;
      const dy = (layer.scrollY - layer.y) >> 3;
      for (let y = y0; y < y0 + 27; y++)
        for (let x = x0; x < x0 + 39; x++)
          if (layer.entry(x, y) !== word(vram, base + ((y + dy) & 31) * 128 + ((x - dx) & 63) * 2)) this.differed++;
    }
    return this.differed <= DIFFERENT;
  }

  /** The status display goes to the sides, and a piece the chip would wrap round gets its whole place. */
  private placeSprites(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    const { across, display } = this.pieces.shown;
    const right = this.viewWidth - WIDTH - this.left;
    this.spriteSet.fill(0);
    for (let n = 0; n < 80; n++) {
      const at = table + n * 8;
      const size = vram[at + 2];
      let x = (word(vram, at + 6) & 511) - 128;
      if (display[n]) {
        if (!this.panelsAtEdges) continue;
        const middle = x + (((size >> 2) & 3) + 1) * 4;
        x += middle < WIDTH / 3 ? -this.left : middle >= (WIDTH * 2) / 3 ? right : (right - this.left) >> 1;
        this.spriteSet[n] = 2;
      } else {
        if (across[n] >= 0 && across[n] < 512) continue;
        x = across[n] - 128;
        this.spriteSet[n] = 1;
      }
      this.spriteEntry.set([x, (word(vram, at) & 511) - 128, size, word(vram, at + 4)], n * 4);
    }
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    if (machine.frame !== this.frame + 1 || this.wide < 0) this.pieces.forget();
    this.frame = machine.frame;
    for (const layer of this.layers) layer.read();
    const stage = this.stage();
    if (stage !== this.wide) this.wide = -1;
    // The size is chosen once the stage's ground stands in the plane, before it lights up, and kept until the stage is over.
    if (stage >= 0 && this.wide < 0 && this.layers[0].width) {
      this.readStage(stage);
      if (this.matches()) this.wide = stage;
    }
    const on = this.wide >= 0 && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    const spare = on ? this.viewWidth - WIDTH : 0;
    this.left = before(spare, this.end - this.start, this.layers[0].x - this.start);
    this.pieces.left = this.left;
    this.pieces.right = spare - this.left;
    return renderer.setView(this.left, spare - this.left, 0, 0);
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
