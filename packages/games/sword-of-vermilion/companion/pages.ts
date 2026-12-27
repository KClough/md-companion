// The pages drawn letter by letter on a canvas, in the look the panels wear: the goal, the fight, the
// list beside a cave's map and the land with its towns. Everything a player reads here is the size of the
// rows (Size 4 on a handheld's second screen) and never fainter than the rest. Pure drawing.

import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { GAIN, LOSS, plainScales } from "../../shared/comparetable.ts";
import type { Scales } from "../../shared/comparetable.ts";
import type { Sign } from "../atlas.ts";
import type { FightView } from "../compare.ts";
import type { LandView, PartyView } from "../panels.ts";
import type { StoryView } from "../story.ts";
import { WORLD_H, WORLD_W } from "../world.ts";

export const GOLD = "#ffd76a";
export const SKY = "#8fd0ff";
/** Marks on the maps. */
export const SIGN_COLOUR: Record<Sign["kind"], string> = { out: SKY, stairs: "#c9b3ff", door: "#ff9f6a", chest: GOLD, seek: GOLD };

/** Writes and fills on a canvas, in its own pixels. `y` is where the next line goes. */
export class Pen {
  y = 0;
  readonly ctx: CanvasRenderingContext2D;
  readonly w: number;
  readonly h: number;
  readonly s: Scales;
  readonly family: string;
  readonly colour: string;
  constructor(ctx: CanvasRenderingContext2D, w: number, h: number, s: Scales, family: string, colour: string) {
    this.ctx = ctx;
    this.w = w;
    this.h = h;
    this.s = s;
    this.family = family;
    this.colour = colour;
  }
  /** A line's letters, and its height with the room under it. */
  get body(): number {
    return this.s.body * 10;
  }
  get head(): number {
    return this.s.head * 10;
  }
  get line(): number {
    return Math.round(this.body * 1.14);
  }
  measure(words: string, px = this.body): number {
    this.ctx.font = `${px}px ${this.family}`;
    return this.ctx.measureText(words).width;
  }
  text(words: string, x: number, y: number, colour = this.colour, px = this.body): number {
    const width = this.measure(words, px);
    this.ctx.fillStyle = colour;
    this.ctx.textAlign = "left";
    this.ctx.textBaseline = "alphabetic";
    this.ctx.fillText(words, Math.round(x), Math.round(y + px * 0.7));
    return x + width;
  }
  right(words: string, x: number, y: number, colour = this.colour): void {
    this.text(words, x - this.measure(words), y, colour);
  }
  fill(x: number, y: number, w: number, h: number, colour: string): void {
    this.ctx.fillStyle = colour;
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  lines(words: string, width: number, px = this.body): string[] {
    const out: string[] = [];
    for (const word of words.split(" ")) {
      const last = out.at(-1);
      if (last !== undefined && this.measure(`${last} ${word}`, px) <= width) out[out.length - 1] = `${last} ${word}`;
      else out.push(word);
    }
    return out;
  }
  /** Words on as many lines as they take, from `x` on; false, and nothing drawn, when they do not fit above `floor`. */
  para(words: string, o: { x?: number; w?: number; colour?: string; px?: number; floor?: number } = {}): boolean {
    const px = o.px ?? this.body;
    const x = o.x ?? 0;
    const lines = this.lines(words, (o.w ?? this.w) - x, px);
    if (this.y + lines.length * px * 1.14 > (o.floor ?? this.h) + px * 0.3) return false;
    for (const line of lines) {
      this.text(line, x, this.y, o.colour, px);
      this.y += Math.round(px * 1.14);
    }
    return true;
  }
  /** The same canvas with letters a Size smaller, or null when they would be too small to read. */
  smaller(): Pen | null {
    const step = (k: number) => Math.max(2, k - 1);
    if (this.s.body <= 2) return null;
    return new Pen(this.ctx, this.w, this.h, { ...this.s, body: step(this.s.body), head: step(this.s.head) }, this.family, this.colour);
  }
  gap(share = 0.4): void {
    this.y += Math.round(this.body * share);
  }
}

/** Gives the canvas the pixels of the room it has on the page, and a pen in the look `root` wears. */
export function penFor(root: HTMLElement, canvas: HTMLCanvasElement, size: PanelSize): Pen | null {
  const dpr = globalThis.devicePixelRatio || 1;
  const room = canvas.getBoundingClientRect();
  canvas.width = Math.max(64, Math.floor(room.width * dpr));
  canvas.height = Math.max(64, Math.floor(room.height * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const css = getComputedStyle(root);
  const worn = (root.closest<HTMLElement>(".pp-surface") ?? root).dataset.gsScale?.split(",").map(Number);
  const plain = plainScales(size.mm * dpr);
  const on = worn?.length === 2 && css.fontFamily.includes("window-");
  return new Pen(ctx, canvas.width, canvas.height, on ? { ...plain, body: worn[0]!, head: worn[1]! } : plain, css.fontFamily, css.color);
}

const n = (v: number) => v.toLocaleString("en");

/** The next goal; how to get there, the rings and what is worth a detour. False when a line of the goal found no room. */
export function drawGoals(p: Pen, v: StoryView, how: boolean): boolean {
  p.ctx.clearRect(0, 0, p.w, p.h);
  p.y = 0;
  const rings = v.rings.length ? `Rings of good, ${v.rings.length} of 8: ${v.rings.join(", ")}` : "Rings of good: none yet";
  const foot = p.h - p.lines(rings, p.w).length * p.line;
  let whole = true;
  p.para("Next", { colour: GOLD });
  p.para(v.aim, { px: p.head });
  p.gap();
  if (!how) whole = p.para("Tap Show how for where to look, who to ask and what to bring.", { floor: foot });
  else {
    for (const line of v.how) {
      if (p.para(line, { x: p.body * 0.7, floor: foot })) p.gap(0.25);
      else whole = false;
    }
    p.gap(0.2);
    if (v.extras.length && p.y + p.line * 2 < foot) {
      p.para("Worth a detour", { colour: GOLD });
      for (const e of v.extras) {
        const from = p.y;
        const tall = [e.aim, ...e.how].reduce((sum, words) => sum + p.lines(words, p.w - p.body * 0.7).length, 0) * p.line;
        // A detour is told whole or by its name alone.
        if (from + tall <= foot) {
          p.para(e.aim, { colour: SKY });
          for (const words of e.how) p.para(words, { x: p.body * 0.7 });
          p.gap(0.2);
        } else if (!p.para(e.aim, { colour: SKY, floor: foot })) break;
      }
    }
  }
  p.y = foot;
  p.para(rings, { colour: GOLD, floor: p.h });
  return whole;
}

function bar(p: Pen, x: number, y: number, w: number, share: number, colour: string): void {
  const h = Math.round(p.body * 0.75);
  p.fill(x, y, w, h, "#2a2f45");
  p.fill(x, y, Math.max(share > 0 ? p.s.body : 0, w * Math.min(1, share)), h, colour);
}
const many = (count: number, one: string) => `${n(count)} ${one}${count === 1 ? "" : "s"}`;

/** The fight now, or the foes of this stretch: their strength against yours. False when it ran past the foot. */
export function drawFight(p: Pen, v: FightView, party: PartyView): boolean {
  p.ctx.clearRect(0, 0, p.w, p.h);
  p.y = 0;
  const half = p.w / 2 + p.body * 0.5;
  const low = v.hp * 4 <= v.maxHp;
  const x = p.text("HP ", 0, 0, GOLD);
  const end = p.text(`${v.hp} / ${v.maxHp}`, x, 0, low ? LOSS : p.colour);
  const mp = p.text("MP ", Math.max(half, end + p.body), 0, GOLD);
  p.text(`${v.mp} / ${v.maxMp}`, mp, 0);
  p.y = Math.round(p.line * 1.25);
  if (!v.now) {
    return drawAround(p, v, party);
  }
  const f = v.foe!;
  p.para(v.standing.length > 1 && !v.boss ? `${f.name}, ${v.standing.length} left` : f.name, { px: p.head });
  p.gap(0.2);
  const two = v.standing.length > 1;
  const wide = two ? p.w / 2 - p.body * 0.5 : p.w;
  const rows = two ? Math.ceil(v.standing.length / 2) : v.standing.length;
  const figures = p.measure(n(f.hp)) + p.body * 0.4;
  v.standing.forEach((hp, i) => {
    const bx = two && i % 2 ? half : 0;
    const by = p.y + Math.floor(i / 2) * p.line;
    bar(p, bx, by, wide - figures, f.hp ? hp / f.hp : 0, "#ff7a5c");
    p.right(n(hp), bx + wide, by);
  });
  p.y += rows * p.line;
  p.gap(0.4);
  if (v.boss && !v.standing.length) p.para("How much strength is left cannot be read.");
  if (f.hits === null) p.para("You wear no sword: you cannot strike", { colour: LOSS });
  else if (f.hp)
    p.para(`Your sword fells ${v.boss && two ? "each half" : "one"} in ${v.boss ? "about " : ""}${many(f.hits, "hit")} from full`);
  const stand = Math.ceil(v.hp / f.takes);
  p.para(`Its hit takes ${n(f.takes)} HP: ${stand <= 1 ? "the next one fells you" : `you fall at hit ${n(stand)}`}`, {
    colour: stand <= 3 ? LOSS : p.colour,
  });
  if (!v.boss) p.para(`Each gives ${n(f.exp)} experience and ${n(f.kims)} kims`);
  if (v.cursed) p.para("No spell works while you wear a cursed piece", { colour: LOSS });
  if (!v.spells.length || v.cursed) return p.y <= p.h;
  p.gap(0.4);
  const cols = [p.w * 0.25, p.w * 0.44, p.w * 0.82];
  p.text("Spell", 0, p.y, GOLD);
  p.text("Harm", cols[0]!, p.y, GOLD);
  p.text("MP", cols[2]!, p.y, GOLD);
  p.y += p.line;
  for (const s of v.spells) {
    if (p.y + p.body * 0.8 > p.h) return false;
    const colour = s.resisted ? LOSS : p.colour;
    p.text(s.name, 0, p.y, s.readied ? GAIN : colour);
    p.text(n(s.damage), cols[0]!, p.y, colour);
    p.text(s.resisted ? "it resists" : s.what, cols[1]!, p.y, colour);
    p.text(`${s.mp}${s.short ? " short" : ""}`, cols[2]!, p.y, s.short ? LOSS : colour);
    p.y += p.line;
  }
  return true;
}

function drawAround(p: Pen, v: FightView, party: PartyView): boolean {
  if (!v.around.length) {
    return p.para("Foes are told on the road, in caves and in a fight.");
  }
  p.para("Foes on this stretch", { px: p.head });
  p.gap(0.3);
  // Name, HP, hits to fell it, what its hit takes, experience, kims.
  const cells = v.around.map((f) => [f.name, n(f.hp), f.hits === null ? "none" : n(f.hits), n(f.takes), n(f.exp), n(f.kims)]);
  const heads = ["", "HP", "Hits", "Takes", "Exp", "Kims"];
  const wide = heads.map((h, i) => Math.max(p.measure(h), ...cells.map((c) => p.measure(c[i]!))));
  const spare = Math.max(p.body * 0.4, (p.w - wide.reduce((a, b) => a + b, 0)) / (heads.length - 1));
  const ends: number[] = [];
  for (const [i, w] of wide.entries()) ends.push((ends[i - 1] ?? 0) + (i ? spare : 0) + w);
  heads.forEach((h, i) => {
    if (i) p.right(h, ends[i]!, p.y, GOLD);
  });
  p.y += Math.round(p.line * 1.1);
  cells.forEach((row, r) => {
    const danger = v.around[r]!.takes * 4 >= v.hp;
    row.forEach((words, i) => {
      if (!i) p.text(words, 0, p.y);
      else p.right(words, ends[i]!, p.y, i === 3 && danger ? LOSS : p.colour);
    });
    p.y += Math.round(p.line * 1.1);
  });
  p.gap();
  p.para("Hits: of your sword to fell one. Takes: HP a hit costs you in this armour.");
  if (party.sword === null) p.para("You wear no sword", { colour: LOSS });
  return p.y <= p.h && (ends.at(-1) ?? 0) <= p.w + 1;
}

/** The list beside a map: every mark that stands on it and what it is. */
export function drawSigns(p: Pen, x: number, y: number, w: number, signs: Sign[]): void {
  p.y = y;
  const box = Math.round(p.body * 1.05);
  const seen = new Set<string>();
  for (const s of signs) {
    const words = s.words;
    // Ways out, and stairs to the same floor, are told once.
    if (seen.has(words) && s.kind !== "chest") continue;
    seen.add(words);
    const lines = p.lines(words, w - box * 1.4);
    if (p.y + lines.length * p.line > p.h) return;
    drawMark(p, x, p.y, box, s);
    for (const line of lines) {
      p.text(line, x + box * 1.4, p.y + p.body * 0.15);
      p.y += p.line;
    }
    p.gap(0.25);
  }
  const side = signs.find((s) => s.kind === "chest");
  if (side) p.para("(west): stand on the mark, face west", { x, w: x + w });
}
/** A mark in its square. */
export function drawMark(p: Pen, x: number, y: number, box: number, s: Sign): void {
  p.fill(x, y, box, box, "#000000");
  p.fill(x + 2, y + 2, box - 4, box - 4, SIGN_COLOUR[s.kind]);
  // Two figures side by side in whole steps of the letters, so that they stay sharp.
  const px = Math.max(10, Math.floor((box * (s.mark.length > 1 ? 0.6 : 0.85)) / 10) * 10);
  if (s.mark) p.text(s.mark, x + (box - p.measure(s.mark, px) + px * 0.1) / 2, y + (box - px * 0.7) / 2, "#000000", px);
}

/** Writes names of places on a map: under each, or over it where another name or the foot is in the way, never past the edge. */
export function placer(p: Pen, left: number, top: number, width: number, height: number, cell: number, off: number) {
  const taken: [number, number, number][] = [];
  return (words: string, x: number, y: number, colour: string) => {
    const w = p.measure(words);
    const lx = Math.min(left + width - w - 4, Math.max(left + 4, left + (x + 0.5) * cell - w / 2));
    const middle = top + (y + 0.5) * cell;
    const free = (at: number) =>
      at > top && at + p.body <= top + height && !taken.some(([tx, ty, tw]) => lx < tx + tw && tx < lx + w && Math.abs(at - ty) < p.body);
    const [under, over] = [middle + off, middle - off - p.body];
    const ly = [under, over, over - p.body, under + p.body].find(free) ?? under;
    taken.push([lx, ly, w]);
    p.fill(lx - 4, ly - 4, w + 6, p.body * 0.95, "#000000");
    p.text(words, lx, ly, colour);
  };
}

/** The whole land, the towns by name, the hero and where the story leads. */
export function drawLand(p: Pen, v: LandView, rows: string[], colours: Record<string, string>, unseen: string): void {
  const cell = Math.min(p.w / WORLD_W, (p.h - p.line) / WORLD_H);
  const [left, top] = [(p.w - cell * WORLD_W) / 2, 0];
  p.fill(0, 0, p.w, p.h, "#000000");
  p.fill(left, top, cell * WORLD_W, cell * WORLD_H, unseen);
  for (let r = 0; r < WORLD_H; r++) {
    const y0 = Math.floor(top + r * cell);
    const y1 = Math.floor(top + (r + 1) * cell);
    const row = rows[r]!;
    for (let c = 0; c < WORLD_W; ) {
      let e = c + 1;
      while (e < WORLD_W && row[e] === row[c]) e++;
      const colour = colours[row[c]!];
      const x0 = Math.floor(left + c * cell);
      if (colour) p.fill(x0, y0, Math.floor(left + e * cell) - x0, y1 - y0, colour);
      c = e;
    }
  }
  const dot = (x: number, y: number, size: number, colour: string) => {
    const [px, py] = [left + (x + 0.5) * cell - size / 2, top + (y + 0.5) * cell - size / 2];
    p.fill(px - 3, py - 3, size + 6, size + 6, "#000000");
    p.fill(px, py, size, size, colour);
  };
  const size = Math.round(p.body * 0.4);
  const label = placer(p, left, top, cell * WORLD_W, cell * WORLD_H, cell, size * 0.8);
  for (const t of v.towns) dot(t.x, t.y, size, t.been ? "#ffffff" : "#b9bfd6");
  if (v.goal) {
    dot(v.goal.x, v.goal.y, size * 1.5, GOLD);
    label(v.goal.name, v.goal.x, v.goal.y, GOLD);
  }
  for (const t of v.towns) if (t.name !== v.goal?.name) label(t.name, t.x, t.y, t.been ? "#ffffff" : "#c9cfe6");
  if (v.hero) dot(v.hero.x, v.hero.y, size, "#ff5a4a");
  const y = p.h - p.line + p.body * 0.2;
  let x = p.text("Red: you", 0, y, "#ff8a7a") + p.body;
  x = p.text("White: a town you know", x, y, "#ffffff") + p.body;
  if (v.goal) p.text("Gold: next", x, y, GOLD);
}
