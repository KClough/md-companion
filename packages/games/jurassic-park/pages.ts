// The Weapons and Raptor pages as plain pixels, and the Map page's marks. Pure: a test or a tool sees what the player sees.
import { packed, type Box, type Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import { charge, DINOSAURS, needed, STUN_GUN, WEAPON_NAMES } from "./dinosaurs.ts";
import type { Place } from "./level.ts";
import { BAR } from "./memory.ts";
import type { RaptorView, Weapons } from "./panels.ts";
import type { Picture, Pictures } from "./pictures.ts";

const BACK = 0x0c0f0b;
const BOX = 0x1b231a;
const LINE = 0x47593f;
const TEXT = 0xffffff;
const CHOSEN = 0xffd21e;
const CHOSEN_BOX = 0x4a3c00;
const HERE = 0x2c4a63;
const DOWN = 0x1d5a2f;
const LOW = 0xff9a5a;
const GOOD = 0x79e08a;
const WARN = 0xffa040;

/** A picture `k` times its size, its top left at `x`, `y`; `dark` takes half its light away. */
export function stamp(s: Sheet, p: Picture, colours: readonly number[], x: number, y: number, k: number, dark = false): void {
  const rgb = colours.map((c) => (dark ? (c >> 1) & 0x7f7f7f : c));
  // Whole steps of the page's pixels: with `k` under 1 some of the picture's own are left out.
  const [w, h] = [Math.round(p.w * k), Math.round(p.h * k)];
  for (let row = 0; row < h; row++) {
    const to = Math.round(y) + row;
    if (to < 0 || to >= s.h) continue;
    const from = Math.floor(row / k) * p.w;
    for (let col = 0; col < w; col++) {
      const at = Math.round(x) + col;
      const c = p.px[from + Math.floor(col / k)];
      if (c && at >= 0 && at < s.w) s.px[to * s.w + at] = packed(rgb[c]);
    }
  }
}

/** Letters: device pixels a letter pixel for a height of about Size 4 on the handheld's second screen. */
const letters = (unit: number): number => Math.max(1, Math.round(unit * 0.52));

const TRIKE = DINOSAURS.findIndex((d) => d.kind === 6);

export interface WeaponLayout {
  /** Device pixels a letter pixel for words, and for counts. */
  word: number;
  count: number;
  title: Box;
  /** By weapon: the whole column takes the tap, the head shows the weapon. */
  columns: Box[];
  heads: Box[];
  rows: Box[];
  foot: Box;
}

/** `unit` is a layout unit in device pixels, about 8 on the handheld's lower screen. */
export function weaponLayout(w: number, h: number, unit: number): WeaponLayout {
  const pad = Math.max(2, Math.round(unit * 0.75));
  const named = Math.max(...DINOSAURS.map((d) => closeWidth(d.name)));
  const widest = Math.max(closeWidth("Stuns"), 1) + 4;
  // The name, a picture beside it, and seven columns that hold a word.
  let word = letters(unit);
  while (word > 1 && named * word * 1.75 + pad * 3 + 7 * widest * word > w) word--;
  const first = Math.round(named * word * 1.75 + pad * 3);
  const each = Math.floor((w - first - pad) / WEAPON_NAMES.length);
  const foot = GLYPH_H * word + pad * 3;
  const count = Math.max(word, Math.round(word * 1.5));
  const head = Math.min(Math.round((h - foot) * 0.26), Math.round(each * 0.8) + count * GLYPH_H + pad * 3);
  const high = Math.floor((h - foot - head) / DINOSAURS.length);
  const columns = WEAPON_NAMES.map((_, i) => ({ x: first + i * each, y: 0, w: each, h: head + high * DINOSAURS.length }));
  return {
    word,
    count,
    title: { x: 0, y: 0, w: first, h: head },
    columns,
    heads: columns.map((c) => ({ ...c, h: head })),
    rows: DINOSAURS.map((_, i) => ({ x: 0, y: head + i * high, w: first + each * WEAPON_NAMES.length, h: high })),
    foot: { x: 0, y: head + high * DINOSAURS.length, w, h: h - head - high * DINOSAURS.length },
  };
}

/** The line under the table: the weapon in hand and what there is to know of it. */
export function lineOf(v: Weapons): string {
  const left = v.counts[v.chosen - 1] ?? 0;
  // Its body takes darts and bolts from behind only.
  if (v.near[TRIKE] && !v.near[TRIKE].down && v.chosen >= 1 && v.chosen <= STUN_GUN)
    return "Shoot the Trike from behind. In front it does nothing.";
  switch (v.chosen) {
    case 1:
      return "Light darts. The number is how many it takes.";
    case 2:
      return "Strong darts. One is worth three light ones.";
    case STUN_GUN:
      return charge(left) === "full" ? "Stun gun. Hold fire for 1 second: it takes 5." : "Stun gun. A full charge needs 5.";
    case 4:
      return "Gas. One cloud does for most of them.";
    case 5:
      return "Flash. It stuns, and it turns the T-Rex back.";
    case 6:
      return "Rockets. One does for any of them.";
    case 7:
      return "Blast. It does nothing to the Brachio.";
    default:
      return "Nothing left. Pick up a weapon.";
  }
}

/** Words on as many lines as they have, in the middle of a box. */
function lines(s: Sheet, words: string[], b: Box, k: number, rgb: number): void {
  const step = GLYPH_H * k + Math.round(k * 2.5);
  const top = b.y + ((b.h - step * words.length + Math.round(k * 2.5)) >> 1);
  words.forEach((line, i) => {
    s.closeCentred(line, b, top + i * step, k, rgb);
  });
}
const fitting = (words: string, w: number, most: number): number =>
  Math.max(1, Math.min(most, Math.floor(w / Math.max(1, closeWidth(words)))));

export function drawWeapons(s: Sheet, at: WeaponLayout, v: Weapons, place: string, art: Pictures | null): void {
  const { word } = at;
  const thin = Math.max(2, Math.round(word / 2));
  s.fill(0, 0, s.w, s.h, BACK);
  const name = place.split(" ");
  const widest = name.reduce((a, b) => (closeWidth(a) > closeWidth(b) ? a : b));
  lines(s, name, at.title, fitting(widest, at.title.w - word * 6, Math.round(word * 1.25)), TEXT);
  at.rows.forEach((row, i) => {
    const d = DINOSAURS[i];
    const near = v.near[i];
    s.fill(row.x, row.y + thin, row.w, row.h - thin, near ? (near.down ? DOWN : HERE) : i % 2 ? BACK : BOX);
    const p = art?.dinosaurs[i];
    const side = at.title.w - closeWidth(d.name) * word - word * 5;
    if (p?.w) {
      const k = Math.min(side / p.w, (row.h - thin * 2) / p.h, word * 0.75);
      stamp(s, p, art!.colours, row.x + word * 2 + (side - p.w * k) / 2, row.y + thin + (row.h - thin - p.h * k) / 2, k);
    }
    s.close(d.name, at.title.w - closeWidth(d.name) * word - word * 2, row.y + ((row.h - GLYPH_H * word) >> 1) + (thin >> 1), word, TEXT);
  });
  at.columns.forEach((column, i) => {
    const weapon = i + 1;
    const left = v.counts[i];
    const chosen = v.chosen === weapon;
    const head = at.heads[i];
    if (chosen) {
      // Drawn under the figures, so that a dinosaur's row can still be seen through the column.
      s.fill(head.x, head.y, head.w, head.h, CHOSEN_BOX);
      at.rows.forEach((row, n) => {
        if (!v.near[n]) s.fill(column.x, row.y + thin, column.w, row.h - thin, CHOSEN_BOX);
      });
    }
    const p = art?.weapons[weapon];
    const room = head.h - at.count * GLYPH_H - word * 5;
    if (p?.w) {
      const k = Math.max(1, Math.floor((Math.min(room, head.w - word * 4) / p.h) * 4) / 4);
      stamp(s, p, art!.colours, head.x + (head.w - p.w * k) / 2, head.y + word * 2 + (room - p.h * k) / 2, k, left === 0);
    } else s.closeCentred(WEAPON_NAMES[i], head, head.y + word * 4, fitting(WEAPON_NAMES[i], head.w - word * 2, word), TEXT);
    const rgb = left === 0 ? LOW : chosen ? CHOSEN : TEXT;
    s.closeCentred(String(left), head, head.y + head.h - at.count * GLYPH_H - word, at.count, rgb);
    at.rows.forEach((row, n) => {
      const d = DINOSAURS[n];
      const near = v.near[n];
      const strength = near && !near.down ? near.strength : d.strength;
      const what = needed(d, weapon, strength, charge(weapon === STUN_GUN ? left || 5 : 5));
      const words = what === "stuns" ? "Stuns" : what === "nothing" ? "No" : String(what);
      const cell = { x: column.x, y: row.y, w: column.w, h: row.h };
      const k = typeof what === "number" ? Math.round(word * 1.25) : word;
      const colour = left === 0 ? LINE + 0x404040 : typeof what === "number" ? (chosen ? CHOSEN : TEXT) : what === "stuns" ? WARN : LOW;
      s.closeCentred(words, cell, cell.y + ((cell.h - GLYPH_H * k) >> 1) + (thin >> 1), k, colour);
    });
    s.fill(column.x, 0, thin, column.h, LINE);
    if (chosen || v.wanted === weapon) s.frame(column, thin * 2, chosen ? CHOSEN : TEXT);
  });
  const words = lineOf(v);
  const k = fitting(words, at.foot.w - word * 4, word);
  s.closeCentred(words, at.foot, at.foot.y + ((at.foot.h - GLYPH_H * k) >> 1), k, CHOSEN);
}

/** The weapon a tap is on, or 0. */
export function weaponAt(at: WeaponLayout, x: number, y: number): number {
  return at.columns.findIndex((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) + 1;
}

/** What the raptor's energy goes by, by difficulty from 0: the guards' weapons and meat, from its own hit routine. */
export const RAPTOR_FIGURES = [
  { name: "A guard's rocket", weapon: 6, by: [-2, -4, -6] },
  { name: "A guard's stun gun", weapon: 3, by: [-1, -2, -4] },
  { name: "A guard's gas", weapon: 4, by: [-4, -6, -8] },
  { name: "Meat", supply: 8, by: [3, 2, 1] },
] as const;

export function drawRaptor(s: Sheet, v: RaptorView, place: string, art: Pictures | null, unit: number): void {
  const word = letters(unit);
  const big = Math.round(word * 1.5);
  const pad = Math.round(unit * 1.5);
  s.fill(0, 0, s.w, s.h, BACK);
  s.close(place, pad, pad, big, TEXT);
  const full = BAR * 3;
  const says = `Energy ${v.energy} of ${full}`;
  const top = pad * 2 + GLYPH_H * big;
  const low = v.energy <= BAR;
  s.close(says, pad, top, big, low ? LOW : GOOD);
  const bar = { x: pad, y: top + GLYPH_H * big + pad, w: s.w - pad * 2, h: Math.round(unit * 7) };
  const each = (bar.w - pad * 2) / 3;
  for (let i = 0; i < 3; i++) {
    const x = bar.x + i * (each + pad);
    const share = Math.max(0, Math.min(1, (v.energy - i * BAR) / BAR));
    s.fill(x, bar.y, each, bar.h, BOX);
    s.fill(x, bar.y, each * share, bar.h, low ? LOW : GOOD);
    s.frame({ x, y: bar.y, w: each, h: bar.h }, Math.max(2, word >> 1), LINE);
  }
  const from = bar.y + bar.h + pad;
  const high = Math.floor((s.h - from - pad) / RAPTOR_FIGURES.length);
  RAPTOR_FIGURES.forEach((one, i) => {
    const y = from + i * high;
    if (i % 2 === 0) s.fill(0, y, s.w, high, BOX);
    const p = "weapon" in one ? art?.weapons[one.weapon] : art?.supplies[one.supply];
    const room = high - word * 3;
    if (p?.w) {
      const k = Math.min(room / Math.max(p.w, p.h), word * 1.25);
      stamp(s, p, art!.colours, pad + (room - p.w * k) / 2, y + (high - p.h * k) / 2, k);
    }
    const middle = y + ((high - GLYPH_H * big) >> 1);
    s.close(one.name, pad * 2 + room, middle, big, TEXT);
    const by = one.by[v.difficulty] ?? one.by[1];
    const amount = by < 0 ? `takes ${-by}` : `gives ${by}`;
    s.close(amount, s.w - pad - closeWidth(amount) * big, middle, big, by < 0 ? LOW : GOOD);
  });
}

/** What the marks are drawn with: a page's canvas, or a sheet in a test. Places are the pen's own pixels. */
export interface Pen {
  /** Where a place of the level is, and the pen's pixels a letter unit. */
  to(x: number, y: number): { x: number; y: number };
  unit: number;
  rect(x: number, y: number, w: number, h: number, rgb: number): void;
  supply(kind: number, x: number, y: number, k: number): void;
  size(kind: number): { w: number; h: number };
}

const frame = (pen: Pen, x: number, y: number, w: number, h: number, thick: number, rgb: number): void => {
  pen.rect(x, y, w, thick, rgb);
  pen.rect(x, y + h - thick, w, thick, rgb);
  pen.rect(x, y, thick, h, rgb);
  pen.rect(x + w - thick, y, thick, h, rgb);
};

/** A door in green, big enough to see at any size of the map. */
function door(pen: Pen, x: number, y: number): void {
  const u = pen.unit;
  const [w, h] = [u * 5, u * 7];
  pen.rect(x - w / 2 - u / 2, y - h / 2 - u / 2, w + u, h + u, 0x000000);
  pen.rect(x - w / 2, y - h / 2, w, h, GOOD);
  pen.rect(x - w / 2 + u * 0.9, y - h / 2 + u * 0.9, w - u * 1.8, h - u * 0.9, 0x000000);
  pen.rect(x + w / 2 - u * 2, y, u * 0.7, u * 0.7, GOOD);
}

export function marks(pen: Pen, at: Place, show: { supplies: boolean; ways: boolean }, view = { w: 320, h: 224 }): void {
  const u = pen.unit;
  const a = pen.to(at.screenX, at.screenY);
  const b = pen.to(at.screenX + view.w, at.screenY + view.h);
  frame(pen, a.x, a.y, b.x - a.x, b.y - a.y, Math.max(2, u * 0.25), TEXT);
  if (show.supplies)
    for (const one of at.supplies) {
      const size = pen.size(one.kind);
      if (!size.w) continue;
      const k = Math.max(1, (u * 5) / Math.max(size.w, size.h));
      const p = pen.to(one.x, one.y);
      const [w, h] = [size.w * k + u, size.h * k + u];
      pen.rect(p.x - w / 2, p.y - h, w, h, 0x101510);
      frame(pen, p.x - w / 2, p.y - h, w, h, Math.max(1, u * 0.2), CHOSEN);
      pen.supply(one.kind, p.x - w / 2 + u / 2, p.y - h + u / 2, k);
    }
  if (show.ways)
    for (const one of at.ways) {
      const p = pen.to(one.x, one.y);
      door(pen, p.x, p.y);
    }
  // The player, over everything: a cross in a dark edge.
  const p = pen.to(at.x, at.y - 20);
  pen.rect(p.x - u * 1.6, p.y - u * 1.6, u * 3.2, u * 3.2, 0x000000);
  pen.rect(p.x - u * 1.25, p.y - u * 1.25, u * 2.5, u * 2.5, 0xff4a3d);
}

/** The scale the map opens at: the whole level where it is large enough to read, else as tall as the page, going with the player. */
export function opensAt(level: { width: number; height: number }, w: number, h: number): "fit" | { cover: number } {
  return Math.min(w / level.width, h / level.height) >= 0.7 ? "fit" : { cover: 1 };
}

export type Shows = "supplies" | "ways";
/** Under the map, `barHeight` high: the place's name, and a button for each thing that shows only when asked for. */
export const barHeight = (unit: number): number => Math.round(unit * 14);

export function barButtons(w: number, unit: number, raptor: boolean): { show: Shows; words: string; box: Box; k: number }[] {
  const k = letters(unit);
  const pad = Math.round(unit);
  const h = barHeight(unit);
  const words = { supplies: raptor ? "Meat: off" : "Supplies: off", ways: "Way out: off" };
  let x = w;
  return (["ways", "supplies"] as const).map((show) => {
    const wide = closeWidth(words[show]) * k + pad * 3;
    x -= wide + pad;
    return { show, words: words[show].slice(0, -3), box: { x, y: pad, w: wide, h: h - pad * 2 }, k };
  });
}

export function drawBar(s: Sheet, at: Pick<Place, "name" | "raptor">, show: Record<Shows, boolean>, unit: number): void {
  s.fill(0, 0, s.w, s.h, BACK);
  const buttons = barButtons(s.w, unit, at.raptor);
  for (const { show: which, words, box, k } of buttons) {
    const on = show[which];
    s.fill(box.x, box.y, box.w, box.h, on ? CHOSEN_BOX : BOX);
    s.frame(box, Math.max(2, Math.round(unit * 0.35)), on ? CHOSEN : LINE);
    s.closeCentred(words + (on ? "on" : "off"), box, box.y + ((box.h - GLYPH_H * k) >> 1), k, on ? CHOSEN : TEXT);
  }
  const pad = Math.round(unit);
  const room = buttons[buttons.length - 1].box.x - pad * 2;
  const k = fitting(at.name, room, Math.round(buttons[0].k * 1.25));
  s.close(at.name, pad, (s.h - GLYPH_H * k) >> 1, k, TEXT);
}
