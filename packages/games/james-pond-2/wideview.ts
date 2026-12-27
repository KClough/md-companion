// More of the level on all four sides: the ground from the level's own map, which the game changes as things move and
// break, the far background as the chip repeats it, and everything the game leaves out because its own picture has no
// room for it. The picture stops where the level does.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer, type WideRenderer } from "../../wideview/render.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, SizeChooser } from "../shared/widesize.ts";
import { levelCell, levelSize, turnedOver } from "./level.ts";
import { FarSprites } from "./sprites.ts";

const WIDTH = 320;
const LINES = 224;
/** The camera the interrupt takes the scroll from ($6A6); the one of the next picture is copied here when it is ready. */
const SCROLL_X = 0x8b5c;
const SCROLL_Y = 0x8b5e;
/** The game's sprite list on its way to the chip ($22BE); the first entry leads to the last. */
const LIST = 0x88b2;
/** The status display: the player's face, energy and lives at the foot, the score at the top right ($1994). */
const FOOT_Y = 0x140;
const FACE = 0x6b4;
const FACES = 4;
const SCORE_Y = 0x88;
const DIGITS = 0x780;

/** Pixels before the console's picture on one axis: it stands in the middle, and nearer an end of the level where the level ends. */
export function before(view: number, console: number, level: number, camera: number): number {
  const spare = Math.max(0, view - console);
  if (level <= view) return Math.max(0, Math.min(spare, camera + ((view - level) >> 1)));
  return Math.max(0, Math.min(spare, Math.min(camera, Math.max(spare >> 1, camera + console + spare - level))));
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
  /** The level in cells. */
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

  /** Black past the ends of the level. */
  cover(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.across || y >= this.down ? 1 : 0;
  }

  /** The background is one plane that repeats, as the console itself shows it when it scrolls. */
  tile(layer: number, x: number, y: number): number {
    const { rom, ram, vdp } = this.machine;
    if (layer === 0) return x < 0 || y < 0 || x >= this.across || y >= this.down ? 0 : levelCell(rom, ram, x, y);
    return u16(vdp.vram, ((vdp.reg[4] & 7) << 13) + (((y & 31) << 6) | (x & 63)) * 2);
  }

  /** The level where the interrupt shows it. */
  private place(): boolean {
    const { ram, vdp } = this.machine;
    const size = levelSize(ram);
    if (!size || vdp.reg[16] !== 1 || vdp.reg[2] !== 0x30) return false;
    this.across = size[0] * 2;
    this.down = size[1] * 2;
    const x = s16(ram, SCROLL_X);
    const y = s16(ram, SCROLL_Y);
    this.originX[0] = x;
    this.scrollX[0] = -x;
    this.originY[0] = turnedOver(ram) ? this.down * 8 - LINES - y : y;
    this.scrollY[0] = turnedOver(ram) ? 16 - y : y;
    return true;
  }

  /** The background as the chip has it now. */
  private back(): void {
    const { vram, vsram, reg } = this.machine.vdp;
    const scroll = u16(vram, ((reg[13] & 0x3f) << 10) + 2);
    this.scrollX[1] = scroll;
    this.originX[1] = -scroll;
    this.scrollY[1] = this.originY[1] = vsram[1];
  }

  /** Plane A holds the level where the camera is. In the dark the game is about to send it: so the size is right from the first dim picture. */
  private matches(renderer: WideRenderer, dark: boolean): boolean {
    return this.place() && (dark || renderer.mapMismatches(this, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT);
  }

  ready(): boolean {
    // The level may go from memory while the size still waits to change.
    if (levelSize(this.machine.ram) === null) return false;
    this.back();
    const { vram, vsram, reg } = this.machine.vdp;
    // The interrupt has set the scroll by the first line.
    const x = u16(vram, (reg[13] & 0x3f) << 10);
    return ((x - this.scrollX[0]) & 0x1ff) === 0 && ((vsram[0] - this.scrollY[0]) & 0xff) === 0;
  }

  /** The status display to the corners of the bigger picture. */
  private display(left: number, right: number, top: number, bottom: number): void {
    this.spriteSet.fill(0);
    if (!this.panelsAtEdges || left + right + top + bottom === 0) return;
    const { ram } = this.machine;
    const last = Math.min(79, ram[LIST + 3] & 0x7f);
    for (let i = 1; i <= last; i++) {
      const at = LIST + i * 8;
      const y = u16(ram, at) & 0x1ff;
      const tile = u16(ram, at + 4) & 0x7ff;
      const foot = y === FOOT_Y && tile >= FACE && tile < FACE + FACES * 8;
      if (!foot && !(y === SCORE_Y && tile >= DIGITS && tile < DIGITS + 20)) continue;
      this.spriteSet[i] = 2;
      this.spriteEntry.set(
        [(u16(ram, at + 6) & 0x1ff) - 128 + (foot ? -left : right), y - 128 + (foot ? bottom : -top), ram[at + 2], u16(ram, at + 4)],
        i * 4,
      );
    }
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { vdp } = machine;
    renderer.map = this;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a level.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const size = this.size.step(this.matches(renderer, dark) ? "wide" : "console", dark, jumped);
    const shown = size === "wide" && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > LINES);
    this.scene = shown ? "level" : "console";
    renderer.around = shown ? "map" : "none";
    const { far } = this;
    const grew = far.left + far.right + far.top + far.bottom === 0;
    far.left = far.right = far.top = far.bottom = 0;
    if (shown && this.across > 0) {
      const wide = Math.max(WIDTH, this.viewWidth | 0);
      const high = Math.max(LINES, this.viewHeight | 0);
      far.left = before(wide, WIDTH, this.across * 8, this.originX[0]);
      far.right = wide - WIDTH - far.left;
      far.top = before(high, LINES, this.down * 8, this.originY[0]);
      far.bottom = high - LINES - far.top;
    }
    const changed = renderer.setView(far.left, far.right, far.top, far.bottom);
    this.display(far.left, far.right, far.top, far.bottom);
    far.step(jumped || grew);
    return changed;
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new LevelView(machine);
}
