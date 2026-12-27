// More of the maze on all four sides, from the whole of it in work RAM, with the enemies and things the game left out because
// they lie outside its own picture. At an end of the maze the console's picture stands nearer that side, so that no black shows.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { SizeChooser } from "../shared/widesize.ts";
import { cameraAt, holdsMaze, mazeEntry, mazeHeight, mazeWidth, shownAt, WAITING } from "./level.ts";
import { FarSprites } from "./sprites.ts";
import { Display } from "./display.ts";

const WIDTH = 256;
const LINES = 224;

/** Pixels before the console's picture on one axis: it stands in the middle, and nearer an end of the maze where the maze ends. */
export function before(view: number, console: number, maze: number, camera: number): number {
  const spare = Math.max(0, view - console);
  if (maze <= view) return Math.max(0, Math.min(spare, camera + ((view - maze) >> 1)));
  return Math.max(0, Math.min(spare, Math.min(camera, Math.max(spare >> 1, camera + console + spare - maze))));
}

class MazeView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = LINES;
  panelsAtEdges = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  readonly movesPanels = true;
  /** The maze is on plane B; plane A has the status display alone (display.ts). */
  primary = 1;
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly extraEntry: Int16Array;
  private readonly machine: Genesis;
  private readonly far = new FarSprites();
  private readonly display = new Display();
  readonly statusEntry = this.display.entries;
  private readonly size = new SizeChooser();
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.extraEntry = this.far.entries;
  }

  get extraCount(): number {
    return this.far.count;
  }

  /** At the edges the display's pieces stand in for plane A; "In the middle" leaves it as the console draws it. */
  get statusCount(): number | undefined {
    return this.panelsAtEdges ? this.display.count : undefined;
  }

  /** Black past the ends of the maze. */
  cover(x: number, y: number): number {
    const { ram } = this.machine;
    return x < 0 || y < 0 || x * 8 >= mazeWidth(ram) || y * 8 >= mazeHeight(ram) ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    return layer === 1 ? mazeEntry(this.machine.ram, x, y) : 0;
  }

  ready(renderer: WideRenderer): boolean {
    const { x, y } = shownAt(this.machine);
    this.originX[1] = x;
    this.originY[1] = y;
    this.scrollX[1] = -x;
    this.scrollY[1] = y;
    if (!holdsMaze(this.machine, { x, y })) return false;
    this.spriteSet.fill(0);
    if (this.panelsAtEdges) this.display.read(this.machine, renderer, this.spriteSet, this.spriteEntry);
    return true;
  }

  beforeFrame(): boolean {
    const { machine, far } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    renderer.map = this;
    const off = (vdp.reg[1] & 0x40) === 0;
    const dark = off || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a round.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    // A picture that waits is shown by the interrupt that begins this frame, with its own camera and list of sprites. The first of a
    // round is made with the display and the interrupts off: its camera is known, and the chip has it before the first line.
    const comes = off || ram[WAITING] !== 0;
    const at = comes ? cameraAt(ram) : shownAt(machine);
    const wide = holdsMaze(machine, at);
    const size = this.size.step(wide ? "wide" : "console", dark, jumped);
    const shown = size === "wide" && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > LINES);
    this.scene = shown ? "map" : "console";
    renderer.around = shown ? "map" : "none";
    if (!shown) {
      far.count = 0;
      return renderer.setView(0, 0, 0, 0);
    }
    if (!comes && !jumped) return false;
    const across = Math.max(WIDTH, this.viewWidth | 0);
    const down = Math.max(LINES, this.viewHeight | 0);
    const left = before(across, WIDTH, mazeWidth(ram), at.x);
    const top = before(down, LINES, mazeHeight(ram), at.y);
    const changed = renderer.setView(left, across - WIDTH - left, top, down - LINES - top);
    far.collect(machine, left, across - WIDTH - left, top, down - LINES - top);
    return changed;
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new MazeView(machine);
}
