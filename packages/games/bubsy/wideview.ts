// The wide view of a chapter: more of it on both sides, and above and below on a tall screen, from the chapter's own
// plan, with everything the game keeps there. The far picture goes round and is taken from its plane. At an end of the
// chapter the console's picture stands nearer that end, so that the whole width shows the chapter. The title, the
// chapter cards, bonus pictures and the end keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { CAMERA_X, CAMERA_Y, CHAPTER, Ground, LEAST_X, LEAST_Y, MOST_X, MOST_Y } from "./map.ts";
import { Resting } from "./resting.ts";
import { ENTRIES, Things, type Round } from "./sprites.ts";

/** The game uses the console's narrower picture. */
export const WIDTH = 256;
const HEIGHT = 224;
/** The far picture's place down. It is one plane high, but for the last chapter's stars, which go round. */
const STARS = 18;
/** Cells of the picture that may differ from the plan, and for how many frames more than that. */
const DIFFERENT = 60;
const GRACE = 4;

const EXTRAS = 400;

/** Margin before the console's picture, `size` long, with the camera at `at` in a room from `from` to `to`. */
export function before(view: number, size: number, from: number, to: number, at: number): number {
  const spare = Math.max(0, view - size);
  if (to - from <= view) return Math.max(0, Math.min(spare, ((view - (to - from)) >> 1) + at - from));
  return Math.max(0, Math.min(spare, Math.max(at + size + spare - to, Math.min(spare >> 1, at - from))));
}

/** One direction of the room: the widest range the camera has had. A fight narrows it, and the chapter beside it is still there. */
class Range {
  from = 0;
  to = 0;
  margin = 0;
  private at = 0;

  /** `whole` is the chapter's length, for a picture that begins inside such a fight. */
  place(view: number, size: number, least: number, most: number, at: number, whole: number, fresh: boolean): void {
    const moved = Math.abs(at - this.at);
    if (fresh || moved > 64) {
      const fight = most - least < size;
      this.from = fight ? 0 : least;
      this.to = fight ? whole : most + size;
      this.margin = before(view, size, this.from, this.to, at);
    } else {
      this.from = Math.min(this.from, least, at);
      this.to = Math.max(this.to, most + size, at + size);
      const next = before(view, size, this.from, this.to, at);
      this.margin += Math.max(-moved - 2, Math.min(moved + 2, next - this.margin));
    }
    this.at = at;
  }
}

export class ChapterView implements WideViewRules, MapSource {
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
  /** The far picture is moved in bands, by changing its place while the picture is drawn. */
  readonly placeEachLine = true;
  readonly edgePalettes = true;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(EXTRAS * 4);
  readonly mapTiles: Uint8Array;
  readonly coverRgb = new Uint8Array(6);
  /** Cells that differed in the last picture. */
  differed = 0;
  readonly ground: Ground;
  readonly things: Things;
  /** The things' round that goes with the picture being drawn. */
  list: Round;
  /** Entries of the last picture's list that were not where that round put them. */
  astray = 0;
  private readonly machine: Genesis;
  private readonly resting: Resting;
  private readonly across = new Range();
  private readonly down = new Range();
  private wide = false;
  private misses = 0;
  private frame = -2;
  /** What fills the far picture above and below its plane: the cell most of its first and last row is. */
  private readonly edge = [0, 0];

  constructor(machine: Genesis) {
    this.machine = machine;
    this.ground = new Ground(machine.ram, machine.rom);
    this.things = new Things(machine);
    this.list = this.things.ready;
    this.resting = new Resting(machine);
    this.mapTiles = this.resting.bank;
  }

  /** Black past the ends of the room. */
  cover(x: number, y: number): number {
    const { across, down } = this;
    return x * 8 < across.from || x * 8 >= across.to || y * 8 < down.from || y * 8 >= down.to ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    if (layer === 0) return this.ground.entry(x, y);
    if ((y < 0 || y > 31) && u16(this.machine.ram, CHAPTER) !== STARS) return this.edge[y < 0 ? 0 : 1];
    return this.far(x, y);
  }

  private far(x: number, y: number): number {
    const { vram, reg } = this.machine.vdp;
    return u16(vram, ((reg[4] & 7) << 13) + (y & 31) * 128 + (x & 63) * 2);
  }

  private findEdge(row: number): number {
    const seen = new Map<number, number>();
    let [best, most] = [0, 0];
    for (let x = 0; x < 64; x++) {
      const entry = this.far(x, row);
      const n = (seen.get(entry) ?? 0) + 1;
      seen.set(entry, n);
      if (n > most) [best, most] = [entry, n];
    }
    return best;
  }

  ready(renderer: WideRenderer): boolean {
    this.misses = this.matches(this.originX[0], this.originY[0]) ? 0 : this.misses + 1;
    if (this.misses > GRACE) return false;
    this.edge[0] = this.findEdge(0);
    this.edge[1] = this.findEdge(31);
    this.placeSprites(renderer);
    return true;
  }

