// The wide view of a stage: the ground on both sides from the plan the game draws its columns from, the far layer from
// its plane, which goes round, and everything the game keeps up to 96 pixels past the console's picture. Scenes the
// game draws without a plan (the flights, some guardians, the story) keep the console's picture.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import type { Release } from "./facts.ts";
import { Ground, s16, word } from "./map.ts";
import { Places } from "./sprites.ts";

const WIDTH = 320;
const CAMERA_X = 0xb1d2;
const CAMERA_Y = 0xb1d6;
/** The camera's range in the room being played, across. The left end follows the camera where the way back is shut. */
const ROOM_LEFT = 0xb39c;
const ROOM_RIGHT = 0xb39e;
const AREA = 0xfb12;
/** The lift's guardian is drawn over the ground's own plane, so the plan says nothing about that room. */
const REDRAWN = 22;
/** The reactor's room: the ground left of its wall belongs to a room with other tiles. */
const REACTOR = 32;
const REACTOR_WALL = 380;
/** The status bar: four rows of the window plane. */
const BAR_ROWS = 4;
const BAR_LINES = BAR_ROWS * 8;
/** Cells of the picture that may differ from the plan. */
const DIFFERENT = 60;
/** Frames in a row that may differ by more. */
const GRACE = 4;
/** The bar's columns: lives and score end at SPLIT; the pillar there is wanted once more before health and rocket. */
const SPLIT = 160;
const PILLAR = 16;
/** An empty stretch of the bar, taken from the rim of the score's box. */
const RIM = 80;
const RIM_LONG = 32;

const towards = (from: number, to: number, step: number): number => from + Math.max(-step, Math.min(step, to - from));

/** Margin left of the console's picture when the camera is at `at` in a room from `from` to `to`: the picture stays inside the room, or is centred on a room that is smaller. */
export function leftMargin(view: number, from: number, to: number, at: number): number {
  const spare = Math.max(0, view - WIDTH);
  if (to - from <= view) return Math.max(0, Math.min(spare, ((view - (to - from)) >> 1) + at - from));
  return Math.max(0, Math.min(spare, Math.max(at + WIDTH + spare - to, Math.min(spare >> 1, at - from))));
}

