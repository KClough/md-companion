// The Humans in widescreen: a level is 512 x 320 pixels and the game draws all of it into its two
// screen maps before it begins, so the picture's sides are the game's own ground, from its own
// memory of it. Its sprites have places there too, but the walking dinosaurs past the right edge,
// which it leaves out. The far view is 416 pixels wide and scrolls half as fast; where a picture
// wants more it goes on as its reflection.
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { humansGame } from "../catalogue/games.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { LEVEL_W, beastTiles } from "./art.ts";
import { VIEW_H, VIEW_W, inLevel, shownPart, view, walkers } from "./level.ts";

const NEAR = 0xc000;
const FAR = 0xe000;
const FAR_CELLS = 52;
/** Its last cell ends in a black line in one world: seen only where the console itself shows it. */
const FAR_WHOLE = 51;
const SCROLL = 0x9000;
/** The window's place: from here down the console shows the game's bar, and only while a level is up. */
const BAR_FROM = 0x97;
/** A walking dinosaur further right than this has no sprite of the game's. */
const BEAST_LEFT_OUT = 332;
const BEAST_TILES = 24;

class LevelView implements WideViewRules, MapSource {
  viewWidth = VIEW_W;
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
  parkedY = -1;
  readonly coverRgb = new Uint8Array(6);
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(4 * 4);
  readonly extraTiles = new Uint8Array(0x10000);
  private readonly machine: Genesis;
  private readonly known: boolean;
  private wide = false;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.known = humansGame.identify(machine.rom).support === "supported";
  }

  /** Black past the level's sides. */
  cover(x: number): number {
    return x < 0 || x >= LEVEL_W >> 3 ? 1 : 0;
  }
  tile(layer: number, x: number, y: number): number {
    const { vram } = this.machine.vdp;
    if (!layer) return u16(vram, NEAR + (y & 63) * 128 + (x & 63) * 2);
    let turn = 0;
    const end = this.originX[1] + VIEW_W > FAR_WHOLE * 8 ? FAR_CELLS : FAR_WHOLE;
    if (x < 0 || x >= end) {
      x = (x < 0 ? -1 : 2 * FAR_WHOLE - 1) - x;
      turn = 0x800;
    }
    return u16(vram, FAR + (y & 63) * 128 + (x & 63) * 2) ^ turn;
  }

  /** A level is up, and the chip shows it as every level is shown. */
  private shown(): boolean {
    const { reg } = this.machine.vdp;
    return inLevel(this.machine.ram) && reg[18] === BAR_FROM && reg[2] === 0x30 && reg[4] === 7 && reg[16] === 0x11 && (reg[11] & 7) === 0;
  }

  ready(renderer: WideRenderer): boolean {
    this.extraCount = 0;
    if (!this.shown()) return false;
    const { vram, vsram } = this.machine.vdp;
    for (let i = 0; i < 2; i++) {
      const h = s16(vram, SCROLL + i * 2),
        v = s16(new Uint8Array([vsram[i] >> 8, vsram[i]]), 0);
      this.scrollX[i] = h;
      this.scrollY[i] = v;
      this.originX[i] = -h;
      this.originY[i] = v;
    }
    this.beasts();
    this.bar(renderer);
    return true;
  }

  private beasts(): void {
    const { ram, rom } = this.machine;
    const x0 = this.originX[0],
      y0 = this.originY[0];
    for (const [i, one] of walkers(ram).entries()) {
      if (one.x + 16 - x0 < BEAST_LEFT_OUT) continue;
      const art = beastTiles(rom, one.n);
      if (!art) continue;
      const first = 1 + i * BEAST_TILES;
      this.extraTiles.set(art.tiles, first * 32);
      // Two sprites of 32 x 24 side by side, the other way round for one that looks back.
      for (let half = 0; half < 2; half++)
        this.extraEntry.set(
          [one.x - x0 + (art.word & 0x800 ? 1 - half : half) * 32, one.y - y0, 0x0e, art.word | (first + half * 12)],
          this.extraCount++ * 4,
        );
    }
  }

  /** The game's bar stays in the middle of the picture, whatever part of the level the console's own picture is. Called as a frame's first line is drawn. */
  private bar(renderer: WideRenderer): void {
    const { vdp } = this.machine;
    const draw = vdp.onLine;
    if (!draw) return;
    vdp.onLine = (line) => {
      draw(line);
      if (line < VIEW_H) return;
      const { pixels, outWidth, left } = renderer;
      const row = (line + renderer.top) * outWidth;
      const middle = row + ((outWidth - VIEW_W) >> 1);
      pixels.copyWithin(middle, row + left, row + left + VIEW_W);
      pixels.fill(0xff000000, row, middle);
      pixels.fill(0xff000000, middle + VIEW_W, row + outWidth);
      if (line >= vdp.pictureLines - 1) vdp.onLine = draw;
    };
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const { cram } = this.machine.vdp;
    // The size changes only while the screen is black, or when a loaded state begins in a level.
    if (!this.known) this.wide = false;
    else if (this.shown()) this.wide = true;
    else this.wide &&= cram.some((c) => c !== 0);
    const extra = this.wide && !this.forceConsole ? Math.max(0, this.viewWidth - VIEW_W) : 0;
    this.scene = extra ? "level" : "console";
    renderer.map = this;
    renderer.around = extra ? "map" : "none";
    // The sides follow the camera, which goes from one end of the level to the other: the picture never looks past an end.
    const room = LEVEL_W - VIEW_W;
    const inside = Math.min(extra, room);
    const x = Math.min(room, view(this.machine.ram).x);
    const left = ((extra - inside) >> 1) + Math.round((x * inside) / room);
    shownPart.set(this.machine.ram, { left, width: VIEW_W + extra });
    return renderer.setView(left, extra - left, 0, 0);
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new LevelView(machine);
}
