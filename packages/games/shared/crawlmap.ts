// One first-person map for games walked square by square: walls as lines, doors, hidden ways, stairs,
// squares walked and squares only seen, the party's arrow, what stands ahead, and the way back over
// walked squares. North up, or turned to the way the party faces. It opens with the party in the
// middle and large squares; a pinch or the mouse wheel zooms, right out to the whole floor, and a drag
// moves, by the code the other square maps use (mapzoom.ts). There are no buttons for it.
//
// Each game gives a `CrawlSheet` from its own record and its own colours (`CrawlLook`). Everything
// down to `drawCrawl` is pure; `CrawlCanvas` is for the browser. The drawing uses filled rectangles
// only (and letters), so it can be checked without a browser.

import { OWN_DRAG_ATTR } from "../../companion-kit/src/pagepanels.ts";
import { attachZoom } from "./mapzoom.ts";
import type { MapZoom, ZoomPlan } from "./mapzoom.ts";

/**
 * A square's four sides, north, east, south, west, a letter each: "o" open, "w" a wall, "d" a door,
 * "h" a way through a wall that the party has found. Any other letter, or none, is drawn as open
 * and never walked through by the way back.
 */
export interface CrawlSquare {
  x: number;
  y: number;
  /** Stood on; only seen from another square; or shown by a full layout the player asked for. */
  how: "walked" | "seen" | "layout";
  sides?: string;
}

export interface CrawlSheet {
  w: number;
  h: number;
  squares: CrawlSquare[];
  /** Facing 0 north, 1 east, 2 south, 3 west. */
  party: { x: number; y: number; facing: number } | null;
  /** Where the floor is left: stairs, a ladder, a way out the party has taken. */
  stairs: [x: number, y: number][];
  pins: { x: number; y: number }[];
  /** A guide note's letter on its square. */
  letters: { x: number; y: number; text: string }[];
}

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
export const WAYS = ["north", "east", "south", "west"];
const PASSABLE = "odh";

/** The side the party faces, by its letter; "" when the party is not on a square of the sheet. */
export function aheadOf(sheet: CrawlSheet): string {
  const p = sheet.party;
  const q = p && sheet.squares.find((s) => s.x === p.x && s.y === p.y);
  return (q && p && q.sides?.[p.facing & 3]) || (q ? "o" : "");
}

/** That side in plain words; "" for none. */
export function aheadWords(side: string): string {
  return side === "w" ? "a wall" : side === "d" ? "a door" : side === "h" ? "a way through the wall" : side === "o" ? "open" : "";
}

export interface Way {
  /** From the party's square to the end, both included. */
  path: [x: number, y: number][];
  steps: number;
  /** Doors on it: any of them may be locked. */
  doors: number;
  /** The direction of the first step (0 north to 3 west), or -1 when the party is there already. */
  first: number;
}

/**
 * The shortest way from the party to the nearest of `ends` (the sheet's stairs when not given),
 * over squares the party has walked and through sides it can pass: open, a door, a found way
 * through a wall. Only the end itself may be a square not walked. Of ways as long, the one with fewer doors. Null when there is none.
 */
