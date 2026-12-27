// The Humans' second-screen panel as plain pixels: the whole level in the game's own art with
// everyone and everything in it, the clock and the people beside it, what ends the level under it,
// and a large button for each thing the chosen human can do. Pure.
import { packed } from "../shared/sheet.ts";
import type { Box, Sheet } from "../shared/sheet.ts";
import { GLYPH_H, closeWidth, lineWidth } from "../shared/smallletters.ts";
import { LEVEL_H, LEVEL_W } from "./art.ts";
import { DO } from "./level.ts";
import { JUMPS, THROWS } from "./orders.ts";
import type { LevelView } from "./panels.ts";

/** A picture of colour numbers, 0 for see through. */
export interface Picture {
  w: number;
  h: number;
  px: Uint8Array;
}

const BACK = 0x0b0d12;
const BOX = 0x1b202b;
const LINE = 0x4a556e;
const TEXT = 0xffffff;
const NONE = 0xb4c0d8;
const CHOSEN = 0xffe04a;
const CHOSEN_BOX = 0x4a3f00;
const GOOD = 0x6fe08a;
const WARN = 0xffa040;

/** What each action is called on its button. */
export const NAMES: Record<number, string> = {
  [DO.ladder]: "Ladder",
  [DO.pick]: "Pick up",
  [DO.throw]: "Throw",
  [DO.jump]: "Jump",
  [DO.wave]: "Wave",
  [DO.drop]: "Drop",
  [DO.lower]: "Lower",
  [DO.raise]: "Raise",
  [DO.burn]: "Burn",
  [DO.wheel]: "Wheel",
  [DO.spear]: "Spear",
  [DO.rope]: "Rope",
};
/** The same place on the bar is a torch for the witch doctor. */
const nameOf = (action: number, left: number) => (left >= 0 && action === DO.burn ? "Torch" : NAMES[action]);
const LONGEST = Math.max(...Object.values(NAMES).map(closeWidth));
/** Under this much time left the clock changes colour. */
const HURRY_SECONDS = 30;
/** How far each of the sixteen jumps carries on level ground, in level pixels: measured, one after another. */
const CARRIES = [18, 20, 22, 24, 26, 28, 30, 32, 34, 38, 40, 44, 46, 50, 52, 56];
/** The jumps go in fours of two colours, on the level as on the buttons. */
const FOURS = [CHOSEN, WARN];
const jumpColour = (i: number) => FOURS[(i >> 2) & 1];

export interface Layout {
  /** Device pixels a letter pixel for words and for figures. */
  word: number;
  figure: number;
  /** Device pixels a level pixel. */
  scale: number;
  map: Box;
  /** The part of the level on the map, in level pixels. */
  part: Box;
  figures: Box[];
  line: Box;
  /** The row of buttons under the line. */
  row: Box;
  pad: number;
}
/** Where everything goes in `w` x `h` device pixels; `unit` is a layout unit in device pixels (about 8 on the Duo's lower screen). */
export function layout(w: number, h: number, unit: number): Layout {
  const pad = Math.max(2, Math.round(unit * 0.75));
  const word = Math.max(1, Math.round(unit * 0.6));
  const figure = Math.max(1, Math.round(unit * 0.98));
  const lineHigh = GLYPH_H * word + pad * 2;
  const beside = lineWidth("0:00") * figure + pad * 2;
  const least = GLYPH_H * word * 2 + pad * 3;
  let scale = Math.max(0.25, Math.min((w - beside) / LEVEL_W, (h - lineHigh - least) / LEVEL_H));
  // Whole pixels where the level is large enough for them to matter.
  if (scale >= 2) scale = Math.floor(scale);
  const map = { x: 0, y: 0, w: Math.round(LEVEL_W * scale), h: Math.round(LEVEL_H * scale) };
  const wide = w - map.w;
  const high = Math.floor(map.h / 3);
  const line = { x: 0, y: map.h, w, h: lineHigh };
  const top = line.y + line.h;
  return {
    word,
    figure,
    scale,
    map,
    part: { x: 0, y: 0, w: LEVEL_W, h: LEVEL_H },
    figures: [0, 1, 2].map((i) => ({ x: map.w, y: i * high, w: wide, h: high })),
    line,
    row: { x: pad, y: top, w: w - pad * 2, h: Math.min(h - top - pad, Math.round(unit * 34)) },
    pad,
  };
}

