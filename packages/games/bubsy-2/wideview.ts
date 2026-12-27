// The wide view: more of the level on every side, from the level's own plan, with everything the game keeps there. The far
// picture goes round and is taken from its plane. At an end of the level the console's picture stands nearer that end, so
// that the whole width shows the level; the hub goes round and has no ends. The title, the cards, the scores and the shop
// keep the console's picture, and so do the guardians' rooms and the pond, which are no bigger than the screen.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { before } from "../bubsy/wideview.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { BOSS, CAMERA_X, CAMERA_Y, Ground, LEAST_X, MOST_X, POND, WORLD } from "./map.ts";
import { Resting } from "./resting.ts";
import { ENTRIES, Things } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** What waits to be sent to the chip with the next blank: the scroll across and down are among it. */
const WAITING = 0x3a7;
const [ACROSS_WAITS, DOWN_WAITS] = [0x40, 0x80];
/** Not 0: the far picture is one plane high and moves in bands, and does not go round downwards. */
const BANDS = 0x3a0;
/** The first entries of the chip's list: score, time, the item, orbs, lives. */
const SHOWN_ALWAYS = 20;
/** Cells of the picture that may differ from the plan, and for how many frames more than that. */
const DIFFERENT = 60;
const GRACE = 4;
const EXTRAS = 400;

/** One direction of the level. */
class Side {
  from = 0;
  to = 0;
  margin = 0;
  private at = 0;

  place(view: number, size: number, from: number, to: number, at: number, fresh: boolean): void {
    const moved = Math.abs(at - this.at);
    [this.from, this.to, this.at] = [from, to, at];
    const next = before(view, size, from, to, at);
    // A little at a time, also when an end moves.
    this.margin = fresh || moved > 64 ? next : this.margin + Math.max(-moved - 2, Math.min(moved + 2, next - this.margin));
  }
}

export class LevelView implements WideViewRules, MapSource {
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
  /** An entry the game has put away. */
  parkedY = 0;
  readonly placeEachLine = true;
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
  private readonly machine: Genesis;
  private readonly resting: Resting;
  private readonly across = new Side();
  private readonly down = new Side();
  private wide = false;
  private misses = 0;
  private frame = -2;
  private cameraX = 0;
  private cameraY = 0;
  /** What fills a far picture that does not go round, above and below its plane: the cell most of its first and last row is. */
  private readonly edge = [0, 0];

  constructor(machine: Genesis) {
    this.machine = machine;
    this.ground = new Ground(machine.ram, machine.rom);
    this.things = new Things(machine);
    this.resting = new Resting(machine);
    this.mapTiles = this.resting.bank;
  }

  /** Black past the ends of the level. */
  cover(x: number, y: number): number {
    const { across, down, ground } = this;
    return (!ground.ring && (x * 8 < across.from || x * 8 >= across.to)) || y * 8 < down.from || y * 8 >= down.to ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    if (layer === 0) return this.ground.entry(x, y);
    if ((y < 0 || y > 31) && u16(this.machine.ram, BANDS) !== 0) return this.edge[y < 0 ? 0 : 1];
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
    this.misses = this.matches() ? 0 : this.misses + 1;
    // The page of scores comes up in the hub's place without a black picture between.
    if (this.misses > GRACE || !this.ground.same()) return false;
    this.edge[0] = this.findEdge(0);
    this.edge[1] = this.findEdge(31);
    this.placeSprites(renderer);
    return true;
  }

