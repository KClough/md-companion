// The widescreen picture of a stage: more of it on every side, from the ground the game keeps whole in work RAM, with
// the creatures, the things to pick up and Van Helsing where they are. The background is what its plane holds, going
// round as the chip shows it. At an end of the stage the console's picture stands nearer that end. The title, the book
// and the story keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { SizeChooser } from "../shared/widesize.ts";
import { Beside } from "./sprites.ts";
import { cameraX, cameraY, COLUMNS, ground, inPlay, part, ROWS, sameCode, stageNumber } from "./stage.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Where the game keeps the plane with the ground, the background, the scrolls and the sprites in video memory. */
const NEAR = 0xc000;
const FAR = 0xe000;
const SCROLL = 0xf800;
const SPRITES = 0xf000;
/** Cells of the picture that may differ from the ground: the game draws the ends of the plane a little late. */
const DIFFERENT = 80;

/** Pixels before the console's picture of `own`, `spare` bigger, `at` pixels past the start of a place `length` long. */
export function before(own: number, spare: number, length: number, at: number): number {
  return Math.max(0, Math.min(spare, Math.max(at + own + spare - length, Math.min(spare >> 1, at))));
}

/** The plane that shows the ground: 0 is A. Some stages have it behind the other one. */
const groundPlane = ({ vdp }: Genesis): number => ((vdp.reg[2] & 0x38) << 10 === NEAR ? 0 : 1);

/** The console's picture is the stage's ground. */
export function showsStage(machine: Genesis): boolean {
  const { rom, ram, vdp } = machine;
  const { reg, vram } = vdp;
  const planes = groundPlane(machine) === 0 ? reg[2] === 0x30 && reg[4] === 7 : reg[2] === 0x38 && reg[4] === 6;
  if (!planes || stageNumber(ram) < 0 || (reg[12] & 0x81) !== 0x81 || reg[13] !== SCROLL >> 10 || reg[16] !== 1) return false;
  const x0 = cameraX(ram) >> 3;
  const y0 = cameraY(ram) >> 3;
  let different = 0;
  let drawn = 0;
  for (let y = y0; y < y0 + 28; y++)
    for (let x = x0; x < x0 + 40; x++) {
      const entry = ground(rom, ram, x, y);
      if (entry & 0x7ff) drawn++;
      if (entry !== u16(vram, NEAR + (y & 31) * 128 + (x & 63) * 2) && ++different > DIFFERENT) return false;
    }
  return drawn > 0;
}

/** Tiles of the status display. */
const isDisplay = (tile: number): boolean => tile === 0x598 || tile === 0x59c || tile === 0x7f0 || (tile >= 0x7a0 && tile <= 0x7ae);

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
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly beside: Beside;
  private readonly machine: Genesis;
  private readonly known: boolean;
  private readonly size = new SizeChooser();
  private frame = -2;
  private left = 0;
  private top = 0;
  private spareX = 0;
  private spareY = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.known = sameCode(machine.rom);
    this.beside = new Beside(machine);
  }

  get extraCount(): number {
    return this.beside.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.beside.shown.entries;
  }
  get extraTiles(): Uint8Array {
    return this.beside.shown.tiles;
  }

  /** Black past the stage's ends. */
  cover(x: number, y: number): number {
    return x < 0 || y < 0 || x >= COLUMNS || y >= ROWS ? 1 : 0;
  }

  tile(plane: number, x: number, y: number): number {
    const { rom, ram, vdp } = this.machine;
    if (plane === this.primary) return ground(rom, ram, x, y);
    // A still background is as high as the console's picture; its first and last rows go on past it.
    const row = this.originY[plane] === 0 ? Math.max(0, Math.min(27, y)) : y & 31;
    return u16(vdp.vram, FAR + row * 128 + (x & 63) * 2);
  }

  ready(): boolean {
    if (!showsStage(this.machine)) return false;
    const { vdp } = this.machine;
    this.primary = groundPlane(this.machine);
    for (let plane = 0; plane < 2; plane++) {
      const across = u16(vdp.vram, SCROLL + plane * 2);
      const down = vdp.vsram[plane];
      this.scrollX[plane] = across;
      this.scrollY[plane] = down;
      this.originX[plane] = -across & (plane === this.primary ? 0xffff : 511);
      this.originY[plane] = plane === this.primary ? down : down & 255;
    }
    this.placeDisplay();
    return true;
  }

  /** The status display goes to the corners, the hand that points the way to the middle of the upper edge. */
  private placeDisplay(): void {
    const { vram } = this.machine.vdp;
    this.spriteSet.fill(0);
    if (!this.panelsAtEdges) return;
    const right = this.spareX - this.left;
    const below = this.spareY - this.top;
    for (let n = 0; n < 80; n++) {
      const at = SPRITES + n * 8;
      if (!isDisplay(u16(vram, at + 4) & 0x7ff)) continue;
      const x = (u16(vram, at + 6) & 511) - 128;
      const y = (u16(vram, at) & 511) - 128;
      const over = x >= 136 && x < 168 ? (this.spareX >> 1) - this.left : x < 160 ? -this.left : right;
      this.spriteSet[n] = 2;
      this.spriteEntry.set([x + over, y + (y < 112 ? -this.top : below), vram[at + 2], u16(vram, at + 4)], n * 4);
    }
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // The book's page opens into the first picture of a stage; the sides follow when the stage is all there.
    const opens = this.size.current === "console" && inPlay(ram);
    const stage = this.known && showsStage(machine) && (opens || this.size.current === "wide");
    if (jumped && stage) this.beside.read();
    const on = this.size.step(stage ? "wide" : "console", dark, jumped || opens) === "wide" && !this.forceConsole;
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    this.spareX = on ? Math.max(0, this.viewWidth - SCREEN_WIDTH) : 0;
    this.spareY = on ? Math.max(0, this.viewHeight - SCREEN_HEIGHT) : 0;
    // Past the part of the stage that is played in lies filling: the picture leans away from it.
    const { left, top, width, height } = part(Math.max(0, stageNumber(ram)));
    this.left = before(SCREEN_WIDTH, this.spareX, width, cameraX(ram) - left);
    this.top = before(SCREEN_HEIGHT, this.spareY, height, cameraY(ram) - top);
    return renderer.setView(this.left, this.spareX - this.left, this.top, this.spareY - this.top);
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
