// Cannon Fodder's second-screen panel as plain pixels: how many men, enemies and buildings, the two
// things to throw, the aims of the phase in plain words, and the whole map as the ground is now. Pure.
import type { Box, Sheet } from "../shared/sheet.ts";
import { packed } from "../shared/sheet.ts";
import { GLYPH_H, closeWidth } from "../shared/smallletters.ts";
import { PICTURE_BYTES } from "./ground.ts";
import { FIELD_X, BAR_W, SCREEN_H, SCREEN_W, SQUARE } from "./phase.ts";
import type { Aim, Heavy, Kind, Place } from "./phase.ts";
import type { Mark, PhaseView } from "./panels.ts";

const BACK = 0x0b0d12;
const BOX = 0x1b202b;
const EDGE_LINE = 0x8fa0c0;
const TEXT = 0xffffff;
const CHOSEN = 0xffe04a;
const CHOSEN_BOX = 0x4a3f00;
const DARK = 0x000000;
/** A colour for each side, the same on the map and beside the numbers. */
const OURS = 0xffe04a;
const ENEMY = 0xff4a3a;
const BUILDING = 0xff9a30;
const CIVILIAN = 0x7fd0ff;
const HOSTAGE = 0xff8af0;
const CRATE = 0x6fe08a;

/** What each aim asks for. */
export const AIM_WORDS: Record<Aim, string> = {
  enemy: "Kill every enemy.",
  buildings: "Blow up every enemy building.",
  hostages: "Bring the hostages to the tent.",
  civilians: "Keep every civilian alive.",
  enemyLeader: "Bring the enemy leader to the tent alive.",
  factory: "Blow up the factory.",
  computer: "Blow up the computer.",
  civilianHome: "Get the civilian home safely.",
};

type Figure = "men" | "enemies" | "buildings" | "hostages";
const FIGURE_WORDS: Record<Figure, string> = { men: "Men", enemies: "Enemies", buildings: "Buildings", hostages: "Hostages" };
/** The numbers this phase needs, in order. */
export const figuresOf = (v: PhaseView): Figure[] => [
  "men",
  "enemies",
  ...(v.buildings || v.aims.includes("buildings") ? (["buildings"] as const) : []),
  ...(v.aims.includes("hostages") || v.aims.includes("enemyLeader") ? (["hostages"] as const) : []),
];
export const THROWS: readonly Heavy[] = ["grenade", "rocket"];

export interface Layout {
  /** Device pixels a letter pixel for words and for figures. */
  word: number;
  figure: number;
  map: Box;
  /** Device pixels a map pixel. */
  scale: number;
  figures: Box[];
  throws: Box[];
  aims: Box;
}

