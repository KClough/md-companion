// Widescreen for a level: more of it on all sides, both layers from the maps the game keeps whole in work RAM, and every
// thing that is there. Near an end of the level the console's picture stands nearer that end, so that the whole width
// shows the level. The status display goes to the corner. The title, the story and the island keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { s16 } from "../shared/bytes.ts";
import { Layer } from "./map.ts";
import { inLevel, LEVEL, sameCode, u16 } from "./memory.ts";
import { Things } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** Cells of the picture that may differ from the maps, of some 2,100 compared. */
const DIFFERENT = 40;
/** Frames the sides may go on after the last picture that matched. */
const GRACE = 8;
/** In the first level the way goes down past the map's last row and in again at its first. */
const GOES_ROUND = 0;
/** Pixels the console's picture may move inside the bigger one from frame to frame. */
const STEP = 3;
const TABLE = 0x4800;
/** The status display: the weapon, its number and three bars, all at one place across. The raptor has the bars only. */
const DISPLAY_PIECES = 5;
const DISPLAY_X = 128 + 8;

/** A layer in one direction: its length, and where the console's picture is in it, in pixels. */
export interface Run {
  length: number;
  at: number;
}

/**
 * Pixels before the console's picture of `screen`, with `spare` more to show in all: half of them, but the picture stays
 * inside the near layer, and inside the far one where that can be.
 */
export function before(spare: number, screen: number, near: Run, far: Run): number {
  const view = screen + spare;
  const within = (n: number): number => Math.max(0, Math.min(spare, n));
  if (near.length <= view) return within(((view - near.length) >> 1) + near.at);
  const least = (run: Run): number => within(run.at + view - run.length);
  let left = spare >> 1;
  // The far layer moves at half the speed or so: at a level's start it has less to show before it than the near one.
  const enough = far.length >= view && far.at >= 0;
  if (enough && least(far) <= far.at) left = Math.max(least(far), left);
  if (enough) left = Math.min(far.at, left);
  return within(Math.max(least(near), Math.min(near.at, left)));
}

const toward = (from: number, to: number): number => (Math.abs(to - from) <= STEP ? to : from + Math.sign(to - from) * STEP);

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
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  /** Cells that differed in the last picture. */
  differed = 0;
  private readonly machine: Genesis;
  private readonly layers: readonly Layer[];
  private readonly things: Things;
  private level = -1;
  private left = 0;
  private top = 0;
  private matched = -1000;
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.layers = [new Layer(machine.ram, 0), new Layer(machine.ram, 1)];
    this.things = new Things(machine);
  }

  get extraCount(): number {
    return this.things.shown.count;
  }
  get extraEntry(): Int16Array {
    return this.things.shown.entries;
  }
  get mapTiles(): Uint8Array {
    return this.things.bank;
  }

  tile(plane: number, x: number, y: number): number {
    return this.layers[plane].entry(x, y);
  }

  /** Black past the level's ends. */
  cover(x: number, y: number): number {
    const near = this.layers[0];
    return x < 0 || x >= near.width || (this.level !== GOES_ROUND && (y < 0 || y >= near.height)) ? 1 : 0;
  }

  ready(): boolean {
    const { vdp, frame, ram } = this.machine;
    const { reg } = vdp;
    if (
      !inLevel(ram) ||
      !(reg[1] & 0x40) ||
      reg[2] !== 0 ||
      reg[4] !== 1 ||
      reg[11] !== 0 ||
      reg[12] !== 0x81 ||
      reg[13] !== 0x10 ||
      reg[16] !== 1
    )
      return false;
    for (let p = 0; p < 2; p++) {
      const layer = this.layers[p];
      layer.read();
      this.originX[p] = layer.x;
      this.scrollX[p] = -layer.x;
      this.originY[p] = this.scrollY[p] = layer.y;
    }
    if (this.matches()) this.matched = frame;
    else if (frame < this.matched || frame > this.matched + GRACE) return false;
    this.placeSprites();
    return true;
  }

  /** Compares the cells in the console's picture with the maps. */
  private matches(): boolean {
    const { vram, vsram } = this.machine.vdp;
    this.differed = 0;
    for (let p = 0; p < 2; p++) {
      const layer = this.layers[p];
      if (!layer.width) return false;
      // What the chip shows now, which can be a step behind the camera.
      const x = layer.x - step(layer.x + u16(vram, 0x4000 + p * 2));
      const y = layer.y - step(layer.y - vsram[p]);
      for (let cy = (y + 7) >> 3, i = 0; i < 27; i++, cy++)
        for (let cx = (x + 7) >> 3, j = 0; j < 39; j++, cx++)
          if (layer.entry(cx, cy) !== u16(vram, layer.plane + ((cy & 31) * 64 + (cx & 63)) * 2)) this.differed++;
    }
    return this.differed <= DIFFERENT;
  }

  /** The status display goes to the corner, and a piece the chip would wrap round gets its whole place. */
  private placeSprites(): void {
    const { vram } = this.machine.vdp;
    this.spriteSet.fill(0);
    for (let n = 0; n < 80; n++) {
      const at = TABLE + n * 8;
      const look = u16(vram, at + 4);
      // The game lists it before everything else.
      const display = this.panelsAtEdges && n < DISPLAY_PIECES && s16(vram, at + 6) === DISPLAY_X;
      let x = s16(vram, at + 6);
      let y = u16(vram, at) & 511;
      if (display) {
        x -= this.left;
        y -= this.top;
      } else if (x >= 0 && x < 512) continue;
      this.spriteSet[n] = display ? 2 : 1;
      this.spriteEntry.set([x - 128, y - 128, vram[at + 2], look], n * 4);
    }
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const { ram, frame } = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const [near, far] = this.layers;
    near.read();
    far.read();
    const playing = inLevel(ram) && near.width > 0 && sameCode(machine.rom);
    const on = playing && !this.forceConsole && (this.viewWidth > WIDTH || this.viewHeight > HEIGHT);
    this.scene = on ? "level" : "console";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    const across = on ? Math.max(0, this.viewWidth - WIDTH) : 0;
    const down = on ? Math.max(0, this.viewHeight - HEIGHT) : 0;
    const left = before(across, WIDTH, { length: near.width * 8, at: near.x }, { length: far.width * 8, at: far.x });
    const high = near.height * 8;
    const round = ram[LEVEL] === GOES_ROUND && near.y > high - HEIGHT;
    const top = round ? down >> 1 : before(down, HEIGHT, { length: high, at: near.y }, { length: far.height * 8, at: far.y });
    const jumped = frame !== this.frame + 1 || ram[LEVEL] !== this.level || !on;
    this.frame = frame;
    this.level = on ? ram[LEVEL] : -1;
    this.left = jumped ? left : toward(this.left, left);
    this.top = jumped ? top : toward(this.top, top);
    Object.assign(this.things, { left: this.left, right: across - this.left, top: this.top, bottom: down - this.top });
    if (jumped && on) this.things.forget();
    return renderer.setView(this.left, across - this.left, this.top, down - this.top);
  }
}

/** The chip counts scrolls up to 1,024. */
const step = (v: number): number => ((v + 512) & 1023) - 512;

export function wideView(machine: Genesis): LevelView {
  return new LevelView(machine);
}
