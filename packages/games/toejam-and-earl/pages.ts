// ToeJam & Earl's pages drawn letter by letter on a canvas in the look the panels wear, so that every
// word is Size 4 on a handheld's second screen: the presents, the Earthlings, the food, the players, and
// the map. Two players stand side by side. Pure drawing; each function gives back how far down it came.

import type { PanelSize } from "../../companion-kit/src/pagepanels.ts";
import { GAIN, LOSS } from "../shared/comparetable.ts";
import { Pen, penFor } from "../sword-of-vermilion/companion/pages.ts";
import { FOODS, SANTA, type FolkKind, type LevelFolk, type NearFolk } from "./folk.ts";
import { fineLand, FINE_H, FINE_W, LAND, levelName, MAP_CELLS, MAP_COLS, PLAN_H, PLAN_W } from "./level.ts";
import type { LookView, MapView, Mark, MarkKind } from "./panels.ts";
import {
  MAIL_ORDER,
  NAMING_COST,
  POINTS_GROUND,
  POINTS_PRESENT,
  PRESENTS,
  presentName,
  presentWhat,
  rankGivesLife,
  RANK_NAMES,
  type Luck,
  type PlayerPresents,
  type PlayerStatus,
  type PresentEntry,
  type StatusView,
} from "./status.ts";
import { WRAP_SIDE, wrapRuns } from "./sprites.ts";

export const PLAYERS = ["ToeJam", "Earl"] as const;
const ORANGE = "#ff9f3a";
const WHITE = "#ffffff";
const LUCK: Record<Luck, string> = { good: GAIN, bad: LOSS, mixed: "#ffd76a" };
const LUCK_WORD: Record<Luck, string> = { good: "good", bad: "bad", mixed: "good or bad" };

const PLAIN = "system-ui, sans-serif";

/**
 * Sentences and figures in plain letters, names and headings in the game's: its own letters are too
 * odd to read a line in (a 6 like an e, a b like an s). They have one case.
 */
export class Letters extends Pen {
  private readonly title: Pen;
  private readonly oneCase: boolean;
  constructor(p: Pen) {
    super(p.ctx, p.w, p.h, p.s, PLAIN, "#f4f0ff");
    this.title = p;
    this.oneCase = p.family.includes("window-");
  }
  get ink(): string {
    return this.title.colour;
  }
  /** A name or a heading in the game's letters; where its end is. */
  own(words: string, x: number, y: number, colour = this.ink, px = this.body): number {
    return this.title.text(this.oneCase ? words.toLowerCase() : words, x, y, colour, px);
  }
  ownWidth(words: string, px = this.body): number {
    return this.title.measure(this.oneCase ? words.toLowerCase() : words, px);
  }
}

export function lettersFor(root: HTMLElement, canvas: HTMLCanvasElement, size: PanelSize): Letters | null {
  const p = penFor(root, canvas, size);
  return p && new Letters(p);
}

/** A strip of the page: from `x` to `x + w`. */
interface Strip {
  x: number;
  w: number;
}

function strips(p: Letters, n: number): Strip[] {
  const gap = Math.round(p.body * 0.9);
  const w = Math.floor((p.w - gap * (n - 1)) / n);
  return Array.from({ length: n }, (_, i) => ({ x: i * (w + gap), w }));
}

const para = (p: Letters, s: Strip, words: string, colour?: string, inset = 0): void => {
  p.para(words, { x: s.x + inset, w: s.x + s.w, colour, floor: Infinity });
};

/** A name in the game's letters on the left, a figure on the right of the same line; the figure goes on below when both do not fit. */
function pair(p: Letters, s: Strip, words: string, figure: string, colour?: string, figureColour?: string): void {
  p.own(words, s.x, p.y, colour);
  if (figure && p.ownWidth(words) + p.measure(figure) + p.body * 0.5 > s.w) p.y += p.line;
  if (figure) p.right(figure, s.x + s.w, p.y, figureColour);
  p.y += p.line;
}

