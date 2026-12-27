// The Faery Tale Adventure's second-screen pages as plain pixels: the map of the world, the brother
// and his bag, on the game's parchment with its own pictures. Names and figures are in the game's own
// letters; sentences and the names on the map are in plain ones, because the game's n, r and m are
// hard to tell apart in running words. No page is needed to draw them, so what a test or a tool sees
// is what the player sees. Pure.
import { packed } from "../shared/sheet.ts";
import type { Box, Sheet } from "../shared/sheet.ts";
import { closeWidth } from "../shared/smallletters.ts";
import { HUNGRY, KIND_ENOUGH, TIRED, VIEW_H, VIEW_W, livesLeft, missedBlows } from "./facts.ts";
import type { Figures } from "./facts.ts";
import { ITEMS } from "./items.ts";
import type { Command, FaeryViews, Spot } from "./panels.ts";
import type { Places } from "./places.ts";
import { CELL, cellSeen } from "./seen.ts";
import { ACROSS, AT_LETTERS, OUTSIDE_ROWS, ROWS, SQUARE } from "./world.ts";
import type { Icon, World } from "./world.ts";

export const DARK = 0x07080c;
const PAPER = 0xf4d8b4;
const PAPER_DARK = 0xd9ab78;
const INK = 0x2e1200;
const RED = 0x9c1c00;
const GREEN = 0x0a5c0a;
const BUTTON = 0x4a2008;
const BUTTON_EDGE = 0xe0a050;
const WHITE = 0xffffff;
const HERE = 0xff3020;
const PLACE = 0xffe04a;
const RING = 0x7ad0ff;
const WAKE = 0x7cf07c;

/** The game's own letters, 8 x 8 with their empty columns left out. */
export class Letters {
  private readonly glyphs = new Map<string, { rows: number[]; width: number }>();
  constructor(pack: Uint8Array) {
    for (let code = 32; code < 123; code++) {
      // The set has no capital O: the game writes a nought for it.
      const at = AT_LETTERS + (code === 79 ? 48 : code > 79 ? code - 1 : code) - 32;
      const rows = Array.from({ length: 8 }, (_, r) => pack[at + r * 90]);
      const all = rows.reduce((a, b) => a | b, 0);
      if (!all) {
        this.glyphs.set(String.fromCharCode(code), { rows, width: 3 });
        continue;
      }
      const left = Math.clz32(all) - 24;
      const right = 31 - Math.clz32(all & -all);
      this.glyphs.set(String.fromCharCode(code), { rows: rows.map((b) => (b << left) & 255), width: 8 - left - right });
    }
  }
  width(words: string, k: number): number {
    let w = 0;
    for (const c of words) w += ((this.glyphs.get(c)?.width ?? 3) + 1) * k;
    return Math.max(0, w - k);
  }
  text(s: Sheet, words: string, x: number, y: number, k: number, rgb: number): number {
    for (const c of words) {
      const g = this.glyphs.get(c);
      g?.rows.forEach((bits, row) => {
        for (let col = 0; col < g.width; col++) if (bits & (128 >> col)) s.fill(x + col * k, y + row * k, k, k, rgb);
      });
      x += ((g?.width ?? 3) + 1) * k;
    }
    return x;
  }
  centred(s: Sheet, words: string, b: Box, k: number, rgb: number): void {
    this.text(s, words, b.x + ((b.w - this.width(words, k)) >> 1), b.y + ((b.h - 8 * k) >> 1), k, rgb);
  }
}

function drawIcon(s: Sheet, icon: Icon, x: number, y: number, k: number): void {
  for (let i = 0; i < icon.px.length; i++) {
    if (!icon.px[i]) continue;
    const x0 = x + (i % icon.w) * k,
      y0 = y + Math.floor(i / icon.w) * k;
    if (x0 < 0 || x0 + k > s.w) continue;
    for (let row = Math.max(0, y0); row < Math.min(s.h, y0 + k); row++) s.px.fill(icon.px[i], row * s.w + x0, row * s.w + x0 + k);
  }
}

/** Letter sizes in device pixels a letter pixel: words, and names and figures one more. A capital is 7 of them tall. */
export interface Scale {
  word: number;
  name: number;
  pad: number;
}
export const scaleOf = (unit: number): Scale => ({
  word: Math.max(1, Math.round(unit * 0.5)),
  name: Math.max(2, Math.round(unit * 0.6)),
  pad: Math.max(2, Math.round(unit)),
});