  /** Compares the ground in the console's picture with the plan. */
  private matches(cameraX: number, cameraY: number): boolean {
    const { vram, reg } = this.machine.vdp;
    this.differed = 0;
    if ((reg[12] & 0x81) !== 0 || reg[16] !== 1 || (reg[11] & 7) !== 0) return false;
    const plane = (reg[2] & 0x38) << 10;
    const [x0, y0] = [(cameraX + 7) >> 3, (cameraY + 7) >> 3];
    for (let y = y0; y < y0 + 27; y++) {
      for (let x = x0; x < x0 + 31; x++) if (this.ground.entry(x, y) !== u16(vram, plane + (y & 31) * 128 + (x & 63) * 2)) this.differed++;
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
    const { machine, ground, things, across, down } = this;
    const { ram } = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const loaded = machine.frame !== this.frame + 1;
    if (loaded) things.forget();
    this.frame = machine.frame;
    // Before the frame: the game may have the next round ready before the first line is drawn.
    this.list = things.ready;
    const cameraX = s16(ram, CAMERA_X);
    const cameraY = s16(ram, CAMERA_Y);
    // Every chapter comes up from black: the size changes only there. A loaded state may begin in the middle of one.
    const fresh = loaded || this.black();
    if (fresh) {
      this.resting.forget();
      this.wide = ground.read() && this.matches(cameraX, cameraY);
      this.misses = 0;
    }
    const on = this.wide && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > HEIGHT);
    this.scene = on ? "chapter" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    // The ground goes with the camera. The far picture's place is the chip's, line by line.
    this.originX.set([cameraX, 0]);
    this.originY.set([cameraY, 0]);
    this.scrollX.set([-cameraX, 0]);
    this.scrollY.set([cameraY, 0]);
    across.place(this.viewWidth, WIDTH, u16(ram, LEAST_X), u16(ram, MOST_X), cameraX, ground.width * 8, fresh);
    down.place(this.viewHeight, HEIGHT, u16(ram, LEAST_Y), u16(ram, MOST_Y), cameraY, ground.height * 8, fresh);
    return renderer.setView(across.margin, this.viewWidth - WIDTH - across.margin, down.margin, this.viewHeight - HEIGHT - down.margin);
  }

  private placeSprites(renderer: WideRenderer): void {
    const { vram, reg } = this.machine.vdp;
    const { spriteSet, spriteEntry } = this;
    const [cameraX, cameraY] = [this.originX[0], this.originY[0]];
    const table = (reg[5] & 0x7f) << 9;
    const { entry, count, counters, place, known } = this.list;
    for (let n = 0; n < count; n++) {
      const at = n * 4;
      this.extraEntry.set([entry[at] - cameraX, entry[at + 1] - cameraY, entry[at + 2], entry[at + 3]], at);
    }
    this.extraCount = count;
    const { margin } = this.across;
    this.resting.draw(-margin - 64, this.viewWidth - margin + 64, (x, y, size, e) => {
      if (this.extraCount < EXTRAS) this.extraEntry.set([x - cameraX, y - cameraY, size, e], this.extraCount++ * 4);
    });
    spriteSet.fill(0);
    this.astray = 0;
    for (let n = counters; n < ENTRIES; n++) {
      const at = table + n * 8;
      const [x, y] = [place[n * 2], place[n * 2 + 1]];
      // Only while the chip still has the list these places were read for.
      if (known[n] === 0) continue;
      if (((x + 128) & 511) !== (u16(vram, at + 6) & 511) || ((y + 128) & 511) !== (u16(vram, at) & 511)) {
        this.astray++;
        continue;
      }
      spriteSet[n] = 1;
      spriteEntry.set([x, y, vram[at + 2], u16(vram, at + 4)], n * 4);
    }
    if (!this.panelsAtEdges) return;
    // The counters go to the corners, the time stays in the middle. Where the screen cuts the picture off they come in by as much.
    const cut = (seen: number, whole: number): number => (seen < whole ? Math.ceil((whole - seen) / 2) : 0);
    const cutX = cut(renderer.seenWidth, this.viewWidth);
    const cutY = cut(renderer.seenHeight, this.viewHeight);
    const left = cutX - this.across.margin;
    const top = cutY - this.down.margin;
    const right = this.viewWidth - WIDTH + left - 2 * cutX;
    const bottom = this.viewHeight - HEIGHT + top - 2 * cutY;
    for (let n = 0; n < counters; n++) {
      const at = table + n * 8;
      const x = (u16(vram, at + 6) & 511) - 128;
      const y = (u16(vram, at) & 511) - 128;
      const high = y < HEIGHT / 2;
      const aside = high || x < 80 ? left : x < 176 ? (left + right) >> 1 : right;
      spriteSet[n] = 2;
      spriteEntry.set([x + aside, y + (high ? top : bottom), vram[at + 2], u16(vram, at + 4)], n * 4);
    }
  }
}

export function wideView(machine: Genesis): ChapterView {
  return new ChapterView(machine);
}
