// A bigger picture of the race on all four sides: both layers from the game's own map of the track in work RAM, and the
// cars, shots and shadows the game puts away because they lie outside the console's picture. It keeps the art of all four
// cars in video memory wherever they are, so only their places are worked out here, as its own drawing does ($6462, $61F6).
// The split screen of two players, the garage, the shops and the story keep the console's picture.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { s8, s16, u16 } from "../shared/bytes.ts";
import { MISMATCH_LIMIT, showSize, SizeChooser } from "../shared/widesize.ts";
import { PLAYERS, RACE_SCREENS, screen } from "./memory.ts";
import { TILES_ACROSS, TILES_DOWN, tileAt } from "./track.ts";

const WIDTH = 320;
const LINES = 224;
/** The camera of the next picture. */
const CAMERA_X = 0xba94;
const CAMERA_Y = 0xba9c;
/** Everything is placed from the first car, which stands here on the screen. */
const FROM_X = 0xcdde;
const FROM_Y = 0xcde2;

/** The last step of a turn of the race's loop: the next picture's places stand, and wait for the screen. */
const TURN_DONE = 0x1e;

const CARS = 4;
const CAR_X = 0xc224;
const CAR_Y = 0xc23c;
const CAR_HEIGHT = 0xcd46;
const GROUND = 0xcd4c;
const SWAY = 0xce34;
const ARMOUR = 0xd19e;
const FLYING = 0xcf52;
const FALLING = 0xcf5a;
const WRECK = 0xcf94;
const LOST = 0xcf56;
/** Each car's place among the four, in fours of sprites. */
const CAR_SLOT = 0xce24;
const FLIPPED = 0xce20;
const CAR_SPRITES = 47;
const SHADOW_SPRITES = 63;

const THINGS = 24;
const THING_ALIVE = 0xe5aa;
const THING_X = 0xe63a;
const THING_Y = 0xe69a;
const THING_HEIGHT = 0xe6fa;
const THING_SPRITES = 23;

/** The displays: the small map with the charges beside it, and the laps with the armour. */
const TOP_LEFT = [4, 17];
const BOTTOM_RIGHT = [18, 22];

/** Where everything outside the console's picture stands in one picture of the game. */
interface Places {
  cameraX: number;
  cameraY: number;
  /** By sprite number: x and y, for those the game puts away (or for all it could show, to compare). */
  away: Map<number, [number, number]>;
}

/** How far a place is from the first car's, in whole units: the game takes the fractions along before it drops them. */
const apart = (ram: Uint8Array, at: number, own: number): number =>
  (((u16(ram, at) << 16) | u16(ram, at + 2)) - ((u16(ram, own) << 16) | u16(ram, own + 2))) >> 16;

const outside = (x: number, y: number, up: number): boolean => x < -64 || x >= WIDTH || y < up || y >= LINES;

export function placesOf(ram: Uint8Array, all = false): Places {
  const away = new Map<number, [number, number]>();
  const [fromX, fromY] = [s16(ram, FROM_X), s16(ram, FROM_Y)];
  for (let p = 0; p < CARS; p++) {
    // One that is gone or falling is left as it was.
    if (ram[FALLING + p] || (!ram[ARMOUR + p] && !ram[WRECK + p])) continue;
    const x = apart(ram, CAR_X + p * 4, CAR_X) * 2 + fromX;
    const y = apart(ram, CAR_Y + p * 4, CAR_Y) - s8(ram, CAR_HEIGHT + p) + fromY;
    if (!all && !outside(x, y, -47)) continue;
    const at = CAR_SPRITES + ram[CAR_SLOT + p];
    const [near, far] = ram[FLIPPED + p] ? [24, 0] : [0, 24];
    const left = x + ram[SWAY + p];
    away.set(at, [left + near, y]);
    away.set(at + 1, [left + far, y]);
    away.set(at + 2, [left + near, y + 24]);
    away.set(at + 3, [left + far, y + 24]);
    if (ram[FLYING + p] && !ram[LOST + p]) away.set(SHADOW_SPRITES + p, [x + 8, y + ram[CAR_HEIGHT + p] + 30 - ram[GROUND + p]]);
  }
  for (let i = 0; i < THINGS; i++) {
    if (!u16(ram, THING_ALIVE + i * 2)) continue;
    const x = apart(ram, THING_X + i * 4, CAR_X) * 2 + fromX;
    const y = apart(ram, THING_Y + i * 4, CAR_Y) - s16(ram, THING_HEIGHT + i * 2) + fromY;
    if (all || outside(x, y, -15)) away.set(THING_SPRITES + i, [x, y]);
  }
  return { cameraX: u16(ram, CAMERA_X), cameraY: u16(ram, CAMERA_Y), away };
}

