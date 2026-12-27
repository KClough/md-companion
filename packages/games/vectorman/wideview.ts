import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { BLANK, FIELD, Layer, LAYERS, word } from "./map.ts";
import { FarPieces } from "./sprites.ts";

/** The day being played, 0 to 15; anything else is a title, a story, a bonus round or the end ($1A074). */
const DAY = 0xc47e;
/** The low word of the pointer to the layer the player is on ($BE5C). */
const PLAYER_LAYER = 0xbe5e;
const SCROLL = 0x4000;
const SPRITES = 0x4800;
/** The tile word of the black strip. */
const SEAM = 0xe7f0;
/** Cells of the picture that may differ from the layouts: a floor being knocked about, a column on its way. */
const DIFFERENT = 160;

/** The sea: beams of light under water. The game picks columns by lot and turns over the priority bit of 16 rows from here ($28792). */
const SEA = 2;
const BEAMS_TOP = 28;
const BEAMS = 16;
const BEAM_COLUMNS = 34;
/** The floor of lights: a turning arm on plane A, always whole in the console's picture, and squares changed on plane B only. */
const LIGHTS = 10;
/** The rails: plane A is the enemy alone, over land that goes round. */
const RAILS = 1;
/** The tower of wind, one picture and a half wide, in front of clouds that go round. */
const WIND = 15;

