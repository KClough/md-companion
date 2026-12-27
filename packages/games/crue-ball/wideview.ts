// A bigger picture of the table: the lane beside it at all times, and more of it above and below, from the game's own
// map in work RAM with the targets and monsters that stand there. The display with the score goes along the foot of the
// picture. Bonus stages and titles are other pictures and keep the console's size.
import type { TallTable, WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, SizeChooser } from "../shared/widesize.ts";
import { FarSprites, LIST_DONE } from "./sprites.ts";
import { ACROSS, AWAY, ball, CAMERA, entry, HEIGHT, TABLE_LINES, WIDTH } from "./table.ts";
import { tallTable } from "./tall.ts";

const SCREEN = 320;
const LINES = 224;
/** The display: the window plane's last three rows. On the way up to a bonus stage it is off, and the table goes on there. */
const DISPLAY = LINES - TABLE_LINES;
const DISPLAY_ROW = 0x99;
/** The camera's height where every ball begins. While the screen is still black the picture takes its size for it. */
const START = 0x248;

/** Rows of the table above the console's picture, of `spare` for both sides: as many as below it, and less near an end of the table. `lines`: rows of it in the console's. */
export function rowsAbove(spare: number, camera: number, lines = TABLE_LINES): number {
  const down = lines + spare;
  if (down >= HEIGHT) return Math.max(0, Math.min(spare, camera + ((down - HEIGHT) >> 1)));
  return Math.max(0, Math.min(spare, camera, Math.max(spare >> 1, camera + down - HEIGHT)));
}

/** Columns left of it: the table stays in the middle while the game's own picture moves over to the lane. */
export function columnsLeft(across: number, camera: number): number {
  const spare = across - SCREEN;
  // The renderer takes the display to the foot only with a column on both sides.
  return Math.max(1, Math.min(spare - 1, camera + ((across - WIDTH) >> 1)));
}

class CrueBallView implements WideViewRules, MapSource {
  viewWidth = SCREEN;
  viewHeight = LINES;
  panelsAtEdges = true;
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
  readonly extraEntry: Int16Array;
  readonly topPanelSplit = SCREEN;
  readonly tall: TallTable;
  private seenBall: { x: number; y: number } | null = null;
  private readonly machine: Genesis;
  private readonly far: FarSprites;
  private readonly size = new SizeChooser();
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new FarSprites(machine);
    this.extraEntry = this.far.entries;
    this.tall = tallTable(
      machine,
      () => this.cornerNow(),
      () => this.seenBall,
      () => this.bottomPanel ?? 0,
    );
  }

  /** Where the table's corner came to lie in the picture just drawn. */
  private cornerNow(): { x: number; y: number } | null {
    const renderer = wideRenderer(this.machine);
    if (this.scene !== "table" || !renderer?.mapDrawn) return null;
    return { x: renderer.left - this.originX[0], y: renderer.top - this.originY[0] };
  }

  get extraCount(): number {
    return this.far.count;
  }

  get bottomPanel(): number | undefined {
    return this.machine.vdp.reg[18] === DISPLAY_ROW ? DISPLAY : undefined;
  }

  /** Black past the ends of the table. */
  cover(x: number, y: number): number {
    return x < 0 || y < 0 || x * 8 >= WIDTH || y * 8 >= HEIGHT ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    return entry(this.machine.ram, layer, x, y);
  }

  /** Where the chip shows the table now. The camera in memory may be a step ahead: the scroll has its low eight bits. */
  private place(): void {
    const { ram, vdp } = this.machine;
    const camera = u16(ram, CAMERA);
    for (const layer of [0, 1]) {
      const at = layer * 2;
      this.scrollX[layer] = s16(vdp.vram, at);
      this.originX[layer] = -((this.scrollX[layer] << 23) >> 23);
      this.scrollY[layer] = vdp.vsram[layer];
      this.originY[layer] = camera + (((vdp.vsram[layer] - camera) << 24) >> 24);
    }
  }

  /** The planes hold the table where the camera is. */
  private matches(renderer: WideRenderer): boolean {
    const { reg, vsram } = this.machine.vdp;
    if ((reg[12] & 0x81) !== 0x81 || reg[2] !== 0x30 || reg[4] !== 7 || reg[16] !== 1 || reg[13] !== 0 || vsram[0] !== vsram[1])
      return false;
    if ((reg[18] !== DISPLAY_ROW && reg[18] !== 0) || this.machine.ram[AWAY] !== 0) return false;
    this.place();
    return renderer.mapMismatches(this, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  ready(): boolean {
    const renderer = wideRenderer(this.machine);
    if (renderer === null) return false;
    this.place();
    return true;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    renderer.map = this;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a table.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const coming = dark && u16(ram, CAMERA) === START && ram[AWAY] === 0;
    const size = this.size.step(coming || this.matches(renderer) ? "wide" : "console", dark, jumped);
    const across = Math.max(SCREEN, this.viewWidth | 0);
    const down = Math.max(LINES, this.viewHeight | 0);
    const shown = size === "wide" && !this.forceConsole && across >= SCREEN + 2;
    this.scene = shown ? "table" : "console";
    renderer.around = shown ? "map" : "none";
    const { far } = this;
    far.left = far.right = far.top = far.bottom = 0;
    if (shown) {
      far.left = columnsLeft(across, -((s16(ram, ACROSS) << 23) >> 23));
      far.right = across - SCREEN - far.left;
      far.top = rowsAbove(down - LINES, Math.max(0, s16(ram, CAMERA)), LINES - (this.bottomPanel ?? 0));
      far.bottom = down - LINES - far.top;
    }
    const changed = renderer.setView(far.left, far.right, far.top, far.bottom);
    far.step();
    // The ball as the next picture has it, with the list of sprites.
    if (ram[LIST_DONE] !== 0) this.seenBall = ball(ram);
    if (shown) this.layDisplay(renderer);
    return changed;
  }

  /** Once the renderer has put the display in the lower left corner: into the middle, its frame on to both sides. */
  private layDisplay(renderer: WideRenderer): void {
    const { vdp } = this.machine;
    const draw = vdp.onLine;
    if (!draw) return;
    const last = vdp.pictureLines - 1;
    vdp.onLine = (line) => {
      draw(line);
      if (line !== last) return;
      vdp.onLine = draw;
      if (renderer.mapDrawn && this.bottomPanel) spread(renderer);
    };
  }
}

const held = new Uint32Array(SCREEN);

function spread({ pixels, outWidth, outHeight, seenWidth, seenHeight }: WideRenderer): void {
  // A zoom too big for the screen cuts these off; the renderer has moved the display in by them.
  const cutX = seenWidth < outWidth ? Math.ceil((outWidth - seenWidth) / 2) : 0;
  const cutY = seenHeight < outHeight ? Math.ceil((outHeight - seenHeight) / 2) : 0;
  const from = Math.min(cutX, outWidth - SCREEN);
  const middle = (outWidth - SCREEN) >> 1;
  for (let y = 0; y < DISPLAY; y++) {
    const row = (outHeight - DISPLAY - cutY + y) * outWidth;
    held.set(pixels.subarray(row + from, row + from + SCREEN));
    // The display is a pattern of 8 pixels, blank at both ends of its text.
    for (let x = 0; x < outWidth; x++) {
      const at = x - middle;
      pixels[row + x] = held[at < 0 ? ((at % 8) + 8) % 8 : at < SCREEN ? at : at % 8];
    }
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new CrueBallView(machine);
}
