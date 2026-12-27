// The second screen's pages, drawn dot by dot: the black bar at the foot of the game's picture made large, with the
// game's own figures, capitals and pictures from the cartridge; sentences are in our own small letters. What a tool
// draws with this is what the player sees. Pure.
import { u16 } from "../shared/bytes.ts";
import { type Box, packed, Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import {
  DAY_NAMES,
  type Form,
  FORMS,
  type Guardian,
  guardiansOf,
  type SetKind,
  type Status,
  tally,
  type TvSet,
  type Way,
  type WayKind,
  WEAPONS,
} from "./facts.ts";

const WHITE = 0xffffff;
const CYAN = 0x8fe6ff;
const GOLD = 0xffd84a;
const GREEN = 0x6dff9a;
const RED = 0xff8f7d;
const STEEL = 0x5a6f9e;
const CELL = 0x0a1020;

export const SET_COLOURS: Record<SetKind, number> = { weapon: GOLD, form: GREEN, body: RED, points: CYAN, restart: WHITE };
export const WAY_LOOKS: Record<WayKind, { rgb: number; tag: string; key: string }> = {
  out: { rgb: GOLD, tag: "Way out", key: "Out" },
  through: { rgb: 0xff9af0, tag: "Walk through", key: "Through" },
  drill: { rgb: GREEN, tag: "Drill", key: "Morph" },
  buggy: { rgb: GREEN, tag: "Buggy", key: "Morph" },
  rocket: { rgb: GREEN, tag: "Rocket", key: "Morph" },
  bomb: { rgb: GREEN, tag: "Bomb", key: "Morph" },
};

// ---- The game's own pictures

/** Where the cartridge keeps them, in tiles of 32 bytes: ten figures of two tiles, the capitals and small figures, an empty
 * and a full ball of energy, a life, and one picture of four tiles for each weapon. */
const ART: readonly (readonly [at: number, tiles: number])[] = [
  [0x19392, 20],
  [0xdd78e, 36],
  [0x1c688a, 2],
  [0xdcc6e, 4],
  ...WEAPONS.map((_, w) => [0x12d688 + (w * 6 + [2, 4, 3, 1, 4, 3][w]) * 128, 4] as const),
];
const [LETTERS, BALLS, LIFE, ICONS] = [20, 56, 58, 62];

export function artOf(rom: Uint8Array): Uint8Array {
  const out = new Uint8Array(ART.reduce((n, [, tiles]) => n + tiles * 32, 0));
  let to = 0;
  for (const [at, tiles] of ART) {
    out.set(rom.subarray(at, at + tiles * 32), to);
    to += tiles * 32;
  }
  return out;
}

/** The bar's colours; what is under 7 there is empty. */
const COLOURS = [
  0, 0xffffff, 0xdadada, 0xb6b6b6, 0x6d6d6d, 0x484848, 0x242424, 0, 0x00ffff, 0xff00ff, 0xffff00, 0xff2020, 0x20ff20, 0x3c78d0, 0x78a0e8,
  0xc0d0ff,
];
const CAPITALS = /[A-Z0-9]/;

export const sizes = (unit: number) => ({ word: Math.max(1, Math.round(unit * 0.5)), head: Math.max(1, Math.round(unit * 0.62)) });

export interface Button {
  box: Box;
  text: string;
  act: Asked;
}
/** What the player has tapped to see; all off at first, and kept. */
export interface Asked {
  sets?: boolean;
  ways?: boolean;
  photons?: boolean;
  whole?: boolean;
  morphs?: boolean;
  beat?: boolean;
  more?: boolean;
}

/** Draws straight on a canvas, for the marks on the map. */
export class Ink extends Sheet {
  private readonly ctx: Pick<CanvasRenderingContext2D, "fillRect" | "fillStyle">;
  constructor(ctx: Pick<CanvasRenderingContext2D, "fillRect" | "fillStyle">) {
    super(0, 0);
    this.ctx = ctx;
  }
  override fill(x: number, y: number, w: number, h: number, rgb: number): void {
    this.ctx.fillStyle = `#${rgb.toString(16).padStart(6, "0")}`;
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
}

export class Page {
  readonly buttons: Button[] = [];
  readonly s: Sheet;
  readonly unit: number;
  readonly art: Uint8Array;
  readonly word: number;
  readonly head: number;
  constructor(s: Sheet, unit: number, art: Uint8Array) {
    this.s = s;
    this.unit = unit;
    this.art = art;
    ({ word: this.word, head: this.head } = sizes(unit));
    s.px.fill(packed(0));
  }
  /** Words from `x`, smaller where they would be wider than `wide`; `side` 1 ends them at `x`, 0.5 centres them on it. */
  words(text: string, x: number, y: number, rgb: number, wide = Infinity, side = 0, k = this.word): void {
    while (k > 1 && closeWidth(text) * k > wide) k--;
    this.s.close(text, Math.round(x - closeWidth(text) * k * side), Math.round(y), k, rgb);
  }
  /** Words over as many lines as they need; gives the foot of the last. */
  lines(text: string, x: number, y: number, rgb: number, wide: number): number {
    let line = "";
    const put = (): void => {
      this.words(line, x, y, rgb, wide);
      y += (GLYPH_H + 3) * this.word;
    };
    for (const w of text.split(" ")) {
      if (line && closeWidth(`${line} ${w}`) * this.word > wide) {
        put();
        line = w;
      } else line = line ? `${line} ${w}` : w;
    }
    put();
    return y;
  }
  /** Tiles as the chip lays them: down, then across. Colour 7 is the bar's own black. */
  tiles(first: number, across: number, down: number, x: number, y: number, k: number, one?: number): void {
    for (let c = 0; c < across * 8; c++)
      for (let r = 0; r < down * 8; r++) {
        const two = this.art[(first + (c >> 3) * down + (r >> 3)) * 32 + (r & 7) * 4 + ((c & 7) >> 1)];
        const colour = c & 1 ? two & 15 : two >> 4;
        if (colour === 7 || colour === 0 || (one !== undefined && colour !== 8)) continue;
        this.s.fill(x + c * k, y + r * k, k, k, one ?? COLOURS[colour]);
      }
  }
  private capital(char: string): { tile: number; left: number; width: number } | null {
    if (!CAPITALS.test(char)) return null;
    const n = char <= "9" ? 26 + Number(char) : char.charCodeAt(0) - 65;
    let [left, right] = [8, 0];
    for (let c = 0; c < 8; c++)
      for (let r = 0; r < 8; r++) {
        const two = this.art[(LETTERS + n) * 32 + r * 4 + (c >> 1)];
        if ((c & 1 ? two & 15 : two >> 4) === 8) [left, right] = [Math.min(left, c), Math.max(right, c)];
      }
    return { tile: LETTERS + n, left, width: right - left + 1 };
  }
  /** A heading in the game's own capitals. */
  title(text: string, x: number, y: number, rgb: number, wide = Infinity, k = this.head): void {
    const parts = [...text.toUpperCase()].map((char) => ({ char, c: this.capital(char), w: closeWidth(char) }));
    const width = parts.reduce((n, p) => n + (p.c ? p.c.width : p.char === " " ? 3 : p.w) + 1, -1);
    while (k > 1 && width * k > wide) k--;
    for (const { char, c, w } of parts) {
      if (c) this.tiles(c.tile, 1, 1, x - c.left * k, y, k, rgb);
      else this.s.close(char, x, y, k, rgb);
      x += ((c ? c.width : char === " " ? 3 : w) + 1) * k;
    }
  }
  /** A number in the bar's own figures; ":" and "," between them. Gives its width. */
  number(text: string, x: number, y: number, k: number, draw = true): number {
    const from = x;
    for (const char of text) {
      const n = "0123456789".indexOf(char);
      if (n >= 0) {
        if (draw) this.tiles(n * 2, 1, 2, x, y, k);
        x += 9 * k;
      } else {
        if (draw) for (const r of char === ":" ? [4, 10] : [13]) this.s.fill(x + k, y + r * k, 2 * k, 2 * k, WHITE);
        x += 4 * k;
      }
    }
    return x - from - k;
  }
  /** The largest whole size at which a number fits. */
  fits(text: string, wide: number, high: number): number {
    let k = Math.max(1, Math.floor(high / 16));
    while (k > 1 && this.number(text, 0, 0, k, false) > wide) k--;
    return k;
  }
  cell(b: Box, rim = STEEL, back = CELL): void {
    this.s.fill(b.x, b.y, b.w, b.h, back);
    this.s.frame(b, Math.max(2, Math.round(this.unit * 0.3)), rim);
  }
  bar(b: Box, part: number, rgb: number): void {
    this.s.fill(b.x, b.y, b.w, b.h, 0x26324e);
    this.s.fill(b.x, b.y, b.w * Math.max(0, Math.min(1, part)), b.h, rgb);
  }
  /** A row of buttons, each a word or two. */
  row(b: Box, all: readonly { text: string; on: boolean; act: Asked }[]): void {
    const gap = this.unit * 1.2;
    const w = (b.w - gap * (all.length - 1)) / all.length;
    all.forEach(({ text, on, act }, i) => {
      const box = { x: Math.round(b.x + i * (w + gap)), y: Math.round(b.y), w: Math.round(w), h: Math.round(b.h) };
      this.cell(box, on ? GREEN : CYAN, on ? 0x0e3a22 : 0x16294e);
      this.words(text, box.x + box.w / 2, box.y + (box.h - GLYPH_H * this.word) / 2, on ? GREEN : WHITE, box.w - 2 * this.unit, 0.5);
      this.buttons.push({ box, text, act });
    });
  }
}

export const BUTTON = 12;
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// ---- Status

export function drawStatus(p: Page, s: Status): void {
  const { unit, word } = p;
  const [pad, gap] = [Math.round(1.6 * unit), Math.round(1.1 * unit)];
  const w = p.s.w - 2 * pad;
  p.title(`Day ${s.day + 1}  ${DAY_NAMES[s.day]}`, pad, pad, GOLD, w * 0.76);
  p.words(["Lame", "Wicked", "Insane"][s.level], pad + w, pad, CYAN, w * 0.2, 1);
  const top = pad + 8 * p.head + gap;
  const h = Math.floor((p.s.h - top - pad - 4 * gap) / 5);
  const half = Math.floor((w - gap) / 2);
  const inner = Math.round(1.3 * unit);
  const cell = (row: number, col: number, label: string, wide = half, rim = STEEL): Box => {
    const b = { x: pad + col * (half + gap), y: top + row * (h + gap), w: wide, h };
    p.cell(b, rim);
    p.words(label, b.x + inner, b.y + inner, CYAN, wide - 2 * inner);
    const up = GLYPH_H * word + inner * 1.8;
    return { x: b.x + inner, y: Math.round(b.y + up), w: wide - 2 * inner, h: Math.round(h - up - inner) };
  };
  const figure = (b: Box, text: string): number => {
    const k = p.fits(text, b.w, b.h);
    return p.number(text, b.x, b.y, k);
  };
  /** "12 of 203" and how far along that is. */
  const share = (b: Box, n: number, of: number): void => {
    const k = p.fits(String(of), b.w * 0.4, b.h);
    const at = b.x + p.number(String(n), b.x, b.y, k) + 1.8 * unit;
    const low = b.y + 16 * k - GLYPH_H * word - k;
    p.words(`of ${of}`, at, low, WHITE, b.w * 0.4);
    p.bar({ x: b.x + b.w * 0.7, y: b.y + 5 * k, w: b.w * 0.3, h: 6 * k }, of ? n / of : 0, CYAN);
  };
  const low = s.energy * 4 <= s.full || s.energy <= 1;
  const e = cell(0, 0, `Energy ${s.energy} of ${s.full}`, w, low ? RED : STEEL);
  const ball = Math.max(1, Math.floor(Math.min(e.h / 8, e.w / (9 * Math.max(4, s.full)))));
  for (let i = 0; i < s.full; i++) p.tiles(BALLS + (i < s.energy ? 1 : 0), 1, 1, e.x + i * 9 * ball, e.y + (e.h - 8 * ball) / 2, ball);
  figure(cell(1, 0, "Time left", half, s.seconds < 30 ? RED : STEEL), clock(s.seconds));
  figure(cell(1, 1, "Score"), String(s.score));
  const lives = cell(2, 0, "Lives in hand");
  const k = p.fits("9", lives.w, lives.h);
  p.tiles(LIFE, 2, 2, lives.x, lives.y, k);
  p.number(String(s.lives), lives.x + 19 * k, lives.y, k);
  figure(cell(2, 1, "Next life at"), String(s.nextLife));
  if (s.photonsOf) share(cell(3, 0, "Photons"), s.photons, s.photonsOf);
  else p.words("None on this day", cell(3, 0, "Photons").x, top + 3 * (h + gap) + h / 2, WHITE, half - 2 * inner);
  if (s.setsOf) share(cell(3, 1, "TV sets opened"), s.sets, s.setsOf);
  else p.words("None on this day", cell(3, 1, "TV sets opened").x, top + 3 * (h + gap) + h / 2, WHITE, half - 2 * inner);
  const m = cell(4, 0, "Multiplier", half, s.timesLeft ? GOLD : STEEL);
  const mk = p.fits("10", m.w * 0.4, m.h);
  p.title("x", m.x, m.y + 5 * mk, s.timesLeft ? GOLD : WHITE, Infinity, mk);
  const end = m.x + 8 * mk + p.number(String(s.times), m.x + 8 * mk, m.y, mk) + 3 * unit;
  if (s.timesLeft) {
    p.words(`${s.timesLeft} s left`, end, m.y + unit, WHITE, m.x + m.w - end);
    p.bar({ x: end, y: m.y + GLYPH_H * word + 2.6 * unit, w: m.x + m.w - end, h: 3 * unit }, s.timesLeft / 40, GOLD);
  }
  const g = cell(4, 1, "In hand");
  const gk = Math.max(1, Math.floor(g.h / 16));
  p.tiles(ICONS + s.weapon * 4, 2, 2, g.x, g.y, gk);
  const right = g.x + 19 * gk;
  p.words(WEAPONS[s.weapon].name, right, g.y + unit, WHITE, g.x + g.w - right);
  p.words(leftOf(s), right, g.y + unit + (GLYPH_H + 4) * word, GOLD, g.x + g.w - right);
}

/** What is left of the weapon in hand. */
function leftOf(s: Status): string {
  if (s.weapon === 0) return "Never runs out";
  if (s.weapon === 5) return `${Math.ceil(s.shots / 120)} s left`;
  return `${s.shots} ${s.shots === 1 ? "shot" : "shots"} left`;
}

// ---- Weapons and morphs

/** The buttons as the player has them: for each word of a morph's text. */
export type Hold = Record<string, string>;
const useOf = (f: Form, hold: Hold): string =>
  f.use.replace(/\|(.+?)\|/g, (_, w: string) => hold[w] ?? w).replace(/^./, (c) => c.toUpperCase());

export function drawWeapons(p: Page, s: Status, near: TvSet | null, asked: Asked, hold: Hold): void {
  const { unit, word } = p;
  const [pad, gap] = [Math.round(1.6 * unit), Math.round(1.1 * unit)];
  const w = p.s.w - 2 * pad;
  const foot = BUTTON * unit;
  const low = p.s.h - pad - foot;
  const morphs = s.form !== 0 || asked.morphs === true;
  p.row({ x: pad, y: low, w, h: foot }, [
    { text: morphs ? "Weapons" : "Morphs", on: false, act: { morphs: !morphs } },
    { text: asked.sets ? "TV sets on" : "TV sets off", on: asked.sets === true, act: { sets: !asked.sets } },
  ]);
  const line = GLYPH_H * word;
  // Under the list: the weapon in hand, and the TV set close by.
  const box = { x: pad, y: 0, w, h: Math.round(2 * line + 4.2 * unit) };
  box.y = Math.round(low - gap - box.h);
  const swap = near && (near.kind === "weapon" || near.kind === "form") ? near : null;
  p.cell(box, near ? GREEN : GOLD);
  const [tx, tw] = [box.x + 1.5 * unit, w - 3 * unit];
  const [y1, y2] = [box.y + 1.4 * unit, box.y + 2.6 * unit + line];
  if (near) {
    p.words(`TV set close by: ${near.text}`, tx, y1, GREEN, tw);
    const [now, then] = [WEAPONS[s.weapon], WEAPONS[near.weapon]];
    const same = near.weapon === s.weapon;
    p.words(
      near.kind === "weapon"
        ? same
          ? `${now.name} full again: ${then.lasts}`
          : `Hits ${now.harm} to ${then.harm}. ${then.lasts}, then the Blaster.`
        : swap
          ? (FORMS.find((f) => f.name === near.tag)?.opens ?? "")
          : "Eight shots open a set.",
      tx,
      y2,
      WHITE,
      tw,
    );
  } else if (s.form) {
    p.words(`You are the ${FORMS.find((f) => f.id === s.form)?.name}: ${s.formLeft} s left`, tx, y1, GOLD, tw);
    p.bar({ x: tx, y: y2, w: tw, h: line }, s.formLeft / 15, GOLD);
  } else {
    p.words(`${WEAPONS[s.weapon].name}: ${leftOf(s)}`, tx, y1, GOLD, tw);
    p.words(WEAPONS[s.weapon].does, tx, y2, WHITE, tw);
  }
  const room = box.y - gap - pad;
  // A narrow column has no room for a table: each thing takes lines of its own.
  const slim = w < 280 * word;
  if (morphs) {
    const row = room / FORMS.length;
    FORMS.forEach((f, i) => {
      const b = { x: pad, y: Math.round(pad + i * row), w, h: Math.floor(row - 2) };
      const colour = f.id === s.form ? GOLD : swap?.tag === f.name ? GREEN : WHITE;
      if (colour === WHITE) p.s.fill(b.x, b.y + b.h, w, 2, STEEL);
      else p.cell(b, colour);
      if (slim) {
        p.title(f.name, b.x + unit, b.y + unit, colour, w * 0.5);
        p.words(f.lasts, b.x + w - unit, b.y + unit, CYAN, w * 0.4, 1);
        const y = p.lines(useOf(f, hold), b.x + unit, b.y + unit + 10 * p.head, colour, w - 2 * unit);
        if (y + line < b.y + b.h) p.words(f.opens, b.x + unit, y, CYAN, w - 2 * unit);
        return;
      }
      p.title(f.name, b.x + unit, b.y + (b.h - 7 * p.head) / 2, colour, 23 * unit);
      const [x, wide] = [b.x + 26 * unit, w - 27 * unit];
      const y = b.y + (b.h - 2 * line - unit) / 2;
      p.words(useOf(f, hold), x, y, colour, wide);
      p.words(`${f.lasts}. ${f.opens}`, x, y + line + unit, CYAN, wide);
    });
    return;
  }
  const cols = [0.075, 0.27, 0.44, 0.625, 0.81].map((c) => pad + c * w);
  if (!slim)
    for (const [i, name] of ["", "Hits", "Shots a s", "Reach", "Comes with"].entries()) p.words(name, cols[i], pad, CYAN, w * 0.18);
  const from = pad + line + unit;
  const row = (box.y - gap - from) / WEAPONS.length;
  WEAPONS.forEach((g, i) => {
    const b = { x: pad, y: Math.round(from + i * row), w, h: Math.floor(row - 2) };
    const colour = i === s.weapon ? GOLD : swap?.kind === "weapon" && swap.weapon === i ? GREEN : WHITE;
    if (colour === WHITE) p.s.fill(b.x, b.y + b.h, w, 2, STEEL);
    else p.cell(b, colour);
    const k = Math.max(1, Math.floor(Math.min(b.h * 0.85, w * (slim ? 0.12 : 0.065)) / 16));
    p.tiles(ICONS + i * 4, 2, 2, b.x + 0.7 * unit, b.y + (b.h - 16 * k) / 2, k);
    if (slim) {
      const [x, y] = [b.x + 0.14 * w, b.y + (b.h - 2 * line - 1.5 * unit) / 2];
      p.words(g.name, x, y, colour, w * 0.45);
      p.words(g.lasts, b.x + w - unit, y, colour, w * 0.38, 1);
      p.words(`Hits ${g.harm}, ${g.rate}, ${g.reach.toLowerCase()}`, x, y + line + 1.5 * unit, CYAN, w * 0.85 - unit);
      return;
    }
    const y = b.y + (b.h - line) / 2;
    for (const [n, text] of [g.name, g.harm, g.rate, g.reach, g.lasts].entries())
      p.words(text, cols[n], y, colour, (cols[n + 1] ?? pad + w) - cols[n] - unit);
  });
}

// ---- Guardian

export function drawGuardian(p: Page, s: Status, g: Guardian | null, asked: Asked): void {
  const { unit, word } = p;
  const pad = Math.round(1.6 * unit);
  const w = p.s.w - 2 * pad;
  const foot = BUTTON * unit;
  const low = p.s.h - pad - foot;
  const all = guardiansOf(s.day);
  const step = (GLYPH_H + 5) * word;
  if (!g) {
    p.title("Guardian", pad, pad, GOLD, w);
    let y = pad + 12 * p.head;
    y = p.lines(
      all.length ? "Its strength shows here when you meet it." : "No guardian ends this day: look for the way out.",
      pad,
      y,
      WHITE,
      w,
    );
    if (!all.length) return;
    p.row({ x: pad, y: low, w, h: foot }, [
      { text: asked.beat ? "Hide the guardian" : "Show the guardian", on: asked.beat === true, act: { beat: !asked.beat } },
    ]);
    if (!asked.beat) return;
    for (const one of all) {
      y += 2 * unit;
      p.title(one.name, pad, y, RED, w * 0.7);
      p.words(`${one.full[s.level]} hits`, pad + w, y, WHITE, w * 0.3, 1);
      y = p.lines(one.tip, pad, y + 11 * p.head, WHITE, w);
    }
    return;
  }
  p.title(g.name, pad, pad, RED, w);
  const top = pad + 12 * p.head;
  const words = (asked.beat ? (w < 280 * word ? 7.4 : 4.4) : 1.2) * step;
  const high = low - top - words - 2 * step - 5 * unit;
  const k = p.fits(String(g.full), w * 0.55, high);
  const wide = p.number(String(g.left), pad, top, k);
  p.words("hits left", pad + wide + 2 * unit, top + 16 * k - 2.6 * step, WHITE, w - wide);
  p.words(`of ${g.full}`, pad + wide + 2 * unit, top + 16 * k - 1.3 * step, WHITE, w - wide);
  let y = top + 16 * k + 2 * unit;
  p.bar({ x: pad, y, w, h: 4.5 * unit }, g.left / g.full, g.left * 4 <= g.full ? RED : GOLD);
  y += 6.5 * unit;
  p.words(shotsFor(s, g), pad, y, GOLD, w);
  if (asked.beat) {
    y += step;
    p.words(g.open ? "Shots do harm now." : "Shots do nothing now.", pad, y, g.open ? GREEN : RED, w);
    p.lines(g.tip, pad, y + step, WHITE, w);
  }
  p.row({ x: pad, y: low, w, h: foot }, [
    { text: asked.beat ? "Hide how to beat it" : "How to beat it", on: asked.beat === true, act: { beat: !asked.beat } },
  ]);
}

/** What the weapon in hand still has to do. */
export function shotsFor(s: Status, g: Guardian): string {
  const { name } = WEAPONS[s.weapon];
  const hits = `${g.left} ${g.left === 1 ? "hit" : "hits"}`;
  if (s.weapon === 3) return `${name}: ${hits}, about ${Math.max(1, Math.ceil(g.left / 15))} s on it`;
  if (s.weapon === 4) return `${name}: ${g.left} to ${g.tip.includes("Orb") && g.left > 1 ? (g.left >> 1) - 1 : g.left - 1}`;
  if (s.weapon === 5) return `${name}: ${hits}, by touching it`;
  if (s.weapon === 1) return `${name}: ${hits}, ${Math.max(1, Math.ceil(g.left / 10))} s held`;
  return `${name}: ${g.left} ${g.left === 1 ? "shot that hits" : "shots that hit"}`;
}

// ---- Points

export function drawPoints(p: Page, s: Status, asked: Asked): void {
  const { unit, word } = p;
  const [pad, gap] = [Math.round(1.6 * unit), Math.round(1.1 * unit)];
  const w = p.s.w - 2 * pad;
  const foot = BUTTON * unit;
  const low = p.s.h - pad - foot;
  const line = GLYPH_H * word;
  const need = Math.max(0, s.nextLife - s.score);
  const box = { x: pad, y: pad, w, h: Math.round(line * 2 + 5 * unit) };
  p.cell(box, GOLD);
  const k = p.fits(String(need), w * 0.4, box.h - 2.4 * unit);
  const end = box.x + 1.5 * unit + p.number(String(need), box.x + 1.5 * unit, box.y + (box.h - 16 * k) / 2, k) + 2 * unit;
  const photons = Math.ceil(need / (10 * s.times));
  p.words("points to the next life", end, box.y + 1.7 * unit, WHITE, pad + w - end - unit);
  p.words(
    `${photons} ${photons === 1 ? "photon" : "photons"}${s.times > 1 ? ` at x${s.times}` : ""}`,
    end,
    box.y + 3.2 * unit + line,
    GOLD,
    pad + w - end - unit,
  );
  const lines = tally(s);
  let y = box.y + box.h + 2 * unit;
  p.title("If the day ended now", pad, y, CYAN, w);
  y += 8 * p.head + gap;
  const row = Math.min(11 * unit, (low - gap - y) / (lines.length + 1));
  const put = (name: string, n: number, more: string, rgb: number, i: number): void => {
    const at = y + i * row;
    const middle = at + (row - line) / 2;
    p.s.fill(pad, at + row - 2, w, 2, STEEL);
    p.words(name, pad, middle, rgb, w * 0.36);
    const text = String(n);
    const size = Math.max(1, Math.min(word, Math.floor((row - 6) / 16)));
    p.number(text, pad + w * 0.6 - p.number(text, 0, 0, size, false), at + (row - 16 * size) / 2, size);
    if (asked.more) p.words(more, pad + w * 0.64, middle, GREEN, w * 0.36);
  };
  for (const [i, l] of lines.entries()) put(l.name, l.now, l.more, WHITE, i);
  put(
    "Together",
    lines.reduce((n, l) => n + l.now, 0),
    s.photonsOf ? "No multiplier" : "",
    GOLD,
    lines.length,
  );
  p.row({ x: pad, y: low, w, h: foot }, [
    { text: asked.more ? "Hide what brings more" : "What brings more", on: asked.more === true, act: { more: !asked.more } },
  ]);
}

// ---- Under and on the map

/** The buttons under the map and one line that says what the marks are. */
export function drawUnderMap(p: Page, s: Status, found: readonly WayKind[], asked: Asked): void {
  const { unit, word } = p;
  const pad = Math.round(1.2 * unit);
  const w = p.s.w - 2 * pad;
  p.row({ x: pad, y: 0, w, h: BUTTON * unit }, [
    { text: "TV sets", on: asked.sets === true, act: { sets: !asked.sets } },
    { text: "Ways", on: asked.ways === true, act: { ways: !asked.ways } },
    { text: "Photons", on: asked.photons === true, act: { photons: !asked.photons } },
    { text: asked.whole ? "Near me" : "Whole map", on: false, act: { whole: !asked.whole } },
  ]);
  const y = BUTTON * unit + 1.3 * unit;
  const key: [name: string, rgb: number, way?: boolean][] = [];
  if (asked.sets && asked.whole)
    for (const [k, name] of [
      ["weapon", "Weapon"],
      ["form", "Morph"],
      ["body", "Energy"],
      ["points", "Points"],
      ["restart", "Restart"],
    ] as const)
      key.push([name, SET_COLOURS[k]]);
  if (asked.ways) {
    if (!found.length) key.push(["No ways to show", WHITE]);
    // The names stand on the map itself when it is near.
    for (const k of new Set(found))
      if (asked.whole && !key.some(([name]) => name === WAY_LOOKS[k].key)) key.push([WAY_LOOKS[k].key, WAY_LOOKS[k].rgb, true]);
  }
  if (!key.length) {
    p.words(s.photonsOf ? `Photons ${s.photons} of ${s.photonsOf}` : `Day ${s.day + 1}`, pad, y, WHITE, w * 0.5);
    p.words(s.setsOf ? `TV sets ${s.sets} of ${s.setsOf}` : DAY_NAMES[s.day], pad + w, y, WHITE, w * 0.5, 1);
    return;
  }
  const width = (k: number): number => key.reduce((n, [name]) => n + (closeWidth(name) + GLYPH_H + 2) * k + unit, 0);
  let k = word;
  while (k > 1 && width(k) > w + unit) k--;
  let x = pad + Math.max(0, (w + unit - width(k)) / 2);
  for (const [name, rgb, way] of key) {
    const mark = { x, y, w: GLYPH_H * k, h: GLYPH_H * k };
    if (way) p.s.frame(mark, k, rgb);
    else p.s.fill(mark.x, mark.y, mark.w, mark.h, rgb);
    p.words(name, x + (GLYPH_H + 2) * k, y, WHITE, Infinity, 0, k);
    x += (closeWidth(name) + GLYPH_H + 2) * k + unit;
  }
}

export interface MapMarks {
  sets: readonly TvSet[];
  ways: readonly Way[];
  photons: readonly (readonly [number, number])[];
  floors: readonly (readonly [x: number, y: number, w: number])[];
}

/** The marks over the map. `to` gives a place on the canvas, `scale` its dots for one of the game's; `k` the letters' size. */
export function drawMarks(
  ink: Sheet,
  marks: MapMarks,
  me: { x: number; y: number } | null,
  to: (x: number, y: number) => { x: number; y: number },
  scale: number,
  k: number,
): void {
  const near = scale > 0.8;
  for (const [x, y, w] of marks.floors) {
    const [a, b] = [to(x, y), to(x + w, y)];
    ink.fill(a.x, a.y, b.x - a.x, Math.max(2, 4 * scale), STEEL);
  }
  for (const [x, y] of marks.photons) {
    const p = to(x, y);
    const r = Math.max(2, Math.round(3 * scale));
    ink.fill(p.x - r - 1, p.y - r - 1, 2 * r + 2, 2 * r + 2, 0);
    ink.fill(p.x - r, p.y - r, 2 * r, 2 * r, CYAN);
  }
  const taken: Box[] = [];
  const tag = (text: string, x: number, y: number, rgb: number): void => {
    const [w, h] = [closeWidth(text) * k + 4 * k, GLYPH_H * k + 3 * k];
    const b = { x: Math.round(x - w / 2), y: Math.round(y - h), w, h };
    while (taken.some((t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h)) b.y -= Math.round(h + 2);
    taken.push(b);
    ink.fill(b.x, b.y, b.w, b.h, 0);
    ink.close(text, b.x + 2 * k, b.y + Math.round(1.5 * k), k, rgb);
  };
  for (const w of marks.ways) {
    const look = WAY_LOOKS[w.kind];
    const [a, b] = [to(w.x, w.y), to(w.x + w.w, w.y + w.h)];
    const least = 4 * k;
    const box = {
      x: Math.round(Math.min(a.x, (a.x + b.x - least) / 2)),
      y: Math.round(Math.min(a.y, (a.y + b.y - least) / 2)),
      w: Math.round(Math.max(least, b.x - a.x)),
      h: Math.round(Math.max(least, b.y - a.y)),
    };
    ink.frame({ x: box.x - 2, y: box.y - 2, w: box.w + 4, h: box.h + 4 }, k + 3, 0);
    ink.frame(box, k, look.rgb);
    if (near) tag(look.tag, box.x + box.w / 2, box.y - 3, look.rgb);
  }
  for (const s of marks.sets) {
    const p = to(s.x, s.y);
    const rgb = SET_COLOURS[s.kind];
    const r = near ? 2.2 * k : 1.7 * k;
    ink.fill(p.x - r - 2, p.y - r - 2, 2 * r + 4, 2 * r + 4, 0);
    ink.fill(p.x - r, p.y - r, 2 * r, 2 * r, rgb);
    if (near) tag(s.tag, p.x, p.y - r - 3, rgb);
  }
  if (!me) return;
  // Vectorman: a ring of four corners, so that he and what is under him stay in sight.
  const p = to(me.x, me.y);
  const r = Math.max(5.5 * k, 26 * scale);
  for (const [t, rgb] of [
    [k + 4, 0],
    [k, 0x39ff14],
  ] as const) {
    const o = (k + 4 - t) / 2;
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        const [x, y] = [p.x + sx * (r - o), p.y + sy * (r - o)];
        const arm = r * 0.7 - o;
        ink.fill(sx < 0 ? x : x - arm, sy < 0 ? y : y - t, arm, t, rgb);
        ink.fill(sx < 0 ? x : x - t, sy < 0 ? y : y - arm, t, arm, rgb);
      }
  }
}

/** The art is this cartridge's: the first figure and the first capital are where they should be. */
export const artIsThere = (rom: Uint8Array): boolean => u16(rom, 0x1939a) === 0x7213 && u16(rom, 0xdd792) === 0x7788;
