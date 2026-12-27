// The wide view of a stage: both layers on both sides from the maps the game itself holds in work RAM, and the actors it
// keeps there. The status bar goes to the top corners. Black past a stage's ends and above its first row. The title, the
// stories and a stage that is one screen wide keep the console's picture.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { showSize, SizeChooser } from "../shared/widesize.ts";
import { Layer } from "./map.ts";
import { type Places, placesOf, Sprites } from "./sprites.ts";

/** The status bar: four rows of the window plane, the player's half and the monster's. */
const BAR_ROWS = 4;
const BAR_LINES = BAR_ROWS * 8;
const BAR_SPLIT = 160;
const STAGE = 0x01a3;
/** The game's table of scroll by line, and where the line under the bar is in it. */
const LINES = 0x07c0;
const LINES_AT = 0x0558;
/** One cell in eight across and down is compared: this many of them are. */
const COMPARED = 24 * 40;
/** So many may differ when a stage's picture begins; later a fight or an animated piece may cover more. */
const DIFFERENT = 24;
const COVERED = COMPARED / 2;

/** The first stage's bridge, by its last column. */
const BRIDGE = { stage: 0, end: 80 };

const signed = (v: number, size: number): number => ((v + size / 2) & (size - 1)) - size / 2;

export class StageView implements WideViewRules, MapSource {
  viewWidth = 320;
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
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  topPanel = 0;
  readonly topPanelSplit = BAR_SPLIT;
  /** The bridge's tiles in the pillars' colours, under their own numbers. */
  readonly mapTiles = new Uint8Array(0x10000);
  private readonly painted = new Uint8Array(0x800);
  private repaint = false;
  readonly extraEntry: Int16Array;
  private readonly machine: Genesis;
  private readonly layers: readonly [Layer, Layer];
  private readonly sprites: Sprites;
  private readonly size = new SizeChooser();
  private frame = -2;
  /** The far layer is not where its map says (it shakes loose in one stage): it goes on as its plane does. */
  private loose = false;
  /** Where each layer stands on the lines under the bar, and how far the lines behind the bar differ from that. */
  private readonly place = new Int32Array(2);
  private readonly behind = new Int16Array(BAR_LINES);

  /** For each colour of the bridge, the pillars' colour nearest to it. */
  private readonly nearest: Uint8Array;

  private readonly places: Places;

  constructor(machine: Genesis, places: Places) {
    this.machine = machine;
    this.places = places;
    const { rom } = machine;
    const apart = (a: number, b: number): number => [1, 5, 9].reduce((sum, bit) => sum + (((a >> bit) & 7) - ((b >> bit) & 7)) ** 2, 0);
    this.nearest = Uint8Array.from({ length: 16 }, (_, i) => {
      let best = i && 1;
      for (let j = 2; i && j < 16; j++) {
        const colour = u16(rom, places.colours + i * 2);
        if (apart(colour, u16(rom, places.pillars + j * 2)) < apart(colour, u16(rom, places.pillars + best * 2))) best = j;
      }
      return best;
    });
    this.layers = [new Layer(machine, 0), new Layer(machine, 1)];
    this.sprites = new Sprites(machine, places);
    this.extraEntry = this.sprites.extra;
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (line) => {
      if (line > 0 && line <= BAR_LINES && renderer.map === this) this.placeLine(line);
      draw(line);
    };
  }

  get extraCount(): number {
    return this.sprites.extraCount;
  }

  /** Black where either layer has ended: the far one can end a little sooner. */
  cover(x: number, y: number): number {
    const [front, back] = this.layers;
    if (x < 0 || y < 0 || x >= front.width || y >= front.height) return 1;
    if (this.loose || back.round) return 0;
    const across = this.place[1] - this.place[0] + x * 8;
    const down = this.originY[1] - this.originY[0] + y * 8;
    return across < 0 || across + 8 > back.width * 8 || down < 0 || down + 8 > back.height * 8 ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    const map = this.layers[layer];
    if (layer && (this.loose || map.round)) {
      if (this.loose) return this.plane(1, x, y);
      x &= 63;
    }
    const entry = map.entry(x, y);
    if (entry < 0) return 0x6400;
    return this.repaint && layer === 0 && x < BRIDGE.end && (entry & 0x6000) === 0x4000 ? this.bridge(entry) : entry;
  }

  /**
   * The game takes back the bridge's sixteen colours for the forest's enemies the moment the bridge has left the console's
   * picture. Beside it the bridge is still there, so it is shown in the pillars' line, colour for nearest colour.
   */
  private bridge(entry: number): number {
    const tile = entry & 0x7ff;
    if (this.painted[tile] === 0) {
      this.painted[tile] = 1;
      const { vram } = this.machine.vdp;
      for (let i = tile * 32; i < tile * 32 + 32; i++) this.mapTiles[i] = (this.nearest[vram[i] >> 4] << 4) | this.nearest[vram[i] & 15];
    }
    return 0x10000 | entry | 0x6000;
  }

  /** What a plane holds, by its own cells. */
  private plane(layer: number, x: number, y: number): number {
    return u16(this.machine.vdp.vram, (layer ? 0xe000 : 0xc000) + (y & 31) * 128 + (x & 63) * 2);
  }

  private scroll(layer: number, line: number): number {
    const { reg, vram } = this.machine.vdp;
    return u16(vram, ((reg[13] & 0x3f) << 10) + line * 4 + layer * 2);
  }

