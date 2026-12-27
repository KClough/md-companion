// Widescreen in the levels. The game keeps a level's whole map in work RAM, a word for every 16-pixel block, so the
// sides are its own ground; the far layer is drawn once, 512 pixels that go round, and goes on from its plane. The
// things in the sides are sprites.ts. Never writes the game's memory.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer } from "../../wideview/render.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { BLOCKS, CAMERA_X, CAMERA_Y, LAYOUT, LEVEL_HEIGHT, LEVEL_WIDTH, ROW_BLOCKS, ROW_BYTES, ROWS } from "./memory.ts";
import { Sprites } from "./sprites.ts";

const WIDTH = 320;
const HEIGHT = 224;
/** The picture starts this far into the camera's place, across and down. */
const INTO = 16;
/** Where the map's memory ends. */
const LAYOUT_END = 0xb544;
/** Rows of the black strip over the picture's top, where the status display stands: only the levels have it. */
const STRIP_ROWS = 3;
/** Cells that may differ from the map: ground the game draws over. For so many pictures in a row more may. */
const DIFFERENT = 60;
const GRACE = 40;
/** Pixels of the sides that go to the left: the picture stays inside the level; a level narrower than it stands in the middle. */
export function before(spare: number, length: number, at: number): number {
  const view = WIDTH + spare;
  const left = length <= view ? ((view - length) >> 1) + at : Math.max(at + view - length, Math.min(spare >> 1, at));
  return Math.max(0, Math.min(spare, left));
}

export class LevelView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = HEIGHT;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  readonly primary = 0;
  readonly maskLeft = 0;
  readonly parkedY = -1;
  readonly coverRgb = new Uint8Array(6);
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly mapTiles: Uint8Array;
  /** The strip goes on to both sides. */
  readonly topPanelAcross = true;
  readonly topPanel = STRIP_ROWS * 8;
  /** Cells of the last picture that were not the map's. */
  differed = 0;
  private readonly machine: Genesis;
  private readonly sprites: Sprites;
  private wide = false;
  private left = 0;
  private frame = -2;
  private misses = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.sprites = new Sprites(machine);
    this.mapTiles = this.sprites.tiles;
  }

  get extraCount(): number {
    return this.sprites.count;
  }
  get extraEntry(): Int16Array {
    return this.sprites.entries;
  }

  /** The first and the last pixel of the level that its camera ever shows. */
  private ends(): [number, number] {
    return [INTO, word(this.machine.ram, LEVEL_WIDTH) - INTO];
  }

  cover(x: number, y: number): number {
    const [start, end] = this.ends();
    return x * 8 < start || x * 8 >= end || y < 0 || y >= word(this.machine.ram, ROWS) * 2 ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    const { ram, rom, vdp } = this.machine;
    if (layer) return word(vdp.vram, ((vdp.reg[4] & 7) << 13) + (y & 31) * 128 + (x & 63) * 2);
    const row = y >> 1;
    const column = x >> 1;
    if (row < 0 || column < 0 || row >= word(ram, ROWS) || column >= word(ram, ROW_BLOCKS)) return 0;
    const block = word(ram, LAYOUT + row * word(ram, ROW_BYTES) + column * 2);
    const at = long(ram, BLOCKS) + block + (y & 1) * 4 + (x & 1) * 2;
    return at + 1 < rom.length ? word(rom, at) : 0;
  }

  /** The level's own figures agree with each other. */
  private hasMap(): boolean {
    const { ram, rom } = this.machine;
    const across = word(ram, ROW_BLOCKS);
    const down = word(ram, ROWS);
    const table = long(ram, BLOCKS);
    return (
      across >= 20 &&
      down >= 14 &&
      word(ram, ROW_BYTES) === across * 2 &&
      word(ram, LEVEL_WIDTH) === across * 16 &&
      word(ram, LEVEL_HEIGHT) === down * 16 &&
      LAYOUT + across * down * 2 <= LAYOUT_END &&
      table >= 0x200 &&
      table < rom.length
    );
  }

  private place(): void {
    const { ram, vdp } = this.machine;
    const table = (vdp.reg[13] & 0x3f) << 10;
    // The near layer where the chip shows it, the place nearest the camera; the far one in its own plane's pixels.
    const near = (camera: number, scroll: number, page: number): number =>
      camera + (((scroll - camera + page / 2) & (page - 1)) - page / 2);
    this.scrollX[0] = word(vdp.vram, table) & 0x3ff;
    this.scrollY[0] = vdp.vsram[0] & 0x3ff;
    this.originX[0] = near(word(ram, CAMERA_X) + INTO, -this.scrollX[0], 512);
    this.originY[0] = near(word(ram, CAMERA_Y) + INTO, this.scrollY[0], 256);
    this.scrollX[1] = word(vdp.vram, table + 2) & 0x3ff;
    this.scrollY[1] = vdp.vsram[1] & 0x3ff;
    this.originX[1] = -this.scrollX[1];
    this.originY[1] = this.scrollY[1];
  }

  /** The chip shows a level as these rules expect it, and its near layer holds what the map says. */
  private matches(): boolean {
    const { reg, vram } = this.machine.vdp;
    if (!(reg[1] & 0x40) || reg[11] & 7 || (reg[12] & 0x81) !== 0x81 || reg[16] !== 1 || reg[18] !== STRIP_ROWS || !this.hasMap())
      return false;
    this.place();
    this.differed = 0;
    let drawn = 0;
    const base = (reg[2] & 0x38) << 10;
    const [left, top] = [this.originX[0], this.originY[0]];
    for (let y = (top + 7) >> 3; y * 8 + 8 <= top + HEIGHT; y++)
      for (let x = (left + 7) >> 3; x * 8 + 8 <= left + WIDTH; x++) {
        const entry = word(vram, base + (y & 31) * 128 + (x & 63) * 2);
        if (entry) drawn++;
        if (entry !== this.tile(0, x, y)) this.differed++;
      }
    return drawn > 0 && this.differed <= DIFFERENT;
  }

  ready(): boolean {
    this.misses = this.matches() ? 0 : this.misses + 1;
    return this.misses <= GRACE;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    renderer.map = this;
    // The size changes only while nothing is shown. A loaded state may begin in the middle of a level.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    if (jumped || isDark(machine)) {
      this.misses = 0;
      this.wide = this.matches();
    }
    const on = this.wide && !this.forceConsole && this.viewWidth > WIDTH;
    this.scene = on ? "level" : "console";
    renderer.around = on ? "map" : "none";
    this.sprites.count = 0;
    if (!on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const spare = this.viewWidth - WIDTH;
    const [start, end] = this.ends();
    this.left = before(spare, end - start, word(machine.ram, CAMERA_X) + INTO - start);
    this.sprites.gather(this.left, spare - this.left);
    return renderer.setView(this.left, spare - this.left, 0, 0);
  }
}