/** The ground shown at the map's size, one pixel after another. */
export function groundAt(ground: Uint32Array, { map, part }: Layout): Uint32Array {
  const out = new Uint32Array(map.w * map.h);
  const column = Array.from({ length: map.w }, (_, x) => Math.min(LEVEL_W - 1, Math.floor(part.x + (x * part.w) / map.w)));
  for (let y = 0; y < map.h; y++) {
    const row = Math.min(LEVEL_H - 1, Math.floor(part.y + (y * part.h) / map.h)) * LEVEL_W;
    for (let x = 0; x < map.w; x++) out[y * map.w + x] = packed(ground[row + column[x]]);
  }
  return out;
}

/** The bar's pictures are carved in dark stone; on a dark button they need more light. */
const brighter = (rgb: number) =>
  [16, 8, 0].reduce((all, shift) => all | (Math.min(255, Math.round(((rgb >> shift) & 255) * 1.7)) << shift), 0);

/** A picture of colour numbers, `k` device pixels a pixel, held inside a box. */
function stamp(s: Sheet, one: Picture, x: number, y: number, k: number, colours: readonly number[], within: Box): void {
  const x1 = Math.min(within.x + within.w, Math.round(x + one.w * k)),
    y1 = Math.min(within.y + within.h, Math.round(y + one.h * k));
  const x0 = Math.round(x),
    y0 = Math.round(y);
  for (let to = Math.max(within.y, y0); to < y1; to++) {
    const row = Math.min(one.h - 1, Math.floor((to - y0) / k)) * one.w;
    for (let at = Math.max(within.x, x0); at < x1; at++) {
      const ink = one.px[row + Math.min(one.w - 1, Math.floor((at - x0) / k))];
      if (ink) s.px[to * s.w + at] = packed(colours[ink]);
    }
  }
}

/** The level (`at` from `shown`, and the ground for it): ground, everything in it, a mark over the chosen human, the goal, and the part the game shows in a white frame. */
export function drawMap(
  s: Sheet,
  v: LevelView,
  at: Layout,
  ground: Uint32Array,
  pictures: readonly Picture[],
  colours: readonly number[],
): void {
  const { map, part, scale: k, word } = at;
  for (let y = 0; y < map.h; y++) s.px.set(ground.subarray(y * map.w, (y + 1) * map.w), (map.y + y) * s.w + map.x);
  const X = (x: number) => map.x + (x - part.x) * k,
    Y = (y: number) => map.y + (y - part.y) * k;
  const thick = Math.max(2, Math.round(word / 2));
  const whole = part.w === LEVEL_W;
  if (whole) s.frame({ x: X(v.view.x), y: Y(v.view.y), w: v.view.w * k, h: Math.min(v.view.h, LEVEL_H - v.view.y) * k }, thick, TEXT);
  for (let i = 0; i + 2 < v.figures.length; i += 3) {
    const one = pictures[v.figures[i]];
    if (one) stamp(s, one, X(v.figures[i + 1]), Y(v.figures[i + 2]), k, colours, map);
  }
  const within = (n: number, size: number, from: number, room: number) => Math.round(Math.max(from, Math.min(from + room - size, n)));
  /** A small sign over a place, or under it at the level's top, with a point to it. */
  const sign = (words: string, rgb: number, x: number, over: number, under: number) => {
    const w = (closeWidth(words) + 4) * word,
      h = (GLYPH_H + 4) * word,
      point = 3 * word;
    const above = Y(over) - h - point >= map.y;
    const left = within(X(x) - w / 2, w, map.x, map.w),
      top = above ? Y(over) - h - point : within(Y(under) + point, h, map.y, map.h);
    s.fill(left, top, w, h, rgb);
    for (let i = 0; i < point; i++) {
      const half = above ? point - i : i + 1;
      s.fill(X(x) - half, above ? top + h + i : top - point + i, half * 2, 1, rgb);
    }
    s.close(words, left + 2 * word, top + 2 * word, word, 0);
  };
  if (whole) for (const p of v.plates.places) if (v.plates.needs > 1) sign(`Needs ${v.plates.needs}`, WARN, p.x, p.y - 26, p.y + 14);
  if (whole) for (const p of v.goal.marks) sign("Goal", GOOD, p.x, p.y - 26, p.y + 14);
  const one = me(v);
  if (!one) return;
  // From close by there is no doubt who it is.
  if (!whole) drawJumps(s, v, at, one);
  else {
    s.frame({ x: X(one.x - 3), y: Y(one.y - 3), w: 22 * k, h: 30 * k }, thick, 0);
    s.frame({ x: X(one.x - 3) - thick, y: Y(one.y - 3) - thick, w: 22 * k + thick * 2, h: 30 * k + thick * 2 }, thick, CHOSEN);
  }
}

