// Lemmings 2's second-screen panel as plain pixels: figures and three buttons along the top, the
// whole level as the game has it now, a line on what the chosen skill does, and a button a skill. Pure.
import type { Box, Sheet } from "../shared/sheet.ts";
import { packed } from "../shared/sheet.ts";
import { GLYPH_H, closeWidth } from "../shared/smallletters.ts";
import { BLOCK_BYTES, BLOCK_H, BLOCK_W, VIEW_H, VIEW_W } from "./level.ts";
import type { Place } from "./level.ts";
import type { LevelView } from "./panels.ts";
import { SKILL_KINDS } from "./skills.ts";

/** The part of the level the panel shows, in level pixels. */
export type Part = Box;
export interface Layout {
  /** Device pixels a letter pixel for words, for the names on the buttons and for figures. */
  word: number;
  name: number;
  figure: number;
  map: Box;
  /** Device pixels a level pixel, and the part of the level shown. */
  scale: number;
  part: Part;
  figures: Box[];
  signs: Box[];
  line: Box;
  skills: Box[];
}

const BACK = 0x0b0d12;
const BOX = 0x1b202b;
const LINE = 0x4a556e;
const TEXT = 0xffffff;
const NONE = 0x9fb0d0;
const CHOSEN = 0xffe04a;
const CHOSEN_BOX = 0x4a3f00;
const GOOD = 0x6fe08a;
const WARN = 0xffa040;
const EDGE = 0x000000;
const HAIR = 0x20c020;
const BODY = 0x5a7aff;
const SKIN = 0xffe0d0;
const WORDS = ["Out", "Coming", "Saved", "Time"] as const;
/** The signs of the bar that are buttons here, and what they say. */
export const SIGNS = ["pause", "fast", "fan"] as const;
const LONGEST_NAME = Math.max(...SKILL_KINDS.map((one) => closeWidth(one?.name ?? "")));
/** Under this much time left the clock changes colour. */
const HURRY_SECONDS = 30;

/** How many places of the bar the level uses, the last one filled counting: the others get no room. */
export const placesOf = (v: LevelView) => 1 + v.kinds.reduce((last, kind, i) => (kind ? i : last), 0);

/**
 * Where everything goes in `w` x `h` device pixels; `unit` is a layout unit in device pixels (about
 * 8 on the Duo's lower screen), `places` how many skills there are room for.
 */
export function layout(w: number, h: number, unit: number, part: Part, places = 8): Layout {
  const pad = Math.max(2, Math.round(unit));
  const word = Math.max(1, Math.round(unit * 0.56));
  const figure = Math.max(1, Math.round(unit * 0.85));
  const tall = pad * 2 + (word + figure) * GLYPH_H + Math.round(pad / 2);
  const fits = (across: number) => Math.floor((Math.floor((w - pad * (across + 1)) / across) - pad) / LONGEST_NAME);
  const least = Math.max(1, Math.round(unit * 0.48));
  const across = fits(4) >= least ? 4 : 2;
  const name = Math.max(1, Math.min(word, fits(across)));
  const rows = Math.ceil(places / across);
  const lineHigh = GLYPH_H * word + pad * 2;
  const scale = Math.max(0.25, Math.min(w / part.w, (h - tall - lineHigh - rows * (tall + pad)) / part.h));
  const map = { w: Math.round(part.w * scale), h: Math.round(part.h * scale), x: 0, y: tall };
  map.x = (w - map.w) >> 1;
  const wide = Math.floor(w / 7);
  const figures = WORDS.map((_, i) => ({ x: i * wide, y: 0, w: wide, h: tall }));
  const signs = SIGNS.map((_, i) => ({ x: (4 + i) * wide + (pad >> 1), y: pad >> 1, w: wide - pad, h: tall - pad }));
  const line = { x: 0, y: map.y + map.h, w, h: lineHigh };
  const top = line.y + line.h;
  const each = Math.floor((w - pad * (across + 1)) / across);
  const high = Math.max(tall - pad, Math.min(Math.round(unit * 20), Math.floor((h - top - pad * rows) / rows)));
  const skills = Array.from({ length: places }, (_, i) => ({
    x: pad + (i % across) * (each + pad),
    y: top + Math.floor(i / across) * (high + pad),
    w: each,
    h: high,
  }));
  return { word, name, figure, map, scale, part, figures, signs, line, skills };
}

