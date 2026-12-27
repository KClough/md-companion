import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { MISMATCH_LIMIT } from "../shared/widesize.ts";
import { FarObjects } from "./objects.ts";
import { backdrop, camera, FIELD, foreground, mapEnd, readStage, word, type Stage } from "./map.ts";

/** Frames the sides may go on after the last one that matched: a restart jumps the camera, then redraws the plane. */
const GRACE = 4;

/** A shake moves the foreground by 2 pixels each way (the table at $B4A56). */
function shake(vsram: Uint16Array): number {
  return (vsram[0] << 21) >> 21;
}

class WoodsView implements WideViewRules, MapSource {
  viewWidth = 320;
  viewHeight = 224;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  maskLeft = 0;
  parkedY = 0;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly extraEntry: Int16Array;
  readonly extraTiles: Uint8Array;
  private readonly machine: Genesis;
  private readonly objects: FarObjects;
  private readonly stage: Stage = { number: 0, width: 0, blocks: 0, tiles: 0, words: false };
  private wide = false;
  private matched = -1000;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.objects = new FarObjects(machine);
    this.extraEntry = this.objects.entries;
    this.extraTiles = this.objects.tiles;
  }

  get extraCount(): number {
    return this.objects.count;
  }

  cover(x: number, y: number): number {
    return x < 0 || x >= mapEnd(this.stage) || y < -1 || y >= FIELD / 8 ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    const { ram, vdp } = this.machine;
    return layer === 0 ? foreground(ram, this.stage, x, y) : backdrop(vdp.vram, x, y);
  }

  /** A stage is under way, in play or held: a pause, a rescue, a gate and a restart all belong to it. */
  private inStage(): boolean {
    const { ram, vdp } = this.machine;
    // The demo uses the very same maps, but keeps the console's picture: the pad reader at $AEEAA takes recorded input.
    return ram[0x1100] === 0xff && word(ram, 0x2596) === 0 && vdp.reg[12] === 0x81 && readStage(ram, this.stage) !== null;
  }

  /** The chip is set up as the stages have it. After "time out" the window is off for a frame. */
  private shown(): boolean {
    const { reg, vsram } = this.machine.vdp;
    return (
      (reg[1] & 0x40) !== 0 &&
      reg[2] === 8 &&
      reg[4] === 0 &&
      reg[5] === 8 &&
      reg[11] === 2 &&
      reg[13] === 5 &&
      reg[16] === 1 &&
      reg[18] === 0x96 &&
      Math.abs(shake(vsram)) <= 2 &&
      vsram[1] === 0
    );
  }

  /** Compares every foreground cell in the console's picture with the map. A message is a few letters over it. */
  private matches(): boolean {
    const {
      ram,
      vdp: { vram },
    } = this.machine;
    const x = camera(ram, vram);
    if (x < 0 || x + 320 > this.stage.width * 16) return false;
    let bad = 0;
    for (let y = 0; y < FIELD / 8; y++) {
      if ((-word(vram, 0x1400 + y * 32) & 511) !== (x & 511)) return false;
      for (let i = x >> 3; i <= (x + 319) >> 3; i++) {
        if (foreground(ram, this.stage, i, y) !== word(vram, 0x2000 + y * 128 + (i & 63) * 2) && ++bad > MISMATCH_LIMIT) return false;
      }
    }
    return true;
  }

  ready(): boolean {
    const { ram, vdp, frame } = this.machine;
    if (!this.inStage() || !this.shown()) return false;
    if (this.matches()) this.matched = frame;
    else if (frame < this.matched || frame > this.matched + GRACE) return false;
    const x = camera(ram, vdp.vram);
    this.originX[0] = x;
    this.scrollX[0] = -x;
    return true;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    // The size is chosen when a stage comes up and kept until the game leaves it. Should the picture
    // stop fitting the map in between, the sides go black and the size stays.
    this.wide = this.inStage() && (this.wide || (this.shown() && this.matches()));
    const wide = this.wide && !this.forceConsole && this.viewWidth > 320;
    this.scene = wide ? "level" : "console";
    renderer.map = this;
    renderer.around = wide ? "map" : "none";
    const extra = wide ? this.viewWidth - 320 : 0;
    this.objects.left = extra >> 1;
    this.objects.right = extra - (extra >> 1);
    this.objects.step();
    return renderer.setView(extra >> 1, extra - (extra >> 1), 0, 0);
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new WoodsView(machine);
}