  private playing(): boolean {
    const { reg } = this.machine.vdp;
    return (
      (reg[12] & 0x81) === 0x81 &&
      reg[16] === 1 &&
      (reg[11] & 7) === 3 &&
      (reg[2] & 0x38) === 0x30 &&
      (reg[4] & 7) === 7 &&
      reg[18] === BAR_ROWS
    );
  }

  /** Counts the compared cells of a plane that are not the map's. Up to the first line under the bar the scroll is stale. */
  private differ(layer: 0 | 1, limit: number): number {
    const map = this.layers[layer];
    const down = this.machine.vdp.vsram[layer];
    let bad = 0;
    for (let line = BAR_LINES + 4; line < 224; line += 8) {
      const across = -this.scroll(layer, line);
      const x0 = map.x + signed(across - map.x, 512);
      const y = map.y - BAR_LINES + signed(down - map.y + BAR_LINES, 256) + line;
      for (let x = 4; x < 320; x += 8)
        if (this.plane(layer, (across + x) >> 3, (down + line) >> 3) !== this.tile(layer, (x0 + x) >> 3, y >> 3) && ++bad > limit)
          return bad;
    }
    return bad;
  }

  /** A stage of more than one screen's width is loaded. */
  private stage(): boolean {
    const [front, back] = this.layers;
    return this.playing() && front.read() && back.read() && front.width > 40;
  }

  /** The chip shows it. */
  private matches(limit: number): boolean {
    this.loose = false;
    if (!this.stage() || this.differ(0, limit) > limit) return false;
    this.loose = this.differ(1, limit) > limit;
    return true;
  }

  ready(): boolean {
    if (!this.matches(COVERED)) return false;
    const { vsram } = this.machine.vdp;
    for (let i = 0; i < 2; i++) {
      const map = this.layers[i];
      const loose = i === 1 && this.loose;
      const across = -this.scroll(i, BAR_LINES);
      this.scrollX[i] = -across;
      this.scrollY[i] = vsram[i];
      this.place[i] = this.originX[i] = loose ? across & 511 : map.x + signed(across - map.x, 512);
      this.originY[i] = loose ? vsram[i] & 255 : map.y - BAR_LINES + signed(vsram[i] - map.y + BAR_LINES, 256);
    }
    const { ram, rom, vdp } = this.machine;
    this.repaint = ram[STAGE] === BRIDGE.stage && this.place[0] >= BRIDGE.end * 8 && vdp.cram[0x21] !== u16(rom, this.places.colours + 2);
    if (!this.repaint) this.painted.fill(0);
    this.topPanel = this.panelsAtEdges ? BAR_LINES : 0;
    this.trueSprites();
    this.placeLine(0);
    return true;
  }

  /** Behind the bar the game leaves an old scroll: those lines go on with the one under it. */
  private placeLine(line: number): void {
    for (let i = 0; i < 2; i++) {
      const own = line < BAR_LINES;
      this.scrollX[i] = this.scroll(i, own ? line : BAR_LINES);
      this.originX[i] = this.place[i] + (own && i ? this.behind[line] : 0);
    }
  }

  private trueSprites(): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7f) << 9;
    const { spriteSet, spriteEntry, sprites } = this;
    spriteSet.fill(0);
    // The pair that hides everything behind the bar has no place in the wider picture: the first would show beside it.
    for (let n = 0; n < 2; n++) {
      spriteSet[n] = 1;
      spriteEntry.set([0, -4096, 0, 0], n * 4);
    }
    for (let n = 2; n < 80; n++) {
      const at = table + n * 8;
      if (sprites.known[n] === 0 || ((sprites.x[n] + 128) & 511 || 1) !== u16(vram, at + 6)) continue;
      spriteSet[n] = 1;
      spriteEntry.set([sprites.x[n], (u16(vram, at) & 0x3ff) - 128, vram[at + 2], u16(vram, at + 4)], n * 4);
    }
  }

  beforeFrame(): boolean {
    const { machine } = this;
    const renderer: WideRenderer | null = wideRenderer(machine);
    if (!renderer) return false;
    const { ram, vdp } = machine;
    renderer.map = this;
    const dark = (vdp.reg[1] & 0x40) === 0 || vdp.cram.every((colour) => colour === 0);
    // In the dark the planes are filled last, just before the light.
    const wide = dark || this.size.current === "wide" ? this.stage() : this.matches(DIFFERENT);
    // A loaded state may begin in the middle of a stage.
    const jumped = machine.frame !== this.frame + 1;
    this.frame = machine.frame;
    const changed = showSize(this, machine, renderer, this.size.step(wide ? "wide" : "console", dark, jumped));
    this.sprites.left = renderer.left;
    this.sprites.right = renderer.outWidth - 320 - renderer.left;
    this.sprites.step();
    // The far layer's lines behind the bar, from the table that is about to be sent to the chip.
    const under = u32(ram, LINES_AT) & 0xffff;
    for (let line = 0; line < BAR_LINES; line++) {
      const at = under - (BAR_LINES - line) * 4;
      this.behind[line] = at < LINES || at > 0x1000 ? 0 : signed(u16(ram, under + 2) - u16(ram, at + 2), 512);
    }
    return changed;
  }
}

function consolePicture(): WideViewRules {
  return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other build", beforeFrame: () => false };
}

export function wideView(machine: Genesis): WideViewRules {
  const places = placesOf(machine.rom);
  return places ? new StageView(machine, places) : consolePicture();
}
