// More of the level on all four sides: the ground and the scenery behind it from the game's own two maps, and everything
// the game leaves out because its own picture has no room for it. The picture stops where the room does. The status bar,
// one torn strip of parchment, is parted into the two top corners, each part with a rolled end of its own.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer, type WideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, SizeChooser } from "../shared/widesize.ts";
import { chipReady, levelCell, nothingBehind, places, room } from "./level.ts";
import { FarSprites } from "./sprites.ts";

const WIDTH = 256;
const LINES = 224;
/** The status bar, and where it parts: between the flying gauge and the lives. */
const BAR = 40;
const SPLIT = 168;
/** A roll's columns, the lines it goes down to, the parchment's border at that end, and some of its columns with no words on them. */
const ROLL = 28;
const ROLL_LINES = 12;
const BORDER = 15;
const PLAIN = 74;
const PLAIN_COLUMNS = 6;
/** The picture is ready and waits for the interrupt ($E0A); it is sent ($4926). */
const WAITS = 0xe0a;

/** Pixels before the console's picture on one axis: it stands in the middle, and nearer an end of the room where the room ends. */
export function before(view: number, console: number, from: number, to: number, camera: number): number {
  const spare = Math.max(0, view - console);
  if (to - from <= view) return Math.max(0, Math.min(spare, camera - from + ((view - (to - from)) >> 1)));
  return Math.max(0, Math.min(spare, Math.min(camera - from, Math.max(spare >> 1, camera + console + spare - to))));
}

/** The closing end of a part of the bar: the strip's own roll above, its border and plain parchment under it. */
function end(right: boolean): number[][] {
  const columns: number[][] = [];
  for (let k = 0; k < ROLL; k++) {
    const roll = right ? WIDTH - ROLL + k : k;
    const border = right ? k >= ROLL - BORDER : k < BORDER;
    const under = border ? roll : PLAIN + (k % PLAIN_COLUMNS);
    columns.push(Array.from({ length: BAR }, (_, line) => (line < ROLL_LINES ? roll : under)));
  }
  return columns;
}

class LevelView implements WideViewRules, MapSource {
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
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly topPanel = BAR;
  readonly topPanelSplit = SPLIT;
  readonly topPanelCaps = { left: end(true), right: end(false) };
  topPanelInMiddle = false;
  readonly extraEntry: Int16Array;
  readonly mapTiles: Uint8Array;
  private readonly machine: Genesis;
  private readonly far: FarSprites;
  private readonly size = new SizeChooser();
  private frame = -2;
  private part = { left: 0, right: 0, top: 0, bottom: 0 };
  /** The next picture is ready in work RAM. */
  private waits = false;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new FarSprites(machine);
    this.extraEntry = this.far.entries;
    this.mapTiles = this.far.tiles;
    machine.onExec(WAITS, () => {
      this.waits = true;
    });
  }

  get extraCount(): number {
    return this.far.count;
  }

  /** Black past the ends of the room. */
  cover(x: number, y: number): number {
    const { left, right, top, bottom } = this.part;
    return x * 8 < left || x * 8 >= right || y * 8 < top || y * 8 >= bottom ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    const { ram, vdp } = this.machine;
    if (layer === 0) return levelCell(ram, 0, x, y);
    if (!nothingBehind(ram)) return levelCell(ram, 1, x, y);
    return u16(vdp.vram, ((vdp.reg[4] & 7) << 13) + (((y & 31) << 6) | (x & 63)) * 2);
  }

  /** Both maps where the picture sent last has them. */
  private place(): void {
    const { x, y, high } = places(this.machine.ram);
    for (const layer of [0, 1]) {
      this.originX[layer] = x[layer];
      this.scrollX[layer] = -x[layer];
      this.originY[layer] = y[layer];
      this.scrollY[layer] = high[layer];
    }
  }

  ready(renderer: WideRenderer): boolean {
    this.waits = false;
    if (room(this.machine.ram) === null) return false;
    this.place();
    this.topPanelInMiddle = !this.panelsAtEdges || renderer.outWidth < WIDTH + 4 * ROLL;
    this.far.step();
    return true;
  }

  beforeFrame(): boolean {
    const { machine, far } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    renderer.map = this;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a level.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    if (jumped) far.forget();
    const part = room(ram);
    if (part) this.part = part;
    let fits = false;
    if (part && chipReady(machine)) {
      // What the planes hold belongs to the picture sent last.
      if (jumped || this.originX[0] < 0 || dark) this.place();
      fits = renderer.mapMismatches(this, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
    }
    const size = this.size.step(fits ? "wide" : "console", dark, jumped);
    const shown = size === "wide" && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > LINES);
    this.scene = shown ? "level" : "console";
    renderer.around = shown ? "map" : "none";
    far.left = far.right = far.top = far.bottom = 0;
    if (shown) {
      const { left, right, top, bottom } = this.part;
      const spareX = Math.max(0, (this.viewWidth | 0) - WIDTH);
      const spareY = Math.max(0, (this.viewHeight | 0) - LINES);
      const now = this.waits ? places(ram) : { x: this.originX, y: this.originY };
      far.left = before(WIDTH + spareX, WIDTH, left, right, now.x[0]);
      // The bar parts only where there is something on both sides: one column at least.
      if (spareX > 1) far.left = Math.max(1, Math.min(spareX - 1, far.left));
      far.right = spareX - far.left;
      far.top = before(LINES + spareY, LINES, top, bottom, now.y[0]);
      far.bottom = spareY - far.top;
    }
    return renderer.setView(far.left, far.right, far.top, far.bottom);
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new LevelView(machine);
}