export interface Button {
  box: Box;
  words: string;
  icon?: number;
  ask?: Command;
  /** What the page itself does: the next part of the bag, the other map, back to the player. */
  page?: "more" | "other" | "centre";
}
const inBox = (b: Box, x: number, y: number) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
export const pressed = (buttons: readonly Button[], x: number, y: number): Button | null => buttons.find((b) => inBox(b.box, x, y)) ?? null;

function drawButton(s: Sheet, l: Letters, world: World, b: Button, z: Scale, waiting = false): void {
  s.fill(b.box.x, b.box.y, b.box.w, b.box.h, BUTTON);
  s.frame(b.box, Math.max(2, z.word >> 1), BUTTON_EDGE);
  const icon = b.icon === undefined ? null : world.icon(b.icon);
  const gap = icon ? z.pad : 0;
  const words = l.width(b.words, z.name);
  // The game's picture goes first where both fit.
  const size = icon && icon.w * z.word + gap + words + z.pad * 2 <= b.box.w ? icon.w * z.word : 0;
  const x = b.box.x + ((b.box.w - words - (size ? size + gap : 0)) >> 1);
  if (icon && size) drawIcon(s, icon, x, b.box.y + ((b.box.h - icon.h * z.word) >> 1), z.word);
  l.text(s, b.words, x + (size ? size + gap : 0), b.box.y + ((b.box.h - 8 * z.name) >> 1), z.name, waiting ? BUTTON_EDGE : WHITE);
}

// The map page: a line on top, the map, and the four commands.

export interface MapLayout {
  scale: Scale;
  top: Box;
  map: Box;
  commands: Button[];
}
const COMMANDS: readonly [string, number, Command][] = [
  ["Take", 21, { act: "take" }],
  ["Look", 22, { act: "look" }],
  ["Talk", 26, { act: "talk" }],
  ["Give", 25, { act: "give" }],
];
export function mapLayout(w: number, h: number, unit: number): MapLayout {
  const scale = scaleOf(unit);
  const { name, pad } = scale;
  const top = { x: 0, y: 0, w, h: name * 8 + pad * 2 };
  const across = w >= name * 8 * 26 ? 4 : 2;
  const rows = COMMANDS.length / across;
  const high = Math.max(name * 8 + pad * 2, Math.round(unit * 11));
  const each = Math.floor((w - pad * (across + 1)) / across);
  const under = h - rows * (high + pad) - pad;
  const commands = COMMANDS.map(([words, icon, ask], i) => ({
    box: { x: pad + (i % across) * (each + pad), y: under + pad + Math.floor(i / across) * (high + pad), w: each, h: high },
    words,
    icon,
    ask,
  }));
  return { scale, top, map: { x: 0, y: top.h, w, h: under - top.h }, commands };
}
/** The button at the right of the top line: the way back to the player, or the other map while he is under a roof. */
export function topButton(l: Letters, at: MapLayout, which: "centre" | "other", outside: boolean): Button {
  const words = which === "centre" ? "Back to me" : outside ? "Indoors" : "The land";
  const { scale, top } = at;
  const w = l.width(words, scale.name) + scale.pad * 3;
  return { box: { x: top.w - w - (scale.pad >> 1), y: 2, w, h: top.h - 4 }, words, page: which };
}
/** The line on top and the commands: drawn again only when `mapFrameKey` changes. */
export const mapFrameKey = (v: FaeryViews, button: Button | null) => [v.where, v.figures?.time, v.busy, button?.words].join("|");
export function drawMapFrame(s: Sheet, l: Letters, world: World, v: FaeryViews, at: MapLayout, button: Button | null): void {
  const { scale, top, map } = at;
  s.fill(0, 0, s.w, map.y, PAPER);
  s.fill(0, map.y + map.h, s.w, s.h - map.y - map.h, PAPER);
  const y = top.y + ((top.h - 8 * scale.name) >> 1);
  const room = (button ? button.box.x - scale.pad : top.w) - scale.pad;
  const end = l.text(s, v.where, scale.pad, y, scale.name, INK);
  const time = v.figures?.time ?? "";
  if (end + scale.pad * 3 + l.width(time, scale.name) <= room) l.text(s, time, room - l.width(time, scale.name), y, scale.name, RED);
  if (button) drawButton(s, l, world, button, scale);
  for (const b of at.commands) drawButton(s, l, world, b, scale, v.busy);
}

/** Where the map stands: the pixel of the world at the picture's left top, and device pixels a pixel of the world. */
export interface Camera {
  x: number;
  y: number;
  scale: number;
}
/** How long one drawing may work out new pictures of squares, in milliseconds: the rest follow with the next. */
const NEW_PICTURES_MS = 12;

/**
 * The land the player has seen, dark elsewhere. `under` shows what is under a roof. True when some
 * squares are still to be worked out and it should be drawn again.
 */
