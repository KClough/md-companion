// The wide view of a stage: the sides (and what a tall screen shows above and below) from the stage's own map, with
// everything the game is keeping there. At an end of the stage the console's picture stands nearer that end, so that
// the whole width shows the stage and the way ahead is seen sooner.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { BACK, FRONT, mapEntry, rowsOf, word } from "./map.ts";
import { Sprites } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
const MODE = 0xea00;
const STAGE = 0x0c;
const STEP = 0xea02;
const STAGE_NUMBER = 0xe57d;
/** Round 5-1 opens with a slide down a slope that comes round every 512 pixels both ways, until this runs out. */
const SLIDE_ROUND = 12;
const SLIDE = 0xff2e;

const s16 = (v: number): number => (v << 16) >> 16;
const towards = (from: number, to: number, step: number): number => from + Math.max(-step, Math.min(step, to - from));

/** `a - b` in a world that goes round after `size`. */
const near = (a: number, b: number, size: number): number => ((((a - b) % size) + size + size / 2) % size) - size / 2;

/** Margin before the console's picture, `size` long, when it starts at `at` in a world `world` long. */
export function before(view: number, size: number, world: number, at: number): number {
  const spare = Math.max(0, view - size);
  if (world <= view) return Math.max(0, Math.min(spare, ((view - world) >> 1) + at));
  return Math.max(0, Math.min(spare, Math.max(at + size + spare - world, Math.min(spare >> 1, at))));
}

export class StageView implements WideViewRules, MapSource {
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
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  readonly edgePalettes = true;
  readonly columnScroll = true;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly extraEntry: Int16Array;
  private readonly machine: Genesis;
  private readonly sprites: Sprites;
  /** The camera's widest range in this stage: left, top, and the ends of the picture right and down. */
  private readonly limits = new Int32Array(4);
  private left = 0;
  private top = 0;
  private stage = -1;
  private cameraX = 0;
  private cameraY = 0;
  private wasOn = false;
  private sliding = false;
  private on = false;
  private frame = -2;
  /** The far layer's height in cells. */
  private backRows = 64;
  /** Rows of the front plane that do not go with the camera. */
  private readonly apart = new Uint8Array(32);

  constructor(machine: Genesis) {
    this.machine = machine;
    this.sprites = new Sprites(machine);
    this.extraEntry = this.sprites.far;
  }

  get extraCount(): number {
    return this.sprites.farCount;
  }

  /** Black before the map begins, beside a room narrower than the picture: the far layer has only its other end there. */
  cover(x: number, y: number): number {
    return x < 0 && !this.sliding && !this.apart[y & 31] ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    const { ram, vdp } = this.machine;
    if (layer === 0) {
      if (this.apart[y & 31]) return word(vdp.vram, 0xc000 + (y & 31) * 128 + (x & 63) * 2);
      return this.sliding && (x < 0 || y < 0) ? mapEntry(ram, FRONT, x + 64, y + 64) : mapEntry(ram, FRONT, x, y);
    }
    // The far layer is 512 pixels that go round; every band of it scrolls at its own pace. The plane holds all of
    // the rows on screen, with what moves in them (the theatre's audience).
    const row = y - (this.originY[1] >> 3);
    if (row >= 0 && row <= HEIGHT / 8) return word(vdp.vram, 0xe000 + (y & 31) * 128 + (x & 63) * 2);
    // A tall picture can reach past the far layer's top and bottom: it goes on mirrored.
    const over = y < 0 || y >= this.backRows;
    const entry = mapEntry(ram, BACK, x & 63, y < 0 ? -1 - y : over ? 2 * this.backRows - 1 - y : y);
    return over ? entry ^ 0x1000 : entry;
  }

  private inStage(): boolean {
    const { ram, vdp } = this.machine;
    const r = vdp.reg;
    // The demo runs under a mode of its own and keeps the console's picture.
    return (
      word(ram, MODE) === STAGE &&
      // 2: the card with the round's name; 3: black, or a fall being faded out; 4: the stage comes up.
      word(ram, STEP) > (this.on ? 2 : 3) &&
      (r[12] & 0x81) === 0x81 &&
      r[2] === 0x30 &&
      r[4] === 7 &&
      (r[11] === 3 || r[11] === 7) &&
      r[16] === 1
    );
  }

  ready(): boolean {
    if (this.on) this.findApart();
    return this.on;
  }

