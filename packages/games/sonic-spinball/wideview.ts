// A bigger picture of the table on all four sides: both layers from the cartridge's own map of it, everything the game
// left out because it lies outside the console's picture, and the score strip along the top of the whole picture.
// Bonus stages, the multi-ball stage and the story are other pictures and keep the console's size.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, SizeChooser } from "../shared/widesize.ts";
import { FarSprites } from "./sprites.ts";
import { CAMERA_X, CAMERA_Y, comes, comingCamera, farY, HEIGHT, MODE, TABLE, Table } from "./table.ts";

const WIDTH = 320;
const LINES = 224;
/** The sideways scroll, a word for each layer, in video memory. */
const SCROLL = 0xfc00;
/** The score strip: three rows of the window plane. */
const STRIP_ROWS = 3;

/**
 * The first two sprites are blank and stand at the left edge of the strip's lines: they keep every other sprite off
 * them ($D8214). Where the strip was the table shows now, with its sprites.
 */
const MASKS = 2;
const NOWHERE = 0x4000;

/** Pixels before the console's picture on one axis: it stands in the middle, and nearer an end of the table where the table ends. */
export function before(view: number, console: number, table: number, camera: number): number {
  const spare = Math.max(0, view - console);
  const even = spare >> 1;
  if (table <= view) return Math.max(0, Math.min(spare, camera + ((view - table) >> 1)));
  return Math.max(0, Math.min(spare, Math.min(camera, Math.max(even, camera + console + spare - table))));
}

class SpinballView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = LINES;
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
  parkedY = 0;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly extraEntry: Int16Array;
  readonly mapTiles: Uint8Array;
  readonly topPanelAcross = true;
  private readonly machine: Genesis;
  private readonly table: Table;
  private readonly far: FarSprites;
  private readonly size = new SizeChooser();
  private frame = -2;
  private camera: [number, number] = [0, 0];

  constructor(machine: Genesis) {
    this.machine = machine;
    this.table = new Table(machine.rom);
    this.far = new FarSprites(machine);
    this.extraEntry = this.far.entries;
    this.mapTiles = this.far.tiles;
    for (let i = 0; i < MASKS; i++) {
      this.spriteSet[i] = 1;
      this.spriteEntry[i * 4 + 1] = NOWHERE;
    }
  }

  get extraCount(): number {
    return this.far.count;
  }

  get topPanel(): number {
    return this.panelsAtEdges && this.machine.vdp.reg[18] === STRIP_ROWS ? STRIP_ROWS * 8 : 0;
  }

  /** Black past the ends of the table. */
  cover(x: number, y: number): number {
    return x < 0 || y < 0 || x * 8 >= this.table.width || y * 8 >= HEIGHT ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    return this.table.entry(layer, x, y);
  }

  private place(): boolean {
    const { ram } = this.machine;
    if (!this.table.open(u16(ram, TABLE))) return false;
    const x = s16(ram, CAMERA_X);
    const y = s16(ram, CAMERA_Y);
    for (const layer of [0, 1]) {
      this.originX[layer] = x;
      this.scrollX[layer] = -x;
      this.originY[layer] = this.scrollY[layer] = layer ? farY(this.table.id, y) : y;
    }
    return true;
  }

  /** The planes hold the table where the camera is. */
  private matches(renderer: WideRenderer): boolean {
    const { reg } = this.machine.vdp;
    if ((reg[12] & 0x81) !== 0x81 || reg[2] !== 0x30 || reg[4] !== 7 || reg[16] !== 1 || !this.place()) return false;
    return renderer.mapMismatches(this, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  ready(): boolean {
    const renderer = wideRenderer(this.machine);
    if (renderer === null || !this.matches(renderer)) return false;
    // The interrupt is often still drawing new rows at the first line, behind the score strip, and scrolls after that.
    // The sides go where the whole frame below the strip will be.
    const { vram, vsram } = this.machine.vdp;
    for (const layer of [0, 1]) {
      this.originX[layer] = this.camera[0];
      this.scrollX[layer] = u16(vram, SCROLL + layer * 2);
      this.originY[layer] = layer ? farY(this.table.id, this.camera[1]) : this.camera[1];
      this.scrollY[layer] = vsram[layer];
    }
    return true;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    renderer.map = this;
    const mode = u16(ram, MODE);
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a table.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const wide = mode !== 0 && this.matches(renderer);
    const size = this.size.step(wide ? "wide" : "console", dark, jumped);
    const shown = size === "wide" && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > LINES);
    this.scene = shown ? "table" : "console";
    renderer.around = shown ? "map" : "none";
    this.camera = comingCamera(ram);
    let changed: boolean;
    if (shown) {
      const across = Math.max(WIDTH, this.viewWidth | 0);
      const down = Math.max(LINES, this.viewHeight | 0);
      const [x, y] = this.camera;
      const left = before(across, WIDTH, this.table.width, x);
      const top = before(down, LINES, HEIGHT, y);
      changed = renderer.setView(left, across - WIDTH - left, top, down - LINES - top);
      this.far.left = left;
      this.far.right = across - WIDTH - left;
      this.far.top = top;
      this.far.bottom = down - LINES - top;
    } else {
      changed = renderer.setView(0, 0, 0, 0);
      this.far.left = this.far.right = this.far.top = this.far.bottom = 0;
    }
    this.far.step(comes(ram));
    return changed;
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new SpinballView(machine);
}
