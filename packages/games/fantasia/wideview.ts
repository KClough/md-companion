// More of the part round the console's picture: both planes from the part's own screens in the cartridge, and everything
// that stands there. The picture stops where the part does.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer, type WideRenderer } from "../../wideview/render.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, SizeChooser } from "../shared/widesize.ts";
import { partSize, planeAt, planeCell } from "./level.ts";
import { DISPLAY, DISPLAY_Y, FarSprites, MADE } from "./sprites.ts";

const WIDTH = 320;
const LINES = 224;
/** Spells to the left of the first, hearts and lives from the second on; the score between them. */
const SPELLS_END = 0xc4;
const HEARTS = 0x130;

/** Pixels before the console's picture on one axis: it stands in the middle, and nearer an end of the part where the part ends. */
export function before(view: number, console: number, part: number, camera: number): number {
  const spare = Math.max(0, view - console);
  if (part <= view) return Math.max(0, Math.min(spare, camera + ((view - part) >> 1)));
  return Math.max(0, Math.min(spare, Math.min(camera, Math.max(spare >> 1, camera + console + spare - part))));
}

/** The value near `about` that the chip shows as `scroll` on a plane this long. */
const unwrap = (scroll: number, about: number, length: number): number =>
  about + ((((scroll - about) % length) + length + (length >> 1)) % length) - (length >> 1);

class PartView implements WideViewRules, MapSource {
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
  private readonly machine: Genesis;
  private readonly far: FarSprites;
  private readonly size = new SizeChooser();
  private frame = -2;
  /** The part in cells. */
  private across = 0;
  private down = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new FarSprites(machine);
    this.extraEntry = this.far.entries;
    this.mapTiles = this.far.tiles;
  }

  get extraCount(): number {
    return this.far.count;
  }

  /** Black past the ends of the part. */
  cover(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.across || y >= this.down ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    return planeCell(this.machine.rom, this.machine.ram, layer === 0 ? 0 : 1, x, y);
  }

  /** Both planes where the chip has them, the whole way along the part from the camera of this picture. False when they are nowhere near it. */
  private place(): boolean {
    const { rom, ram, vdp } = this.machine;
    const size = partSize(rom, ram);
    if (!size || vdp.reg[16] !== 1 || vdp.reg[2] !== 0x30) return false;
    [this.across, this.down] = size;
    const table = (vdp.reg[13] & 0x3f) << 10;
    let near = true;
    for (const plane of [0, 1] as const) {
      const [x, y] = planeAt(ram, plane, ...this.far.camera);
      const h = u16(vdp.vram, table + plane * 2);
      const v = vdp.vsram[plane];
      this.scrollX[plane] = h;
      this.scrollY[plane] = v;
      this.originX[plane] = unwrap(-h, x, 512);
      this.originY[plane] = unwrap(v, y, 256);
      // The ground shakes by a few pixels.
      if (Math.abs(this.originX[plane] - x) > 40 || Math.abs(this.originY[plane] - y) > 40) near = false;
    }
    return near;
  }

  /** Plane A holds the part where the camera is. In the dark the game is about to send it: so the size is right from the first dim picture. */
  private matches(renderer: WideRenderer, dark: boolean): boolean {
    if (dark) return partSize(this.machine.rom, this.machine.ram) !== null;
    return this.place() && renderer.mapMismatches(this, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  ready(): boolean {
    return this.place();
  }

  /** The status display to the corners of the bigger picture. */
  private display(left: number, right: number, bottom: number): void {
    this.spriteSet.fill(0);
    if (!this.panelsAtEdges || left + right + bottom === 0) return;
    const { ram } = this.machine;
    const list = u32(ram, MADE) & 0xffff;
    for (let i = 0; i < 80; i++) {
      const at = list + i * 8;
      const y = u16(ram, at) & 0x1ff;
      const attr = u16(ram, at + 4);
      if (!DISPLAY_Y.includes(y) || (attr & 0xe000) !== DISPLAY) break;
      const x = u16(ram, at + 6) & 0x1ff;
      this.spriteSet[i] = 2;
      this.spriteEntry.set([x - 128 + (x < SPELLS_END ? -left : x >= HEARTS ? right : 0), y - 128 + bottom, ram[at + 2], attr], i * 4);
      if ((ram[at + 3] & 0x7f) !== i + 1) break;
    }
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { rom, ram, vdp } = machine;
    renderer.map = this;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a part.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const { far } = this;
    far.follow(jumped);
    const size = this.size.step(this.matches(renderer, dark) ? "wide" : "console", dark, jumped);
    const shown = size === "wide" && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > LINES);
    this.scene = shown ? "part" : "console";
    renderer.around = shown ? "map" : "none";
    const grew = far.left + far.right + far.top + far.bottom === 0;
    far.left = far.right = far.top = far.bottom = 0;
    const part = shown ? partSize(rom, ram) : null;
    if (part) {
      // The picture that is on its way, not the one before it.
      const [x, y] = far.waits() ? far.waiting : far.camera;
      const wide = Math.max(WIDTH, this.viewWidth | 0);
      const high = Math.max(LINES, this.viewHeight | 0);
      far.left = before(wide, WIDTH, part[0] * 8, x);
      far.right = wide - WIDTH - far.left;
      far.top = before(high, LINES, part[1] * 8, y);
      far.bottom = high - LINES - far.top;
    }
    const changed = renderer.setView(far.left, far.right, far.top, far.bottom);
    this.display(far.left, far.right, far.bottom);
    far.step(jumped || grew);
    return changed;
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new PartView(machine);
}
