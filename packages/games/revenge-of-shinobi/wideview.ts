// The wide view of a stage: more of it on both sides, both layers from the plans the game draws them from, with every
// thing the game keeps alive there. At an end of the stage the console's picture stands nearer that end, so that the
// whole width shows the stage. The title, the cards and the story keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { Layer, s16, word } from "./map.ts";
import { Pieces } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** What the game is doing: 2 a stage, 9 a stage played by the machine before the title. */
export const DOING = 0xe100;
const STAGES = new Set([2, 9]);
/** Rows of the window: the status bar; more while the pause box is open. */
const BAR_ROWS = 3;
/** Where the frame round the chosen ninjitsu stands, as the chip counts. */
const FRAME_X = 0xc3d0;
/** Cells of the picture that may differ from the plans: a door that opens, a wall that breaks. */
const DIFFERENT = 120;
const ROWS = HEIGHT / 8 + 1;

/**
 * Pixels before the console's picture, `spare` wider, `at` pixels into a stage `length` long: the picture stays inside
 * the stage, or a stage smaller than the picture stands in its middle. Always one at least on each side: the status
 * bar's parts need both.
 */
export function before(spare: number, length: number, at: number): number {
  const view = WIDTH + spare;
  const left = length <= view ? ((view - length) >> 1) + at : Math.max(at + view - length, Math.min(spare >> 1, at));
  return Math.max(1, Math.min(spare - 1, left));
}