export function drawLand(s: Sheet, world: World, seen: Uint8Array, cam: Camera, under: boolean, city: boolean): boolean {
  const dark = packed(DARK);
  s.px.fill(dark);
  const from = under ? OUTSIDE_ROWS : 0,
    to = under ? ROWS : OUTSIDE_ROWS;
  const step = SQUARE * cam.scale;
  let size = 16;
  while (size < SQUARE && size < step) size *= 2;
  const X = (col: number) => Math.round((col * SQUARE - cam.x) * cam.scale),
    Y = (row: number) => Math.round((row * SQUARE - cam.y) * cam.scale);
  const cells = SQUARE / CELL;
  const until = performance.now() + NEW_PICTURES_MS;
  let more = false;
  const first = Math.max(0, Math.floor(cam.x / SQUARE)),
    last = Math.min(ACROSS - 1, Math.floor((cam.x + s.w / cam.scale) / SQUARE));
  for (let row = Math.max(from, Math.floor(cam.y / SQUARE)); row < to && Y(row) < s.h; row++)
    for (let col = first; col <= last; col++) {
      let any = 0;
      const show = new Uint8Array(cells * cells);
      for (let c = 0; c < show.length; c++)
        if (cellSeen(seen, col * cells + (c % cells), row * cells + Math.floor(c / cells))) any = show[c] = 1;
      if (!any) continue;
      const region = world.region(col, row),
        number = world.square(col, row, city);
      if (!world.has(region, number, size) && performance.now() > until) {
        more = true;
        continue;
      }
      const px = world.picture(region, number, size);
      const [x0, x1, y0, y1] = [X(col), X(col + 1), Y(row), Y(row + 1)];
      const a = Math.max(0, x0),
        b = Math.min(s.w, x1);
      for (let y = Math.max(0, y0); y < Math.min(s.h, y1); y++) {
        const sy = Math.floor(((y - y0) * size) / (y1 - y0));
        const rowOfCells = Math.floor((sy * cells) / size) * cells;
        for (let x = a; x < b; x++) {
          const sx = Math.floor(((x - x0) * size) / (x1 - x0));
          if (show[rowOfCells + Math.floor((sx * cells) / size)]) s.px[y * s.w + x] = px[sy * size + sx];
        }
      }
    }
  return more;
}

const ring = (s: Sheet, x: number, y: number, r: number, rgb: number) => {
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.sqrt(r * r - dy * dy);
    s.fill(x - half, y + dy, half * 2, 1, rgb);
  }
};
const dot = (s: Sheet, x: number, y: number, r: number, rgb: number) => {
  ring(s, x, y, r + Math.max(2, r >> 1), 0);
  ring(s, x, y, r + Math.max(1, r >> 2), WHITE);
  ring(s, x, y, r, rgb);
};
function sign(s: Sheet, words: string, x: number, y: number, k: number, rgb: number): void {
  const o = Math.max(1, k >> 1);
  for (const [dx, dy] of [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [a * o, b * o])))
    if (dx || dy) s.close(words, x + dx, y + dy, k, 0);
  s.close(words, x, y, k, rgb);
}

