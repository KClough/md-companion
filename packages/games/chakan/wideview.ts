import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, showSize, SizeChooser } from "../shared/widesize.ts";
import { Layer } from "./map.ts";
import { FarSprites } from "./sprites.ts";

/** Set while the mixing screen is up ($BB492): the level comes back afterwards, so the picture keeps its size. */
const MIXING = 0xbf56;

class ChakanView implements WideViewRules, MapSource {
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
  parkedY = 0;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly extraEntry: Int16Array;
  private readonly machine: Genesis;
  private readonly layers: readonly [Layer, Layer];
  private readonly far: FarSprites;
  private readonly size = new SizeChooser();
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.layers = [new Layer(machine, 0), new Layer(machine, 1)];
    this.far = new FarSprites(machine);
    this.extraEntry = this.far.entries;
  }

  get extraCount(): number {
    return this.far.count;
  }

  /** Black past the ends of the level. */
  cover(x: number, y: number): number {
    const { width, height } = this.layers[0];
    return x < 0 || y < 0 || x >= width * 4 || y >= height * 4 ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    return this.layers[layer].entry(x, y);
  }

  private read(): boolean {
    for (let i = 0; i < 2; i++) {
      const layer = this.layers[i];
      if (!layer.read()) return false;
      this.originX[i] = layer.x;
      this.originY[i] = layer.y;
      this.scrollX[i] = -(layer.x + layer.turnX);
      this.scrollY[i] = layer.y + layer.turnY;
    }
    return true;
  }

  /** The chip shows the level: plane A holds the map's cells on one line in eight. Some stages scroll the far layer line by line. */
  private matches(): boolean {
    const { reg, vram, vsram } = this.machine.vdp;
    if ((reg[12] & 0x81) !== 0x81 || reg[2] !== 0x30 || reg[4] !== 7 || !this.read()) return false;
    const front = this.layers[0];
    const near = (value: number, by: number, size: number): number => by + (((value - by + size / 2) & (size - 1)) - size / 2);
    const y0 = near(vsram[0] - front.turnY, front.y, 256);
    let bad = 0;
    for (let line = 4; line < 224; line += 8) {
      const h = u16(vram, 0xfc00 + (reg[11] & 3 ? (reg[11] & 1 ? line : line & ~7) * 4 : 0));
      const x0 = near(-h - front.turnX, front.x, 512);
      for (let x = 4; x < 320; x += 8) {
        const cx = (x0 + x) >> 3;
        const cy = (y0 + line) >> 3;
        const shown = u16(vram, 0xc000 + (((vsram[0] + line) >> 3) & 31) * 128 + (((x - h) >> 3) & 63) * 2);
        if (shown !== front.entry(cx, cy) && ++bad > MISMATCH_LIMIT) return false;
      }
    }
    return true;
  }

  /** The mixing screen is the window plane, over the whole picture ($BB95E): black beside it. */
  ready(): boolean {
    return this.machine.vdp.reg[18] !== 0x80 && this.matches();
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const { ram, vdp } = this.machine;
    renderer.map = this;
    // Between scenes the game leaves the screen on and turns every colour black.
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    const wide = this.matches() || (ram[MIXING] !== 0 && this.size.current === "wide");
    // A loaded state may begin in the middle of a stage.
    const jumped = this.machine.frame !== this.frame + 1;
    this.frame = this.machine.frame;
    const changed = showSize(this, this.machine, renderer, this.size.step(wide ? "wide" : "console", dark, jumped));
    this.far.left = renderer.left;
    this.far.right = renderer.outWidth - 320 - renderer.left;
    this.far.step();
    return changed;
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new ChakanView(machine);
}