/** Where each jump would come down on level ground, in level pixels across. */
const landings = (v: LevelView, x: number) => CARRIES.map((d) => x + 8 + v.way * d);
const FEET = 24;
/** How much larger the level is drawn while a jump is aimed. */
const CLOSER = 3;

/** The chosen human's place, or null. */
function me(v: LevelView): { x: number; y: number } | null {
  for (let i = 0; i + 2 < v.humans.length; i += 3) if (v.humans[i] === v.chosen) return { x: v.humans[i + 1], y: v.humans[i + 2] };
  return null;
}
/** The layout for what is shown now: the whole level, or, while a jump is aimed, the ground before the human's feet from close by. */
export function shown(v: LevelView, at: Layout): Layout {
  const one = v.aim === "jump" ? me(v) : null;
  if (!one) return at;
  const w = LEVEL_W / CLOSER,
    h = LEVEL_H / CLOSER;
  const hold = (n: number, most: number) => Math.round(Math.max(0, Math.min(most, n)));
  const part = { x: hold(one.x + 8 + v.way * 36 - w / 2, LEVEL_W - w), y: hold(one.y - h / 2, LEVEL_H - h), w, h };
  return { ...at, scale: at.scale * CLOSER, part };
}

/** The landings as a strip of coloured marks at the feet. */
function drawJumps(s: Sheet, v: LevelView, at: Layout, one: { x: number; y: number }): void {
  const { scale: k, map, part } = at;
  const to = landings(v, one.x).map((x) => map.x + (x - part.x) * k);
  const top = map.y + (one.y + FEET + 1 - part.y) * k;
  const first = Math.min(to[0], to[to.length - 1]) - k * 2,
    last = Math.max(to[0], to[to.length - 1]) + k * 2;
  s.fill(first, top, last - first, 8 * k, 0);
  for (const [i, middle] of to.entries()) s.fill(middle - k * 0.75, top + k * 0.5, k * 1.5, 7 * k, jumpColour(i));
}

/** What all but the level shows, as a key: it is drawn again only when that changes. */
export const restKey = (v: LevelView) =>
  JSON.stringify([v.minutes, v.seconds, v.here, v.needed, v.waiting, v.goal.words, v.actions, v.aim, v.tilt, v.note]);

/** The line under the level. */
export function lineOf(v: LevelView): string {
  if (v.note) return v.note;
  if (v.aim === "jump") return "Tap where to land, or how far below.";
  if (v.aim === "throw") return "Set how high, then tap how hard to throw.";
  return v.goal.words;
}