class RaceView implements WideViewRules, MapSource {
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
  primary = 1;
  maskLeft = 0;
  parkedY = 1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  private readonly machine: Genesis;
  private readonly size = new SizeChooser();
  private frame = -2;
  /** The places of the picture on the screen, and those of the one being made. */
  private shown: Places | null = null;
  private coming: Places | null = null;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  /** Past the ends of the track lies bare ground, as in the game's own picture there. */
  cover(): number {
    return 0;
  }
  tile(layer: number, x: number, y: number): number {
    return tileAt(this.machine.rom, this.machine.ram, layer, x, y);
  }

  /** Both layers stand where the chip scrolls them: the game writes the camera there whole. */
  private place(): boolean {
    const { vram, vsram, reg } = this.machine.vdp;
    const table = (reg[13] & 0x3f) << 10;
    const x = -s16(vram, table);
    if (s16(vram, table + 2) !== -x || vsram[0] !== vsram[1]) return false;
    for (const layer of [0, 1]) {
      this.originX[layer] = x;
      this.scrollX[layer] = -x;
      this.originY[layer] = this.scrollY[layer] = vsram[0];
    }
    return true;
  }

  private matches(renderer: WideRenderer): boolean {
    const { reg } = this.machine.vdp;
    if ((reg[12] & 0x81) !== 0x81 || (reg[11] & 7) !== 0 || !this.place()) return false;
    // Past the ends of the track the game's bare ground can differ from tileAt's.
    const [x, y] = [this.originX[0], this.originY[0]];
    const past = Math.max(0, -x, x + WIDTH - TILES_ACROSS * 8) * LINES + Math.max(0, -y, y + LINES - TILES_DOWN * 8) * WIDTH;
    const limit = MISMATCH_LIMIT + (past >> 6);
    return renderer.mapMismatches(this, 0, limit) <= limit;
  }

  ready(): boolean {
    if (!this.place()) return false;
    const { coming } = this;
    if (coming && coming.cameraX === this.originX[0] && coming.cameraY === this.originY[0]) this.shown = coming;
    const { vram, reg } = this.machine.vdp;
    const list = (reg[5] & 0x7e) << 9;
    const { spriteSet, spriteEntry } = this;
    spriteSet.fill(0);
    const put = (i: number, x: number, y: number, how: number): void => {
      spriteSet[i] = how;
      spriteEntry[i * 4] = x;
      spriteEntry[i * 4 + 1] = y;
      spriteEntry[i * 4 + 2] = vram[list + i * 8 + 2];
      spriteEntry[i * 4 + 3] = u16(vram, list + i * 8 + 4);
    };
    for (const [i, [x, y]] of this.shown?.away ?? []) put(i, x, y, 1);
    if (this.panelsAtEdges) {
      const left = (Math.max(WIDTH, this.viewWidth | 0) - WIDTH) >> 1;
      const top = (Math.max(LINES, this.viewHeight | 0) - LINES) >> 1;
      const move = ([from, to]: number[], dx: number, dy: number): void => {
        for (let i = from; i <= to; i++) {
          const x = u16(vram, list + i * 8 + 6) & 0x1ff;
          const y = u16(vram, list + i * 8) & 0x3ff;
          if (x > 1 && y > 1) put(i, x - 128 + dx, y - 128 + dy, 2);
        }
      };
      move(TOP_LEFT, -left, -top);
      move(BOTTOM_RIGHT, Math.max(WIDTH, this.viewWidth | 0) - WIDTH - left, Math.max(LINES, this.viewHeight | 0) - LINES - top);
    }
    return true;
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    renderer.map = this;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // A loaded state may begin in the middle of a race.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const at = screen(ram);
    // Between two races the loop's last word can be 2 or 0 while the picture still stands.
    const racing = ram[PLAYERS] !== 2 && (RACE_SCREENS.includes(at) || at === 2);
    const wide = racing && this.matches(renderer);
    const size = this.size.step(wide ? "wide" : "console", dark, jumped);
    if (jumped) this.shown = null;
    if (at === TURN_DONE || jumped) this.coming = placesOf(ram);
    return showSize(this, machine, renderer, size);
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new RaceView(machine);
}
