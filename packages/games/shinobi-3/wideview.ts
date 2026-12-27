// The wide view of a scene: more of it on both sides, the ground from the game's own map of the scene (level.ts), the
// far layer from its plane, which the game fills once for each scene, and everything that stands there (sprites.ts).
// At an end of the scene the console's picture stands nearer that end, so that the whole width shows the scene. On the
// horse and on the board both planes go round and round, and are carried on as they are. A shaft or a room as narrow as
// the console's picture keeps that picture, as do the title, the cards and the story.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { type Area, CAMERA_X, CAMERA_Y, LAST_X, SHAKE, area, entry, filled, guarded, loops, sceneNumber } from "./level.ts";
import { Pieces } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** The far layer is this wide: a wider picture would show the same moon twice. */
export const MOST = 512;
/** Rows of the window at the top: the status display, and more while the pause box hangs under it. */
const STATUS_ROWS = 3;
const PAUSE_ROWS = 12;
/** A scene is shown wide where it has at least this much more than the console's picture. */
const WORTH = 48;
/** Pixels the chip may be behind the camera by. */
const LAG = 16;
/** Cells of the picture that may differ from the map: a crate broken, a wall fallen. */
const DIFFERENT = 80;
/** Frames the sides may go on after the last picture that matched. */
const GRACE = 4;

/** True when the chip has the layout of play: 320 wide, 64 x 64 planes, A $C000, B $E000, the window at the top. */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (
    (r[12] & 0x81) === 0x81 && r[16] === 0x11 && (r[2] & 0x38) === 0x30 && (r[4] & 7) === 7 && r[18] >= STATUS_ROWS && r[18] <= PAUSE_ROWS
  );
}

/**
 * Pixels before the console's picture, `spare` wider, `at` pixels into a scene `length` long: the picture stays inside
 * the scene, and a scene smaller than the picture stands in its middle.
 */
export function before(spare: number, length: number, at: number): number {
  const view = WIDTH + spare;
  const left = length <= view ? ((view - length) >> 1) + at : Math.max(at + view - length, Math.min(spare >> 1, at));
  return Math.max(0, Math.min(spare, left));
}