/** The marks on the land: places reached with their names, where the fairy brings him back to, the game's picture and the player. */
export function drawMarks(s: Sheet, places: Places, v: FaeryViews, cam: Camera, under: boolean, z: Scale): void {
  const X = (x: number) => Math.round((x - cam.x) * cam.scale),
    Y = (y: number) => Math.round((y - cam.y) * cam.scale);
  const here: Spot | null = under || v.hero.y < OUTSIDE_ROWS * SQUARE ? v.hero : v.outside;
  const r = Math.max(4, z.pad);
  const taken: Box[] = [];
  if (here) taken.push({ x: X(here.x) - r * 2, y: Y(here.y) - r * 2, w: r * 4, h: r * 4 });
  const free = (b: Box) => taken.every((t) => t.x + t.w <= b.x || b.x + b.w <= t.x || t.y + t.h <= b.y || b.y + b.h <= t.y);
  const name = (words: string, x: number, y: number, rgb: number, pin: boolean) => {
    if (x < -r || y < -r || x > s.w + r || y > s.h + r) return;
    if (pin) {
      s.fill(x - r / 2 - 2, y - r / 2 - 2, r + 4, r + 4, 0);
      s.fill(x - r / 2, y - r / 2, r, r, rgb);
    }
    const w = closeWidth(words) * z.word,
      h = z.word * 9;
    // Under the pin, over it, or beside it: the first that covers no other name; else the pin alone.
    for (const [bx, by] of [
      [x - w / 2, y + r],
      [x - w / 2, y - r - h],
      [x + r, y - h / 2],
      [x - r - w, y - h / 2],
    ]) {
      const b = { x: Math.max(2, Math.min(s.w - w - 2, bx)), y: by, w, h };
      if (b.y < 0 || b.y + h > s.h || !free(b)) continue;
      taken.push(b);
      sign(s, words, Math.round(b.x), Math.round(b.y), z.word, rgb);
      return;
    }
  };
  if (!under) {
    // Named places before rings, so that where room is short the names that matter most stand.
    const found = v.found.flatMap((f) => {
      const place = places.byId(f.id);
      return place ? [{ place, at: place.middle ?? f }] : [];
    });
    found.sort((a, b) => Number(a.place.ring) - Number(b.place.ring));
    for (const { place, at } of found) name(place.name, X(at.x), Y(at.y), place.ring ? RING : PLACE, place.middle !== null);
  }
  if (v.wake && v.wake.y >= OUTSIDE_ROWS * SQUARE === under && here && Math.hypot(v.wake.x - here.x, v.wake.y - here.y) * cam.scale > r * 4)
    name("You wake here", X(v.wake.x), Y(v.wake.y), WAKE, true);
  if (!here) return;
  if ((under || v.hero.y < OUTSIDE_ROWS * SQUARE) && VIEW_W * cam.scale > r * 6)
    s.frame(
      { x: X(v.view.x), y: Y(v.view.y), w: Math.round(VIEW_W * cam.scale), h: Math.round(VIEW_H * cam.scale) },
      Math.max(2, z.word >> 1),
      WHITE,
    );
  dot(s, X(here.x), Y(here.y), r, HERE);
}

// The page of the brother: a line a figure, with what it does.

interface Line {
  name: string;
  value: string;
  words: string;
  /** How full its bar is, 0 to 1, and its colour. */
  part?: number;
  rgb: number;
}
const state = (n: number, [some, much, harm]: readonly number[], words: readonly string[]) =>
  n > harm ? words[3] : n >= much ? words[2] : n >= some ? words[1] : words[0];

export function heroLines(f: Figures): Line[] {
  const lives = livesLeft(f.luck);
  const weapon = f.weapon < 0 ? null : ITEMS[f.weapon];
  return [
    {
      name: "Vitality",
      value: `${f.vitality} of ${f.most}`,
      words: "15, and 1 more for every 4 of bravery.",
      part: f.vitality / Math.max(1, f.most),
      rgb: f.vitality * 3 <= f.most ? RED : GREEN,
    },
    { name: "Bravery", value: `${f.bravery}`, words: `${missedBlows(f.bravery)} in 100 blows miss you. Each foe beaten adds 1.`, rgb: INK },
    {
      name: "Luck",
      value: `${f.luck}`,
      words: lives
        ? `The fairy saves you ${lives === 1 ? "once more" : `${lives} more times`}. A death costs 5.`
        : "The next death is the last for this brother.",
      rgb: lives ? INK : RED,
    },
    {
      name: "Kindness",
      value: `${f.kindness}`,
      words:
        f.kindness >= KIND_ENOUGH ? "Wizards and priests help you." : `Wizards and priests help from ${KIND_ENOUGH} on. Give to the poor.`,
      rgb: f.kindness >= KIND_ENOUGH ? INK : RED,
    },
    { name: "Gold", value: `${f.wealth}`, words: "Given to the poor, it can make you kinder.", rgb: INK },
    {
      name: "Hunger",
      value: `${f.hunger}`,
      words: state(f.hunger, HUNGRY, [
        "Not hungry.",
        "Hungry.",
        "Very hungry. Over 100 it costs vitality.",
        "Starving. It costs vitality.",
      ]),
      part: Math.min(1, f.hunger / HUNGRY[2]),
      rgb: f.hunger >= HUNGRY[1] ? RED : INK,
    },
    {
      name: "Tiredness",
      value: `${f.tiredness}`,
      words: state(f.tiredness, TIRED, [
        "Rested.",
        "Tired enough to sleep in a bed.",
        "Tired. Over 160 it costs vitality.",
        "Worn out. It costs vitality.",
      ]),
      part: Math.min(1, f.tiredness / TIRED[2]),
      rgb: f.tiredness >= TIRED[1] ? RED : INK,
    },
    {
      name: "In hand",
      value: weapon?.name ?? "Nothing",
      words: weapon ? (f.weapon === 3 ? `${weapon.does} ${f.arrows} left` : weapon.does) : "",
      rgb: INK,
    },
  ];
}
export function drawHero(s: Sheet, l: Letters, v: FaeryViews, unit: number): void {
  const z = scaleOf(unit);
  s.px.fill(packed(PAPER));
  if (!v.figures) return;
  const lines = heroLines(v.figures);
  const each = Math.floor((s.h - z.pad) / lines.length);
  const values = Math.max(...lines.map((x) => l.width(x.name, z.name))) + z.pad * 3;
  lines.forEach((line, i) => {
    const y = (z.pad >> 1) + i * each;
    if (i) s.fill(z.pad, y, s.w - z.pad * 2, Math.max(1, z.word >> 1), PAPER_DARK);
    const text = Math.round((each - (z.name + z.word) * 8 - z.pad / 2) / 2) + y + (z.word >> 1);
    l.text(s, line.name, z.pad, text, z.name, INK);
    const end = l.text(s, line.value, values, text, z.name, line.rgb);
    if (line.part !== undefined) {
      const bar = { x: Math.max(end + z.pad * 2, Math.round(s.w * 0.55)), y: text, w: 0, h: z.name * 7 };
      bar.w = s.w - z.pad - bar.x;
      s.fill(bar.x, bar.y, bar.w, bar.h, PAPER_DARK);
      s.fill(bar.x, bar.y, bar.w * Math.max(0, Math.min(1, line.part)), bar.h, line.rgb);
      s.frame(bar, Math.max(2, z.word >> 1), INK);
    }
    s.close(line.words, z.pad, text + z.name * 8 + (z.pad >> 1), z.word, INK);
  });
}