function heading(p: Letters, s: Strip, player: 1 | 2, right: string): void {
  const name = PLAYERS[player - 1];
  p.own(name, s.x, p.y, player === 1 ? "#ff8a7a" : "#ffc83d", p.head);
  if (p.ownWidth(name, p.head) + p.measure(right) + p.body * 0.5 < s.w) p.right(right, s.x + s.w, p.y + (p.head - p.body) * 0.7, ORANGE);
  p.y += Math.round(p.head * 1.2);
}

const section = (p: Letters, s: Strip, words: string): void => {
  p.own(words, s.x, p.y, ORANGE);
  p.y += p.line;
};

/** Runs `draw` once in each strip from the same height down, and goes on under the longest. */
function beside<T>(p: Letters, list: readonly T[], draw: (one: T, s: Strip) => void): void {
  const top = p.y;
  let low = top;
  const all = strips(p, Math.max(1, list.length));
  list.forEach((one, i) => {
    p.y = top;
    draw(one, all[i]);
    low = Math.max(low, p.y);
  });
  p.y = low;
}

const clear = (p: Letters): void => {
  p.ctx.clearRect(0, 0, p.w, p.h);
  p.y = Math.round(p.body * 0.1);
};

/** A wrapping's picture, as large as two lines are high; how much room it took. */
function wrapping(p: Letters, pictures: Uint8Array | null, look: number | undefined, x: number, y: number): number {
  if (!pictures || look === undefined) return 0;
  const k = Math.max(1, Math.floor((p.line * 2) / WRAP_SIDE));
  wrapRuns(pictures, look, (px, py, w, colour) => p.fill(x + px * k, y + py * k, w * k, k, colour));
  return WRAP_SIDE * k;
}

/** What the page tells the drawing: the action button's name now, the pictures once they are here. */
export interface Told {
  action: string;
  pictures: Uint8Array | null;
}

function drawBag(p: Letters, s: Strip, bag: PlayerPresents, together: boolean, { action, pictures }: Told): void {
  heading(p, s, bag.player, `${bag.slotsUsed} of ${bag.slotsMax} held`);
  if (!bag.items.length) para(p, s, "No presents held");
  const told = (it: PresentEntry): number | null => it.id ?? it.inside ?? (it.mystery ? 26 : null);
  for (const it of bag.items) {
    const id = told(it);
    if (id === null) continue;
    const top = p.y;
    const facts = PRESENTS[id];
    const inset = wrapping(p, pictures, it.look, s.x, top) + Math.round(p.body * 0.35);
    const inner: Strip = { x: s.x + inset, w: s.w - inset };
    const figure = [it.count > 1 ? `x${it.count}` : "", facts.seconds ? `${facts.seconds} s` : ""].filter(Boolean).join(", ");
    pair(p, inner, presentName(id, together), figure, LUCK[facts.luck]);
    para(
      p,
      inner,
      `${facts.luck === "good" ? "" : `${facts.luck === "bad" ? "Bad" : "Good or bad"}. `}${presentWhat(id, together, action)}`,
    );
    p.y = Math.max(p.y, top + p.line * 2) + Math.round(p.body * 0.2);
  }
  const unknown = bag.items.filter((it) => told(it) === null);
  if (!unknown.length) return;
  section(p, s, "Not known yet");
  // Only their wrappings and how many: what they can be stands under the list.
  let x = s.x;
  for (const it of unknown) {
    const words =
      pictures && it.look !== undefined
        ? it.count > 1
          ? `x${it.count}`
          : ""
        : `Wrapping ${it.wrap}${it.count > 1 ? ` x${it.count}` : ""}`;
    const wide = p.line * 2 + p.measure(words) + p.body * 0.4;
    if (x > s.x && x + wide > s.x + s.w) {
      x = s.x;
      p.y += p.line * 2;
    }
    const pic = wrapping(p, pictures, it.look, x, p.y);
    p.text(words, x + pic + p.body * 0.1, p.y + p.line * 0.6);
    x += wide;
  }
  p.y += p.line * 2;
}

