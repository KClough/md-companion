// The comic page as a picture: the page's paper, every panel's frame where the ROM puts it, the
// panels the hero has been through drawn in with what the game showed there, the ways on as
// arrows, items as marks and the hero as a dot. Pure: plain data in, pixels out, so the same
// picture can be made on a second screen and by a check with no screen at all.

import { type ArtMapPicture, cramPaletteRgb } from "../../shared/artmap.ts";
import type { Page, Panel } from "../pages.ts";

export interface PageScene {
  page: Page;
  /** The panel the hero is in, or -1 outside play. */
  here: number;
  /** The panels the hero has been through (the one he is in too). */
  seen: readonly number[];
  /** The hero's feet on the page, or null. */
  hero: { x: number; y: number } | null;
  /** Where items lie on the floor of the panel the hero is in, as the game has them now. */
  floor: readonly { x: number; y: number }[];
  /** What the game has drawn of each panel so far, by panel. */
  art: ReadonlyMap<number, ArtMapPicture>;
}

export interface Picture {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

/** A part of the sheet, in the sheet's own pixels. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Rgb = readonly [number, number, number];
/** The colours of the page: paper and ink, and the yellow of the game's own arrows. */
export const INK = {
  desk: [26, 24, 38],
  paper: [238, 230, 208],
  pencil: [150, 142, 124],
  sketch: [222, 213, 190],
  ink: [16, 14, 20],
  yellow: [255, 216, 0],
  hero: [236, 52, 40],
  white: [255, 255, 255],
  item: [0, 190, 214],
} as const satisfies Record<string, Rgb>;

/** The paper around the panels, in pixels. */
export const MARGIN = 12;

/** A window on the sheet: everything is drawn in the sheet's own pixels and only what falls inside is kept. */
class Canvas implements Picture, Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  constructor(region: Region) {
    this.x = region.x;
    this.y = region.y;
    this.width = region.width;
    this.height = region.height;
    this.rgba = new Uint8ClampedArray(region.width * region.height * 4);
  }

  /** True when a box of the sheet reaches into this window. */
  shows(x0: number, y0: number, x1: number, y1: number): boolean {
    return x1 > this.x && y1 > this.y && x0 < this.x + this.width && y0 < this.y + this.height;
  }

  dot(x: number, y: number, c: Rgb, alpha = 1): void {
    x -= this.x;
    y -= this.y;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const o = (y * this.width + x) * 4;
    this.rgba[o] = this.rgba[o] * (1 - alpha) + c[0] * alpha;
    this.rgba[o + 1] = this.rgba[o + 1] * (1 - alpha) + c[1] * alpha;
    this.rgba[o + 2] = this.rgba[o + 2] * (1 - alpha) + c[2] * alpha;
    this.rgba[o + 3] = 255;
  }

  fill(x0: number, y0: number, x1: number, y1: number, c: Rgb, alpha = 1): void {
    x0 = Math.max(x0, this.x);
    y0 = Math.max(y0, this.y);
    x1 = Math.min(x1, this.x + this.width);
    y1 = Math.min(y1, this.y + this.height);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.dot(x, y, c, alpha);
  }

  /** A frame `thick` pixels wide, inside the rectangle. */
  frame(x0: number, y0: number, x1: number, y1: number, thick: number, c: Rgb): void {
    this.fill(x0, y0, x1, y0 + thick, c);
    this.fill(x0, y1 - thick, x1, y1, c);
    this.fill(x0, y0 + thick, x0 + thick, y1 - thick, c);
    this.fill(x1 - thick, y0 + thick, x1, y1 - thick, c);
  }