export function wayBack(sheet: CrawlSheet, ends: readonly (readonly [number, number])[] = sheet.stairs): Way | null {
  const p = sheet.party;
  if (!p || !ends.length) return null;
  const key = (x: number, y: number) => y * sheet.w + x;
  const walked = new Map(sheet.squares.filter((s) => s.how === "walked").map((s) => [key(s.x, s.y), s]));
  if (!walked.has(key(p.x, p.y))) return null;
  const goal = new Set(ends.map(([x, y]) => key(x, y)));
  // Steps count first, doors second: a door costs a little, so that it is only taken when it saves a step.
  const cost = new Map<number, number>([[key(p.x, p.y), 0]]);
  const from = new Map<number, number>();
  const open = [key(p.x, p.y)];
  while (open.length) {
    open.sort((a, b) => cost.get(a)! - cost.get(b)!);
    const at = open.shift()!;
    if (goal.has(at)) {
      const path: [number, number][] = [];
      for (let k: number | undefined = at; k !== undefined; k = from.get(k)) path.unshift([k % sheet.w, Math.floor(k / sheet.w)]);
      const c = cost.get(at)!;
      const first = path.length > 1 ? DX.findIndex((dx, d) => path[0][0] + dx === path[1][0] && path[0][1] + DY[d] === path[1][1]) : -1;
      return { path, steps: path.length - 1, doors: Math.round((c % 1) * 1000), first };
    }
    const q = walked.get(at);
    if (!q) continue;
    for (let d = 0; d < 4; d++) {
      const side = q.sides?.[d] ?? "o";
      const x = q.x + DX[d];
      const y = q.y + DY[d];
      // The end itself need not be walked: stairs are often a square the party never stands on.
      if (!PASSABLE.includes(side) || x < 0 || y < 0 || x >= sheet.w || y >= sheet.h || !(walked.has(key(x, y)) || goal.has(key(x, y))))
        continue;
      const next = cost.get(at)! + 1 + (side === "d" ? 0.001 : 0);
      if (next >= (cost.get(key(x, y)) ?? Number.POSITIVE_INFINITY)) continue;
      cost.set(key(x, y), next);
      from.set(key(x, y), at);
      if (!open.includes(key(x, y))) open.push(key(x, y));
    }
  }
  return null;
}

/** The way in one line: "7 steps to the stairs, first south." `end` names where it leads ("the stairs"). */
export function wayWords(way: Way, end: string): string {
  if (!way.steps) return `You are at ${end}.`;
  const doors = way.doors ? `, through ${way.doors} ${way.doors === 1 ? "door" : "doors"}, which may be locked` : "";
  return `${way.steps} ${way.steps === 1 ? "step" : "steps"} to ${end}, first ${WAYS[way.first]}${doors}.`;
}

/** A square's place on a sheet of `w` by `h` turned so that direction `turn` (0 north to 3 west) is up. */
export function turnSquare(x: number, y: number, w: number, h: number, turn: number): { x: number; y: number } {
  const t = turn & 3;
  return t === 0 ? { x, y } : t === 1 ? { x: y, y: w - 1 - x } : t === 2 ? { x: w - 1 - x, y: h - 1 - y } : { x: h - 1 - y, y: x };
}

/** The other way: the square of the unturned sheet (`w` by `h`) that stands at (x, y) on the turned one. */
export function turnBack(x: number, y: number, w: number, h: number, turn: number): { x: number; y: number } {
  const t = turn & 3;
  return t === 0 ? { x, y } : t === 1 ? { x: w - 1 - y, y: x } : t === 2 ? { x: w - 1 - x, y: h - 1 - y } : { x: y, y: h - 1 - x };
}

/** The whole sheet turned so that direction `turn` is up: places, sides and the party's facing go round together. */
export function turnSheet(sheet: CrawlSheet, turn: number): CrawlSheet {
  const t = turn & 3;
  if (!t) return sheet;
  const at = <T extends { x: number; y: number }>(q: T): T => ({ ...q, ...turnSquare(q.x, q.y, sheet.w, sheet.h, t) });
  const sides = (s: string | undefined) => (s === undefined ? undefined : [0, 1, 2, 3].map((d) => s[(d + t) & 3] ?? "o").join(""));
  return {
    w: t % 2 ? sheet.h : sheet.w,
    h: t % 2 ? sheet.w : sheet.h,
    squares: sheet.squares.map((q) => ({ ...at(q), sides: sides(q.sides) })),
    party: sheet.party && { ...at(sheet.party), facing: sheet.party.facing < 0 ? sheet.party.facing : (sheet.party.facing - t) & 3 },
    stairs: sheet.stairs.map(([x, y]) => {
      const q = turnSquare(x, y, sheet.w, sheet.h, t);
      return [q.x, q.y];
    }),
    pins: sheet.pins.map(at),
    letters: sheet.letters.map(at),
  };
}

/**
 * The window on a sheet of `w` by `h` squares whose canvas holds it whole at `fit` pixels a square:
 * unzoomed, all of it; zoomed, `zoom.cell` pixels a square round the place the player dragged to, or
 * round the party, never beyond the sheet's edge.
 */
