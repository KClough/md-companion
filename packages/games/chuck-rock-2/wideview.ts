// The wide view of a stage: more of it on both sides, and above and below on a tall screen, from the stage's own map,
// with what stands there. At an end of the stage the console's picture stands nearer that end, so that the whole width
// shows the stage. The title, the cards and the stages whose picture rocks keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { before } from "../chuck-rock/wideview.ts";
import { Layers, s16, word } from "./map.ts";
import { CAMERA_X, CAMERA_Y, Sprites } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** Not zero where the ground rocks: every column then has a height of its own. So it is with the rule TRUNK for the far layer. */
const ROCKS = 0x025e;
const TRUNK = -2;
/** The rule of the dark cave: the far layer lies in front, black but for the light round Chuck Junior. */
export const DARK = -4;
const DARK_HEIGHT = 480;
/** The camera's lowest place, how far the far layer goes down with it (bits to shift, or below 0 a rule of its own), and what is added. */
const LOWEST = 0x0b1c;
export const FAR_SHIFT = 0x0b18;
const FAR_MORE = 0x0b38;
/** The status display: the score's digits, the face, the lives and the bottle. */
const STATUS_END = 11;
/** Cells of the picture that may differ from the map, and for how many frames more than that. */
const DIFFERENT = 60;
const GRACE = 4;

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
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly mapTiles: Uint8Array;
  /** Cells that differed in the last picture. */
  differed = 0;
  readonly layers: Layers;
  private readonly machine: Genesis;
  private readonly sprites: Sprites;
  private wide = false;
  private misses = 0;
  private frame = -2;
  private left = 0;
  private top = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.layers = new Layers(machine.ram, machine.rom);
    this.sprites = new Sprites(machine);
    this.mapTiles = this.sprites.bank;
  }

  get extraCount(): number {
    return this.sprites.now.count;
  }

  get extraEntry(): Int16Array {
    return this.sprites.now.extra;
  }

  /** Black past the ends of a stage that is smaller than the picture. */
  cover(x: number, y: number): number {
    const { width, height } = this.layers;
    return x < 0 || y < 0 || x * 8 >= width || y * 8 >= height ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    return layer === 0 ? this.layers.ground(x, y) : this.layers.far(x, y);
  }

  ready(renderer: WideRenderer): boolean {
    const { cameraX, cameraY } = this.sprites.now;
    this.misses = this.matches(cameraX, cameraY) ? 0 : this.misses + 1;
    if (this.misses > GRACE) return false;
    this.placeSprites(renderer);
    return true;
  }

  /** Compares the ground in the console's picture with the map. */
  private matches(cameraX: number, cameraY: number): boolean {
    const { vram, vsram, reg } = this.machine.vdp;
    this.differed = 0;
    if ((reg[12] & 0x81) !== 0x81 || reg[16] !== 1 || (reg[11] & 3) !== 3) return false;
    const near = (value: number, to: number, size: number): number => to + ((((value - to) % size) + size + size / 2) % size) - size / 2;
    const x0 = (near(-word(vram, (reg[13] & 0x3f) << 10), cameraX, 512) + 7) >> 3;
    const y0 = (near(vsram[0], cameraY, 256) + 7) >> 3;
    const plane = (reg[2] & 0x38) << 10;
    for (let y = y0; y < y0 + 27; y++) {
      for (let x = x0; x < x0 + 39; x++) {
        if (this.layers.ground(x, y) !== word(vram, plane + (y & 31) * 128 + (x & 63) * 2)) this.differed++;
      }
    }
    return this.differed <= DIFFERENT;
  }

  /** Nothing on the screen but black. */
  private black(): boolean {
    const { vdp } = this.machine;
    if ((vdp.reg[1] & 0x40) === 0) return true;
    for (const c of vdp.cram) if (c !== 0) return false;
    return true;
  }

  beforeFrame(): boolean {
    const { machine, sprites, layers } = this;
    const { ram } = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const loaded = machine.frame !== this.frame + 1;
    if (loaded) sprites.reread();
    this.frame = machine.frame;
    // Every stage comes up from black: the size changes only there. A loaded state may begin in the middle of one.
    if (loaded || this.black()) {
      const shift = s16(word(ram, FAR_SHIFT));
      const plain = layers.measure() && layers.width > WIDTH && word(ram, ROCKS) === 0 && shift !== TRUNK;
      if (plain)
        layers.setFar(
          shift === DARK ? DARK_HEIGHT : HEIGHT + (shift >= 0 ? (word(ram, LOWEST) >> shift) + word(ram, FAR_MORE) : 0),
          shift >= 0,
        );
      this.wide = plain && this.matches(word(ram, CAMERA_X), s16(word(ram, CAMERA_Y)));
      this.misses = 0;
    }
    const on = this.wide && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > HEIGHT);
    this.scene = on ? "stage" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    // The picture about to be drawn: the list made ready, or once more the last one where the game is late.
    const { cameraX, cameraY, farY } = sprites.pending ? sprites.next : sprites.now;
    // The far layer has a place of its own for every line, which the renderer takes from the chip.
    this.originX.set([cameraX, 0]);
    this.originY.set([cameraY, farY]);
    this.scrollX.set([-cameraX, 0]);
    this.scrollY.set([cameraY, farY]);
    this.left = before(this.viewWidth, WIDTH, Math.max(layers.width, cameraX + WIDTH), cameraX);
    this.top = before(this.viewHeight, HEIGHT, Math.max(layers.height, cameraY + HEIGHT), cameraY);
    return renderer.setView(this.left, this.viewWidth - WIDTH - this.left, this.top, this.viewHeight - HEIGHT - this.top);
  }

  private placeSprites(renderer: WideRenderer): void {
    const { vram, reg } = this.machine.vdp;
    const { spriteSet, spriteEntry, sprites } = this;
    const { now } = sprites;
    const table = (reg[5] & 0x7e) << 9;
    spriteSet.fill(0);
    for (let n = STATUS_END; n < 80; n++) {
      if (now.known[n] === 0) continue;
      spriteSet[n] = 1;
      spriteEntry.set([now.x[n], now.y[n], vram[table + n * 8 + 2], word(vram, table + n * 8 + 4)], n * 4);
    }
    if (!this.panelsAtEdges) return;
    // Where the screen cuts the picture off, the display comes in by as much.
    const cut = (seen: number, whole: number): number => (seen < whole ? Math.ceil((whole - seen) / 2) : 0);
    const cutX = cut(renderer.seenWidth, this.viewWidth);
    const cutY = cut(renderer.seenHeight, this.viewHeight);
    const [left, top] = [cutX - this.left, cutY - this.top];
    const right = this.viewWidth - WIDTH - this.left - cutX;
    const bottom = this.viewHeight - HEIGHT - this.top - cutY;
    for (let n = 0; n < STATUS_END; n++) {
      const at = table + n * 8;
      const x = (word(vram, at + 6) & 511) - 128;
      const y = (word(vram, at) & 511) - 128;
      // The score stays in the middle of the top, the face goes to the left corner, the bottle to the right one.
      const across = y < HEIGHT / 2 ? (right + left) >> 1 : x < WIDTH / 2 ? left : right;
      spriteSet[n] = 2;
      spriteEntry.set([x + across, y + (y < HEIGHT / 2 ? top : bottom), vram[at + 2], word(vram, at + 4)], n * 4);
    }
  }
}

export function wideView(machine: Genesis): StageView {
  return new StageView(machine);
}