// The page of the bag: a row a thing, those with a button first.

export interface BagLayout {
  scale: Scale;
  rows: { box: Box; item: number; count: number }[];
  buttons: Button[];
  pages: number;
}
export function bagLayout(v: FaeryViews, w: number, h: number, unit: number, page: number): BagLayout {
  const scale = scaleOf(unit);
  const { name, word, pad } = scale;
  const high = (name + word) * 8 + pad * 2;
  const all = [...v.bag].sort((a, b) => Number(b.usable) - Number(a.usable) || a.item - b.item);
  const fit = Math.max(1, Math.floor(h / high));
  // More than one page of things: the last row is for the button that turns it.
  const per = all.length <= fit ? fit : Math.max(1, fit - 1);
  const pages = Math.max(1, Math.ceil(all.length / per));
  const at = page % pages;
  const shown = all.slice(at * per, (at + 1) * per);
  const wide = name * 8 * 5;
  const buttons: Button[] = shown.flatMap((b, i) =>
    b.usable
      ? [
          {
            box: { x: w - wide - pad, y: i * high + (pad >> 1), w: wide, h: high - pad },
            words: ITEMS[b.item].use ? "Use" : "Draw",
            ask: { use: b.item },
          },
        ]
      : [],
  );
  if (pages > 1)
    buttons.push({
      box: { x: pad, y: per * high + (pad >> 1), w: w - pad * 2, h: high - pad },
      words: `More things: ${at + 1} of ${pages}`,
      page: "more",
    });
  return { scale, rows: shown.map((b, i) => ({ box: { x: 0, y: i * high, w, h: high }, item: b.item, count: b.count })), buttons, pages };
}
export function drawBag(s: Sheet, l: Letters, world: World, v: FaeryViews, at: BagLayout): void {
  const { scale: z } = at;
  s.px.fill(packed(PAPER));
  const left = z.pad + 16 * z.word + z.pad;
  for (const [i, { box, item, count }] of at.rows.entries()) {
    const thing = ITEMS[item];
    if (i) s.fill(z.pad, box.y, s.w - z.pad * 2, Math.max(1, z.word >> 1), PAPER_DARK);
    if (thing.icon !== undefined) {
      const icon = world.icon(thing.icon);
      const k = Math.min(z.word, Math.floor((box.h - z.word) / icon.h));
      drawIcon(s, icon, z.pad + ((16 * z.word - icon.w * k) >> 1), box.y + ((box.h - icon.h * k) >> 1) + 1, k);
    }
    const end = l.text(s, thing.name, left, box.y + z.pad, z.name, INK);
    if (count > 1) l.text(s, `x ${count}`, end + z.pad * 2, box.y + z.pad, z.name, RED);
    if (v.figures?.weapon === item) l.text(s, "in hand", end + z.pad * 2, box.y + z.pad, z.name, RED);
    s.close(thing.does, left, box.y + z.pad + z.name * 8 + (z.pad >> 1), z.word, INK);
  }
  for (const b of at.buttons) drawButton(s, l, world, b, z, v.busy && !!b.ask);
}