export class StageView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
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
  parkedY = 0;
  readonly columnScroll = true;
  /** The lava and the water lines change the scroll half-way down the picture. */
  readonly placeEachLine = true;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  private readonly machine: Genesis;
  private readonly ground: Ground;
  private readonly places: Places;
  private wide = false;
  /** The bar as the console drew it in this frame. */
  private readonly bar = new Uint32Array(WIDTH * BAR_LINES).fill(0xff000000);
  private frame = -2;
  private misses = 0;
  private area = -1;
  private left = 0;
  private cameraX = 0;
  private cameraY = 0;
  /** The widest range the room has had: a fight narrows it for a while, and the stage beside it is still there. */
  private roomLeft = 0;
  private roomRight = 0;

  constructor(machine: Genesis, release: Release) {
    this.machine = machine;
    this.places = new Places(release.shapes);
    this.ground = new Ground(machine.ram, machine.rom);
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (line) => {
      draw(line);
      if (renderer.map !== this || !renderer.mapDrawn || machine.vdp.reg[18] !== BAR_ROWS) return;
      const from = line * renderer.outWidth + renderer.left;
      if (line < BAR_LINES) this.bar.set(renderer.pixels.subarray(from, from + WIDTH), line * WIDTH);
      if (line === machine.vdp.pictureLines - 1) this.placeBar(renderer);
    };
  }

  /**
   * The status bar goes across the whole picture: the game keeps no ground behind it, only odd tiles. Its two halves
   * stand at the edges of what the screen shows, or stay together in the middle, and empty stretches fill the rest.
   */
  private placeBar(renderer: WideRenderer): void {
    const { bar } = this;
    const { pixels, outWidth, outHeight, left } = renderer;
    const cut = (seen: number, whole: number): number => (seen < whole ? Math.ceil((whole - seen) / 2) : 0);
    const top = cut(renderer.seenHeight, outHeight);
    const side = Math.min(cut(renderer.seenWidth, outWidth), (outWidth - WIDTH) >> 1);
    const room = outWidth - 2 * side - WIDTH;
    // Where each half begins. The second brings its own pillar when the two are apart.
    const apart = this.panelsAtEdges && room >= PILLAR;
    const first = apart ? side : Math.max(side, Math.min(left, side + room));
    const second = apart ? outWidth - side - (WIDTH - SPLIT) : first + SPLIT;
    for (let y = 0; y < BAR_LINES && top + y < outHeight; y++) {
      const row = (top + y) * outWidth;
      const held = y * WIDTH;
      const rim = y < 8 || y >= 24;
      for (let x = 0; x < outWidth; x++) pixels[row + x] = bar[held + RIM + (rim ? x % RIM_LONG : -4)];
      pixels.set(bar.subarray(held, held + SPLIT), row + first);
      pixels.set(bar.subarray(held + SPLIT, held + WIDTH), row + second);
      if (apart) pixels.set(bar.subarray(held + SPLIT - PILLAR, held + SPLIT), row + second - PILLAR);
    }
  }

  cover(x: number, _y: number): number {
    return x < 0 || x >= this.ground.width || (this.area === REACTOR && x < REACTOR_WALL) ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    if (!this.shared) return layer === 0 ? this.ground.entry(x, y) : this.plane(1, x, y);
    // Both layers show one plane (the lava's waves are ground from further down): it holds 64 rows from the camera's down.
    const first = (this.originY[0] >> 3) & ~3;
    return this.ground.entry(x, first + ((y - first) & 63));
  }

  private get shared(): boolean {
    const { reg } = this.machine.vdp;
    return (reg[4] & 7) << 13 === (reg[2] & 0x38) << 10;
  }

  /** What a plane holds. */
  private plane(layer: number, x: number, y: number): number {
    const { vram, reg } = this.machine.vdp;
    const table = layer ? (reg[4] & 7) << 13 : (reg[2] & 0x38) << 10;
    return word(vram, table + (y & 63) * 128 + (x & 63) * 2);
  }

  private shown(): boolean {
    const { reg } = this.machine.vdp;
    return (reg[1] & 0x40) !== 0 && (reg[12] & 0x81) === 0x81 && reg[16] === 0x11;
  }

  /** Compares the ground in the console's picture with the plan, on one line in eight. */
  private matches(): boolean {
    const { vram, vsram, reg } = this.machine.vdp;
    const table = (reg[13] & 0x3f) << 10;
    const { ground } = this;
    const [cameraX, cameraY] = [this.originX[0], this.originY[0]];
    let bad = 0;
    for (let y = 36; y < 224; y += 8) {
      const h = word(vram, table + (reg[11] & 3 ? (reg[11] & 1 ? y : y & ~7) * 4 : 0));
      const x0 = cameraX + (((-h - cameraX + 256) & 511) - 256);
      for (let x = 0; x < WIDTH; x += 8) {
        const v = vsram[reg[11] & 4 ? (x >> 4) * 2 : 0];
        const cx = (x0 + x) >> 3;
        const cy = (cameraY + (((v - cameraY + 256) & 511) - 256) + y) >> 3;
        if (cx < 0) continue;
        if (ground.entry(cx, cy) !== this.plane(0, cx, cy) && ++bad > DIFFERENT) return false;
      }
    }
    return true;
  }

  ready(): boolean {
    if (!this.shown() || !this.ground.read()) return false;
    // A slow frame can begin with the scroll of the last one's lower half still set.
    this.misses = this.matches() ? 0 : this.misses + 1;
    if (this.misses > GRACE) return false;
    this.sprites();
    return true;
  }

  private sprites(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    const { spriteSet, spriteEntry, places } = this;
    spriteSet.fill(0);
    for (let n = 10; n < 80; n++) {
      if (!places.fits(vram, table, n)) continue;
      const at = table + n * 8;
      spriteSet[n] = 1;
      spriteEntry.set([places.x[n], (word(vram, at) & 511) - 128, vram[at + 2], word(vram, at + 4)], n * 4);
    }
  }

  /** Nothing on the screen but black. */
  private black(): boolean {
    const { vdp } = this.machine;
    if ((vdp.reg[1] & 0x40) === 0) return true;
    for (const c of vdp.cram) if (c !== 0) return false;
    return true;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, rom } = machine;
    this.originX[0] = s16(word(ram, CAMERA_X));
    this.originY[0] = s16(word(ram, CAMERA_Y));
    const lone = this.shared ? 1 : 0;
    this.originX[1] = lone * this.originX[0];
    this.originY[1] = lone * this.originY[0];
    for (let i = 0; i < 2; i++) {
      this.scrollX[i] = -this.originX[i];
      this.scrollY[i] = this.originY[i];
    }
    // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
    const loaded = machine.frame !== this.frame + 1;
    const black = this.black();
    if (loaded || black) this.wide = this.ground.read() && word(ram, AREA) !== REDRAWN && (black || (this.shown() && this.matches()));
    if (loaded || black) this.misses = 0;
    this.frame = machine.frame;
    this.places.read(ram, rom);
    const wide = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = wide ? "stage" : "console";
    renderer.map = this;
    renderer.around = wide ? "map" : "none";
    this.place(loaded || black);
    return wide ? renderer.setView(this.left, this.viewWidth - WIDTH - this.left, 0, 0) : renderer.setView(0, 0, 0, 0);
  }

  /** Where the console's picture stands in the wider one: in the middle, and at a room's end nearer that end. */
  private place(start: boolean): void {
    const { ram } = this.machine;
    const [x, y] = [this.originX[0], this.originY[0]];
    const area = word(ram, AREA);
    const from = s16(word(ram, ROOM_LEFT));
    const to = s16(word(ram, ROOM_RIGHT));
    const moved = Math.abs(x - this.cameraX);
    const fresh = start || area !== this.area || moved > 64 || Math.abs(y - this.cameraY) > 64;
    if (fresh) {
      // The left end where the camera is: the way back is shut, not the room's end.
      this.roomLeft = from === x && to > from ? 0 : from;
      this.roomRight = to;
    }
    this.roomLeft = Math.min(this.roomLeft, from, x);
    this.roomRight = Math.max(this.roomRight, to, x);
    const spare = this.viewWidth - WIDTH;
    const world = this.ground.width * 8;
    let left = leftMargin(this.viewWidth, this.roomLeft, this.roomRight + WIDTH, x);
    // Beside a small room the ground goes on, but not past the plan's own ends.
    if (world >= this.viewWidth) left = Math.max(0, Math.min(spare, Math.min(x, Math.max(x + WIDTH + spare - world, left))));
    this.left = fresh ? left : towards(this.left, left, moved + 2);
    this.area = area;
    this.cameraX = x;
    this.cameraY = y;
  }
}

export function wideView(machine: Genesis, release: Release): StageView {
  return new StageView(machine, release);
}