export class SceneView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  readonly coverRgb = new Uint8Array(6);
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  readonly columnScroll = true;
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  topPanel = 0;
  topPanelBelow = 0;
  // Column 17 is the spacer between the eight life cells and the next icon: the meter's outline
  // ends at pixel 135 at any health, the weapon icon's red frame starts at 144. With the ends each
  // part closes as the panel's left edge does (1 white, 7 grey), the spacer becoming the LIFE end.
  readonly topPanelSplit = 18 * 8;
  readonly topPanelEnds = 8;
  /** Cells that differed in the last picture. */
  differed = 0;
  readonly pieces: Pieces;
  private readonly machine: Genesis;
  /** The scene the size was chosen for, or -1, and whether it is shown wide. */
  private chosen = -1;
  private wide = false;
  private still = false;
  private place: Area = { left: 0, top: 0, width: WIDTH, height: 0 };
  private left = 0;
  private matched = -1000;
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.pieces = new Pieces(machine);
  }

  get extraCount(): number {
    return this.pieces.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.pieces.shown.entries;
  }

  /** Black past the scene's ends. */
  cover(x: number, _y: number): number {
    return !this.still && (x < 0 || x * 8 >= this.place.width) ? 1 : 0;
  }

  tile(plane: number, x: number, y: number): number {
    if (plane === 0 && !this.still) return entry(this.machine.rom, this.machine.ram, x, y);
    return u16(this.machine.vdp.vram, (plane ? 0xe000 : 0xc000) + ((y & 63) * 64 + (x & 63)) * 2);
  }

  /** The chip's scroll of plane A on a line, as a place in the plane. */
  private planeX(line: number): number {
    const { vram, reg } = this.machine.vdp;
    const mode = reg[11] & 3;
    const at = ((reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4;
    return -u16(vram, at) & 511;
  }

  ready(): boolean {
    const { machine } = this;
    if (!this.wide || !playLayout(machine)) return false;
    this.placePanels();
    if (this.still) return true;
    if (this.matches()) this.matched = machine.frame;
    return machine.frame >= this.matched && machine.frame <= this.matched + GRACE;
  }

  /** Compares the cells in the console's picture with the map. */
  private matches(): boolean {
    const { vram, vsram, reg } = this.machine.vdp;
    this.differed = 0;
    // Columns that rise and fall one by one: nothing to compare with.
    if (reg[11] & 4) return true;
    const near = (chip: number, world: number): number => world + (((chip - world + 256) & 511) - 256);
    const y0 = near(vsram[0], this.originY[0]);
    for (let row = STATUS_ROWS + 1; row < 27; row++) {
      const y = (y0 + row * 8 + 7) >> 3;
      const chip = this.planeX(y * 8 - y0);
      const x0 = near(chip, this.originX[0]);
      if (y < 0) continue;
      for (let column = 1; column < 39; column++) {
        const x = (x0 + column * 8) >> 3;
        if (x < 0) continue;
        if (this.tile(0, x, y) !== u16(vram, 0xc000 + ((y & 63) * 64 + (x & 63)) * 2)) this.differed++;
      }
    }
    return this.differed <= DIFFERENT;
  }

  /** The status display parts to the corners, and a piece the chip would wrap round gets its whole place. */
  private placePanels(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 126) << 9;
    this.topPanel = this.panelsAtEdges ? STATUS_ROWS * 8 : 0;
    this.topPanelBelow = this.topPanel ? (reg[18] - STATUS_ROWS) * 8 : 0;
    // Too little room for both closed ends: the renderer keeps the status display whole in the
    // middle, inside what the screen shows, and the masking sprites stay where the game put them.
    const fits = wideRenderer(this.machine)?.topPanelEndsFit() !== false;
    const { across } = this.pieces.shown;
    this.spriteSet.fill(0);
    const set = (n: number, x: number, y: number): void => {
      this.spriteSet[n] = 1;
      this.spriteEntry.set([x, y, vram[table + n * 8 + 2], u16(vram, table + n * 8 + 4)], n * 4);
    };
    for (let n = 6; n < 80; n++) {
      const x = (u16(vram, table + n * 8 + 6) & 511) - 128;
      const turns = Math.round((across[n] - x) / 512);
      const y = (u16(vram, table + n * 8) & 1023) - 128;
      // A guardian keeps spare parts behind the status display.
      if (this.topPanel && guarded(this.chosen) && y + 8 * ((vram[table + n * 8 + 2] & 3) + 1) <= this.topPanel) set(n, x, -4096);
      else if (turns !== 0) set(n, x + turns * 512, y);
    }
    // The leading three pairs suppress sprites over the window. Keep them on
    // the original lines but out of the gap between the halves of the bar.
    if (this.topPanel && fits)
      for (let n = 0; n < 6; n++) {
        const at = table + 8 * n;
        if (u16(vram, at) !== 120 || vram[at + 2] !== 3 || u16(vram, at + 4) !== 0 || u16(vram, at + 6) !== 1 - (n & 1)) break;
        set(n, u16(vram, at + 6) - 128, -4096);
      }
  }

  beforeFrame(): boolean {
    const { machine, pieces } = this;
    const { ram } = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    if (jumped) pieces.forget();
    const scene = sceneNumber(ram);
    // The size is chosen while the scene stands behind the black screen, and kept until it is black again.
    if (scene !== this.chosen && (jumped || scene < 0 || isDark(machine) || this.chosen < 0)) {
      this.chosen = scene;
      pieces.forget();
      this.still = loops(scene);
      const place = scene < 0 || this.still || filled(scene) ? null : area(ram);
      if (place) {
        // The camera stops at the scene's end; what the map holds past that is not part of it.
        place.width = Math.min(place.width, u16(ram, LAST_X) + WIDTH);
        this.place = place;
      }
      this.wide = this.still || (place !== null && place.width >= WIDTH + WORTH);
    }
    const on = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = on ? "play" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    const spare = on ? Math.min(MOST, this.viewWidth) - WIDTH : 0;
    // The chip may still show the place of a moment ago, and that is the one to keep inside the scene.
    let x = u16(ram, CAMERA_X);
    const shown = ((this.planeX(HEIGHT / 2) - x + 256) & 511) - 256;
    if (Math.abs(shown) <= LAG) x += shown;
    if (this.still) this.originX.fill(0);
    else {
      this.originX[0] = x;
      this.scrollX[0] = -x & 1023;
      this.originY[0] = this.scrollY[0] = ((u16(ram, CAMERA_Y) + u16(ram, SHAKE)) << 16) >> 16;
    }
    if (this.still) this.scrollX[0] = this.originY[0] = this.scrollY[0] = 0;
    this.left = this.still ? spare >> 1 : before(spare, this.place.width, x);
    // A pixel on either side at the least: the two halves of the status display then stay in the corners throughout.
    if (spare > 1) this.left = Math.max(1, Math.min(spare - 1, this.left));
    pieces.scene = on && !this.still && !guarded(scene) ? scene : -1;
    pieces.left = this.left;
    pieces.right = spare - this.left;
    return renderer.setView(this.left, spare - this.left, 0, 0);
  }
}

export function wideView(machine: Genesis): SceneView {
  return new SceneView(machine);
}