/** The presents each player holds with what each does, and what the unknown ones can still be. */
export function drawPresents(p: Letters, v: MapView, told: Told): number {
  const view = v.presents!;
  const together = view.players.length > 1;
  const all: Strip = { x: 0, w: p.w };
  clear(p);
  beside(p, view.players, (bag, s) => drawBag(p, s, bag, together, told));
  p.gap(0.35);
  const u = view.unknown;
  if (u && u.good + u.bad + u.mixed > 0) {
    pair(p, all, "What it can be", `${view.knownKinds} of ${view.totalKinds} kinds known`, ORANGE, ORANGE);
    para(p, all, `Of 100, about ${u.goodOdds} are good and ${u.badOdds} bad`);
    for (const luck of ["bad", "mixed", "good"] as const)
      if (u.names[luck].length) para(p, all, `${u.names[luck].length} ${LUCK_WORD[luck]}: ${u.names[luck].join(", ")}`, LUCK[luck]);
    p.gap(0.35);
  }
  para(p, all, `The wise man names one for ${NAMING_COST} bucks. Mailboxes sell presents for ${MAIL_ORDER[0]} to ${MAIL_ORDER[1]} bucks`);
  para(p, all, `Each present you open: +${POINTS_PRESENT} points`);
  return p.y;
}

const health = (n: number): string => (n > 0 ? `+${n}` : String(n));

function drawNear(p: Letters, s: Strip, near: NearFolk[]): void {
  const danger = near.filter((n) => n.coming);
  for (const n of danger.slice(0, 2)) {
    const words = p.lines(
      `${n.name} comes from ${n.side === "up" ? "above" : n.side === "down" ? "below" : `the ${n.side}`}!`,
      s.w - p.body * 0.6,
    );
    p.fill(s.x, p.y - p.body * 0.15, s.w, words.length * p.line, "#8a1420");
    for (const line of words) {
      p.text(line, s.x + p.body * 0.3, p.y, WHITE);
      p.y += p.line;
    }
    p.gap(0.25);
  }
  if (!near.length) {
    para(p, s, "Nobody near you");
    return;
  }
  for (const n of near.slice(0, 4)) {
    const figure = n.touches ? `-${n.harm}` : "";
    pair(p, s, n.name, `${n.side}${figure && `, ${figure}`}`, n.friend ? GAIN : undefined, n.touches ? LOSS : undefined);
    if (n.touches && n.touches <= 3)
      para(p, s, n.touches === 1 ? "The next touch costs a life" : `${n.touches} touches cost a life`, LOSS, p.body * 0.6);
  }
}

function drawKind(p: Letters, s: Strip, k: FolkKind, wide: boolean): void {
  const tomatoes = k.friend ? "" : k.hits ? `${k.hits} hit${k.hits > 1 ? "s" : ""}` : "no hit";
  const colour = k.friend ? GAIN : undefined;
  if (wide) {
    const cols = [s.x + s.w * 0.8, s.x + s.w];
    if (k.harm) p.right(`-${k.harm}`, cols[0], p.y, LOSS);
    if (tomatoes) p.right(tomatoes, cols[1], p.y);
    p.own(k.name, s.x, p.y, colour);
    if (k.count > 1) p.text(` x${k.count}`, s.x + p.ownWidth(k.name), p.y);
    p.y += p.line;
  } else
    pair(
      p,
      s,
      k.name,
      [k.count > 1 ? `x${k.count}` : "", k.harm ? `-${k.harm}` : "", tomatoes].filter(Boolean).join(", "),
      colour,
      k.harm ? LOSS : undefined,
    );
  para(p, s, k.what, undefined, p.body * 0.6);
  p.gap(0.12);
}

function drawFolkList(p: Letters, s: Strip, l: LevelFolk, wide: boolean, title: string): void {
  if (wide && l.kinds.some((k) => !k.friend)) {
    p.right("Touch", s.x + s.w * 0.8, p.y, ORANGE);
    p.right("Tomato", s.x + s.w, p.y, ORANGE);
  }
  section(p, s, title);
  // The game sets a level's Earthlings down one by one in the seconds after a player arrives.
  if (!l.kinds.length) para(p, s, l.level > 1 && l.level < 26 ? "They are not here yet" : "No Earthlings live here");
  for (const k of l.kinds) drawKind(p, s, k, wide);
}