/** `v` moved by whole turns of `round` to the place nearest `near`. */
const nearest = (v: number, near: number, round: number): number => near + ((((v - near) % round) + round * 1.5) % round) - round / 2;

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
  topPanel = 0;
  topPanelBelow = 0;
  topPanelInMiddle = false;
  // The bar parts in the empty stretch between the life and the knives; each part gets a closed end like the bar's own.
  readonly topPanelSplit = 112;
  readonly topPanelEnds = 8;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  /** Cells that differed in the last picture. */
  differed = 0;
  private readonly machine: Genesis;
  private readonly layers: readonly Layer[];
  private readonly pieces: Pieces;
  /** For each plane and row of cells: how many cells the plan's column is past the plane's, or NaN where the row shows the plane as it stands. */
  private readonly across = new Float64Array(2 * ROWS);
  /** For each plane and row: the plane's pixel at the picture's left edge. */
  private readonly rowX = new Int32Array(2 * ROWS);
  private readonly firstRow = new Int32Array(2);
  private readonly fine = new Int32Array(2);
  private readonly down = new Int32Array(2);
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.layers = [new Layer(machine.ram, 0), new Layer(machine.ram, 1)];
    this.pieces = new Pieces(machine);
  }

  get extraCount(): number {
    return this.pieces.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.pieces.shown.entries;
  }

  /** Cells from the ground plane's own start to the stage's, for the ground: it moves as one. */
  get columnsPast(): number {
    return this.across[BAR_ROWS + 1];
  }

  /** Black past the stage's ends. */
  cover(x: number, _y: number): number {
    const at = x + this.columnsPast;
    return at < 0 || at >= this.layers[0].width ? 1 : 0;
  }

  /** The renderer counts cells from the plane's own start: with the origins and scrolls at 0 its places are the chip's. */
  tile(plane: number, x: number, y: number): number {
    const row = Math.max(0, Math.min(ROWS - 1, y - this.firstRow[plane]));
    const across = this.across[plane * ROWS + row];
    return Number.isNaN(across) ? this.plane(plane, x, y) : this.layers[plane].entry(x + across, y + this.down[plane]);
  }

  /** What a plane holds. */
  private plane(plane: number, x: number, y: number): number {
    const { vram, reg } = this.machine.vdp;
    return word(vram, (plane ? (reg[4] & 7) << 13 : (reg[2] & 0x38) << 10) + (y & 31) * 128 + (x & 63) * 2);
  }

  ready(renderer: WideRenderer): boolean {
    if (!this.placeRows() || !this.matches()) return false;
    this.wholePlaces();
    const rows = this.machine.vdp.reg[18] & 0x9f;
    const bar = rows >= BAR_ROWS && rows < 28;
    const parted = this.panelsAtEdges && renderer.topPanelEndsFit();
    this.topPanelInMiddle = !this.panelsAtEdges;
    // Whole in the middle, the bar takes the pause box under it along; parted, only the bar goes to the corners.
    this.topPanel = bar ? (parted ? BAR_ROWS : rows) * 8 : 0;
    this.topPanelBelow = bar && parted ? (rows - BAR_ROWS) * 8 : 0;
    if (bar) this.hideFrame();
    return true;
  }

  /**
   * The frame round the chosen ninjitsu is the list's first sprite. The bar is taken to its new place as the console
   * drew it, with the frame on it, so none is left where the console had it.
   */
  private hideFrame(): void {
    const { vdp, ram } = this.machine;
    const at = (vdp.reg[5] & 0x7e) << 9;
    const y = (word(vdp.vram, at) & 511) - 128;
    if (y < 0 || y >= BAR_ROWS * 8 || word(vdp.vram, at + 6) !== word(ram, FRAME_X)) return;
    this.spriteSet[0] = 1;
    this.spriteEntry[1] = -4096;
  }

  /** The chip keeps nine bits of a place across: what stands far to the right would come out at the far left. */
  private wholePlaces(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    const { across } = this.pieces.shown;
    this.spriteSet.fill(0);
    for (let n = 0; n < 80; n++) {
      if (across[n] >= 0 && across[n] < 512) continue;
      const at = table + n * 8;
      this.spriteSet[n] = 1;
      this.spriteEntry.set([across[n] - 128, (word(vram, at) & 511) - 128, vram[at + 2], word(vram, at + 4)], n * 4);
    }
  }

  /** Reads where every row of cells stands, from the chip's own scroll. */
  private placeRows(): boolean {
    const { vram, vsram, reg } = this.machine.vdp;
    if ((reg[12] & 0x81) !== 0x81 || reg[16] !== 1 || (reg[11] & 7) !== 2) return false;
    const table = (reg[13] & 0x3f) << 10;
    for (let p = 0; p < 2; p++) {
      const layer = this.layers[p];
      if (!layer.width || !layer.height) return false;
      const v = s16(vsram[p] << 8) >> 8;
      this.firstRow[p] = v >> 3;
      this.fine[p] = v & 7;
      this.down[p] = (nearest(v, layer.cameraY, 256) - v) >> 3;
      for (let row = 0; row < ROWS; row++) {
        const line = Math.max(0, Math.min(HEIGHT - 1, row * 8 - this.fine[p] + 4));
        const x = ((-word(vram, table + (line & ~7) * 4 + p * 2) + 256) & 511) - 256;
        this.rowX[p * ROWS + row] = x;
        const at = nearest(x, layer.cameraX, 512);
        // A far layer as wide as the plane is the plane. A wider one can have rows with a speed of their own: they show what the plane holds.
        const own = p === 1 && layer.width > 64 && Math.abs(at - layer.cameraX) > 8;
        this.across[p * ROWS + row] = own ? NaN : (at - x) >> 3;
      }
    }
    return true;
  }

  /** Compares the cells in the console's picture with the plans, below the status bar. */
  private matches(): boolean {
    this.differed = 0;
    for (let p = 0; p < 2; p++) {
      for (let row = BAR_ROWS + 1; row < ROWS - 1; row++) {
        const y = this.firstRow[p] + row;
        const x0 = (this.rowX[p * ROWS + row] + 7) >> 3;
        for (let x = x0; x < x0 + 39; x++) if (this.tile(p, x, y) !== this.plane(p, x, y)) this.differed++;
      }
    }
    return this.differed <= DIFFERENT;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    if (machine.frame !== this.frame + 1) this.pieces.forget();
    this.frame = machine.frame;
    // The number is set while the screen is black, and kept until the next.
    const on = !this.forceConsole && this.viewWidth > WIDTH && STAGES.has(word(machine.ram, DOING));
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    for (const layer of this.layers) layer.read();
    const spare = this.viewWidth - WIDTH;
    const left = before(spare, this.layers[0].width * 8, this.layers[0].cameraX);
    return renderer.setView(left, spare - left, 0, 0);
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
