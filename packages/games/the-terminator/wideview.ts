// The widescreen picture of a stage: more of it on every side, from the ground the game keeps in work RAM, with the
// people and things that are there. The far layer is what its plane holds, going round. At an end of the stage the
// console's picture stands nearer that end, so that the whole width shows the stage. The title, the story and the
// scores keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { SizeChooser } from "../shared/widesize.ts";
import { cameraX, cameraY, ground, HEIGHT, paused, ROWS, scenery, stageNumber, usedColumns } from "./stage.ts";
import { Things } from "./things.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Cells of the picture that may differ from the ground: something blowing up is changed first in one, then the other. */
const DIFFERENT = 80;

/** Pixels before the console's picture of `own`, `spare` bigger, `at` pixels into a stage `length` long. */
export function before(own: number, spare: number, length: number, at: number): number {
  const view = own + spare;
  const first = length <= view ? ((view - length) >> 1) + at : Math.max(at + view - length, Math.min(spare >> 1, at));
  return Math.max(0, Math.min(spare, first));
}

/** The word a plane holds for a cell. */
export function planeWord({ vdp }: Genesis, plane: number, x: number, y: number): number {
  return u16(vdp.vram, (plane ? 0xe000 : 0xc000) + (y & 63) * 128 + (x & 63) * 2);
}

/** The console's picture is the stage's ground. */
export function showsStage(machine: Genesis): boolean {
  const { ram, vdp } = machine;
  const { reg } = vdp;
  if (stageNumber(ram) < 0 || reg[2] !== 0x30 || reg[4] !== 7 || reg[11] !== 0 || reg[12] !== 0x81 || reg[13] !== 0x2f || reg[16] !== 0x11)
    return false;
  const x0 = cameraX(ram) >> 3;
  const y0 = cameraY(ram) >> 3;
  let different = 0;
  let drawn = 0;
  for (let y = y0; y < y0 + 28; y++)
    for (let x = x0; x < x0 + 40; x++) {
      const entry = ground(ram, x, y);
      if (entry) drawn++;
      if (entry !== planeWord(machine, 0, x, y) && ++different > DIFFERENT) return false;
    }
  return drawn > 0;
}

export class StageView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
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
  /** A jump or a fall moves the picture up or down while it is being drawn. */
  readonly placeEachLine = true;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  private readonly machine: Genesis;
  private readonly things: Things;
  private readonly size = new SizeChooser();
  private frame = -2;
  private stage = -1;
  /** The stage's width in cells. */
  private columns = 0;
  private left = 0;
  private top = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.things = new Things(machine);
  }

  get extraCount(): number {
    return this.things.count;
  }
  get extraEntry(): Int16Array {
    return this.things.entries;
  }

  /** Black past the stage's ends. */
  cover(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.columns || y >= ROWS ? 1 : 0;
  }

  tile(plane: number, x: number, y: number): number {
    return plane === 0 ? scenery(this.machine.ram, x, y) : planeWord(this.machine, 1, x, y);
  }

  ready(): boolean {
    if (!showsStage(this.machine)) return false;
    const { ram, vdp } = this.machine;
    const across = cameraX(ram);
    const down = vdp.vsram[0] & 1023;
    for (let plane = 0; plane < 2; plane++) {
      const scroll = u16(vdp.vram, 0xbc00 + plane * 2);
      this.scrollX[plane] = scroll;
      this.scrollY[plane] = down;
      this.originX[plane] = plane ? -scroll & 511 : across;
      this.originY[plane] = down;
    }
    this.placeDisplay();
    return true;
  }

  /** The status display goes to the top left corner. */
  private placeDisplay(): void {
    const { vram } = this.machine.vdp;
    this.spriteSet.fill(0);
    if (!this.panelsAtEdges) return;
    for (let n = 0; n < this.things.display; n++) {
      const at = 0xb800 + n * 8;
      this.spriteSet[n] = 2;
      this.spriteEntry.set(
        [(u16(vram, at + 6) & 511) - 128 - this.left, (u16(vram, at) & 511) - 128 - this.top, vram[at + 2], u16(vram, at + 4)],
        n * 4,
      );
    }
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    if (jumped && !paused(ram)) this.things.read();
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    const matches = showsStage(this.machine);
    const wide = matches || (paused(ram) && this.size.current === "wide");
    if (matches && (jumped || this.stage !== stageNumber(ram) || this.size.current === "console")) {
      this.stage = stageNumber(ram);
      this.columns = usedColumns(ram);
    }
    const on = this.size.step(wide ? "wide" : "console", dark, jumped) === "wide" && !this.forceConsole;
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    const spareX = on ? Math.max(0, this.viewWidth - SCREEN_WIDTH) : 0;
    const spareY = on ? Math.max(0, this.viewHeight - SCREEN_HEIGHT) : 0;
    this.left = before(SCREEN_WIDTH, spareX, this.columns * 8, cameraX(ram));
    this.top = before(SCREEN_HEIGHT, spareY, HEIGHT, cameraY(ram));
    return renderer.setView(this.left, spareX - this.left, this.top, spareY - this.top);
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
