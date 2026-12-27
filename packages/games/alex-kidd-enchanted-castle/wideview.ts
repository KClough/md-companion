// The wide view of a stage: more of it on both sides, both layers from the plans the game draws them from, with every
// thing the game keeps alive there. At an end of the stage the console's picture stands nearer that end, so that the
// whole width shows the stage. The stages that go from room to room, the gambling houses and the menus keep the
// console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { CAMERA_Y, SCROLLS, Stage, word } from "./map.ts";
import { Pieces } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** What the game is doing. */
export const DOING = 0xc141;
/** A stage, a stage played by the machine before the title, and the way back to a stage from a match or the items, all in the dark. */
const STAGES = new Set([2, 3, 6]);
/** Cells of the picture that may differ from the plans: a box of talk stands over the ground. */
const DIFFERENT = 420;

/** Pixels before the console's picture, `spare` wider, `at` pixels into a stage `length` long: the picture stays inside the stage. */
export function before(spare: number, length: number, at: number): number {
  const view = WIDTH + spare;
  const left = length <= view ? ((view - length) >> 1) + at : Math.max(at + view - length, Math.min(spare >> 1, at));
  return Math.max(0, Math.min(spare, left));
}

export class StageView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = HEIGHT;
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
  /** Black, and the colour a picture has where nothing is drawn. */
  readonly coverRgb = new Uint8Array(9);
  /** The picture began with the display off: its sides are of one colour. */
  private dark = false;
  /** Cells that differed in the last picture. */
  differed = 0;
  private readonly machine: Genesis;
  private readonly stage: Stage;
  private readonly pieces: Pieces;
  private wide = false;
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.stage = new Stage(machine.ram, machine.rom);
    this.pieces = new Pieces(machine);
  }

  get extraCount(): number {
    return this.pieces.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.pieces.shown.entries;
  }

  /** Black past the stage's ends. */
  cover(x: number, _y: number): number {
    if (this.dark) return 2;
    return x < 0 || x >= this.stage.width ? 1 : 0;
  }

  tile(plane: number, x: number, y: number): number {
    // The far layer moves a little slower, so that the stage's first cells stand a few pixels before its own: it goes on there as its reflection.
    return x < 0 && plane === 1 ? this.stage.entry(1, -1 - x, y) ^ 0x800 : this.stage.entry(plane, x, y);
  }

  ready(renderer: WideRenderer): boolean {
    this.place();
    const { reg, cram } = this.machine.vdp;
    this.dark = (reg[1] & 0x40) === 0;
    if (this.dark) {
      const colour = cram[reg[7] & 63];
      for (let i = 0; i < 3; i++) this.coverRgb[6 + i] = (((colour >> (1 + i * 4)) & 7) * 255) / 7;
      return true;
    }
    if (!this.shown()) return false;
    this.differed = renderer.mapMismatches(this, 0, DIFFERENT) + renderer.mapMismatches(this, 1, DIFFERENT);
    if (this.differed > DIFFERENT) return false;
    this.wholePlaces();
    return true;
  }

  /** The game shows a picture of a stage's kind. */
  private shown(): boolean {
    const { reg } = this.machine.vdp;
    return (reg[12] & 0x81) === 0x81 && reg[16] === 0x11 && (reg[11] & 7) === 0 && reg[2] === 0x30;
  }

  /** Where the layers stand, by the chip: the game's own words may be a picture ahead. */
  private place(): void {
    const { ram, vdp } = this.machine;
    const table = (vdp.reg[13] & 0x3f) << 10;
    const near = (chip: number, own: number): number => own + ((((chip - own) & 1023) + 512) & 1023) - 512;
    for (let p = 0; p < 2; p++) {
      this.scrollX[p] = near(word(vdp.vram, table + p * 2), word(ram, SCROLLS[p]));
      this.scrollY[p] = near(vdp.vsram[p], word(ram, CAMERA_Y));
      this.originX[p] = this.stage.from - this.scrollX[p];
      this.originY[p] = this.scrollY[p];
    }
  }

  /** The chip keeps nine bits of a place across: what stands far to the right would come out at the far left. */
  private wholePlaces(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    this.spriteSet.fill(0);
    for (let n = 0; n < 80; n++) {
      const at = table + n * 8;
      const across = word(vram, at + 6);
      if (across < 512 || across >= 1024) continue;
      this.spriteSet[n] = 1;
      this.spriteEntry.set([across - 128, (word(vram, at) & 511) - 128, vram[at + 2], word(vram, at + 4)], n * 4);
    }
  }

  beforeFrame(): boolean {
    const { machine, stage } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const loaded = machine.frame !== this.frame + 1;
    if (loaded) this.pieces.forget();
    this.frame = machine.frame;
    stage.read();
    // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
    if (loaded || (machine.vdp.reg[1] & 0x40) === 0)
      this.wide = STAGES.has((machine.ram[DOING] >> 2) & 31) && stage.width > 0 && !stage.rooms;
    const on = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    const spare = this.viewWidth - WIDTH;
    const left = before(spare, stage.width * 8, stage.from - word(machine.ram, SCROLLS[0]));
    return renderer.setView(left, spare - left, 0, 0);
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