export function sheetWindow(w: number, h: number, fit: number, party: { x: number; y: number } | null, zoom: MapZoom | null): ZoomPlan {
  const middle = { x: w / 2, y: h / 2 };
  if (!zoom || zoom.cell <= fit) return { cell: fit, centre: middle, zoomed: false };
  const half = { x: (w * fit) / zoom.cell / 2, y: (h * fit) / zoom.cell / 2 };
  const want = zoom.centre ?? (party ? { x: party.x + 0.5, y: party.y + 0.5 } : middle);
  return {
    cell: zoom.cell,
    centre: { x: Math.max(half.x, Math.min(w - half.x, want.x)), y: Math.max(half.y, Math.min(h - half.y, want.y)) },
    zoomed: true,
  };
}

/** The square of the sheet under a point of the canvas (in canvas pixels from its corner). */
export function squareAt(plan: ZoomPlan, w: number, h: number, fit: number, x: number, y: number): { x: number; y: number } {
  return { x: Math.floor(plan.centre.x + (x - (w * fit) / 2) / plan.cell), y: Math.floor(plan.centre.y + (y - (h * fit) / 2) / plan.cell) };
}

/** Squares across the view when the map opens: large enough to read at arm's length, with the party in the middle. */
export const ACROSS = 11;

/**
 * The view of a sheet of `w` by `h` squares on a canvas of `cw` by `ch` pixels.
 * - Nothing chosen yet (`undefined`): about `ACROSS` squares across, the party's square in the very
 *   middle, also at the floor's edge.
 * - `null` (the zoom code's "no zoom", reached by a pinch out): the whole floor.
 * - A zoom of the player's: its scale round the party, or round the place dragged to, which is
 *   held at the floor's edge.
 */
export function crawlView(
  w: number,
  h: number,
  cw: number,
  ch: number,
  party: { x: number; y: number } | null,
  zoom: MapZoom | null | undefined,
): ZoomPlan {
  // A floor of a few squares is not blown up past the opening view's squares.
  const open = Math.max(1, Math.round(cw / ACROSS));
  const fit = Math.max(1, Math.min(open, Math.floor(Math.min(cw / w, ch / h))));
  const middle = { x: w / 2, y: h / 2 };
  if (zoom === null) return { cell: fit, centre: middle, zoomed: false };
  const cell = zoom?.cell ?? open;
  if (cell <= fit) return { cell: fit, centre: middle, zoomed: false };
  if (!zoom?.centre) return { cell, centre: party ? { x: party.x + 0.5, y: party.y + 0.5 } : middle, zoomed: true };
  const hold = (want: number, squares: number, pixels: number) => {
    const half = pixels / cell / 2;
    return half * 2 >= squares ? squares / 2 : Math.max(half, Math.min(squares - half, want));
  };
  return { cell, centre: { x: hold(zoom.centre.x, w, cw), y: hold(zoom.centre.y, h, ch) }, zoomed: true };
}

/** The square under a point of a canvas of `cw` by `ch` pixels (canvas pixels from its corner) in a view. */
export function squareIn(view: ZoomPlan, cw: number, ch: number, x: number, y: number): { x: number; y: number } {
  return { x: Math.floor(view.centre.x + (x - cw / 2) / view.cell), y: Math.floor(view.centre.y + (y - ch / 2) / view.cell) };
}

/**
 * What the marks on this sheet mean: only the ones that are on it now. `stairs` names where the
 * floor is left ("stairs" when not given). "" when there is nothing to explain.
 */
export function crawlKey(sheet: CrawlSheet, way: Way | null, stairs = "stairs"): string {
  const side = (letter: string) => sheet.squares.some((q) => q.sides?.includes(letter));
  const key: string[] = [];
  if (side("d")) key.push("Amber: a door, which may be locked.");
  if (side("h")) key.push("Violet: a way through a wall.");
  if (sheet.stairs.length) key.push(`Green: ${stairs}.`);
  if (sheet.squares.some((q) => q.how === "seen")) key.push("Darker: seen, not walked.");
  if (sheet.squares.some((q) => q.how === "layout")) key.push("Dim: the full layout, not walked.");
  if (way && way.steps) key.push("Gold dots: the way back.");
  if (sheet.pins.length) key.push("Red: your pins.");
  return key.join(" ");
}