class DayView implements WideViewRules, MapSource {
  viewWidth = 320;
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
  /** Days that scroll by columns move them together at the sides. */
  readonly columnScroll = true;
  parkedY = 0;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly extraEntry: Int16Array;
  readonly mapTiles: Uint8Array;
  private readonly machine: Genesis;
  private readonly far: FarPieces;
  private readonly layers: readonly Layer[];
  private wide = false;
  private day = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new FarPieces(machine);
    this.extraEntry = this.far.entries;
    this.mapTiles = this.far.tiles;
    this.layers = LAYERS.map(() => new Layer(machine.ram, machine.rom));
  }

  get extraCount(): number {
    return this.far.count;
  }

  /** Black past the ends of the layout the player is on. */
  cover(x: number, _y: number): number {
    const layer = this.layers[this.primary];
    return !layer.endless && this.day !== RAILS && this.day !== WIND && (x < 0 || x >= layer.width * 4) ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    const map = this.layers[layer];
    const end = map.width * 4;
    if (x < 0 || x >= end) {
      const mirrored = (x < 0 ? -1 : 2 * end - 1) - x;
      // Nothing there, but the edge's priority goes on: it lights the land behind.
      if (layer === 0 && this.day === RAILS) return BLANK | (map.entry(x < 0 ? 0 : end - 1, y) & 0x8000);
      // The wind, and a far view of one or two pictures that moves slower than the level, end too soon for a wider picture: they go on as their own reflection.
      if (layer === this.primary ? this.day === WIND : !map.repeats && map.width <= 32) return map.direct(mirrored, map.rowOf(y)) ^ 0x800;
    }
    const entry = map.entry(x, y);
    if (this.day === SEA && layer === 0 && y >= BEAMS_TOP && y < BEAMS_TOP + BEAMS) return this.beam(entry, x, y);
    if (this.day === LIGHTS) {
      if (layer === 0) return BLANK;
      const shown = this.plane(layer, x, y);
      return shown === map.entry(x, y - 32) || shown === map.entry(x, y + 32) ? entry : shown;
    }
    // A plane that is filled once and then streamed by whole columns still holds rows from further down where nothing has been streamed yet.
    if (map.columnsOnly && y >= 32) {
      const lower = map.direct(x, y);
      if (lower !== entry && this.plane(layer, x, y) === lower) return lower;
    }
    return entry;
  }

  private plane(layer: number, x: number, y: number): number {
    const { vram, reg } = this.machine.vdp;
    return word(vram, layer * 0x2000 + (y & (reg[16] & 0x10 ? 63 : 31)) * 128 + (x & 63) * 2);
  }

  /** The light beams go on at the sides: behind the player as they were left, elsewhere as the same columns of the picture. */
  private beam(entry: number, x: number, y: number): number {
    const first = (this.layers[0].cameraX + 32) >> 3;
    const same = (a: number, b: number): boolean => ((a ^ b) & 0x7ffc) === 0;
    if (x < first + BEAM_COLUMNS) {
      const shown = this.plane(0, x, y);
      if (same(shown, entry)) return shown;
    }
    const from = first + ((((x - first) % BEAM_COLUMNS) + BEAM_COLUMNS) % BEAM_COLUMNS);
    const lit = (this.plane(0, from, y) ^ this.layers[0].entry(from, y)) & 0x8000;
    return entry ^ lit;
  }

  private read(): boolean {
    const { ram } = this.machine;
    this.day = ram[DAY];
    this.primary = word(ram, PLAYER_LAYER) === LAYERS[1] ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const layer = this.layers[i];
      if (!layer.read(LAYERS[i], this.machine.vdp.reg[16] & 0x10 ? 64 : 32)) return false;
      this.originX[i] = layer.cameraX;
      this.scrollX[i] = -layer.cameraX;
      this.originY[i] = layer.cameraY;
      this.scrollY[i] = layer.cameraY;
    }
    return true;
  }

  /** The chip is set up as every day has it. */
  private shown(): boolean {
    const { reg } = this.machine.vdp;
    return (reg[1] & 0x40) !== 0 && (reg[12] & 0x81) === 0x81 && reg[2] === 0 && reg[4] === 1 && reg[13] === 0x10 && reg[18] === 0x97;
  }

  /** Compares the cells in the console's picture with the layouts, on one line in eight. */
  private matches(): boolean {
    const { vram, vsram, reg } = this.machine.vdp;
    const tall = reg[16] & 0x10 ? 256 : 128;
    let bad = 0;
    for (let i = 0; i < 2; i++) {
      const layer = this.layers[i];
      for (let y = 4; y < FIELD; y += 8) {
        const h = word(vram, SCROLL + i * 2 + (reg[11] & 3 ? y * 4 : 0));
        const x0 = layer.cameraX + (((-h - layer.cameraX + 256) & 511) - 256);
        for (let x = 0; x < 320; x += 8) {
          const v = vsram[(reg[11] & 4 ? (x >> 4) * 2 : 0) + i];
          const cy = (layer.cameraY + (((v - layer.cameraY + tall) & (tall * 2 - 1)) - tall) + y) >> 3;
          const cx = (x0 + x) >> 3;
          // Past an end the chip shows the plane's other end.
          if ((i === 0 && this.day === LIGHTS) || cx < 0 || (cx >= layer.width * 4 && !layer.endless)) continue;
          if (this.tile(i, cx, cy) !== this.plane(i, cx, cy) && ++bad > DIFFERENT) return false;
        }
      }
    }
    return true;
  }

  /**
   * The seven black sprites the game lays over its left seam ($66FA0) go, and the columns under them are drawn.
   * Every other sprite small enough to lie there is named, so that it still shows. The cart on the rails has one piece
   * whose place still holds the layout's start, $400: the chip drops that part, and so does this.
   */
  private sprites(): void {
    const { vram } = this.machine.vdp;
    this.maskLeft = 0;
    this.spriteSet.fill(0);
    for (let n = 0, i = 0; n < 80; n++) {
      const at = SPRITES + i * 8;
      const x = word(vram, at + 6);
      if (word(vram, at + 4) === SEAM && x === 0x80) this.maskLeft = 16;
      else if (this.maskLeft > 0 || x >= 0x400) {
        const e = i * 4;
        this.spriteSet[i] = x >= 0x400 ? 2 : 1;
        this.spriteEntry[e] = (x >= 0x400 ? x & 511 : x) - 128;
        this.spriteEntry[e + 1] = (word(vram, at) & 511) - 128;
        this.spriteEntry[e + 2] = vram[at + 2];
        this.spriteEntry[e + 3] = word(vram, at + 4);
      }
      i = vram[at + 3] & 127;
      if (i === 0 || i >= 80) break;
    }
  }

  ready(renderer: WideRenderer): boolean {
    if (!this.shown() || !this.read() || !this.matches()) return false;
    this.sprites();
    this.bar(renderer);
    return true;
  }

  /** The lines beside the status bar: its two rules go on to the picture's edges. Called as a frame's first line is drawn. */
  private bar(renderer: WideRenderer): void {
    const { vdp } = this.machine;
    const draw = vdp.onLine;
    if (!draw) return;
    vdp.onLine = (line) => {
      draw(line);
      if (line < FIELD) return;
      const { pixels, outWidth, left } = renderer;
      const row = line * outWidth;
      const end = pixels[row + left + 319];
      pixels.fill(end, row, row + left + this.maskLeft);
      pixels.fill(end, row + left + 320, row + outWidth);
      if (line >= vdp.pictureLines - 1) vdp.onLine = draw;
    };
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const { ram, vdp } = this.machine;
    // The size changes only while the screen is off. A loaded state may begin in the middle of a day.
    const off = (vdp.reg[1] & 0x40) === 0;
    if (ram[DAY] < 16) this.wide ||= vdp.reg[18] === 0x97 && (off || (this.shown() && this.read() && this.matches()));
    else this.wide &&= !off && vdp.reg[18] === 0x97;
    const wide = this.wide && !this.forceConsole && this.viewWidth > 320;
    this.scene = wide ? "day" : "console";
    renderer.map = this;
    renderer.around = wide ? "map" : "none";
    const extra = wide ? this.viewWidth - 320 : 0;
    this.far.left = extra >> 1;
    this.far.right = extra - this.far.left;
    this.far.step();
    return renderer.setView(this.far.left, this.far.right, 0, 0);
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new DayView(machine);
}