  /** Big enemies are drawn on the front plane, which then scrolls on its own, whole or in bands. Those rows are the plane's own. */
  private findApart(): void {
    const { vram, vsram } = this.machine.vdp;
    const x = this.originX[0];
    this.apart.fill(0);
    const moved = near(vsram[0], this.originY[0], 256);
    for (let line = 4; line < HEIGHT; line += 8) {
      if (Math.abs(moved) > 16 || Math.abs(near(-word(vram, 0xac00 + line * 4), x, 512)) > 24)
        this.apart[((vsram[0] + line) >> 3) & 31] = 1;
    }
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const { ram, frame } = this.machine;
    if (frame !== this.frame + 1) {
      this.sprites.reread();
      this.wasOn = false;
    }
    this.frame = frame;
    const want = !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > HEIGHT);
    // Every stage comes up from black: the size is chosen there and kept until the game leaves the stage.
    this.on = want && this.inStage();
    this.scene = this.on ? "stage" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) {
      this.wasOn = false;
      return renderer.setView(0, 0, 0, 0);
    }
    this.sprites.step();
    for (let layer = 0; layer < 2; layer++) {
      const at = layer ? BACK : FRONT;
      this.originX[layer] = s16(word(ram, at + 0x20));
      this.originY[layer] = s16(word(ram, at + 0x24));
      this.scrollX[layer] = -this.originX[layer];
      this.scrollY[layer] = this.originY[layer];
    }
    this.backRows = rowsOf(ram, BACK);
    this.place();
    this.sprites.snow(this.left, this.top, this.viewWidth - WIDTH - this.left, this.viewHeight - HEIGHT - this.top);
    this.placeSprites();
    return renderer.setView(this.left, this.viewWidth - WIDTH - this.left, this.top, this.viewHeight - HEIGHT - this.top);
  }

  /** Where the console's picture stands in the bigger one. */
  private place(): void {
    const { ram } = this.machine;
    const [x, y] = [this.originX[0], this.originY[0]];
    const stage = ram[STAGE_NUMBER];
    this.sliding = stage === SLIDE_ROUND && ram[SLIDE] !== 0;
    const fresh = !this.wasOn || stage !== this.stage || Math.abs(x - this.cameraX) > 64 || Math.abs(y - this.cameraY) > 64;
    const { limits } = this;
    if (fresh) limits.fill(0x7fff, 0, 2).fill(-0x7fff, 2);
    // A fight narrows the camera's range for a while; the stage beside it is still there.
    limits[0] = Math.min(limits[0], s16(word(ram, FRONT + 4)), x);
    limits[1] = Math.min(limits[1], s16(word(ram, FRONT + 0xc)), y);
    limits[2] = Math.max(limits[2], s16(word(ram, FRONT)) + WIDTH, x + WIDTH);
    limits[3] = Math.max(limits[3], s16(word(ram, FRONT + 8)) + HEIGHT, y + HEIGHT);
    const { sliding } = this;
    const left = sliding ? (this.viewWidth - WIDTH) >> 1 : before(this.viewWidth, WIDTH, limits[2] - limits[0], x - limits[0]);
    const top = sliding ? (this.viewHeight - HEIGHT) >> 1 : before(this.viewHeight, HEIGHT, limits[3] - limits[1], y - limits[1]);
    // It goes with the camera, or slowly when the range itself changes.
    this.left = fresh ? left : towards(this.left, left, Math.abs(x - this.cameraX) + 2);
    this.top = fresh ? top : towards(this.top, top, Math.abs(y - this.cameraY) + 2);
    this.stage = stage;
    this.cameraX = x;
    this.cameraY = y;
    this.wasOn = true;
  }

  private placeSprites(): void {
    const { spriteSet, spriteEntry, sprites } = this;
    const right = this.viewWidth - WIDTH - this.left;
    const bottom = this.viewHeight - HEIGHT - this.top;
    spriteSet.fill(0);
    spriteSet.fill(1, 0, sprites.ownCount);
    spriteEntry.set(sprites.own);
    if (!this.panelsAtEdges) return;
    for (let i = 0, at = 0; i < sprites.ownCount; i++, at += 4) {
      if (!sprites.status[i]) continue;
      spriteSet[i] = 2;
      spriteEntry[at] += spriteEntry[at] < 160 ? -this.left : right;
      spriteEntry[at + 1] += spriteEntry[at + 1] < 112 ? -this.top : bottom;
    }
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
