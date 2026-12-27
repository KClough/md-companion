// Light Crusader: extend the scenery with the same pairs of tiles the room
// streamer copies to the planes. These are picture grids, separate from the
// two height grids used for collision. The addresses are the same on the US and European builds.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { inPlay, GAME_STATE } from "./panels.ts";
import { RoomObjects } from "./sprites.ts";

const WIDTH = 320,
  HEIGHT = 224,
  STRIP = 32;
const GRID = [0xf00, 0xe00];
const PLANE = [0xc000, 0xe000];

// US $5582 / Europe $5554. Each byte selects a 16 by 8 tile chunk.
function chunk(ram: Uint8Array, layer: number, x: number, y: number): number {
  if (layer > 1 || x < 0 || y < 0 || x >= 256 || y >= 128) return 0;
  return ram[GRID[layer] + (y >> 3) * 16 + (x >> 4)];
}

// US $553A / Europe $550C. The streamer copies two words at once.
// The index is a signed byte displacement with bit zero cleared.
export function roomTile(ram: Uint8Array, layer: number, x: number, y: number): number {
  const number = chunk(ram, layer, x, y);
  if (!number) return 0;
  const offset = s16(ram, 0x1000 + number * 128 + (y & 7) * 16 + (x & 14)) & ~1;
  return u16(ram, 0x5000 + offset + 2 * (x & 1));
}

export class RoomView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  topPanel = 0;
  readonly topPanelSplit = WIDTH;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  readonly primary = 1;
  readonly coverRgb = new Uint8Array(6);
  readonly maskLeft = 0;
  readonly parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  extraCount = 0;
  extraEntry: Int16Array = new Int16Array(4);
  mapTiles: Uint8Array | undefined;
  readonly objects: RoomObjects;
  private readonly machine: Genesis;
  /** Work RAM the room is read from: the machine's own, or a copy while the room fades out. */
  private room: Uint8Array;
  constructor(machine: Genesis) {
    this.machine = machine;
    this.room = machine.ram;
    this.objects = new RoomObjects(machine);
  }

  // Round the console's picture the room's objects come from sprites.ts, all of them and in the game's
  // order. Without them (just after a state load) the game's own list is used, less the sprites at its
  // head that hide what is behind the status strip: with the strip in the corner they would cut people
  // off below it.
  private people() {
    const { objects } = this;
    const all = objects.show();
    this.extraCount = objects.extraCount;
    this.extraEntry = objects.extraEntry;
    this.mapTiles = objects.mapTiles;
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    for (let i = 0; i < 80; i++) {
      this.spriteSet[i] = all || (this.topPanel > 0 && (u16(vram, table + i * 8 + 6) & 0x1ff) === 0) ? 1 : 0;
      this.spriteEntry[i * 4 + 1] = -4096;
    }
  }

  // A great enemy is a picture on plane A of its own, 64 by 28 cells, moved line by line; the room is plane B.
  private great = false;

  tile(layer: number, x: number, y: number): number {
    if (this.great && layer === 0) return x < 0 || y < 0 || x >= 64 || y >= 28 ? 0 : u16(this.machine.vdp.vram, PLANE[0] + y * 128 + x * 2);
    return roomTile(this.room, layer, x, y);
  }
  cover(x: number, y: number): number {
    const ram = this.room;
    return this.great || chunk(ram, 0, x, y) || chunk(ram, 1, x, y) ? 0 : 1;
  }

  // The camera can already be a step ahead of the picture. Take its high
  // bits but line up both axes with the scroll that is on the chip.
  private place(): boolean {
    const { vram, reg, vsram } = this.machine.vdp;
    const ram = this.room;
    if (isDark(this.machine)) return false;
    // A room shown wide a frame ago stays while it fades, at a door or on the way to the menu.
    if (this.scene !== "room" && (!inPlay(ram) || u16(ram, GAME_STATE) !== 0x12)) return false;
    this.great = (reg[11] & 7) === 3;
    if ((!this.great && (reg[11] & 7) !== 0) || (reg[12] & 7) !== 1 || (reg[16] & 0x33) !== 1 || (reg[1] & 8) !== 0) return false;
    if (reg[17] !== 0 || reg[18] !== STRIP / 8 || (reg[2] & 56) !== 48 || (reg[4] & 7) !== 7) return false;
    for (let layer = 0; layer < 2; layer++) {
      const desc = 0xea1c + layer * 24;
      if (u32(ram, desc) !== 0xffff0000 + GRID[layer] || u16(ram, desc + 4) !== PLANE[layer]) return false;
      const x = u16(ram, desc + 6),
        y = u16(ram, desc + 10);
      const h = u16(vram, ((reg[13] & 63) << 10) + layer * 2);
      const v = vsram[layer];
      this.originX[layer] = x + (((-h - x + 256) & 511) - 256);
      this.originY[layer] = y + (((v - y + 128) & 255) - 128);
      this.scrollX[layer] = h;
      this.scrollY[layer] = v;
    }
    return this.great || (this.originX[0] === this.originX[1] && this.originY[0] === this.originY[1]);
  }

  // The window covers the first four rows. The loader starts 32 pixels
  // below the camera ($5526 US), so the cells underneath can still be old.
  ready(): boolean {
    if (!this.matches()) return false;
    this.people();
    return true;
  }

  private matches(): boolean {
    if (!this.place()) return false;
    const { vram } = this.machine.vdp;
    const ram = this.room;
    const x = this.originX[1],
      y = this.originY[1];
    for (let layer = this.great ? 1 : 0; layer < 2; layer++) {
      for (let cy = (y + STRIP + 7) >> 3; cy < (y + HEIGHT) >> 3; cy++) {
        const base = PLANE[layer] + (cy & 31) * 128;
        for (let cx = (x + 7) >> 3; cx < (x + WIDTH) >> 3; cx++) {
          if (roomTile(ram, layer, cx, cy) !== u16(vram, base + (cx & 63) * 2)) return false;
        }
      }
    }
    return true;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    // Leaving play, the game loads the next room while this one is still fading: keep a copy of it.
    const { ram } = this.machine;
    if (u16(ram, GAME_STATE) === 0x12 || this.scene !== "room") this.room = ram;
    else if (this.room === ram) this.room = ram.slice();
    const w = Math.max(0, this.viewWidth - WIDTH),
      h = Math.max(0, this.viewHeight - HEIGHT);
    const on = !this.forceConsole && w + h > 0 && this.matches();
    this.scene = on ? "room" : "console";
    this.topPanel = on && this.panelsAtEdges ? STRIP : 0;
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    return on ? renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1)) : renderer.setView(0, 0, 0, 0);
  }
}