  /** A filled shape whose inside is told by `inside`, looked for within the box. */
  shape(x0: number, y0: number, x1: number, y1: number, c: Rgb, inside: (x: number, y: number) => boolean): void {
    if (!this.shows(x0, y0, x1 + 1, y1 + 1)) return;
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++)
      for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) if (inside(x + 0.5, y + 0.5)) this.dot(x, y, c);
  }

  disc(cx: number, cy: number, r: number, c: Rgb): void {
    this.shape(cx - r, cy - r, cx + r, cy + r, c, (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r);
  }

  /** A diamond, for an item. */
  diamond(cx: number, cy: number, r: number, c: Rgb): void {
    this.shape(cx - r, cy - r, cx + r, cy + r, c, (x, y) => Math.abs(x - cx) + Math.abs(y - cy) <= r);
  }

  /** An arrow head pointing `way`, its tip `r` from the middle. */
  arrow(cx: number, cy: number, r: number, way: "left" | "right" | "down", c: Rgb): void {
    this.shape(cx - r, cy - r, cx + r, cy + r, c, (x, y) => {
      const along = way === "right" ? x - cx : way === "left" ? cx - x : y - cy;
      const across = way === "down" ? x - cx : y - cy;
      return along >= -r && along <= r && Math.abs(across) <= (r - along) * 0.75;
    });
  }
}

/** True when a record frames a place another panel already frames (the last page keeps its last room twice). */
function twinOf(page: Page, panel: Panel): Panel | undefined {
  return page.panels.find(
    (other) =>
      other !== panel &&
      other.index < panel.index &&
      panel.left >= other.left - 8 &&
      panel.right <= other.right + 8 &&
      ((panel.top >= other.top - 8 && panel.bottom <= other.bottom + 8) ||
        (other.top >= panel.top - 8 && other.bottom <= panel.bottom + 8)),
  );
}

/** The panels to draw: each place once, the record the hero is in before its twin. */
export function framesToDraw(page: Page, here: number): Panel[] {
  return page.panels.filter((panel) => {
    const twin = twinOf(page, panel);
    if (panel.index === here) return true;
    if (twin) return false;
    const current = page.panels[here];
    return !(current && twinOf(page, current) === panel);
  });
}

/** How far beyond its rectangle a panel's drawing reaches: the yellow frame, the arrow heads on its edges. */
const REACH = 20;

/** The part of the sheet that drawing one panel can change. */
export function regionOf(page: Page, panel: number): Region | null {
  const frame = page.panels[panel];
  if (!frame) return null;
  const x = Math.max(0, frame.left + MARGIN - REACH);
  const y = Math.max(0, frame.top + MARGIN - REACH);
  return {
    x,
    y,
    width: Math.min(page.width + MARGIN * 2, frame.right + MARGIN + REACH) - x,
    height: Math.min(page.height + MARGIN * 2, frame.bottom + MARGIN + REACH) - y,
  };
}

/**
 * The sheet, or with `region` only that part of it (the same pixels the whole sheet has there),
 * so that a change to one panel costs one panel's drawing.
 */
/**
 * Where an item's mark stands on the page: a little above the item's feet, and always inside the
 * frame the item belongs to (the game starts some items a few lines above their frame's top).
 */
export function markSpot(
  frame: { left: number; top: number; right: number; bottom: number },
  item: { x: number; y: number },
): { x: number; y: number } {
  const within = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
  return { x: within(item.x, frame.left + 8, frame.right - 8), y: within(item.y - 6, frame.top + 8, frame.bottom - 8) };
}