/** Who is near each player, then everyone on the level: the harm of a touch, the tomatoes it takes, what they do. */
export function drawFolk(p: Letters, v: MapView, { action }: Told): number {
  const f = v.folk!;
  const all: Strip = { x: 0, w: p.w };
  clear(p);
  beside(p, f.players, (one, s) => {
    if (f.players.length > 1) heading(p, s, one.player, levelName(one.level));
    drawNear(p, s, one.near);
  });
  p.gap(0.35);
  // What was asked for comes before the long list.
  if (f.above) {
    drawFolkList(p, all, f.above, true, "One level up");
    if (f.helpers?.length) para(p, all, `Next ones: ${f.helpers.map((h) => `${h.name} on ${levelName(h.level)}`).join(", ")}`, GAIN);
    p.gap(0.35);
  }
  if (f.levels.length > 1)
    beside(p, f.players, (one, s) => drawFolkList(p, s, f.levels.find((l) => l.level === one.level)!, false, "On this level"));
  else drawFolkList(p, all, f.levels[0], true, "On this level");
  if (f.levels.some((l) => l.kinds.some((k) => k.kind === SANTA)))
    para(p, all, `Santa: hold ${action} while you walk to sneak. He flies off when he sees or hears you`, GAIN);
  return p.y;
}

/** What each food gives, what lies on the ground already seen, and how much each player lacks. */
export function drawFood(p: Letters, v: MapView): number {
  const f = v.food!;
  const all: Strip = { x: 0, w: p.w };
  clear(p);
  beside(p, v.status!.players, (pl, s) => {
    heading(p, s, pl.player, levelName(pl.level));
    const lack = pl.maxHealth - pl.health;
    pair(p, s, "Health", `${pl.health} of ${pl.maxHealth}`, ORANGE, lack ? WHITE : GAIN);
    para(p, s, lack ? `${lack} missing` : "Full: food now is wasted", lack ? undefined : GAIN);
    const here = f.here.find((h) => h.player === pl.player)?.food ?? [];
    const value = (i: number) => f.rows.find((r) => r.names.includes(FOODS[i]))?.health ?? 0;
    const words = here.map((i) => ({ i, n: value(i) })).sort((a, b) => b.n - a.n);
    section(p, s, "Seen on this level");
    if (!words.length) para(p, s, "No food");
    for (const w of words) {
      p.right(health(w.n), s.x + s.w, p.y, w.n > 0 ? GAIN : LOSS);
      para(p, s, FOODS[w.i]);
    }
  });
  p.gap(0.4);
  section(p, all, "What food does");
  const at = Math.round(p.measure("-12") + p.body * 0.6);
  for (const r of f.rows) {
    p.text(health(r.health), 0, p.y, r.health > 0 ? GAIN : LOSS);
    para(p, { x: at, w: p.w - at }, r.names.join(", "));
  }
  p.gap(0.3);
  para(p, all, "The wizard fills your health for 1 buck, the hot tub on Level 0 for free");
  para(p, all, "Swimming takes 4 health a second after the first moments");
  return p.y;
}

/** What is left to win, in a line: where the nearest missing piece is from where the players stand. */
export function goalLine(s: StatusView): string {
  const left = s.shipTotal - s.shipFound;
  if (left <= 0) return "Every piece found: the ship is whole.";
  const here = s.players.filter((p) => s.pieceLevels.includes(p.level));
  if (here.length)
    return `A piece is on ${here.length > 1 && here[0].level !== here[1].level ? "both your levels" : levelName(here[0].level)}.`;
  const from = Math.min(...s.players.map((p) => p.level).filter((l) => l > 0), 99);
  const next = s.pieceLevels.find((l) => l > from) ?? s.pieceLevels[s.pieceLevels.length - 1];
  return `${left} to find. Next one up: ${levelName(next)}.`;
}

