// The wider picture of a level: the ground from the game's own sheet of blocks, the far view from its plane, which holds
// all of it, and the things that stand beside the console's picture. Black past the sheet and where the level's other part
// begins, whose tiles are not loaded. The title, the stories and the shop keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, type WideRenderer, wideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { showSize, SizeChooser } from "../shared/widesize.ts";
import { ACROSS, DOWN, entry, partAt } from "./map.ts";
import { CAMERA_X, CAMERA_Y, knownLayout, LEVEL, PART } from "./memory.ts";
import { underWay } from "./panels.ts";
import { Sprites } from "./sprites.ts";

const NEAR = 0xc000;
const FAR = 0xe000;
/** The game shows 192 lines and black under them. */
const SHOWN = 192;
/** The lines where the pieces of the figures begin. */
const FIGURES_TOP = 16;
const FIGURES_BOTTOM = 40;
/** A life lost and the level put up again take fewer frames than this; the picture keeps its size meanwhile. */
const HELD = 120;
/** Of the cells in the picture so many may differ from the sheet: the last column can be a frame old. */
const DIFFERENT = 40;

const signed = (v: number, size: number): number => ((v + size / 2) & (size - 1)) - size / 2;

export class LevelView implements WideViewRules, MapSource {
  viewWidth = 320;
  viewHeight = 224;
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
  private readonly machine: Genesis;
  private readonly sprites: Sprites;
  private readonly size = new SizeChooser();
  private frame = -2;
  private held = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.sprites = new Sprites(machine);
  }

  get extraCount(): number {
    return this.sprites.extraCount;
  }
  get extraEntry(): Int16Array {
    return this.sprites.extra;
  }
  get extraTiles(): Uint8Array {
    return this.sprites.tiles;
  }

  cover(x: number, y: number): number {
    const { ram } = this.machine;
    if (x < 0 || y < 0 || x >= ACROSS * 2 || y >= DOWN * 2) return 1;
    return partAt(u16(ram, LEVEL), x >> 1, y >> 1) === (ram[PART] & 1) ? 0 : 1;
  }

  tile(layer: number, x: number, y: number): number {
    const { ram, vdp } = this.machine;
    if (layer) return u16(vdp.vram, FAR + (y & 31) * 128 + (x & 63) * 2);
    return x < 0 || y < 0 || x >= ACROSS * 2 || y >= DOWN * 2 ? 0 : entry(ram, x, y);
  }

  private scroll(layer: number, line: number): number {
    const { reg, vram } = this.machine.vdp;
    return u16(vram, ((reg[13] & 0x3f) << 10) + (reg[11] & 3 ? line * 4 : 0) + layer * 2);
  }

  /** The near plane shows the sheet from this place. */
  private shows(x: number, y: number): boolean {
    const { vram, vsram } = this.machine.vdp;
    const across = -this.scroll(0, 0);
    let bad = 0;
    for (let line = 4; line < SHOWN; line += 16)
      for (let column = 4; column < 320; column += 16) {
        const shown = u16(vram, NEAR + (((vsram[0] + line) >> 3) & 31) * 128 + (((across + column) >> 3) & 63) * 2);
        if ((shown & 0x7ff) !== (this.tile(0, (x + column) >> 3, (y + line) >> 3) & 0x7ff) && ++bad > DIFFERENT) return false;
      }
    return true;
  }

  /**
   * Where the picture stands on the sheet. The plane is begun anew with each part, so only its cells can tell. When a life
   * is lost the camera is put back at once, and the picture stays where it was until it is dark.
   */
  private matches(): boolean {
    const { ram, vdp } = this.machine;
    if (!underWay(ram)) return false;
    const across = -this.scroll(0, 0);
    const down = vdp.vsram[0];
    const places = [
      [u16(ram, CAMERA_X), u16(ram, CAMERA_Y)],
      [this.originX[0] + signed(across + this.scrollX[0], 512), this.originY[0] + signed(down - this.scrollY[0], 256)],
    ];
    const at = places.find(([x, y]) => this.shows(x, y));
    if (!at) return false;
    [this.originX[0], this.originY[0]] = at;
    this.scrollX[0] = -across;
    this.scrollY[0] = down;
    return true;
  }

  /** The figures at the top left and at the top right go to the corners. The score and the sword's meter stay. */
  private placeFigures(renderer: WideRenderer, shown: boolean): void {
    this.spriteSet.fill(0);
    if (!shown || !this.panelsAtEdges) return;
    const { reg, vram } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    for (let n = 0; n < 80; n++) {
      const at = table + n * 8;
      const x = (u16(vram, at + 6) & 511) - 128;
      const y = (u16(vram, at) & 1023) - 128;
      // Nothing else at the top stands in front of the ground.
      if ((vram[at + 4] & 0x80) === 0 || y < FIGURES_TOP || y > FIGURES_BOTTOM || (x > 100 && x < 220)) continue;
      this.spriteSet[n] = 2;
      this.spriteEntry.set([x < 160 ? x - renderer.left : x + this.sprites.right, y, vram[at + 2], u16(vram, at + 4)], n * 4);
    }
  }

  ready(renderer: WideRenderer): boolean {
    const shown = this.matches();
    this.placeFigures(renderer, shown);
    if (!shown) return false;
    const { vsram } = this.machine.vdp;
    this.scrollX[1] = this.scroll(1, 0);
    this.scrollY[1] = vsram[1];
    this.originX[1] = -this.scrollX[1] & 511;
    this.originY[1] = vsram[1] & 255;
    return true;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer: WideRenderer | null = wideRenderer(machine);
    if (!renderer) return false;
    renderer.map = this;
    const dark = machine.vdp.cram.every((colour) => colour === 0);
    this.held = this.matches() ? 0 : this.held + 1;
    const wide = this.held === 0 || (this.held < HELD && this.size.current === "wide" && underWay(machine.ram));
    // A loaded state may begin in the middle of a level.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const changed = showSize(this, machine, renderer, this.size.step(wide ? "wide" : "console", dark, jumped));
    this.sprites.left = renderer.left;
    this.sprites.right = renderer.outWidth - 320 - renderer.left;
    if (this.scene === "map") this.sprites.step();
    return changed;
  }
}

export function wideView(machine: Genesis): WideViewRules {
  if (knownLayout(machine.rom)) return new LevelView(machine);
  return { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false };
}