export function drawPage(scene: PageScene, region?: Region): Picture & Region {
  const { page } = scene;
  const sheetWidth = page.width + MARGIN * 2;
  const sheetHeight = page.height + MARGIN * 2;
  const canvas = new Canvas(region ?? { x: 0, y: 0, width: sheetWidth, height: sheetHeight });
  canvas.fill(0, 0, sheetWidth, sheetHeight, INK.desk);
  // The sheet of paper, with a shadow at its right and lower edge.
  canvas.fill(8, 8, sheetWidth - 2, sheetHeight - 2, INK.ink, 0.6);
  canvas.fill(4, 4, sheetWidth - 6, sheetHeight - 6, INK.paper);
  const seen = new Set(scene.seen);
  const frames = framesToDraw(page, scene.here);
  for (const panel of frames) {
    const x0 = panel.left + MARGIN;
    const y0 = panel.top + MARGIN;
    const x1 = panel.right + MARGIN;
    const y1 = panel.bottom + MARGIN;
    const here = panel.index === scene.here;
    if (!canvas.shows(x0 - REACH, y0 - REACH, x1 + REACH, y1 + REACH)) continue;
    if (!here && !seen.has(panel.index)) {
      // Not reached yet: a pencilled frame on bare paper.
      canvas.fill(x0 + 4, y0 + 4, x1 - 4, y1 - 4, INK.sketch);
      canvas.frame(x0 + 3, y0 + 3, x1 - 3, y1 - 3, 1, INK.pencil);
      continue;
    }
    canvas.fill(x0 + 3, y0 + 3, x1 - 3, y1 - 3, INK.white);
    const art = scene.art.get(panel.index);
    if (art) {
      const rgb = cramPaletteRgb(art.cram);
      for (let cy = 0; cy < art.cellsY; cy++)
        for (let cx = 0; cx < art.cellsX; cx++) {
          const tile = art.grid[cy * art.cellsX + cx];
          if (!tile || !canvas.shows(x0 + cx * 8, y0 + cy * 8, x0 + cx * 8 + 8, y0 + cy * 8 + 8)) continue;
          for (let py = 0; py < 8; py++)
            for (let px = 0; px < 8; px++) {
              const colour = art.tiles[tile * 64 + py * 8 + px] * 3;
              canvas.dot(x0 + cx * 8 + px, y0 + cy * 8 + py, [rgb[colour], rgb[colour + 1], rgb[colour + 2]]);
            }
        }
      // A panel left behind steps back, so that the one in play stands out.
      if (!here) canvas.fill(x0, y0, x1, y1, INK.paper, 0.35);
    }
    canvas.frame(x0, y0, x1, y1, 3, INK.ink);
  }
  // The frame in play, in the yellow of the game's own arrows.
  const current = page.panels[scene.here];
  if (current) {
    canvas.frame(
      current.left + MARGIN - 4,
      current.top + MARGIN - 4,
      current.right + MARGIN + 4,
      current.bottom + MARGIN + 4,
      4,
      INK.yellow,
    );
    canvas.frame(current.left + MARGIN - 6, current.top + MARGIN - 6, current.right + MARGIN + 6, current.bottom + MARGIN + 6, 2, INK.ink);
  }
  for (const panel of frames) {
    const reached = panel.index === scene.here || seen.has(panel.index);
    for (const exit of panel.exits) {
      // The arrow stands on the frame's edge, where the game shows its own.
      const x =
        Math.min(page.width - 10, Math.max(10, exit.way === "right" ? panel.right : exit.way === "left" ? panel.left : exit.x)) + MARGIN;
      const y = Math.min(page.height - 10, exit.way === "down" ? panel.bottom : exit.y) + MARGIN;
      canvas.arrow(x, y, reached ? 15 : 11, exit.way, INK.ink);
      canvas.arrow(x, y, reached ? 11 : 8, exit.way, reached ? INK.yellow : INK.pencil);
    }
    if (panel.index === scene.here || seen.has(panel.index)) continue;
    for (const item of panel.items) {
      // In plain sight: a full mark. Hidden by the game: a hollow one.
      const at = markSpot(panel, item);
      canvas.diamond(at.x + MARGIN, at.y + MARGIN, 7, INK.ink);
      canvas.diamond(at.x + MARGIN, at.y + MARGIN, 4, item.hidden ? INK.sketch : INK.item);
    }
  }
  for (const item of scene.floor) {
    canvas.diamond(item.x + MARGIN, item.y + MARGIN - 6, 8, INK.ink);
    canvas.diamond(item.x + MARGIN, item.y + MARGIN - 6, 5, INK.item);
  }
  if (scene.hero) {
    const x = scene.hero.x + MARGIN;
    const y = scene.hero.y + MARGIN - 24;
    canvas.disc(x, y, 11, INK.ink);
    canvas.disc(x, y, 9, INK.white);
    canvas.disc(x, y, 6, INK.hero);
  }
  return canvas;
}
