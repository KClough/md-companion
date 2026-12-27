// The page as the game has drawn it so far: for each panel the hero has stood in, the part of it
// the camera has shown, taken from the two scroll planes in video memory (no sprites, so no
// hero, enemy or speech balloon). Nothing is decoded from the ROM and nothing is kept in the
// repository: the picture is the player's own console's, cell by cell, as the game streams the
// page's tiles in.
//
// The game gives each row of panels on the page its own sixteen background colours and swaps
// them part-way down the picture, so the colours are read on the line each cell is drawn on, not
// at the end of the frame. A cell is taken only while the picture holds still: the hero is in
// play, and the camera, the panel number and the brightness have not changed for a moment.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type ArtMapPicture, composeCell, cramBrightnessSum, encodeArtMap } from "../shared/artmap.ts";
import { CAMERA_X, CAMERA_Y, health, hero, page as pageNumber, panel as panelNumber, s16 } from "./memory.ts";
import { type Page, readPage } from "./pages.ts";

/** A panel's picture so far, sent whenever it has grown: fields `page` and `panel`, the picture as data. */
export const PANEL_ART_EVENT = "comix_panel_art";

/** Frames the camera, the panel and the brightness must have held still before cells are taken. */
const STILL = 12;
/**
 * A panel's picture is sent at most this often while it grows, and at once when the hero leaves it.
 * A picture that only changed where it was already drawn (scenery that moves) waits much longer.
 */
const SEND_EVERY = 90;
const SEND_CHANGED_EVERY = 900;
/** The console's picture: 320 pixels wide, and at most 30 rows of cells. */
const SCREEN_WIDTH = 320;
const MAX_ROWS = 30;
/** A picture holds this many colours at most (the shared picture format's limit). */
const MAX_COLOURS = 64;
/** A lit picture shows at least this many colours besides black. */
const LIT_COLOURS = 8;

/** One panel's picture as it grows: a grid of its cells, 0 for a cell not seen yet. */
export class GrowingPanel {
  readonly left: number;
  readonly top: number;
  readonly cellsX: number;
  readonly cellsY: number;
  /** For each cell, 0 or one more than its place in `tiles`. */
  private readonly grid: Uint32Array;
  /** Every cell picture met, 64 colour numbers each, by its bytes. */
  private readonly known = new Map<string, number>();
  private readonly tiles: Uint8Array[] = [];
  /** The colours met, as the console's own colour words. */
  private readonly colours: number[] = [];
  private readonly colourOf = new Map<number, number>();
  private readonly indices = new Uint8Array(64);
  private readonly cell = new Uint8Array(64);
  private readonly words = new Uint16Array(64);
  /** Cells were drawn for the first time since the picture was last sent. */
  grown = false;
  /** Cells already drawn look different since then. */
  changed = false;

  constructor(left: number, top: number, right: number, bottom: number) {
    this.left = left;
    this.top = top;
    this.cellsX = (right - left) >> 3;
    this.cellsY = (bottom - top) >> 3;
    this.grid = new Uint32Array(this.cellsX * this.cellsY);
  }