/** The buttons under the level now: where each is and what a tap on it asks for. */
export interface Button extends Box {
  does: { do: number } | { go: number } | { aim: number } | { stop: true };
}
export function buttons(v: LevelView, at: Layout): Button[] {
  const { row, pad } = at;
  const spread = (n: number, from: number, wide: number, does: (i: number) => Button["does"], gap = pad): Button[] =>
    Array.from({ length: n }, (_, i) => {
      const x = Math.round(from + ((wide + gap) * i) / n);
      return { x, y: row.y, w: Math.round(from + ((wide + gap) * (i + 1)) / n) - gap - x, h: row.h, does: does(i) };
    });
  if (!v.aim) return spread(v.actions.length, row.x, row.w, (i) => ({ do: v.actions[i].action }));
  const each = Math.round(row.w / 6);
  const stop = spread(1, row.x, each, () => ({ stop: true }));
  if (v.aim === "jump") return [...stop, ...spread(JUMPS, row.x + each + pad, row.w - each - pad, (i) => ({ go: i }), 2)];
  const high = Math.round(row.w / 3);
  return [
    ...stop,
    ...spread(3, row.x + each + pad, high, (i) => ({ aim: i })),
    ...spread(THROWS, row.x + each + high + pad * 2, row.w - each - high - pad * 2, (i) => ({ go: i }), 2),
  ];
}
const HEIGHTS = ["Low", "Mid", "High"];

export function drawRest(s: Sheet, v: LevelView, at: Layout, icons: readonly Picture[], colours: readonly number[]): void {
  const { word, figure, map, line, pad } = at;
  s.fill(map.x + map.w, 0, s.w, map.h, BACK);
  s.fill(0, map.h, s.w, s.h, BACK);
  const thick = Math.max(2, Math.round(word / 2));
  const hurry = v.minutes === 0 && v.seconds < HURRY_SECONDS;
  const facts: [string, string, number][] = [
    ["Time", `${v.minutes}:${String(v.seconds).padStart(2, "0")}`, hurry ? WARN : TEXT],
    ["Humans", `${v.here}`, v.here < v.needed ? WARN : TEXT],
    ["In reserve", `${v.waiting}`, v.waiting ? TEXT : WARN],
  ];
  for (const [i, b] of at.figures.entries()) {
    const [name, value, rgb] = facts[i];
    const gap = word * 2;
    // Under the people here, how many the level asks for.
    const under = i === 1 ? `of ${v.needed} needed` : "";
    const small = under ? Math.max(1, Math.min(word, Math.floor((b.w - pad) / closeWidth(under)))) : 0;
    const top = b.y + ((b.h - GLYPH_H * (word + figure + small) - gap * (under ? 2 : 1)) >> 1);
    s.closeCentred(name, b, top, Math.min(word, Math.floor((b.w - pad) / closeWidth(name))), TEXT);
    s.centred(value, b, top + GLYPH_H * word + gap, figure, rgb);
    if (under) s.closeCentred(under, b, top + GLYPH_H * (word + figure) + gap * 2, small, TEXT);
    if (i) s.fill(b.x + pad, b.y, b.w - pad * 2, 2, LINE);
  }
  const words = lineOf(v);
  const fits = Math.max(1, Math.min(word, Math.floor((line.w - pad * 2) / Math.max(1, closeWidth(words)))));
  s.closeCentred(words, line, line.y + ((line.h - GLYPH_H * fits) >> 1), fits, v.note ? WARN : v.aim ? CHOSEN : GOOD);

  for (const b of buttons(v, at)) {
    const { does } = b;
    if ("go" in does) {
      // A rising bar: the further right, the stronger.
      const of = v.aim === "jump" ? JUMPS : THROWS;
      const high = Math.round((b.h * (does.go + 1.5)) / (of + 0.5));
      s.fill(b.x, b.y, b.w, b.h, BOX);
      s.fill(b.x, b.y + b.h - high, b.w, high, v.aim === "jump" ? jumpColour(does.go) : CHOSEN);
      continue;
    }
    if ("do" in does) {
      const one = v.actions.find((a) => a.action === does.do)!;
      s.fill(b.x, b.y, b.w, b.h, one.on ? CHOSEN_BOX : one.can ? BOX : BACK);
      s.frame(b, thick, one.on ? CHOSEN : one.can ? NONE : LINE);
      const icon = icons[does.do - 1];
      const name = one.on ? "Stop" : nameOf(does.do, one.left),
        rgb = one.on ? CHOSEN : one.can ? TEXT : NONE;
      const count = one.left >= 0 ? `${one.left} left` : "";
      // As large as leaves room for the longest name.
      const room = b.w - thick * 2 - pad * 3 - LONGEST * word;
      const k = icon ? Math.max(1, Math.floor(Math.min((b.h - pad * 2) / icon.h, room / icon.w))) : 0;
      const wide = icon ? icon.w * k : 0;
      if (icon)
        stamp(s, icon, b.x + pad + thick, b.y + ((b.h - icon.h * k) >> 1), k, one.can || one.on ? colours.map(brighter) : colours, b);
      const text = { x: b.x + pad + thick + wide, y: b.y, w: b.w - wide - pad - thick * 2, h: b.h };
      const size = Math.max(1, Math.min(word + 1, Math.floor((text.w - pad * 3) / Math.max(closeWidth(name), closeWidth(count)))));
      const tall = GLYPH_H * size * (count ? 2 : 1) + (count ? size * 2 : 0);
      s.closeCentred(name, text, b.y + ((b.h - tall) >> 1), size, rgb);
      if (count) s.closeCentred(count, text, b.y + ((b.h - tall) >> 1) + (GLYPH_H + 2) * size, size, rgb);
      continue;
    }
    const chosen = "aim" in does && does.aim === v.tilt;
    const name = "aim" in does ? HEIGHTS[does.aim] : "Stop";
    s.fill(b.x, b.y, b.w, b.h, chosen ? CHOSEN_BOX : BOX);
    s.frame(b, thick, chosen ? CHOSEN : NONE);
    const size = Math.max(1, Math.min(word + 1, Math.floor((b.w - pad * 2) / closeWidth(name))));
    s.closeCentred(name, b, b.y + ((b.h - GLYPH_H * size) >> 1), size, chosen ? CHOSEN : TEXT);
  }
}