/** The level at the map's size, one pixel after another; drawn again only when the ground or the size changes. */
export function groundPixels(blocks: Uint8Array, pictures: Uint8Array, colours: readonly number[], part: Part, map: Box): Uint32Array {
  const rgb = colours.map(packed);
  const columns = part.w / BLOCK_W;
  const out = new Uint32Array(map.w * map.h);
  const column = Array.from({ length: map.w }, (_, x) => Math.floor((x * part.w) / map.w));
  let last = -1;
  for (let y = 0; y < map.h; y++) {
    const row = Math.floor((y * part.h) / map.h);
    const to = y * map.w;
    if (row === last) {
      out.copyWithin(to, to - map.w, to);
      continue;
    }
    last = row;
    const first = Math.floor(row / BLOCK_H) * columns;
    const inBlock = (row % BLOCK_H) * 4;
    for (let x = 0; x < map.w; x++) {
      const at = (first + (column[x] >> 4)) * 2;
      const across = column[x] & 15;
      // Two halves of 8 x 8, the left one first; two pixels a byte.
      const two = pictures[((blocks[at] << 8) | blocks[at + 1]) * BLOCK_BYTES + (across & 8 ? 32 : 0) + inBlock + ((across & 7) >> 1)];
      out[to + x] = rgb[across & 1 ? two & 15 : two >> 4];
    }
  }
  return out;
}

/** The level: the ground, every lemming, ways in and out, and the part the game shows in a white frame. */
export function drawMap(s: Sheet, v: LevelView, at: Layout, ground: Uint32Array): void {
  const { map, scale: k, word, part } = at;
  for (let y = 0; y < map.h; y++) s.px.set(ground.subarray(y * map.w, (y + 1) * map.w), (map.y + y) * s.w + map.x);
  const X = (x: number) => map.x + (x - part.x) * k,
    Y = (y: number) => map.y + (y - part.y) * k;
  const within = (n: number, size: number, from: number, room: number) => Math.round(Math.max(from, Math.min(from + room - size, n)));
  const sign = (words: string, rgb: number, place: (h: number) => { x: number; y: number }) => {
    const w = (closeWidth(words) + 4) * word,
      h = (GLYPH_H + 4) * word;
    const to = place(h);
    const x = within(to.x - w / 2, w, map.x, map.w),
      y = within(to.y, h, map.y, map.h);
    s.fill(x, y, w, h, rgb);
    s.close(words, x + 2 * word, y + 2 * word, word, 0);
  };
  // Above the doors, or beside one at the level's top: under them is where the lemmings are. Gone once the last is out.
  for (const p of v.toCome ? v.ins : [])
    sign("In", CHOSEN, (h) => {
      const y = Y(p.y - 9) - h;
      return y >= map.y
        ? { x: X(p.x), y }
        : { x: X(p.x + (p.x < part.x + part.w - 80 ? 26 : -26)) + (p.x < part.x + part.w - 80 ? h : -h), y: map.y };
    });
  for (const p of v.outs) sign("Exit", GOOD, (h) => ({ x: X(p.x), y: Y(p.y - 46) - h }));
  for (let i = 0; i + 1 < v.lemmings.length; i += 2) {
    const x = v.lemmings[i] + 2,
      y = v.lemmings[i + 1];
    if (x < part.x + 3 || x > part.x + part.w - 3 || y < part.y + 10 || y > part.y + part.h - 1) continue;
    // A dark edge, so that one is seen before any ground.
    s.fill(X(x - 3), Y(y - 10), 6 * k, 11 * k, EDGE);
    s.fill(X(x - 2), Y(y - 9), 4 * k, 3 * k, HAIR);
    s.fill(X(x - 2), Y(y - 6), 4 * k, 2 * k, SKIN);
    s.fill(X(x - 2), Y(y - 4), 4 * k, 4 * k, BODY);
  }
  const x0 = Math.max(map.x, X(v.view.x)),
    y0 = Math.max(map.y, Y(v.view.y));
  const seen = {
    x: x0,
    y: y0,
    w: Math.min(map.x + map.w, X(v.view.x + VIEW_W)) - x0,
    h: Math.min(map.y + map.h, Y(v.view.y + VIEW_H)) - y0,
  };
  s.frame(seen, Math.max(2, Math.round(word / 2)), TEXT);
}

