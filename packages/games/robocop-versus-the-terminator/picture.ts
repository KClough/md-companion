// What the Weapons page shows, drawn pixel by pixel in our own letters, so that what a test draws is what a player
// sees: health and lives; the two guns, or all eight side by side; the gun that lies in the picture. Pure.
import { type Box, packed, type Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import { type Gun, MARK, type Status } from "./status.ts";

const BACK = 0x10131c;
const WHITE = 0xffffff;
const SOFT = 0xcfe0ff;
const BLUE = 0x9fd0ff;
const GOLD = 0xffd27a;
const GREEN = 0x6dff9a;
const RED = 0xff9a7a;
const BAR = 0x263a66;

/** The letters' sizes for a layout unit in device pixels: words, and names and figures. */
export const sizes = (unit: number) => ({ word: Math.max(1, Math.round(unit * 0.5)), head: Math.max(1, Math.round(unit * 0.8)) });
const tenth = (n: number): string => (n >= 10 ? String(Math.round(n)) : String(n));

class Page {
  readonly s: Sheet;
  readonly unit: number;
  readonly word: number;
  readonly head: number;
  constructor(s: Sheet, unit: number) {
    this.s = s;
    this.unit = unit;
    ({ word: this.word, head: this.head } = sizes(unit));
  }
  /** Words from `x`, smaller where they would be wider than `wide`; `side` 1 ends them at `x`, 0.5 centres them on it. */
  words(text: string, x: number, y: number, k: number, rgb: number, wide = Infinity, side = 0): void {
    while (k > 1 && closeWidth(text) * k > wide) k--;
    this.s.close(text, Math.round(x - closeWidth(text) * k * side), Math.round(y), k, rgb);
  }
  /** A gun's mark, its middle at a place. */
  mark(pixels: Uint32Array, x: number, y: number, size: number): void {
    const k = Math.max(1, Math.floor(size / MARK));
    const [left, top] = [Math.round(x - (k * MARK) / 2), Math.round(y - (k * MARK) / 2)];
    for (let i = 0; i < pixels.length; i++) {
      const rgb = pixels[i];
      if (rgb) this.s.fill(left + (i % MARK) * k, top + Math.floor(i / MARK) * k, k, k, rgb & 0xffffff);
    }
  }
  box(b: Box, back: number, rim: number): void {
    this.s.fill(b.x, b.y, b.w, b.h, back);
    this.s.frame(b, Math.max(2, Math.round(this.unit * 0.35)), rim);
  }
}

function card(p: Page, b: Box, g: Gun, mark: Uint32Array, tag: string, inHand: boolean): void {
  p.box(b, inHand ? 0x33240a : 0x0d1730, inHand ? 0xf4b13e : 0x4a6cb0);
  const { unit, word, head } = p;
  const inner = 2 * unit;
  const size = Math.min(b.h * 0.42, 15 * unit);
  const low = GLYPH_H * (word + head) + 3.4 * unit;
  p.mark(mark, b.x + inner + size / 2, b.y + (b.h - low) / 2, size);
  const left = b.x + inner + size + 1.5 * unit;
  const wide = b.x + b.w - inner - left;
  const top = b.y + (b.h - low - GLYPH_H * (word + head) - 2 * unit) / 2;
  p.words(g.name, left, top, head, WHITE, wide * 0.45);
  p.words(tag, b.x + b.w - inner, top + (GLYPH_H * (head - word)) / 2, word, inHand ? GOLD : BLUE, wide * 0.5, 1);
  p.words(g.does, left, top + GLYPH_H * head + 2 * unit, word, SOFT, wide);
  const third = (b.w - 2 * inner) / 3;
  const figures: [string, string][] = [
    ["Hit", g.balls > 1 ? `${g.hit} each` : String(g.hit)],
    ["Shots a second", tenth(g.speed)],
    ["Damage a second", tenth(g.damage)],
  ];
  const y = b.y + b.h - low;
  figures.forEach(([name, value], i) => {
    const x = b.x + inner + third * (i + 0.5);
    p.words(name, x, y, word, SOFT, third - unit, 0.5);
    p.words(value, x, y + GLYPH_H * word + 1.6 * unit, head, WHITE, third - unit, 0.5);
  });
}

function list(p: Page, b: Box, all: readonly Gun[], marks: readonly Uint32Array[], game: Status): void {
  const { unit, word } = p;
  const row = b.h / (all.length + 1.1);
  const at = [b.x + b.w * 0.56, b.x + b.w * 0.76, b.x + b.w - unit];
  const place = (line: number): number => b.y + row * (line + 0.1) + (row - GLYPH_H * word) / 2;
  ["Hit", "Shots", "Damage"].forEach((name, i) => {
    p.words(name, at[i], b.y, word, BLUE, b.w * 0.2, 1);
    if (i) p.words("a second", at[i], b.y + (GLYPH_H + 2) * word, word, BLUE, b.w * 0.2, 1);
  });
  all.forEach((g, i) => {
    const mine = g.id === game.hand.id ? GOLD : g.id === game.other.id ? BLUE : WHITE;
    if (mine !== WHITE) p.box({ x: b.x, y: Math.round(b.y + row * (i + 1.1)), w: b.w, h: Math.floor(row) }, 0x0d1730, mine);
    p.mark(marks[g.id], b.x + 4.5 * unit, b.y + row * (i + 1.6), Math.min(row * 0.8, 7 * unit));
    p.words(g.name, b.x + 9 * unit, place(i + 1), word, mine, b.w * 0.36);
    [g.balls > 1 ? `${g.balls} x ${g.hit}` : String(g.hit), tenth(g.speed), tenth(g.damage)].forEach((value, n) => {
      p.words(value, at[n], place(i + 1), word, mine, b.w * 0.18, 1);
    });
  });
}

/** Draws the page and gives the place of its one button: all the guns, or back to the two. */
export function draw(sheet: Sheet, game: Status, all: readonly Gun[] | null, marks: readonly Uint32Array[], unit: number): Box {
  const p = new Page(sheet, unit);
  const { word, head } = p;
  sheet.px.fill(packed(BACK));
  const pad = Math.round(1.5 * unit);
  const [w, h] = [sheet.w - 2 * pad, sheet.h - 2 * pad];
  // Health and lives.
  const line = GLYPH_H * head;
  const small = pad + (GLYPH_H * (head - word)) / 2;
  const low = game.health * 4 <= game.full;
  const lives = `Lives ${game.lives}`;
  const count = `${game.health} of ${game.full}`;
  p.words("Health", pad, small, word, WHITE);
  const from = pad + closeWidth("Health") * word + 1.5 * unit;
  const livesAt = pad + w - closeWidth(lives) * word;
  const countAt = livesAt - 3 * unit - closeWidth(count) * word;
  p.words(count, countAt, small, word, low ? RED : WHITE);
  p.words(lives, livesAt, small, word, GOLD);
  const bar = countAt - 1.5 * unit - from;
  sheet.fill(from, pad, bar, line, BAR);
  sheet.fill(from, pad, (bar * game.health) / game.full, line, low ? 0xff5a3c : 0xf4b13e);
  // The foot: what is worth knowing, and the button.
  const foot = Math.round(12.5 * unit);
  const text = all ? "Your two guns" : "All eight guns";
  const wide = Math.min(Math.round(closeWidth(text) * word + 4 * unit), w >> 1);
  const button = { x: pad + w - wide, y: pad + h - foot, w: wide, h: foot };
  p.box(button, all ? 0x5a3f0c : 0x1d3f7a, all ? GOLD : BLUE);
  p.words(text, button.x + wide / 2, button.y + (foot - GLYPH_H * word) / 2, word, WHITE, wide - 2 * unit, 0.5);
  const tip = w - wide - 2 * unit;
  p.words("A lost life takes the gun in hand.", pad, button.y + 1.2 * unit, word, SOFT, tip);
  p.words("Each new press of fire shoots at once.", pad, button.y + foot - 1.2 * unit - GLYPH_H * word, word, SOFT, tip);
  // The gun in the picture, against the one it would replace.
  let end = button.y - pad;
  if (game.near) {
    const { near, other } = game;
    const b = { x: pad, y: end - 9 * unit, w, h: 9 * unit };
    const colour = near.damage > other.damage ? GREEN : near.damage < other.damage ? RED : WHITE;
    p.box(b, 0x0c2a18, colour);
    p.mark(marks[near.id], b.x + 5.5 * unit, b.y + b.h / 2, 7.5 * unit);
    const y = b.y + (b.h - GLYPH_H * word) / 2;
    p.words(`${near.name} for ${other.name}`, b.x + 10.5 * unit, y, word, WHITE, w * 0.42);
    p.words(`Damage ${tenth(other.damage)} to ${tenth(near.damage)}`, b.x + b.w - 2 * unit, y, word, colour, w * 0.4, 1);
    end = b.y - pad;
  }
  const y = pad + line + pad;
  const room = { x: pad, y, w, h: end - y };
  if (all) list(p, room, all, marks, game);
  else {
    const each = Math.floor((room.h - pad) / 2);
    card(p, { ...room, h: each }, game.hand, marks[game.hand.id], "In hand", true);
    card(p, { ...room, y: y + each + pad, h: each }, game.other, marks[game.other.id], "A new gun replaces it", false);
  }
  return button;
}