/** A game's colours for the sheet. Paper is what was never seen: keep it far darker than `seen`. */
export interface CrawlLook {
  paper: string;
  line: string;
  walked: string;
  seen: string;
  layout: string;
  wall: string;
  faintWall: string;
  door: string;
  hidden: string;
  stairs: string;
  pin: string;
  party: string;
  letter: string;
  way: string;
}

/**
 * Draws the sheet, `s` canvas pixels a square, as it is given (turn it first with `turnSheet`):
 * paper, the squares walked and seen, their walls and doors, stairs as a ladder, the way back as
 * steps, pins, the notes' letters and the party's arrow. Paper lines are drawn only on squares
 * that are known, so that what was never seen stays plain dark.
 */
export function drawCrawl(ctx: CanvasRenderingContext2D, sheet: CrawlSheet, look: CrawlLook, s: number, way: Way | null = null): void {
  const thin = Math.max(1, Math.round(s / 24));
  const thick = Math.max(2, Math.round(s / 8));
  const box = (x: number, y: number, w: number, h: number) => ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  ctx.fillStyle = look.paper;
  ctx.fillRect(0, 0, sheet.w * s, sheet.h * s);
  for (const q of sheet.squares) {
    ctx.fillStyle = look[q.how];
    ctx.fillRect(q.x * s, q.y * s, s, s);
    ctx.fillStyle = look.line;
    ctx.fillRect(q.x * s, q.y * s, s, thin);
    ctx.fillRect(q.x * s, q.y * s, thin, s);
  }
  // The walked squares last: their walls lie on top of the paler ones.
  for (const q of [...sheet.squares].sort((a, b) => Number(a.how === "walked") - Number(b.how === "walked"))) {
    if (!q.sides) continue;
    for (let d = 0; d < 4; d++) {
      const side = q.sides[d];
      if (side !== "w" && side !== "d" && side !== "h") continue;
      const x = q.x * s + (d === 1 ? s - thick : 0);
      const y = q.y * s + (d === 2 ? s - thick : 0);
      const bar = (from: number, long: number) => (d % 2 ? ctx.fillRect(x, y + from, thick, long) : ctx.fillRect(x + from, y, long, thick));
      ctx.fillStyle = q.how === "walked" ? look.wall : look.faintWall;
      if (side === "w") bar(0, s);
      else {
        // A door, or a wall that lets the party through, stands in the middle of the side.
        const post = Math.round(s / 4);
        bar(0, post);
        bar(s - post, post);
        ctx.fillStyle = side === "d" ? look.door : look.hidden;
        bar(post, s - 2 * post);
      }
    }
  }
  // Stairs: a ladder of two rails and three rungs.
  ctx.fillStyle = look.stairs;
  for (const [x, y] of sheet.stairs) {
    const rail = Math.max(2, Math.round(s * 0.08));
    box((x + 0.3) * s, (y + 0.2) * s, rail, s * 0.6);
    box((x + 0.7) * s - rail, (y + 0.2) * s, rail, s * 0.6);
    for (let i = 0; i < 3; i++) box((x + 0.3) * s, (y + 0.28 + 0.2 * i) * s, s * 0.4, rail);
  }
  // The way back: a step on every square of it but the party's own.
  if (way) {
    ctx.fillStyle = look.way;
    const dot = Math.max(3, Math.round(s * 0.16));
    for (const [x, y] of way.path.slice(1)) box((x + 0.5) * s - dot / 2, (y + 0.5) * s - dot / 2, dot, dot);
  }
  // A pin: a small square standing on a corner would need a path; a notched block reads as well.
  ctx.fillStyle = look.pin;
  for (const p of sheet.pins) {
    box((p.x + 0.34) * s, (p.y + 0.12) * s, s * 0.32, s * 0.32);
    box((p.x + 0.46) * s, (p.y + 0.44) * s, s * 0.08, s * 0.3);
  }
  if (sheet.letters.length) {
    ctx.font = `700 ${Math.round(s * 0.5)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = look.letter;
    for (const n of sheet.letters) ctx.fillText(n.text, (n.x + 0.5) * s, (n.y + 0.54) * s);
  }
  const p = sheet.party;
  if (!p) return;
  ctx.fillStyle = look.party;
  if (p.facing < 0) {
    box((p.x + 0.2) * s, (p.y + 0.2) * s, s * 0.6, s * 0.6);
    return;
  }
  // An arrowhead in rows of pixels: its point towards the facing, a notch at its back.
  const long = Math.round(s * 0.7);
  const half = s * 0.32;
  const cx = (p.x + 0.5) * s;
  const cy = (p.y + 0.5) * s;
  for (let i = 0; i < long; i++) {
    const t = (i + 0.5) / long;
    const wide = half * t;
    const notch = t > 0.75 ? half * (t - 0.75) * 4 * 0.6 : 0;
    const along = i - long / 2;
    for (const [from, to] of notch > 0
      ? [
          [-wide, -notch],
          [notch, wide],
        ]
      : [[-wide, wide]]) {
      const f = p.facing & 3;
      if (f === 0) box(cx + from, cy + along, to - from, 1);
      else if (f === 2) box(cx + from, cy - along - 1, to - from, 1);
      else if (f === 1) box(cx - along - 1, cy + from, 1, to - from);
      else box(cx + along, cy + from, 1, to - from);
    }
  }
}

/** A tap that moved further than this (CSS pixels) was a drag, and picks no square. */
const TAP_SLACK = 8;

/** What `CrawlCanvas` needs to know of a sheet: its name, its size, where the party stands. */
export interface CanvasSheet {
  key: string;
  w: number;
  h: number;
  party: { x: number; y: number } | null;
  /** How the sheet is turned (0 north up): when it changes, a dragged window goes back to the party. */
  turn?: number;
  /** Opens on the whole floor instead of large squares round the party. */
  whole?: boolean;
}

/** North up, or the way the party faces up. */
export type Heading = "north" | "facing";
const headingKey = (game: string) => `sfp.${game}.map-heading`;

/** The kept choice for a game: north up unless the player chose the other. */
export function headingKept(game: string): Heading {
  try {
    return localStorage.getItem(headingKey(game)) === "facing" ? "facing" : "north";
  } catch {
    return "north";
  }
}

export function keepHeading(game: string, heading: Heading): void {
  try {
    localStorage.setItem(headingKey(game), heading);
  } catch {
    // Storage may be blocked; the choice then lasts until the panel is rebuilt.
  }
}

/** The turn to draw a sheet with: the party's facing when that is up, else none. */
export function turnFor(sheet: CrawlSheet, heading: Heading): number {
  return heading === "facing" && sheet.party && sheet.party.facing >= 0 ? sheet.party.facing & 3 : 0;
}

/**
 * A canvas for a sheet of squares. It fills the room it is given. When it opens, the party stands in
 * its middle with large squares; a pinch or the wheel zooms, right out to the whole floor; a drag
 * moves; a tap picks a square. The sheet given is drawn as it stands (already turned, if it is to be).
 */
export class CrawlCanvas {
  readonly canvas = document.createElement("canvas");
  /** `undefined` until the player chooses: the opening view. `null` is the whole floor. */
  private zoom: MapZoom | null | undefined = undefined;
  private sheet: CanvasSheet | null = null;
  private stood = "";
  private draw: (ctx: CanvasRenderingContext2D, cell: number) => void = () => {};
  private pick: ((x: number, y: number) => void) | null = null;
  private track = true;
  private back = "";

  constructor() {
    const c = this.canvas;
    c.setAttribute(OWN_DRAG_ATTR, "");
    c.style.touchAction = "none";
    attachZoom(c, {
      plan: () => (this.sheet ? (zoom) => this.plan(zoom) : null),
      // The zoom code knows "no zoom" and a zoom: the opening view is given to it as the zoom it is.
      get: () => (this.zoom === undefined && this.sheet ? this.opening() : (this.zoom ?? null)),
      set: (zoom) => {
        this.zoom = zoom;
      },
      render: () => this.paint(),
      snap: () => this.track,
      ratio: () => globalThis.devicePixelRatio || 1,
    });
    // A tap picks a square; a drag or a pinch does not.
    let down: { x: number; y: number; far: boolean } | null = null;
    let fingers = 0;
    c.addEventListener("pointerdown", (e) => {
      fingers++;
      down = { x: e.clientX, y: e.clientY, far: fingers > 1 };
    });
    c.addEventListener("pointermove", (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLACK) down.far = true;
    });
    const up = () => {
      fingers = Math.max(0, fingers - 1);
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("click", (e) => {
      const sheet = this.sheet;
      if (!sheet || !this.pick || down?.far) return;
      const box = c.getBoundingClientRect();
      const at = squareIn(
        this.plan(this.zoom),
        c.width,
        c.height,
        ((e.clientX - box.left) / box.width) * c.width,
        ((e.clientY - box.top) / box.height) * c.height,
      );
      if (at.x >= 0 && at.y >= 0 && at.x < sheet.w && at.y < sheet.h) this.pick(at.x, at.y);
    });
  }

  private plan(zoom: MapZoom | null | undefined): ZoomPlan {
    const s = this.sheet!;
    return crawlView(s.w, s.h, this.canvas.width, this.canvas.height, s.party, zoom);
  }

  /** The opening view as a zoom of its own: its scale, following the party. */
  private opening(): MapZoom | null {
    const view = this.plan(undefined);
    return view.zoomed ? { cell: view.cell, centre: null } : null;
  }

  /**
   * Shows `sheet` in `room`, which the canvas fills. `draw` paints the whole sheet at a number of
   * pixels a square; `pick` is told the square tapped (null: taps do nothing); `track` is the Track
   * box: ticked, the view goes back to the party at its next step, at the scale the player chose;
   * `back` is the colour round the sheet (its paper).
   */
  show(
    sheet: CanvasSheet,
    room: { width: number; height: number },
    draw: (ctx: CanvasRenderingContext2D, cell: number) => void,
    pick: ((x: number, y: number) => void) | null,
    track: boolean,
    back = "",
  ): void {
    // Another place: the look starts again.
    if (sheet.key !== this.sheet?.key) this.zoom = sheet.whole ? null : undefined;
    const stood = sheet.party ? `${sheet.key}:${sheet.party.x},${sheet.party.y}:${sheet.turn ?? 0}` : "";
    // The party stepped with Track ticked, or the sheet was turned: the view goes back to the party.
    const turned = (sheet.turn ?? 0) !== (this.sheet?.turn ?? 0);
    if ((track || turned) && stood !== this.stood && this.zoom) this.zoom = { cell: this.zoom.cell, centre: null };
    this.stood = stood;
    this.sheet = sheet;
    this.draw = draw;
    this.pick = pick;
    this.track = track;
    this.back = back;
    const dpr = globalThis.devicePixelRatio || 1;
    const c = this.canvas;
    const [cw, ch] = [Math.max(1, Math.floor(room.width * dpr)), Math.max(1, Math.floor(room.height * dpr))];
    if (c.width !== cw) c.width = cw;
    if (c.height !== ch) c.height = ch;
    c.style.width = `${cw / dpr}px`;
    c.style.height = `${ch / dpr}px`;
    c.style.cursor = pick ? "pointer" : "";
    this.paint();
  }

  private paint(): void {
    const sheet = this.sheet;
    if (!sheet) return;
    const c = this.canvas;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const plan = this.plan(this.zoom);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    if (this.back) {
      ctx.fillStyle = this.back;
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.translate(Math.round(c.width / 2 - plan.centre.x * plan.cell), Math.round(c.height / 2 - plan.centre.y * plan.cell));
    this.draw(ctx, plan.cell);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
