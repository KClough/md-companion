// The wide view of a stage: more of it on both sides, from the stage's own maps, with what stands there. At an end of
// the stage the console's picture stands nearer that end, so that the whole width shows the stage.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { LIMIT_LEFT, LIMIT_RIGHT, s16, SCENE, word } from "./facts.ts";
import { Layers, NOTHING, type Region } from "./map.ts";
import { FarThings } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** The status bar: the window plane's first rows. */
const BAR_ROWS = 4;
/** Where the bar is parted: the damage goes left; the lives, the things carried and the score go right. */
const BAR_SPLIT = 108;
/** The stages. The other scenes (title, story, the card between islands) are drawn for the console's picture. */
const STAGES = new Set([10, 11, 13, 14, 15, 17, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
/** Cells of the picture that may differ from the maps. */
const DIFFERENT = 120;
const ROWS = HEIGHT / 8 + 1;

/** Pixels before the console's picture, `spare` wider, `at` pixels into a stage `length` long. Always one at least on each side: the status bar's parts need both. */
export function before(spare: number, length: number, at: number): number {
  const half = spare >> 1;
  if (length <= WIDTH + spare) return half;
  return Math.max(1, Math.min(spare - 1, Math.max(at + WIDTH + spare - length, Math.min(half, at))));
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
  topPanel = 0;
  readonly topPanelSplit = BAR_SPLIT;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly extraEntry: Int16Array;
  /** Cells that differed in the last picture. */
  differed = 0;
  private readonly machine: Genesis;
  private readonly layers: Layers;
  private readonly far: FarThings;
  /** For each plane and row of cells: the plane's pixel at the picture's left edge. */
  private readonly rowX = new Int32Array(2 * ROWS);
  private readonly firstRow = new Int32Array(2);
  private readonly fine = new Int32Array(2);
  private stage = -1;
  private start = 0;
  private end = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.layers = new Layers(machine.ram, machine.rom);
    this.far = new FarThings(machine);
    this.extraEntry = this.far.entries;
  }

  get extraCount(): number {
    return this.far.count;
  }

  cover(): number {
    return 0;
  }

  /** The renderer counts cells from the plane's own start: with the origins and scrolls at 0 its places are the chip's. */
  tile(plane: number, x: number, y: number): number {
    const row = y - this.firstRow[plane];
    if (row < 0 || row >= ROWS) return NOTHING;
    const px = x * 8 - this.rowX[plane * ROWS + row];
    const py = Math.max(0, Math.min(HEIGHT - 1, row * 8 - this.fine[plane] + 4));
    // A far layer's cells do not begin where its region does: the one across its edge belongs to it.
    const r = this.layers.at(plane, px + 4, py) ?? this.layers.at(plane, px + 12, py) ?? this.layers.at(plane, px - 4, py);
    return r === null ? NOTHING : this.cell(r, x, px + 4, py);
  }

  private cell(r: Region, x: number, px: number, py: number): number {
    // The first pixel before a map shows what its first column does.
    return this.layers.entry(r, r.wholeRows ? (x - r.column) & 63 : Math.max(0, (px + r.x) >> 3), (py + r.y) >> 3);
  }

  ready(renderer: WideRenderer): boolean {
    if (!this.placeRows() || !this.matches()) return false;
    if (this.machine.vdp.reg[18] === BAR_ROWS) this.fillBar(renderer);
    return true;
  }

  /**
   * The status bar goes on between its two parts, or beside it in the middle: above some stages there is only sky,
   * which the bar hides. Its first two columns are plain. Called as a frame's first line is drawn.
   */
  private fillBar(renderer: WideRenderer): void {
    const { vdp } = this.machine;
    const draw = vdp.onLine;
    if (!draw) return;
    const { left, outWidth, topPanel } = { left: renderer.left, outWidth: renderer.outWidth, topPanel: this.topPanel };
    const cutX = topPanel ? Math.max(0, Math.ceil((outWidth - renderer.seenWidth) / 2)) : 0;
    const cutY = topPanel ? Math.max(0, Math.ceil((renderer.outHeight - renderer.seenHeight) / 2)) : 0;
    const spans = topPanel ? [cutX + BAR_SPLIT, outWidth - cutX - (WIDTH - BAR_SPLIT)] : [0, left, left + WIDTH, outWidth];
    const plain = topPanel ? cutX : left;
    vdp.onLine = (line) => {
      draw(line);
      if (line < vdp.pictureLines - 1) return;
      vdp.onLine = draw;
      const { pixels } = renderer;
      for (let y = cutY; y < cutY + BAR_ROWS * 8; y++) {
        const row = y * outWidth;
        const pair = [pixels[row + plain], pixels[row + plain + 1]];
        for (let i = 0; i < spans.length; i += 2) for (let x = spans[i]; x < spans[i + 1]; x++) pixels[row + x] = pair[(x - plain) & 1];
      }
    };
  }

  /** Reads where every row of cells stands, from the chip's own scroll. */
  private placeRows(): boolean {
    const { vram, vsram, reg } = this.machine.vdp;
    if ((reg[12] & 0x81) !== 0x81 || reg[16] !== 1 || !this.layers.count) return false;
    const table = (reg[13] & 0x3f) << 10;
    const mode = reg[11] & 3;
    for (let p = 0; p < 2; p++) {
      const v = ((vsram[p] + 128) & 255) - 128;
      this.firstRow[p] = v >> 3;
      this.fine[p] = v & 7;
      for (let row = 0; row < ROWS; row++) {
        const line = Math.max(0, Math.min(HEIGHT - 1, row * 8 - this.fine[p] + 4));
        const h = word(vram, table + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + p * 2);
        this.rowX[p * ROWS + row] = ((-h + 256) & 511) - 256;
      }
    }
    return true;
  }

  /** Compares the cells in the console's picture with the maps, below the status bar. */
  private matches(): boolean {
    const { vram, reg } = this.machine.vdp;
    const base = [(reg[2] & 0x38) << 10, (reg[4] & 7) << 13];
    this.differed = 0;
    for (let p = 0; p < 2; p++) {
      for (let row = BAR_ROWS + 1; row < ROWS - 1; row++) {
        const y = this.firstRow[p] + row;
        const x0 = (this.rowX[p * ROWS + row] + 7) >> 3;
        for (let x = x0; x < x0 + 39; x++) {
          if (this.tile(p, x, y) !== word(vram, base[p] + (y & 31) * 128 + (x & 63) * 2)) this.differed++;
        }
      }
    }
    return this.differed <= DIFFERENT;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const { ram, vdp } = this.machine;
    const scene = word(ram, SCENE);
    // The scene's number is set while the screen is black, and kept until the next.
    const on = !this.forceConsole && this.viewWidth > WIDTH && STAGES.has(scene);
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    this.topPanel = on && this.panelsAtEdges && (vdp.reg[18] & 0x9f) === BAR_ROWS ? BAR_ROWS * 8 : 0;
    if (!on) {
      this.stage = -1;
      this.far.left = this.far.right = 0;
      return renderer.setView(0, 0, 0, 0);
    }
    this.layers.read();
    const spare = this.viewWidth - WIDTH;
    this.far.left = this.place(scene, spare);
    this.far.right = spare - this.far.left;
    this.far.step();
    return renderer.setView(this.far.left, this.far.right, 0, 0);
  }

  /** Where the console's picture stands in the bigger one. */
  private place(scene: number, spare: number): number {
    const { ram } = this.machine;
    const { cameraX } = this.layers;
    if (scene !== this.stage) {
      this.stage = scene;
      this.start = 0x7fff;
      this.end = -0x8000;
    }
    this.start = Math.min(this.start, s16(word(ram, LIMIT_LEFT)));
    this.end = Math.max(this.end, s16(word(ram, LIMIT_RIGHT)) + WIDTH);
    return before(spare, this.end - this.start, cameraX - this.start);
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
