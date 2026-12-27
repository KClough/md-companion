// The wide view of a stage: more of it on both sides, both layers from the game's own plan, with every thing the game
// keeps alive there. At an end of the stage the console's picture stands nearer that end, so that the whole width
// shows the stage. The title, the map between the stages and the story keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import type { Code } from "./code.ts";
import { CAMERA, Stage } from "./map.ts";
import { Things } from "./sprites.ts";

const WIDTH = 320;
/** What the program is doing: $C in the game itself. */
const DOING = 0xf600;
/** Cells of the picture that may differ from the plan: a wall that breaks, a door that opens. */
const DIFFERENT = 300;
/** The status display hides the scenery's plane in these lines of the picture: 3 rows at the top, 4 at the bottom. */
const TOP = 24;
const BOTTOM = 192;
/**
 * The first stage's storm: every fifth picture the game lays the window plane over the whole screen ($3FC), and the
 * window then holds the rain, a block of 4 x 4 cells repeated from the chip's $8000 ($3AAA). That picture has the rain
 * where the scenery behind was, and no status display. These are the chip's registers 3 and 18 for it.
 */
const RAIN_WINDOW = 0x20;
const RAIN_DOWN = 0x1f;

/** Pixels before the console's picture, `spare` wider, `at` pixels into a stage `length` long: the picture stays inside the stage. */
export function before(spare: number, length: number, at: number): number {
  const view = WIDTH + spare;
  const left = length <= view ? ((view - length) >> 1) + at : Math.max(at + view - length, Math.min(spare >> 1, at));
  return Math.max(0, Math.min(spare, left));
}

export class StageView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = 224;
  panelsAtEdges = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  /** The ground's layer. */
  primary = 1;
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  /** Black, and the colour a picture has where nothing is drawn. */
  readonly coverRgb = new Uint8Array(9);
  /** Cells that differed in the last picture. */
  differed = 0;
  /** The sides are being drawn, not the console's picture compared. */
  private beside = false;
  /** This picture is one of the rain's. */
  private raining = false;
  /** The third stage's floor has a height of its own from a line of the picture down. */
  placeEachLine = false;
  private dark = false;
  private wide = false;
  private frame = -2;
  private readonly machine: Genesis;
  private readonly stage: Stage;
  private readonly things: Things;

  constructor(machine: Genesis, code: Code) {
    this.machine = machine;
    this.stage = new Stage(machine.ram, machine.rom, code);
    this.things = new Things(machine, code);
  }

  get extraCount(): number {
    return this.things.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.things.shown.entries;
  }

  /** Black past the stage's ends. */
  cover(x: number, _y: number): number {
    if (this.dark) return 2;
    return x < 0 || x >= this.stage.width ? 1 : 0;
  }

  /** The scenery is left out where the console hides it, so that nothing in the sides stops at the picture's edge. */
  tile(plane: number, x: number, y: number): number {
    if (plane === 0 && this.beside) {
      if (this.raining) return u16(this.machine.vdp.vram, (RAIN_WINDOW << 10) + ((y & 3) * 64 + (x & 3)) * 2);
      const line = y * 8 + 4 - this.originY[0];
      if (line < TOP || line >= BOTTOM) return 0;
    }
    return this.stage.entry(plane, x, y);
  }

  ready(renderer: WideRenderer): boolean {
    const { reg, cram, vram, vsram } = this.machine.vdp;
    this.dark = (reg[1] & 0x40) === 0;
    if (this.dark) {
      const colour = cram[reg[7] & 63];
      for (let i = 0; i < 3; i++) this.coverRgb[6 + i] = (((colour >> (1 + i * 4)) & 7) * 255) / 7;
      return true;
    }
    if (!this.stagePicture()) return false;
    // Where the layers stand, by the chip: the game's own words may be a picture ahead.
    const near = (chip: number, own: number): number => own + ((((chip - own) & 1023) + 512) & 1023) - 512;
    const table = (reg[13] & 0x3f) << 10;
    for (let p = 0; p < 2; p++) {
      const across = -u16(vram, table + p * 2);
      this.originX[p] = near(across, u16(this.machine.ram, CAMERA[p][0]));
      this.scrollX[p] = -this.originX[p];
      this.originY[p] = this.scrollY[p] = near(vsram[p], u16(this.machine.ram, CAMERA[p][1]));
    }
    this.stage.readMoving();
    this.placeEachLine = this.stage.floor >= 0;
    this.beside = false;
    this.differed = renderer.mapMismatches(this, 0, DIFFERENT) + renderer.mapMismatches(this, 1, DIFFERENT);
    if (this.differed > DIFFERENT) return false;
    this.beside = true;
    this.raining = reg[3] === RAIN_WINDOW && reg[18] === RAIN_DOWN;
    // The window does not scroll: its cells stand where the console's picture has them.
    if (this.raining) {
      this.originX[0] = this.originY[0] = 0;
      this.scrollX[0] = u16(vram, table);
      this.scrollY[0] = vsram[0];
    }
    this.wholePlaces();
    return true;
  }

  /** The chip is set as it is in a stage. */
  private stagePicture(): boolean {
    const { reg } = this.machine.vdp;
    return (this.machine.ram[DOING] & 0x1c) === 0xc && reg[2] === 0x30 && reg[4] === 7 && reg[13] === 0x37 && reg[16] === 1;
  }

  /** The chip keeps nine bits of a place across: what stands far to one side would come out at the other. */
  private wholePlaces(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    const { whole } = this.things.shown;
    this.spriteSet.fill(0);
    for (let n = 0; n < 80; n++) {
      if (whole[n] === 0) continue;
      const at = table + n * 8;
      this.spriteSet[n] = 1;
      this.spriteEntry.set([whole[n], (u16(vram, at) & 1023) - 128, vram[at + 2], u16(vram, at + 4)], n * 4);
    }
  }

  beforeFrame(): boolean {
    const { machine, stage } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const loaded = machine.frame !== this.frame + 1;
    if (loaded) this.things.forget();
    this.frame = machine.frame;
    stage.read();
    // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
    if (loaded || (machine.vdp.reg[1] & 0x40) === 0) this.wide = this.stagePicture() && stage.width > 0;
    const on = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    const spare = this.viewWidth - WIDTH;
    const left = before(spare, stage.width * 8, u16(machine.ram, CAMERA[1][0]));
    return renderer.setView(left, spare - left, 0, 0);
  }
}

export function wideView(machine: Genesis, code: Code): StageView {
  return new StageView(machine, code);
}