function drawPlayer(p: Letters, s: Strip, pl: PlayerStatus): void {
  heading(p, s, pl.player, levelName(pl.level));
  const low = pl.health * 4 <= pl.maxHealth;
  pair(p, s, "Health", `${pl.health} of ${pl.maxHealth}`, ORANGE, low ? LOSS : WHITE);
  const h = Math.round(p.body * 0.45);
  p.fill(s.x, p.y - p.body * 0.1, s.w, h, "#3a2a5c");
  p.fill(s.x, p.y - p.body * 0.1, (s.w * pl.health) / Math.max(1, pl.maxHealth), h, low ? LOSS : "#45b36b");
  p.y += h + Math.round(p.body * 0.25);
  const half = s.w / 2;
  p.text(String(pl.lives), p.own("Lives ", s.x, p.y, ORANGE), p.y, WHITE);
  p.text(String(pl.bucks), p.own("Bucks ", s.x + half, p.y, ORANGE), p.y, WHITE);
  p.y += p.line;
  pair(p, s, "Rank", `${pl.rankName}, ${pl.rank} of ${RANK_NAMES.length}`, ORANGE, WHITE);
  pair(p, s, "Points", String(pl.points), ORANGE, WHITE);
  if (pl.nextRankPoints !== null) {
    const lack = Math.max(0, pl.nextRankPoints - pl.points);
    para(p, s, `${lack} more to be a ${RANK_NAMES[pl.rank]}`);
    para(p, s, `Then health goes up to ${pl.maxHealth + 4}${rankGivesLife(pl.rank) ? ", and one more life" : ""}`, GAIN);
  } else para(p, s, "Top rank", GAIN);
  if (pl.activePresent) para(p, s, `In use: ${pl.activePresent}${pl.activeSeconds ? `, ${pl.activeSeconds} s` : ""}`);
}

const WAY_TO_ZERO = [
  "On Level 1, in the bottom left corner, an island has a hole in its middle. Drop in.",
  "Rocket skates, Icarus wings or an innertube take you over the water.",
  "There: a hot tub that fills your health, and lemonade for one more life.",
  "Walk off its edge and you land on the highest level you have reached.",
];

/** The ship, then each player: health, lives, bucks, rank, what is missing to the next and what it gives. */
export function drawStatus(p: Letters, v: MapView): number {
  const s = v.status!;
  const all: Strip = { x: 0, w: p.w };
  clear(p);
  // What was asked for comes first, where the tap is answered in sight.
  if (v.guide.zero) {
    section(p, all, "The way to Level 0");
    for (const words of WAY_TO_ZERO) para(p, all, words);
    p.gap(0.35);
  }
  pair(p, all, "Ship pieces", `${s.shipFound} of ${s.shipTotal}`, ORANGE, WHITE);
  const gap = Math.round(p.body * 0.2);
  const box = Math.floor((p.w - gap * (s.shipTotal - 1)) / s.shipTotal);
  const tall = Math.round(p.body * 1.25);
  const edge = Math.max(2, p.s.body - 1);
  const levels = s.players.map((pl) => pl.level);
  for (let i = 0; i < s.shipTotal; i++) {
    const x = i * (box + gap);
    const level = i < s.shipFound ? null : s.pieceLevels[i - s.shipFound];
    const here = level !== null && levels.includes(level);
    p.fill(x, p.y, box, tall, level === null ? "#45b36b" : here ? "#ffd76a" : "#8a5ad0");
    if (level === null) continue;
    p.fill(x + edge, p.y + edge, box - edge * 2, tall - edge * 2, "#120a2c");
    const words = String(level);
    p.text(words, x + (box - p.measure(words)) / 2, p.y + tall * 0.24, here ? "#ffd76a" : WHITE);
  }
  p.y += tall + Math.round(p.body * 0.3);
  para(p, all, goalLine(s));
  p.gap(0.35);
  beside(p, s.players, (pl, strip) => drawPlayer(p, strip, pl));
  p.gap(0.3);
  if (s.players.some((pl) => pl.nextRankPoints !== null))
    para(p, all, `Points: +${POINTS_GROUND} for each new part of a map, +${POINTS_PRESENT} for each present opened`, ORANGE);
  return p.y;
}