/** What a tap at a place of the panel asks for: a human of the level, a landing, or a button. */
export function hit(v: LevelView, whole: Layout, x: number, y: number): { human: number } | Button["does"] | null {
  const at = shown(v, whole);
  const { map, part, scale: k } = at;
  if (x < map.x || x >= map.x + map.w || y < map.y || y >= map.y + map.h)
    return buttons(v, at).find((b) => x >= b.x - 1 && x <= b.x + b.w && y >= b.y && y < b.y + b.h)?.does ?? null;
  const lx = part.x + (x - map.x) / k,
    ly = part.y + (y - map.y) / k;
  if (at !== whole) {
    // Only on the strip or just above and below it: a finger elsewhere asks for nothing.
    const one = me(v)!;
    const off = landings(v, one.x).map((to) => Math.abs(to - lx));
    const least = Math.min(...off);
    return least <= 4 && Math.abs(ly - one.y - FEET - 4) <= 14 ? { go: off.indexOf(least) } : null;
  }
  // As far as a thumb is wide of the mark.
  let near = Math.max(24, at.word * 14) / k,
    found = -1;
  for (let i = 0; i + 2 < v.humans.length; i += 3) {
    const d = Math.hypot(lx - v.humans[i + 1] - 8, ly - v.humans[i + 2] - 12);
    if (d < near) {
      near = d;
      found = v.humans[i];
    }
  }
  return found < 0 ? null : { human: found };
}
