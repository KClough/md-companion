// The land above ground on the Map panel, in the game's own art: drag and pinch (and the wheel on a
// PC) by the canvas the other art maps use, the party followed while Track is on, and everything not
// yet seen covered. Browser only. The pictures come from ../landart.ts through the page's events.

import type { PanelSize, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { cramPaletteRgb, decodeArtMap, renderArtMapRows } from "../../shared/artmap.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import type { SheetView } from "../companion.ts";
import { CASTLE_WALLS, LAND_PIXELS, LAND_SQUARES, SQUARE_PIXELS, decodeSeen } from "../landart.ts";
import { LandPictures } from "./landstore.ts";
import type { LandArt } from "./landstore.ts";

/**
 * How dark land not yet seen is drawn: 0 leaves it as it is, 255 hides it. 218 is what the app's
 * other art maps use for unseen ground: the shapes can just be made out, and nobody takes it for
 * land already seen. The one number to change.
 */
export const UNSEEN_ALPHA = 218;
/** The colour laid over unseen land, as on the other maps. */
export const UNSEEN_RGB = [11, 13, 18] as const;
/** The picture is kept at half the land's size: 3072 pixels a side, a quarter of the memory. */
export const SHRINK = 2;
/** Game pixels across the view when the map opens and when it comes back to the party. */
export const OPENS_ACROSS = 2400;
/** The party glides between two looks at the game over at most this long. */
const GLIDE_MS = 300;

/** A place on the land in its own pixels. */
export interface Place {
  px: number;
  py: number;
}

/** Milliseconds of making the picture before the page gets its turn again. */
const SLICE_MS = 6;

/** The square of the land under a point of the view (CSS pixels from its corner), from where the view looks. */
export function landSquareAt(
  look: { cx: number; cy: number; scale: number },
  viewW: number,
  viewH: number,
  x: number,
  y: number,
): { x: number; y: number } {
  const square = SQUARE_PIXELS / SHRINK;
  return {
    x: Math.floor((look.cx + (x - viewW / 2) / look.scale) / square),
    y: Math.floor((look.cy + (y - viewH / 2) / look.scale) / square),
  };
}

/**
 * The steps that draw one picture onto the land's canvas at 1 / SHRINK, a band of cell rows a step
 * (at most 256 K pixels, so that no buffer holds the land whole); `only` keeps the drawing inside
 * those rectangles of the canvas.
 */
function* bands(
  ctx: CanvasRenderingContext2D,
  bytes: Uint8Array,
  only: readonly (readonly [number, number, number, number])[] | null,
): Generator<void> {
  const pic = decodeArtMap(bytes);
  if (!pic || pic.width !== LAND_PIXELS || pic.height !== LAND_PIXELS) throw new Error("not a picture of the land");
  const rgb = cramPaletteRgb(pic.cram);
  const rows = Math.max(1, Math.floor(262144 / (pic.width * 8)));
  const strip = document.createElement("canvas");
  strip.width = pic.width;
  strip.height = rows * 8;
  const sctx = strip.getContext("2d");
  if (!sctx) throw new Error("no canvas");
  const band = new ImageData(pic.width, rows * 8);
  for (let row = 0; row < pic.cellsY; row += rows) {
    const end = Math.min(pic.cellsY, row + rows);
    const top = (row * 8) / SHRINK;
    const high = ((end - row) * 8) / SHRINK;
    if (only && !only.some(([, y, , h]) => top < y + h && top + high > y)) continue;
    renderArtMapRows(pic, rgb, row, end, band.data);
    sctx.putImageData(band, 0, 0);
    ctx.save();
    if (only) {
      ctx.beginPath();
      for (const [x, y, w, h] of only) ctx.rect(x, y, w, h);
      ctx.clip();
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(strip, 0, 0, pic.width, (end - row) * 8, 0, top, pic.width / SHRINK, high);
    ctx.restore();
    yield;
  }
}

/** The cover over what has not been seen: one pixel a square. */
function coverOf(seen: Uint8Array): HTMLCanvasElement | null {
  const c = document.createElement("canvas");
  c.width = c.height = LAND_SQUARES;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(LAND_SQUARES, LAND_SQUARES);
  for (let i = 0; i < seen.length; i++) {
    if (seen[i]) continue;
    img.data.set([...UNSEEN_RGB, UNSEEN_ALPHA], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** A tap that moved further than this (CSS pixels) was a drag. */
const TAP_SLACK = 8;

export class LandMap {
  readonly canvas = document.createElement("canvas");
  private readonly art = new ArtMapCanvas(this.canvas, 1);
  private readonly pictures = new LandPictures();
  /** The picture on show and what it was made from; what is being made; what could not be made. */
  private picture: HTMLCanvasElement | null = null;
  private made = "";
  private making = "";
  private failed = "";
  private cover: HTMLCanvasElement | null = null;
  private coverOf = "";
  private seen: Uint8Array = new Uint8Array(0);
  private sheet: SheetView | null = null;
  private at: Place | null = null;
  private room = { width: 1, height: 1 };
  private mm = 1;
  private pick: ((x: number, y: number) => void) | null = null;
  /** The Track box, asked each time: the party may walk on between two drawings of the page. */
  private readonly track: () => boolean;

  constructor(track: () => boolean) {
    this.track = track;
    // A tap picks a square; a drag or a pinch does not.
    const c = this.canvas;
    let down: { x: number; y: number; far: boolean } | null = null;
    let fingers = 0;
    c.addEventListener("pointerdown", (e) => {
      fingers++;
      down = { x: e.clientX, y: e.clientY, far: fingers > 1 };
    });
    c.addEventListener("pointermove", (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLACK) down.far = true;
    });
    c.addEventListener("pointercancel", () => {
      fingers = Math.max(0, fingers - 1);
      down = null;
    });
    c.addEventListener("pointerup", (e) => {
      fingers = Math.max(0, fingers - 1);
      const was = down;
      if (fingers === 0) down = null;
      if (!was || was.far || fingers > 0 || !this.pick || !this.picture) return;
      const box = c.getBoundingClientRect();
      const look = { cx: Number(c.dataset.cx), cy: Number(c.dataset.cy), scale: Number(c.dataset.scale) };
      if (!(look.scale > 0)) return;
      const sq = landSquareAt(look, box.width, box.height, e.clientX - box.left, e.clientY - box.top);
      if (sq.x < 0 || sq.y < 0 || sq.x >= LAND_SQUARES || sq.y >= LAND_SQUARES || !this.seen[sq.y * LAND_SQUARES + sq.x]) return;
      this.pick(sq.x, sq.y);
    });
  }

  /** Changes whenever `ready` would answer otherwise or show another picture: for the page to know it must draw again. */
  get stamp(): string {
    return `${this.made}/${this.failed}`;
  }

  /**
   * True when there is a picture of the land to show for this sheet. Until the game has sent one,
   * while it is being made, and where the device cannot make it, there is none, and the sheet of
   * squares stands. `arrived` is called when that changes (to draw again).
   */
  ready(sheet: SheetView | null, art: LandArt, store: PanelStore | null | undefined, arrived: () => void): boolean {
    if (!sheet?.land) return false;
    const valley = this.pictures.find("valley", art, store, arrived);
    const castle = this.pictures.find("castle", art, store, arrived);
    const want = `${valley?.key ?? ""}|${castle?.key ?? ""}`;
    if ((valley || castle) && want !== this.made && want !== this.making && want !== this.failed)
      this.make(want, valley?.bytes ?? null, castle?.bytes ?? null, arrived);
    return this.picture !== null;
  }

  /**
   * Makes the land's picture in pieces, a few milliseconds at a time: the valley's, with the
   * castle's own tiles inside the castle's walls. Each picture is true only on its own side of the
   * walls; the other side is left plain until the game has sent it.
   */
  private make(want: string, valley: Uint8Array | null, castle: Uint8Array | null, arrived: () => void): void {
    this.making = want;
    const fail = () => {
      if (this.making !== want) return;
      this.making = "";
      this.failed = want;
      arrived();
    };
    let whole: HTMLCanvasElement;
    let steps: Generator<void>;
    try {
      whole = document.createElement("canvas");
      whole.width = whole.height = LAND_PIXELS / SHRINK;
      const ctx = whole.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      const walls = CASTLE_WALLS.map(([l, t, r, b]) => [l / SHRINK, t / SHRINK, (r - l) / SHRINK, (b - t) / SHRINK] as const);
      const plain = `rgb(${UNSEEN_RGB.join(",")})`;
      steps = (function* () {
        ctx.fillStyle = plain;
        ctx.fillRect(0, 0, whole.width, whole.height);
        if (valley) {
          yield* bands(ctx, valley, null);
          ctx.fillStyle = plain;
          for (const [x, y, w, h] of walls) ctx.fillRect(x, y, w, h);
        }
        if (castle) yield* bands(ctx, castle, walls);
      })();
    } catch {
      fail();
      return;
    }
    const slice = () => {
      if (this.making !== want) return;
      try {
        const until = performance.now() + SLICE_MS;
        while (performance.now() < until) {
          if (!steps.next().done) continue;
          this.making = "";
          this.made = want;
          this.failed = "";
          this.picture = whole;
          arrived();
          return;
        }
        setTimeout(slice, 0);
      } catch {
        fail();
      }
    };
    setTimeout(slice, 0);
  }

  /**
   * Shows the sheet's land in `room`, the party at `at` (null when it is not on this sheet). `pick`
   * is told the seen square tapped, by its place on the land (null: taps do nothing). Call `ready` first.
   */
  show(
    sheet: SheetView,
    at: Place | null,
    room: { width: number; height: number },
    size: PanelSize,
    pick: ((x: number, y: number) => void) | null,
  ): void {
    const land = sheet.land;
    if (!this.picture || !land) return;
    this.sheet = sheet;
    this.pick = pick;
    this.room = room;
    this.mm = size.mm;
    // The setting Full shows the castle whole while the party is in it; it is not counted as walked.
    const seenKey = `${land.seen}${sheet.full ? "|full" : ""}`;
    if (seenKey !== this.coverOf) {
      this.coverOf = seenKey;
      this.seen = decodeSeen(land.seen);
      const shown = this.seen.slice();
      if (sheet.full)
        for (let y = 0; y < sheet.h; y++)
          shown.fill(1, (sheet.top + y) * LAND_SQUARES + sheet.left, (sheet.top + y) * LAND_SQUARES + sheet.left + sheet.w);
      this.cover = coverOf(shown);
    }
    this.canvas.style.cursor = pick ? "pointer" : "";
    this.update(at);
  }

  private update(at: Place | null): void {
    if (!this.picture) return;
    this.at = at;
    const viewW = Math.max(1, Math.floor(this.room.width));
    const viewH = Math.max(1, Math.floor(this.room.height));
    this.art.update({
      areaKey: "land",
      picture: this.picture,
      viewW,
      viewH,
      // The party's middle: its place is the corner of a body of some 24 pixels.
      target: at ? { x: (at.px + 12) / SHRINK, y: (at.py + 12) / SHRINK } : null,
      keepView: !this.track(),
      glideMs: GLIDE_MS,
      baseScale: viewW / (OPENS_ACROSS / SHRINK),
      overlay: (o) => this.marks(o),
    });
  }

  /** The party has walked on between two drawings of the page: the view follows, if Track is ticked. */
  move(at: Place | null): void {
    if (!this.sheet || (at?.px === this.at?.px && at?.py === this.at?.py)) return;
    this.update(at);
  }

  /** The Track box was changed: ticked, the view goes back to the party at once. */
  tracked(): void {
    this.update(this.at);
    if (this.track() && this.picture) this.art.centre();
  }

  /** Over the picture: the cover on what is not seen, the stairs found, the player's pins and the party. */
  private marks(o: ArtOverlayContext): void {
    const { ctx, dpr } = o;
    if (this.cover) {
      const a = o.toCanvas(0, 0);
      const b = o.toCanvas(o.mapW, o.mapH);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        this.cover,
        0,
        0,
        LAND_SQUARES,
        LAND_SQUARES,
        Math.round(a.x),
        Math.round(a.y),
        Math.round(b.x - a.x),
        Math.round(b.y - a.y),
      );
    }
    const land = this.sheet?.land;
    if (!land) return;
    const side = Math.max(Math.round(2.2 * this.mm * dpr), Math.round((SQUARE_PIXELS / SHRINK) * o.scale * dpr * 0.6));
    const edge = Math.max(2, Math.round(0.4 * this.mm * dpr));
    const mark = (gx: number, gy: number, colour: string) => {
      const p = o.toCanvas(gx, gy);
      ctx.fillStyle = "#000000";
      ctx.fillRect(Math.round(p.x - side / 2) - edge, Math.round(p.y - side / 2) - edge, side + 2 * edge, side + 2 * edge);
      ctx.fillStyle = colour;
      ctx.fillRect(Math.round(p.x - side / 2), Math.round(p.y - side / 2), side, side);
    };
    const middle = (x: number, y: number): [number, number] => [((x + 0.5) * SQUARE_PIXELS) / SHRINK, ((y + 0.5) * SQUARE_PIXELS) / SHRINK];
    for (const [x, y] of land.ways) mark(...middle(x, y), "#7fd6a2");
    for (const pin of land.pins) mark(...middle(pin.x, pin.y), "#fc886a");
    if (o.target) mark(o.target.x, o.target.y, "#ffdc62");
  }
}
