// Lemmings' second-screen panel as plain pixels: the figures along the top, the whole level with
// its ground as it is now, and a button a job. No page is needed to draw it, so what a test or a
// tool sees is the picture the player sees, pixel for pixel. Pure.
import { packed } from "../shared/sheet.ts";
import type { Box, Sheet } from "../shared/sheet.ts";
import { GLYPH_H, lineWidth } from "../shared/smallletters.ts";
import { JOBS, LEVEL_H, LEVEL_W, PLANE_BYTES, VIEW_W } from "./level.ts";
import type { Place } from "./level.ts";

export interface LevelView {
  /** Lemmings on the level now. */
  out: number;
  savedPercent: number;
  neededPercent: number;
  minutes: number;
  seconds: number;
  job: number;
  counts: number[];
  paused: boolean;
  /** The level's x at the left of the game's picture. */
  view: number;
  /** Three numbers a lemming: x, y and 1 for a blocker, 2 for one about to blow up, else 0. */
  lemmings: number[];
  ins: Place[];
  outs: Place[];
}
export interface Layout {
  /** Device pixels a letter pixel for words and for figures. */
  word: number;
  figure: number;
  map: Box;
  /** Device pixels a level pixel. */
  scale: number;
  figures: Box[];
  pause: Box;
  jobs: Box[];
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
const AIR = 0x05070f;
const HAIR = 0x20c020;
const BODY = 0x5a7aff;
const SKIN = 0xffe0d0;
const WORDS = ["Out", "Saved", "Need", "Time"] as const;
/** Under this much time left the clock changes colour. */
const HURRY_SECONDS = 30;

/** Where everything goes in `w` x `h` device pixels; `unit` is a layout unit in device pixels (about 8 on the Duo's lower screen). */
export function layout(w: number, h: number, unit: number): Layout {
  const pad = Math.max(2, Math.round(unit));
  const word = Math.max(1, Math.round(unit * 0.56));
  const figure = Math.max(1, Math.round(unit * 0.85));
  const tall = pad * 2 + (word + figure) * GLYPH_H + Math.round(pad / 2);
  const across = (lineWidth("Climber") * word + pad * 2) * 4 + pad * 3 <= w ? 4 : 2;
  const rows = JOBS.length / across;
  const room = Math.min(w / LEVEL_W, (h - tall - rows * (tall + pad) - pad) / LEVEL_H);
  const scale = Math.max(0.25, room);
  const map = { w: Math.round(LEVEL_W * scale), h: Math.round(LEVEL_H * scale), x: 0, y: tall };
  map.x = (w - map.w) >> 1;
  const wide = Math.floor(w / 5);
  const figures = WORDS.map((_, i) => ({ x: i * wide, y: 0, w: wide, h: tall }));
  const pause = { x: 4 * wide + (pad >> 1), y: pad >> 1, w: w - 4 * wide - pad, h: tall - pad };
  const top = map.y + map.h + pad;
  const each = Math.floor((w - pad * (across + 1)) / across);
  const high = Math.max(tall - pad, Math.min(Math.round(unit * 20), Math.floor((h - top - pad * rows) / rows)));
  const jobs = JOBS.map((_, i) => ({
    x: pad + (i % across) * (each + pad),
    y: top + Math.floor(i / across) * (high + pad),
    w: each,
    h: high,
  }));
  return { word, figure, map, scale, figures, pause, jobs };
}

/** The ground at the map's size, one pixel after another; drawn again only when the ground or the size changes. */
export function groundPixels(planes: Uint8Array, colours: readonly number[], map: Box): Uint32Array {
  const out = new Uint32Array(map.w * map.h);
  const rgb = colours.map((c, i) => packed(i ? c : AIR));
  const column = Array.from({ length: map.w }, (_, x) => Math.floor((x * LEVEL_W) / map.w));
  for (let y = 0; y < map.h; y++) {
    const row = Math.floor((y * LEVEL_H) / map.h) * (LEVEL_W / 8);
    for (let x = 0; x < map.w; x++) {
      const at = row + (column[x] >> 3),
        bit = 7 - (column[x] & 7);
      const colour =
        (((planes[at] >> bit) & 1) << 2) | (((planes[PLANE_BYTES + at] >> bit) & 1) << 1) | ((planes[2 * PLANE_BYTES + at] >> bit) & 1);
      out[y * map.w + x] = rgb[colour];
    }
  }
  return out;
}

/** The level: ground, ways in and out, every lemming, and the part the game shows in a white frame. */
export function drawMap(s: Sheet, v: LevelView, at: Layout, ground: Uint32Array): void {
  const { map, scale: k, word } = at;
  for (let y = 0; y < map.h; y++) s.px.set(ground.subarray(y * map.w, (y + 1) * map.w), (map.y + y) * s.w + map.x);
  const X = (x: number) => map.x + x * k,
    Y = (y: number) => map.y + y * k;
  const sign = (words: string, p: Place, rgb: number) => {
    const w = (lineWidth(words) + 4) * word,
      h = (GLYPH_H + 4) * word;
    // Above the place, or beside it where the level's top is near: never under it, where the lemmings are.
    const above = Y(p.y - 20) - h >= map.y;
    const beside = X(p.x + 16) + w <= map.x + map.w ? X(p.x + 16) : X(p.x - 16) - w;
    const x = above ? Math.max(map.x, Math.min(map.x + map.w - w, X(p.x) - w / 2)) : beside;
    const y = above ? Y(p.y - 20) - h : map.y;
    s.fill(x, y, w, h, rgb);
    s.text(words, Math.round(x) + 2 * word, Math.round(y) + 2 * word, word, 0);
  };
  for (const p of v.ins) {
    s.fill(X(p.x - 12), Y(p.y - 14), 24 * k, 4 * k, CHOSEN);
    s.fill(X(p.x - 12), Y(p.y - 10), 3 * k, 8 * k, CHOSEN);
    s.fill(X(p.x + 9), Y(p.y - 10), 3 * k, 8 * k, CHOSEN);
    sign("In", p, CHOSEN);
  }
  for (const p of v.outs) {
    s.fill(X(p.x - 8), Y(p.y - 16), 16 * k, 16 * k, GOOD);
    s.fill(X(p.x - 5), Y(p.y - 13), 10 * k, 13 * k, AIR);
    sign("Exit", p, GOOD);
  }
  for (let i = 0; i + 2 < v.lemmings.length; i += 3) {
    const [x, y, kind] = v.lemmings.slice(i, i + 3);
    s.fill(X(x - 2), Y(y - 9), 4 * k, 3 * k, HAIR);
    s.fill(X(x - 2), Y(y - 6), 4 * k, 2 * k, SKIN);
    s.fill(X(x - 2), Y(y - 4), 4 * k, 4 * k, kind === 2 ? 0xff4040 : kind === 1 ? WARN : BODY);
  }
  s.frame({ x: X(v.view), y: map.y, w: VIEW_W * k, h: map.h }, Math.max(2, Math.round(word / 2)), TEXT);
}

/** What the figures and the buttons show, as a key: they are drawn again only when it changes. */
export const figuresKey = (v: LevelView) =>
  [v.out, v.savedPercent, v.neededPercent, v.minutes, v.seconds, v.job, v.counts, v.paused].join();

export function drawFigures(s: Sheet, v: LevelView, at: Layout): void {
  const { word, figure, map } = at;
  s.fill(0, 0, s.w, map.y, BACK);
  s.fill(0, map.y + map.h, s.w, s.h, BACK);
  s.fill(0, map.y, map.x, map.h, BACK);
  s.fill(map.x + map.w, map.y, s.w, map.h, BACK);
  const hurry = v.minutes === 0 && v.seconds < HURRY_SECONDS;
  const values: [string, number][] = [
    [String(v.out), TEXT],
    [`${v.savedPercent}%`, v.savedPercent >= v.neededPercent ? GOOD : TEXT],
    [`${v.neededPercent}%`, TEXT],
    [`${v.minutes}:${String(v.seconds).padStart(2, "0")}`, hurry ? WARN : TEXT],
  ];
  const two = (b: Box, name: string, value: string, nameRgb: number, rgb: number) => {
    const gap = Math.round(word * 1.5);
    const top = b.y + ((b.h - (word + figure) * GLYPH_H - gap) >> 1);
    s.centred(name, b, top, word, nameRgb);
    s.centred(value, b, top + word * GLYPH_H + gap, figure, rgb);
  };
  for (const [i, b] of at.figures.entries()) two(b, WORDS[i], values[i][0], TEXT, values[i][1]);
  const thick = Math.max(2, Math.round(word / 2));
  s.fill(at.pause.x, at.pause.y, at.pause.w, at.pause.h, v.paused ? CHOSEN_BOX : BOX);
  s.frame(at.pause, thick, v.paused ? CHOSEN : LINE);
  s.centred(v.paused ? "Go on" : "Pause", at.pause, at.pause.y + ((at.pause.h - GLYPH_H * word) >> 1), word, v.paused ? CHOSEN : TEXT);
  at.jobs.forEach((b, i) => {
    const chosen = i === v.job,
      left = v.counts[i];
    s.fill(b.x, b.y, b.w, b.h, chosen ? CHOSEN_BOX : left ? BOX : BACK);
    s.frame(b, chosen ? thick * 2 : thick, chosen ? CHOSEN : LINE);
    two(b, JOBS[i], String(left), chosen ? CHOSEN : left ? TEXT : NONE, chosen ? CHOSEN : left ? TEXT : NONE);
  });
}

/** What a tap at a place of the panel asks for: a job, the pause, or a place of the level (its x). */
export function hit(at: Layout, x: number, y: number): { job: number } | { pause: true } | { look: number } | null {
  const on = (b: Box) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
  if (on(at.map)) return { look: Math.round((x - at.map.x) / at.scale) };
  if (on(at.pause)) return { pause: true };
  const job = at.jobs.findIndex(on);
  return job >= 0 ? { job } : null;
}