  /** Compares the ground in the console's picture with the plan. */
  private matches(): boolean {
    const { vram, reg } = this.machine.vdp;
    this.differed = 0;
    if ((reg[12] & 0x81) !== 0x81 || reg[16] !== 1 || (reg[11] & 4) !== 0) return false;
    const plane = (reg[2] & 0x38) << 10;
    const [x0, y0] = [(this.cameraX + 7) >> 3, (this.cameraY + 7) >> 3];
    for (let y = y0; y < y0 + 27; y++) {
      for (let x = x0; x < x0 + 39; x++) if (this.ground.entry(x, y) !== u16(vram, plane + (y & 31) * 128 + (x & 63) * 2)) this.differed++;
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
    const { machine, ground, across, down } = this;
    const { ram } = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const loaded = machine.frame !== this.frame + 1;
    if (loaded) this.things.forget();
    this.frame = machine.frame;
    // Every level comes up from black: the size changes only there. A loaded state may begin in the middle of one.
    const fresh = loaded || this.black();
    // The chip gets the camera with the blank that begins this frame, unless the game is late.
    if (fresh || ram[WAITING] & ACROSS_WAITS) this.cameraX = s16(ram, CAMERA_X);
    if (fresh || ram[WAITING] & DOWN_WAITS) this.cameraY = s16(ram, CAMERA_Y);
    if (fresh) {
      this.resting.forget();
      const world = u16(ram, WORLD);
      this.wide = ground.read() && world !== BOSS && world !== POND && this.matches();
      this.misses = 0;
    }
    const on = this.wide && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > HEIGHT);
    this.scene = on ? "level" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    if (!on) return renderer.setView(0, 0, 0, 0);
    // The ground goes with the camera. The far picture's place is the chip's, line by line.
    this.originX.set([this.cameraX, 0]);
    this.originY.set([this.cameraY, 0]);
    this.scrollX.set([-this.cameraX, 0]);
    this.scrollY.set([this.cameraY, 0]);
    const spareX = this.viewWidth - WIDTH;
    if (ground.ring) across.margin = spareX >> 1;
    else across.place(this.viewWidth, WIDTH, u16(ram, LEAST_X), u16(ram, MOST_X) + WIDTH, this.cameraX, fresh);
    down.place(this.viewHeight, HEIGHT, 0, ground.height * 8, this.cameraY, fresh);
    return renderer.setView(across.margin, spareX - across.margin, down.margin, this.viewHeight - HEIGHT - down.margin);
  }

  private placeSprites(renderer: WideRenderer): void {
    const { vram, reg } = this.machine.vdp;
    const { spriteSet, spriteEntry, things, cameraX, cameraY } = this;
    const [left, top] = [cameraX - this.across.margin - 64, cameraY - this.down.margin - 64];
    this.extraCount = 0;
    this.resting.draw(left, top, left + this.viewWidth + 128, top + this.viewHeight + 128, (x, y, size, entry) => {
      if (this.extraCount < EXTRAS) this.extraEntry.set([x - cameraX, y - cameraY, size, entry], this.extraCount++ * 4);
    });
    const table = (reg[5] & 0x7f) << 9;
    spriteSet.fill(0);
    for (let n = SHOWN_ALWAYS; n < ENTRIES; n++) {
      if (things.known[n] === 0) continue;
      const at = table + n * 8;
      spriteSet[n] = 1;
      spriteEntry.set([things.place[n * 2], things.place[n * 2 + 1], vram[at + 2], u16(vram, at + 4)], n * 4);
    }
    if (!this.panelsAtEdges) return;
    // The figures go to the corners, the item stays in the middle. Where the screen cuts the picture off they come in by as much.
    const cut = (seen: number, whole: number): number => (seen < whole ? Math.ceil((whole - seen) / 2) : 0);
    const cutX = cut(renderer.seenWidth, this.viewWidth);
    const cutY = cut(renderer.seenHeight, this.viewHeight);
    const toLeft = cutX - this.across.margin;
    const toTop = cutY - this.down.margin;
    const toRight = this.viewWidth - WIDTH + toLeft - 2 * cutX;
    const toBottom = this.viewHeight - HEIGHT + toTop - 2 * cutY;
    for (let n = 0; n < SHOWN_ALWAYS; n++) {
      const at = table + n * 8;
      if ((u16(vram, at) & 511) === 0) continue;
      const x = (u16(vram, at + 6) & 511) - 128;
      const y = (u16(vram, at) & 511) - 128;
      const aside = x < 100 ? toLeft : x < 220 ? (toLeft + toRight) >> 1 : toRight;
      spriteSet[n] = 2;
      spriteEntry.set([x + aside, y + (y < HEIGHT / 2 ? toTop : toBottom), vram[at + 2], u16(vram, at + 4)], n * 4);
    }
  }
}

export function wideView(machine: Genesis): LevelView {
  return new LevelView(machine);
}
