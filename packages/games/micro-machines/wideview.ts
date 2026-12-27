// More of the track on all four sides in the races of one player against three others and in the bonus races: the track from the
// game's own grid of blocks, the floor under a table going on as it is, and the cars and things the game left out. In a
// head-to-head race a car that leaves the console's picture loses the point ($1A90), so there the picture stays the console's.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, showSize, SizeChooser } from "../shared/widesize.ts";
import { FarSprites } from "./sprites.ts";
import { BONUS_VEHICLE, CAMERA_Y, PLAYERS, trackEntry, VEHICLE } from "./track.ts";

const WIDTH = 256;
const LINES = 224;
/** In video memory: the sideways scroll, a word for each plane, and the plane behind the track, 64 x 32 cells. */
const SCROLL = 0xf000;
const BEHIND = 0xe000;

class TrackView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = LINES;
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
  readonly coverRgb = new Uint8Array(3);
  readonly extraEntry: Int16Array;
  private readonly machine: Genesis;
  private readonly far: FarSprites;
  private readonly size = new SizeChooser();
  private frame = -2;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new FarSprites(machine);
    this.extraEntry = this.far.shown.entries;
  }

  get extraCount(): number {
    return this.far.shown.count;
  }

  cover(): number {
    return 0;
  }

  tile(layer: number, x: number, y: number): number {
    const { ram, vdp } = this.machine;
    return layer === 0 ? trackEntry(ram, x, y) : u16(vdp.vram, BEHIND + ((y & 31) * 64 + (x & 63)) * 2);
  }

  /** Where the chip shows the track now. It holds the camera's whole number sideways and ten bits of its height. */
  private place(): void {
    const { ram, vdp } = this.machine;
    const camera = s16(ram, CAMERA_Y);
    for (const layer of [0, 1]) {
      const across = s16(vdp.vram, SCROLL + layer * 2);
      const down = vdp.vsram[layer];
      this.scrollX[layer] = across;
      this.scrollY[layer] = down;
      this.originX[layer] = -across;
      this.originY[layer] = layer === 0 ? camera + (((down - camera + 512) & 1023) - 512) : down;
    }
  }

  /** The chip shows the track of a race that has no edge to fall out of. */
  private matches(renderer: WideRenderer): boolean {
    const { ram, vdp } = this.machine;
    if (u16(ram, PLAYERS) !== 1 || u16(ram, VEHICLE) > BONUS_VEHICLE) return false;
    if ((vdp.reg[12] & 0x81) !== 0 || vdp.reg[2] !== 0x30 || vdp.reg[4] !== 7 || vdp.reg[13] !== 0x3c || vdp.reg[16] !== 1) return false;
    this.place();
    return renderer.mapMismatches(this, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  ready(): boolean {
    const renderer = wideRenderer(this.machine);
    if (renderer === null || !this.matches(renderer)) return false;
    if (this.panelsAtEdges) this.far.display(this.spriteSet, this.spriteEntry, -renderer.left, -renderer.top);
    else this.spriteSet.fill(0);
    return true;
  }

  beforeFrame(): boolean {
    const { machine, far } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { vdp } = machine;
    renderer.map = this;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a race.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const size = this.size.step(this.matches(renderer) ? "wide" : "console", dark, jumped);
    const before = far.left | far.right | far.top | far.bottom;
    const changed = showSize(this, machine, renderer, size);
    far.left = renderer.left;
    far.right = renderer.right;
    far.top = renderer.top;
    far.bottom = renderer.bottom;
    if (jumped || before === 0) far.again();
    return changed;
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new TrackView(machine);
}