/** The land's colours; unseen land is the darkest. */
const COLOUR: Record<number, string> = {
  [LAND.space]: "#232a56",
  [LAND.grass]: "#3f9a3c",
  [LAND.sand]: "#e0a03c",
  [LAND.road]: "#a9a9b4",
  [LAND.rim]: "#7a4a2c",
  [LAND.water]: "#2b62d3",
};
const UNSEEN = "#07060f";
const MARK: Record<MarkKind, { colour: string; words: string }> = {
  lift: { colour: "#ffffff", words: "Lift" },
  present: { colour: "#ff5ad0", words: "Present" },
  buck: { colour: "#b6ff5a", words: "Buck" },
  food: { colour: "#8be9a0", words: "Good food" },
  bad: { colour: "#b08a5a", words: "Bad food" },
  tree: { colour: "#0e4a1c", words: "Tree" },
  cactus: { colour: "#d0ff20", words: "Cactus: hurts" },
  piece: { colour: "#ffd76a", words: "Ship piece" },
  hole: { colour: "#000000", words: "To Level 0" },
  foe: { colour: "#ff3b30", words: "Earthling" },
  friend: { colour: "#40e0ff", words: "Helper" },
};
const HIDDEN = "#ffd76a";

const rgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

/** The level's land as small squares, four bytes each (red, green, blue, opaque). */
export function landPixels(look: LookView, shapes: Uint8Array | null): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(PLAN_W * PLAN_H * 4);
  const palette = Object.fromEntries(Object.entries(COLOUR).map(([k, v]) => [k, rgb(v)]));
  const unseen = rgb(UNSEEN);
  for (let i = 0; i < MAP_CELLS; i++) {
    const code = look.land.charCodeAt(i);
    const x0 = (i % MAP_COLS) * FINE_W;
    const y0 = Math.floor(i / MAP_COLS) * FINE_H;
    for (let y = 0; y < FINE_H; y++)
      for (let x = 0; x < FINE_W; x++) {
        const c = code >= 0x100 && shapes ? palette[fineLand(shapes, code - 0x100, x, y)] : unseen;
        const o = ((y0 + y) * PLAN_W + x0 + x) * 4;
        out[o] = c[0];
        out[o + 1] = c[1];
        out[o + 2] = c[2];
        out[o + 3] = 255;
      }
  }
  return out;
}

/** Where a place lies on the canvas: `cell` canvas pixels are half a map square wide and one high. */
export interface MapAt {
  left: number;
  top: number;
  cell: number;
}
const place = (at: MapAt, x: number, y: number): [number, number] => [at.left + (x / 64 - 2) * at.cell, at.top + (y / 64 - 1) * at.cell];

function disc(p: Letters, x: number, y: number, r: number, fill: string, edge: string): void {
  const { ctx } = p;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.25);
  ctx.strokeStyle = edge;
  ctx.stroke();
}

function drawMarkAt(p: Letters, kind: MarkKind, x: number, y: number, side: number): void {
  const { colour } = MARK[kind];
  const half = side / 2;
  if (kind === "foe" || kind === "friend") {
    disc(p, x, y, half * 0.8, colour, "#000000");
    return;
  }
  if (kind === "tree" || kind === "cactus") {
    p.fill(x - half * 0.5, y - half * 0.9, half, side * 0.75, colour);
    p.fill(x - half * 0.15, y + half * 0.55, half * 0.3, half * 0.5, "#4a2a10");
    return;
  }
  const small = kind === "buck" || kind === "food" || kind === "bad";
  const h = small ? half * 0.6 : kind === "piece" || kind === "lift" ? half * 1.3 : half;
  const e = Math.max(2, Math.round(side * 0.12));
  p.fill(x - h - e, y - h - e, (h + e) * 2, (h + e) * 2, kind === "hole" ? "#ffd76a" : "#000000");
  p.fill(x - h, y - h, h * 2, h * 2, colour);
  if (kind === "present") {
    // A ribbon, so that a present is told from the rest without its colour.
    p.fill(x - e / 2, y - h, e, h * 2, "#ffffff");
    p.fill(x - h, y - e / 2, h * 2, e, "#ffffff");
  } else if (kind === "lift") {
    p.fill(x - e / 2, y - h * 0.7, e, h * 1.4, "#1c4ad0");
    p.fill(x - h * 0.45, y - h * 0.45, h * 0.9, e, "#1c4ad0");
  }
}