/** The words in lines no longer than `most` letter pixels. */
export function wrapped(words: string, most: number): string[] {
  const lines: string[] = [];
  for (const word of words.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && closeWidth(`${last} ${word}`) <= most) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/**
 * Where everything goes in `w` x `h` device pixels; `unit` is a layout unit in device pixels (about
 * 8 on the Duo's lower screen). The numbers stand over the map or beside it, whichever leaves the
 * map larger: the game's maps run from 19 x 60 squares to 120 x 15.
 */
export function layout(w: number, h: number, unit: number, columns: number, rows: number, figures: number, aims: string): Layout {
  const pad = Math.max(2, Math.round(unit));
  const word = Math.max(1, Math.round(unit * 0.56)),
    figure = Math.max(1, Math.round(unit * 0.85));
  const tall = pad * 2 + (word + figure) * GLYPH_H + Math.round(pad / 2);
  const line = (GLYPH_H + 3) * word;
  const mapW = columns * SQUARE,
    mapH = rows * SQUARE;
  const all = figures + THROWS.length;

  const over = wrapped(aims, (w - pad * 2) / word).length * line + pad;
  const wide = Math.floor(w / all);
  const top: Layout = {
    word,
    figure,
    scale: Math.min(w / mapW, (h - tall - over) / mapH),
    map: { x: 0, y: tall + over, w, h: h - tall - over },
    figures: Array.from({ length: figures }, (_, i) => ({ x: i * wide, y: 0, w: wide, h: tall })),
    throws: THROWS.map((_, i) => ({ x: (figures + i) * wide + (pad >> 1), y: pad >> 1, w: wide - pad, h: tall - pad })),
    aims: { x: pad, y: tall, w: w - pad * 2, h: over },
  };
  // Beside it: a column as wide as its longest word, two numbers a row.
  const column = Math.max(Math.round(unit * 46), 2 * (closeWidth("Buildings") * word + pad * 3));
  const lines = wrapped(aims, (column - pad * 2) / word).length * line + pad;
  const half = Math.floor(column / 2),
    down = Math.ceil(figures / 2);
  const side: Layout = {
    word,
    figure,
    scale: Math.min((w - column) / mapW, h / mapH),
    map: { x: column, y: 0, w: w - column, h },
    figures: Array.from({ length: figures }, (_, i) => ({ x: (i % 2) * half, y: Math.floor(i / 2) * tall, w: half, h: tall })),
    throws: THROWS.map((_, i) => ({ x: i * half + (pad >> 1), y: down * tall + lines + (pad >> 1), w: half - pad, h: tall + pad })),
    aims: { x: pad, y: down * tall, w: column - pad * 2, h: lines },
  };
  const fitsBeside = down * tall + lines + tall + pad * 2 <= h;
  const at = fitsBeside && side.scale > top.scale ? side : top;
  const room = at.map;
  const map = { x: 0, y: 0, w: Math.round(mapW * at.scale), h: Math.round(mapH * at.scale) };
  map.x = room.x + ((room.w - map.w) >> 1);
  map.y = room.y + ((room.h - map.h) >> 1);
  return { ...at, map };
}

/** The ground at the map's size; drawn again only when the ground or the size changes. */
export function groundPixels(
  squares: Uint8Array,
  pictures: Uint8Array,
  colours: readonly number[],
  columns: number,
  rows: number,
  map: Box,
): Uint32Array {
  const rgb = colours.map(packed);
  const out = new Uint32Array(map.w * map.h);
  const across = Array.from({ length: map.w }, (_, x) => Math.floor((x * columns * SQUARE) / map.w));
  for (let y = 0; y < map.h; y++) {
    const row = Math.floor((y * rows * SQUARE) / map.h);
    const first = (row >> 4) * columns,
      line = (row & 15) * SQUARE;
    for (let x = 0; x < map.w; x++) {
      const at = (first + (across[x] >> 4)) * 2;
      out[y * map.w + x] = rgb[pictures[((squares[at] << 8) | squares[at + 1]) * PICTURE_BYTES + line + (across[x] & 15)]];
    }
  }
  return out;
}

/** A man in letter pixels, 5 wide and 8 high, with a dark edge so that he is seen on any ground. */
function man(s: Sheet, x: number, feet: number, k: number, rgb: number): void {
  const left = Math.round(x - 2.5 * k),
    top = Math.round(feet - 8 * k);
  s.fill(left, top - k, 5 * k, 10 * k, DARK);
  s.fill(left - k, top + 2 * k, 7 * k, 5 * k, DARK);
  s.fill(left + k, top, 3 * k, 2 * k, 0xffe0d0);
  s.fill(left, top + 3 * k, 5 * k, 3 * k, rgb);
  s.fill(left + k, top + 2 * k, 3 * k, 4 * k, rgb);
  s.fill(left + k, top + 6 * k, k, 2 * k, rgb);
  s.fill(left + 3 * k, top + 6 * k, k, 2 * k, rgb);
}
/** A sign with a letter or a word: things that are no men. */
function sign(s: Sheet, x: number, y: number, k: number, letter: string, rgb: number): void {
  const w = (closeWidth(letter) + 4) * k,
    h = (GLYPH_H + 4) * k;
  const left = Math.round(x - w / 2),
    top = Math.round(y - h / 2);
  s.fill(left - k, top - k, w + 2 * k, h + 2 * k, DARK);
  s.fill(left, top, w, h, rgb);
  s.close(letter, left + 2 * k, top + 2 * k, k, DARK);
}
const MEN: Partial<Record<Kind, number>> = { man: OURS, enemy: ENEMY, civilian: CIVILIAN, hostage: HOSTAGE };
/** What the signs say: a letter for a building and for crates of grenades and of rockets, else a word. */
export const SIGNS: Partial<Record<Kind, [string, number]>> = {
  building: ["B", BUILDING],
  vehicle: ["", OURS],
  enemyVehicle: ["", ENEMY],
  grenades: ["G", CRATE],
  rockets: ["R", CRATE],
  tent: ["Tent", HOSTAGE],
  bonus: ["Prize", CRATE],
};
/** What lies under what: men over signs, the squad over all. */
const ORDER: readonly Kind[] = [
  "building",
  "tent",
  "grenades",
  "rockets",
  "bonus",
  "enemyVehicle",
  "vehicle",
  "civilian",
  "hostage",
  "enemy",
  "man",
];

export function drawMap(s: Sheet, v: PhaseView, at: Layout, ground: Uint32Array): void {
  const { map, scale, word } = at;
  for (let y = 0; y < map.h; y++) s.px.set(ground.subarray(y * map.w, (y + 1) * map.w), (map.y + y) * s.w + map.x);
  const X = (x: number) => map.x + x * scale,
    Y = (y: number) => map.y + y * scale;
  const inside = (m: Mark | Place) => m.x >= -8 && m.y >= 0 && X(m.x + 8) <= map.x + map.w && Y(m.y) <= map.y + map.h + 2;
  const k = Math.max(2, word - 1);
  const within = (n: number, half: number, from: number, room: number) => Math.max(from + half, Math.min(from + room - half, n));
  const all = v.marks.filter(inside).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  for (const m of all) {
    const rgb = MEN[m.kind],
      letter = SIGNS[m.kind];
    const says = m.word ?? letter?.[0] ?? "";
    const x = within(X(m.x + (m.word ? 16 : 8)), (closeWidth(says) / 2 + 4) * k, map.x, map.w),
      y = Y(m.y);
    if (rgb !== undefined) man(s, x, within(y, 10 * k, map.y, map.h), k, rgb);
    else if (letter) sign(s, x, within(y - 8 * scale, 7 * k, map.y, map.h), k, says, letter[1]);
  }
  // What the game's picture shows, right of its bar.
  const x0 = X(v.view.x + BAR_W - FIELD_X),
    y0 = Y(v.view.y);
  const seen = {
    x: Math.max(map.x, x0),
    y: Math.max(map.y, y0),
    w: 0,
    h: 0,
  };
  seen.w = Math.min(map.x + map.w, x0 + (SCREEN_W - BAR_W) * scale) - seen.x;
  seen.h = Math.min(map.y + map.h, y0 + SCREEN_H * scale) - seen.y;
  s.frame(seen, Math.max(2, Math.round(word * 0.75)), TEXT);
}

/** The line of the aims, or what the next tap does. */
export const aimLine = (v: PhaseView): string =>
  v.armed === "rocket"
    ? "Tap the map or the game where the rocket goes."
    : v.armed
      ? "Tap the map or the game where the grenade goes."
      : v.aims.map((aim) => AIM_WORDS[aim]).join(" ");
/** The longest the line gets in this phase: the layout stays the same while a throw is chosen. */
export const longestLine = (v: PhaseView): string => {
  const aims = v.aims.map((aim) => AIM_WORDS[aim]).join(" "),
    armed = aimLine({ ...v, armed: "grenade" });
  return closeWidth(aims) > closeWidth(armed) ? aims : armed;
};
/** What the numbers and buttons show, as a key: they are drawn again only when it changes. */
export const figuresKey = (v: PhaseView) =>
  [v.men, v.enemies, v.buildings, v.hostages, v.grenades, v.rockets, v.weapon, v.armed, figuresOf(v), v.aims].join();

export function drawFigures(s: Sheet, v: PhaseView, at: Layout): void {
  const { word, figure, map, aims } = at;
  s.fill(0, 0, s.w, map.y, BACK);
  s.fill(0, map.y + map.h, s.w, s.h, BACK);
  s.fill(0, map.y, map.x, map.h, BACK);
  s.fill(map.x + map.w, map.y, s.w, map.h, BACK);
  const gap = Math.round(word * 1.5);
  const two = (b: Box, words: string, value: string, rgb: number, valueRgb: number, icon?: (x: number, y: number) => void) => {
    const top = b.y + ((b.h - (word + figure) * GLYPH_H - gap) >> 1);
    s.closeCentred(words, b, top, word, rgb);
    s.centred(value, b, top + word * GLYPH_H + gap, figure, valueRgb);
    icon?.(b.x + b.w / 2 - (value.length * 3 + 5) * figure - k, top + word * GLYPH_H + gap + figure * GLYPH_H);
  };
  const k = Math.max(2, word - 1);
  for (const [i, what] of figuresOf(v).entries()) {
    const b = at.figures[i];
    if (!b) break;
    const rgb = { men: OURS, enemies: ENEMY, buildings: BUILDING, hostages: HOSTAGE }[what];
    two(b, FIGURE_WORDS[what], String(v[what]), TEXT, TEXT, (x, y) =>
      what === "buildings" ? sign(s, x, y - (figure * GLYPH_H) / 2, k, "B", rgb) : man(s, x, y, k, rgb),
    );
  }
  const thick = Math.max(2, Math.round(word / 2));
  for (const [i, what] of THROWS.entries()) {
    const b = at.throws[i],
      on = v.armed === what,
      left = what === "rocket" ? v.rockets : v.grenades;
    s.fill(b.x, b.y, b.w, b.h, on ? CHOSEN_BOX : left ? BOX : BACK);
    s.frame(b, on ? thick * 2 : thick, on ? CHOSEN : EDGE_LINE);
    const rgb = on ? CHOSEN : TEXT;
    two(b, what === "rocket" ? "Rockets" : "Grenades", String(left), rgb, rgb);
  }
  const lines = wrapped(aimLine(v), aims.w / word);
  for (const [i, words] of lines.entries()) s.closeCentred(words, aims, aims.y + i * (GLYPH_H + 3) * word, word, v.armed ? CHOSEN : TEXT);
}

/** What a tap at a place of the panel asks for. */
export function hit(at: Layout, x: number, y: number): { arm: Heavy } | { at: Place } | null {
  const on = (b: Box) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
  const one = at.throws.findIndex(on);
  if (one >= 0) return { arm: THROWS[one] };
  return on(at.map) ? { at: { x: Math.round((x - at.map.x) / at.scale), y: Math.round((y - at.map.y) / at.scale) } } : null;
}