  /**
   * Takes the cells of the page the camera shows now that lie in this panel. `rows` holds the
   * 64 colours as they stood on the middle line of each row of cells of the picture.
   */
  take(machine: Genesis, cameraX: number, cameraY: number, rows: Uint16Array): void {
    const { vram, reg } = machine.vdp;
    const planeA = (reg[2] & 0x38) << 10;
    const planeB = (reg[4] & 0x07) << 13;
    // The planes' size in cells, from the size register (the game sets 64 by 32).
    const high = [32, 64, 64, 128][(reg[16] >> 4) & 3];
    const wide = [32, 64, 64, 128][reg[16] & 3];
    const lines = machine.vdp.pictureLines;
    const x0 = Math.max(this.left, cameraX + 7) >> 3;
    const y0 = Math.max(this.top, cameraY + 7) >> 3;
    const x1 = Math.min(this.left + this.cellsX * 8, cameraX + SCREEN_WIDTH) >> 3;
    const y1 = Math.min(this.top + this.cellsY * 8, cameraY + lines) >> 3;
    for (let ty = y0; ty < y1; ty++) {
      // The row of the picture this row of the page is drawn on, for its colours.
      const row = Math.min(MAX_ROWS - 1, (ty * 8 + 4 - cameraY) >> 3) * 64;
      for (let tx = x0; tx < x1; tx++) {
        const at = ((ty % high) * wide + (tx % wide)) << 1;
        const wordA = (vram[(planeA + at) & 0xffff] << 8) | vram[(planeA + at + 1) & 0xffff];
        const wordB = (vram[(planeB + at) & 0xffff] << 8) | vram[(planeB + at + 1) & 0xffff];
        composeCell(vram, wordA, wordB, reg[7], false, this.indices, 0);
        for (let i = 0; i < 64; i++) this.words[i] = rows[row + this.indices[i]];
        this.put((ty - (this.top >> 3)) * this.cellsX + (tx - (this.left >> 3)), this.words);
      }
    }
  }

  /** Draws one cell: its 64 pixels as the console's colour words. */
  put(cell: number, words: Uint16Array): void {
    for (let i = 0; i < 64; i++) {
      const colour = words[i] & 0x0eee;
      let n = this.colourOf.get(colour);
      if (n === undefined) {
        n = Math.min(255, this.colours.length);
        if (this.colours.length < 256) {
          this.colours.push(colour);
          this.colourOf.set(colour, n);
        }
      }
      this.cell[i] = n;
    }
    const key = String.fromCharCode(...this.cell);
    let id = this.known.get(key);
    if (id === undefined) {
      id = this.tiles.length + 1;
      this.tiles.push(this.cell.slice());
      this.known.set(key, id);
    }
    if (this.grid[cell] !== id) {
      if (this.grid[cell] === 0) this.grown = true;
      else this.changed = true;
      this.grid[cell] = id;
    }
  }

  /** The picture so far, with only the cell pictures and colours that are still on it. */
  picture(key: string): ArtMapPicture {
    const tileOf = new Map<number, number>();
    const used: number[] = [];
    const grid = new Uint16Array(this.grid.length);
    for (let i = 0; i < grid.length; i++) {
      const id = this.grid[i];
      if (!id) continue;
      let n = tileOf.get(id);
      if (n === undefined) {
        n = used.push(id);
        tileOf.set(id, n);
      }
      grid[i] = n;
    }
    // The colours those cells use, the commonest first; any past the limit become their nearest.
    const count = new Map<number, number>();
    for (const id of used) for (const n of this.tiles[id - 1]) count.set(n, (count.get(n) ?? 0) + 1);
    const byUse = [...count.keys()].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
    const kept = byUse.slice(0, MAX_COLOURS);
    const cram = new Uint16Array(64);
    const slot = new Map<number, number>();
    kept.forEach((n, i) => {
      cram[i] = this.colours[n];
      slot.set(n, i);
    });
    const part = (word: number, shift: number) => (word >> shift) & 7;
    for (const n of byUse.slice(MAX_COLOURS)) {
      const c = this.colours[n];
      let best = 0;
      let least = Infinity;
      kept.forEach((k, i) => {
        const o = this.colours[k];
        const d = (part(c, 1) - part(o, 1)) ** 2 + (part(c, 5) - part(o, 5)) ** 2 + (part(c, 9) - part(o, 9)) ** 2;
        if (d < least) {
          least = d;
          best = i;
        }
      });
      slot.set(n, best);
    }
    const tiles = new Uint8Array((used.length + 1) * 64);
    used.forEach((id, i) => {
      const from = this.tiles[id - 1];
      for (let p = 0; p < 64; p++) tiles[(i + 1) * 64 + p] = slot.get(from[p]) ?? 0;
    });
    return {
      key,
      width: this.cellsX * 8,
      height: this.cellsY * 8,
      cellsX: this.cellsX,
      cellsY: this.cellsY,
      cram,
      tiles,
      tileCount: used.length + 1,
      grid,
      shadowHighlight: false,
    };
  }
}