/** What the figures and the buttons show, as a key: they are drawn again only when it changes. */
export const figuresKey = (v: LevelView) =>
  [v.out, v.toCome, v.saved, v.minutes, v.seconds, v.skill, v.kinds, v.counts, v.paused, v.fast, v.fan, v.aim].join();

/** The line under the level. */
export function lineOf(v: LevelView): string {
  if (v.aim) return "Tap the game's picture where to shoot.";
  if (v.fan) return "The fan blows where you touch the game.";
  return SKILL_KINDS[v.kinds[v.skill]]?.does ?? "";
}

export function drawFigures(s: Sheet, v: LevelView, at: Layout): void {
  const { word, name, figure, map, line } = at;
  s.fill(0, 0, s.w, map.y, BACK);
  s.fill(0, map.y + map.h, s.w, s.h, BACK);
  s.fill(0, map.y, map.x, map.h, BACK);
  s.fill(map.x + map.w, map.y, s.w, map.h, BACK);
  const hurry = v.minutes === 0 && v.seconds < HURRY_SECONDS;
  const values: [string, number][] = [
    [String(v.out), TEXT],
    [String(v.toCome), TEXT],
    [String(v.saved), v.saved ? GOOD : TEXT],
    [`${v.minutes}:${String(v.seconds).padStart(2, "0")}`, hurry ? WARN : TEXT],
  ];
  const two = (b: Box, words: string, k: number, value: string, wordRgb: number, rgb: number) => {
    const gap = Math.round(word * 1.5);
    const top = b.y + ((b.h - (k + figure) * GLYPH_H - gap) >> 1);
    s.closeCentred(words, b, top, k, wordRgb);
    s.centred(value, b, top + k * GLYPH_H + gap, figure, rgb);
  };
  for (const [i, b] of at.figures.entries()) two(b, WORDS[i], word, values[i][0], TEXT, values[i][1]);
  const thick = Math.max(2, Math.round(word / 2));
  const says = [v.paused ? "Go on" : "Pause", "Fast", "Fan"];
  for (const [i, b] of at.signs.entries()) {
    const on = [v.paused, v.fast, v.fan][i];
    s.fill(b.x, b.y, b.w, b.h, on ? CHOSEN_BOX : BOX);
    s.frame(b, thick, on ? CHOSEN : LINE);
    s.closeCentred(says[i], b, b.y + ((b.h - GLYPH_H * word) >> 1), word, on ? CHOSEN : TEXT);
  }
  const words = lineOf(v);
  const fits = Math.max(1, Math.min(word, Math.floor(line.w / Math.max(1, closeWidth(words)))));
  s.closeCentred(words, line, line.y + ((line.h - GLYPH_H * fits) >> 1), fits, CHOSEN);
  for (const [i, b] of at.skills.entries()) {
    const one = SKILL_KINDS[v.kinds[i]];
    if (!one) continue;
    const chosen = i === v.skill && !v.fan,
      left = v.counts[i];
    s.fill(b.x, b.y, b.w, b.h, chosen ? CHOSEN_BOX : left ? BOX : BACK);
    s.frame(b, chosen ? thick * 2 : thick, chosen ? CHOSEN : LINE);
    const rgb = chosen ? CHOSEN : left ? TEXT : NONE;
    two(b, one.name, name, String(left), rgb, rgb);
  }
}

/** What a tap at a place of the panel asks for: a skill, a sign, or a place of the level. */
export function hit(at: Layout, x: number, y: number): { skill: number } | { do: (typeof SIGNS)[number] } | { look: Place } | null {
  const on = (b: Box) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
  if (on(at.map))
    return { look: { x: Math.round(at.part.x + (x - at.map.x) / at.scale), y: Math.round(at.part.y + (y - at.map.y) / at.scale) } };
  const sign = at.signs.findIndex(on);
  if (sign >= 0) return { do: SIGNS[sign] };
  const skill = at.skills.findIndex(on);
  return skill >= 0 ? { skill } : null;
}