/** Marks and players over the land already drawn, `room` canvas pixels wide. */
export function drawMarks(p: Letters, v: MapView, at: MapAt, room: number): void {
  const look = v.look!;
  const side = Math.max(p.body * 0.4, Math.min(p.body * 0.9, at.cell * 0.55));
  const within = (x: number, y: number) => x > 0 && y > 0 && x < room && y < p.h;
  for (const i of look.hidden ?? []) {
    const x = at.left + (i % MAP_COLS) * 2 * at.cell;
    const y = at.top + Math.floor(i / MAP_COLS) * at.cell;
    const e = Math.max(2, Math.round(at.cell * 0.1));
    if (x + at.cell * 2 > room) continue;
    p.fill(x + e, y + e, at.cell * 2 - e * 2, e, HIDDEN);
    p.fill(x + e, y + at.cell - e * 2, at.cell * 2 - e * 2, e, HIDDEN);
    p.fill(x + e, y + e, e, at.cell - e * 2, HIDDEN);
    p.fill(x + at.cell * 2 - e * 2, y + e, e, at.cell - e * 2, HIDDEN);
  }
  const order: MarkKind[] = ["tree", "cactus", "bad", "food", "buck", "present", "lift", "hole", "friend", "foe", "piece"];
  for (const kind of order)
    for (const m of look.marks as Mark[]) {
      if (m.kind !== kind) continue;
      const [x, y] = place(at, m.x, m.y);
      if (within(x, y)) drawMarkAt(p, kind, x, y, side);
    }
  const two = Boolean(v.p1 && v.p2);
  for (const [m, n, fill, edge] of [
    [v.p2, "2", "#ffc83d", "#1b1407"],
    [v.p1, "1", "#ff4d4d", "#ffffff"],
  ] as const) {
    if (!m || m.level !== look.level) continue;
    const x = at.left + m.x * 2 * at.cell;
    const y = at.top + m.y * at.cell;
    if (!within(x, y)) continue;
    const r = side * (two ? 0.85 : 0.6);
    disc(p, x, y, r, fill, edge);
    if (two) p.text(n, x - p.measure(n, r * 1.5) / 2, y - r * 0.52, "#000000", r * 1.5);
  }
}

/** What the marks on this map are, down the strip beside it. Only those on it are told. */
export function drawKey(p: Letters, v: MapView, s: Strip): void {
  const look = v.look!;
  const on = new Set(look.marks.map((m) => m.kind));
  const side = p.body * 0.75;
  p.y = Math.round(p.body * 0.1);
  const row = (words: string, draw: (x: number, y: number) => void) => {
    if (p.y + p.line > p.h) return;
    draw(s.x + side * 0.7, p.y + p.body * 0.36);
    para(p, s, words, WHITE, side * 1.7);
    p.gap(0.16);
  };
  if (v.p1?.level === look.level) row("ToeJam", (x, y) => disc(p, x, y, side * 0.5, "#ff4d4d", "#ffffff"));
  if (v.p2?.level === look.level) row("Earl", (x, y) => disc(p, x, y, side * 0.5, "#ffc83d", "#1b1407"));
  for (const kind of ["lift", "piece", "hole", "present", "buck", "food", "bad", "foe", "friend", "cactus", "tree"] as const)
    if (on.has(kind)) row(MARK[kind].words, (x, y) => drawMarkAt(p, kind, x, y, side * (kind === "lift" || kind === "piece" ? 0.75 : 1)));
  if (look.hidden?.length)
    row("Hidden path", (x, y) => {
      p.fill(x - side * 0.6, y - side * 0.4, side * 1.2, side * 0.8, HIDDEN);
      p.fill(x - side * 0.45, y - side * 0.25, side * 0.9, side * 0.5, UNSEEN);
    });
}

/** How wide the strip for the key is; none where the map is too narrow for it. */
export const keyWidth = (p: Letters): number => (p.w > p.h * 1.15 && p.w > p.body * 22 ? Math.round(p.body * 7.6) : 0);

/** The line over the map. */
export function mapTitle(v: MapView): string {
  const look = v.look?.level ?? v.level ?? 1;
  if (look !== v.level) return `${levelName(look)}, you are on ${v.level}`;
  return `${levelName(look)}${v.p2 && v.p1 && v.p2.level !== v.level ? `, Earl on ${v.p2.level}` : ""}`;
}