/** True when the page is what the picture shows: the hero in play and alive, and both planes scrolled to the game's camera. */
function pageOnShow(machine: Genesis, cameraX: number, cameraY: number): boolean {
  const ram = machine.ram;
  // Health stays at or under zero from a defeat until the next game begins, through the title.
  if (!hero(ram) || health(ram) <= 0) return false;
  // In play the two planes are scrolled together to the camera. The title and its pages leave the
  // camera's numbers as they were and scroll the planes their own way.
  const { vram, reg, vsram } = machine.vdp;
  const table = (reg[13] & 0x3f) << 10;
  const across = -cameraX & 0x3ff;
  const down = cameraY & 0x7ff;
  const scroll = (at: number): number => ((vram[(table + at) & 0xffff] << 8) | vram[(table + at + 1) & 0xffff]) & 0x3ff;
  return scroll(0) === across && scroll(2) === across && vsram[0] === down && vsram[1] === down;
}

/** True when the sixteen background colours hold a lit picture on some row: not black, not a fade's first step. */
function lit(rows: Uint16Array): boolean {
  const seen = new Set<number>();
  for (let i = 0; i < rows.length; i++) if (rows[i] & 0x0eee) seen.add(rows[i] & 0x0eee);
  return seen.size >= LIT_COLOURS;
}

/** Watches the running game and sends each panel's picture as it grows. */
export function pageArtWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  const vdp = machine.vdp;
  let pageIndex = -1;
  let layout: Page | null = null;
  let growing = new Map<number, GrowingPanel>();
  let last = { panel: -1, x: 0, y: 0, light: -1 };
  let still = 0;
  let sentAt = 0;
  // The colours on the middle line of each row of cells, kept only for the frame cells are taken on.
  const rows = new Uint16Array(MAX_ROWS * 64);
  let reading = false;
  let linesRead = 0;
  // The video chip's line hook already draws the picture: this goes round it, and round it again
  // should something put a hook of its own in this one's place.
  let drawLine = vdp.onLine;
  const readLine = (line: number): void => {
    drawLine?.(line);
    if (!reading) return;
    linesRead++;
    if ((line & 7) === 4 && line < MAX_ROWS * 8) rows.set(vdp.cram, (line >> 3) * 64);
  };
  vdp.onLine = readLine;

  const send = (panel: number): void => {
    const g = growing.get(panel);
    if (!g || (!g.grown && !g.changed)) return;
    g.grown = false;
    g.changed = false;
    feed.push(PANEL_ART_EVENT, { page: String(pageIndex), panel: String(panel) }, encodeArtMap(g.picture(`${pageIndex}/${panel}`)));
  };

  return {
    afterFrame() {
      const ram = machine.ram;
      let wasReading = reading;
      reading = false;
      if (wasReading && linesRead === 0) {
        // The hook was replaced, so the colours were not read: go round the new one and wait again.
        drawLine = vdp.onLine;
        vdp.onLine = readLine;
        wasReading = false;
        last = { panel: -1, x: 0, y: 0, light: -1 };
      }
      linesRead = 0;
      const cameraX = s16(ram, CAMERA_X);
      const cameraY = s16(ram, CAMERA_Y);
      if (feed.holding || !pageOnShow(machine, cameraX, cameraY)) {
        still = 0;
        return;
      }
      const index = pageNumber(ram);
      if (index !== pageIndex) {
        pageIndex = index;
        layout = readPage(machine.rom, index);
        growing = new Map();
        still = 0;
      }
      const panel = panelNumber(ram);
      const frame = layout?.panels[panel];
      if (!frame) return;
      const now = { panel, x: cameraX, y: cameraY, light: cramBrightnessSum(vdp.cram) };
      const same = now.panel === last.panel && now.x === last.x && now.y === last.y && now.light === last.light;
      if (now.panel !== last.panel && last.panel >= 0) send(last.panel);
      last = now;
      still = same ? still + 1 : 0;
      // The frame before the take reads the colours line by line; the take then uses that frame's.
      if (still === STILL - 1) reading = true;
      if (still === STILL && wasReading && lit(rows)) {
        let g = growing.get(panel);
        if (!g) {
          g = new GrowingPanel(frame.left, frame.top, frame.right, frame.bottom);
          growing.set(panel, g);
        }
        g.take(machine, now.x, now.y, rows);
      }
      const waited = machine.frame < sentAt ? SEND_CHANGED_EVERY : machine.frame - sentAt;
      const g = growing.get(panel);
      if (still >= STILL && g && ((g.grown && waited >= SEND_EVERY) || (g.changed && waited >= SEND_CHANGED_EVERY))) {
        sentAt = machine.frame;
        send(panel);
      }
    },
    reset() {
      // A loaded state or a rewind: what was drawn stays drawn, but nothing half-seen carries over.
      still = 0;
      reading = false;
      last = { panel: -1, x: 0, y: 0, light: -1 };
    },
  };
}

/** The colour words of one cell of a picture, or null where nothing is drawn. */
function cellWords(picture: ArtMapPicture, cell: number, into: Uint16Array): Uint16Array | null {
  const tile = picture.grid[cell];
  if (!tile) return null;
  for (let i = 0; i < 64; i++) into[i] = picture.cram[picture.tiles[tile * 64 + i]] & 0x0eee;
  return into;
}

/** Whether two pictures show the same thing where both have cells: most of those cells are nearly alike. */
function agree(kept: ArtMapPicture, fresh: ArtMapPicture): boolean {
  const old = new Uint16Array(64);
  const now = new Uint16Array(64);
  const step = (a: number, b: number, shift: number) => Math.abs(((a >> shift) & 7) - ((b >> shift) & 7));
  let both = 0;
  let alike = 0;
  for (let cell = 0; cell < fresh.grid.length; cell++) {
    if (!cellWords(kept, cell, old) || !cellWords(fresh, cell, now)) continue;
    both++;
    let near = 0;
    for (let i = 0; i < 64; i++) if (step(old[i], now[i], 1) + step(old[i], now[i], 5) + step(old[i], now[i], 9) <= 2) near++;
    if (near >= 48) alike++;
  }
  return both === 0 || alike * 2 > both;
}

/**
 * A kept picture with a newer one laid over it: the newer one's cells where it has any, the kept
 * one's everywhere else. So a picture kept on the device only ever gains cells, though the game
 * starts each sitting with an empty one. A kept picture of another size is not this panel's.
 *
 * The two are joined only where they agree. The game darkens a frame for rain, and a bright half
 * beside a dark one is a picture the game never showed: then the kept one stays as it is until
 * the newer one has as many cells, and gives way to it whole.
 */
export function mergeArt(kept: ArtMapPicture | null, fresh: ArtMapPicture): ArtMapPicture {
  if (!kept || kept.cellsX !== fresh.cellsX || kept.cellsY !== fresh.cellsY) return fresh;
  if (fresh.grid.every((tile) => tile !== 0) || kept.grid.every((tile, cell) => tile === 0 || fresh.grid[cell] !== 0)) return fresh;
  if (!agree(kept, fresh)) {
    const cells = (picture: ArtMapPicture) => picture.grid.reduce((sum, tile) => sum + (tile ? 1 : 0), 0);
    return cells(fresh) >= cells(kept) ? fresh : kept;
  }
  const both = new GrowingPanel(0, 0, fresh.cellsX * 8, fresh.cellsY * 8);
  const words = new Uint16Array(64);
  for (let cell = 0; cell < fresh.grid.length; cell++) {
    const from = cellWords(fresh, cell, words) ?? cellWords(kept, cell, words);
    if (from) both.put(cell, from);
  }
  return both.picture(fresh.key);
}
