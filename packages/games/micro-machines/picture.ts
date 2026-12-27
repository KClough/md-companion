// What the Race page draws beside and over the track's picture: the cars with their places, the way round, and the words. Plain
// boxes of pixels in our own letters, so that what a test draws is what a player sees. Pure.
import type { Arrow } from "./artmap.ts";
import { type CarStatus, LAST_RACE, type Status } from "./status.ts";
import { closeWidth, GLYPH_H, glyph } from "../shared/smallletters.ts";
import type { Sheet } from "../shared/sheet.ts";

/** Something that fills boxes of pixels: a Sheet, or a canvas. */
export interface Paint {
  fill(x: number, y: number, w: number, h: number, rgb: number): void;
}

/** The cars' colours, as the game paints them: orange, green, red, blue. */
export const CAR_COLOURS = [0xffb04a, 0x35c845, 0xff4438, 0x4f7cff] as const;
/** A rival has no name before the challenge has begun. */
const CAR_WORDS = ["Orange", "Green", "Red", "Blue"] as const;
const BACK = 0x10131c;
const INK = 0x0a0a0a;
const WHITE = 0xffffff;
const SOFT = 0xdfe8ff;
const GOLD = 0xffd84a;

function disc(p: Paint, x: number, y: number, r: number, rgb: number): void {
  for (let row = -r; row <= r; row++) {
    const half = Math.round(Math.sqrt(r * r - row * row));
    p.fill(x - half, y + row, half * 2 + 1, 1, rgb);
  }
}

/** A disc in a car's colour with its place in the race on it; the player's has a white rim and is bigger. `r` in pixels. */
export function mark(p: Paint, x: number, y: number, r: number, colour: number, place: number, yours: boolean): void {
  x = Math.round(x);
  y = Math.round(y);
  r = Math.round(yours ? r * 1.2 : r);
  const rim = Math.max(1, Math.round(r * 0.16));
  disc(p, x, y, r + rim * 2, INK);
  if (yours) disc(p, x, y, r + rim, WHITE);
  disc(p, x, y, r - (yours ? rim : 0), CAR_COLOURS[colour & 3]);
  const k = Math.max(1, Math.floor((r * 1.25) / GLYPH_H));
  const figure = glyph(String(place));
  figure?.forEach((bits, row) => {
    for (let col = 0; col < 5; col++)
      if (bits & (16 >> col)) p.fill(x - Math.floor(2.5 * k) + col * k, y - Math.floor(3.5 * k) + row * k, k, k, INK);
  });
}

/** An arrow head on the road, white with a dark rim. `turn` in radians, 0 to the right. */
export function arrow(p: Paint, x: number, y: number, r: number, turn: number, rgb = WHITE): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const inside = (dx: number, dy: number, grow: number): boolean => {
    const along = (dx * c + dy * s) / r;
    const aside = Math.abs(dy * c - dx * s) / r;
    // A chevron: two arms that meet in front.
    return along + aside <= 0.75 + grow && along + aside >= 0.05 - grow && aside <= 0.95 + grow / 2;
  };
  const reach = Math.ceil(r * 1.5);
  for (const [grow, colour] of [
    [0.24, INK],
    [0, rgb],
  ])
    for (let dy = -reach; dy <= reach; dy++) {
      let from = NaN;
      for (let dx = -reach; dx <= reach + 1; dx++) {
        const on = dx <= reach && inside(dx, dy, grow);
        if (on && Number.isNaN(from)) from = dx;
        else if (!on && !Number.isNaN(from)) {
          p.fill(Math.round(x) + from, Math.round(y) + dy, dx - from, 1, colour);
          from = NaN;
        }
      }
    }
}

/** The line a lap begins at: a chequered bar across the road. */
export function startLine(p: Paint, x: number, y: number, half: number, turn: number): void {
  const across = Math.abs(Math.cos(turn)) > Math.abs(Math.sin(turn));
  const cell = Math.max(2, Math.round(half / 5));
  const n = Math.round(half / cell);
  const box = (i: number, j: number, w: number, h: number, rgb: number): void => {
    const [a, b] = [Math.round(x) + (across ? j : i) * cell, Math.round(y) + (across ? i : j) * cell];
    p.fill(a, b, across ? h : w, across ? w : h, rgb);
  };
  box(-n, -1, 2 * n * cell, 2 * cell, INK);
  for (let i = -n; i < n; i++) box(i, (i & 1) - 1, cell, cell, WHITE);
}

/** Everything over the track's picture. `to` gives a place on the picture in the paint's pixels, `scale` those pixels for one of the game's, `unit` the page's layout unit in them. */
export function marks(
  p: Paint,
  way: readonly Arrow[],
  cars: readonly (CarStatus & { place: number })[],
  to: (x: number, y: number) => { x: number; y: number },
  scale: number,
  unit: number,
): void {
  way.forEach(({ x, y, turn }, i) => {
    const at = to(x, y);
    if (i === 0) startLine(p, at.x, at.y, Math.max(1.4 * unit, 48 * scale), turn);
    else arrow(p, at.x, at.y, Math.max(1.1 * unit, 14 * scale), turn);
  });
  // The leader's mark over the others', the player's over all.
  for (const car of [...cars].reverse().sort((a, b) => Number(a.car === 0) - Number(b.car === 0))) {
    const at = to(car.x, car.y);
    mark(p, at.x, at.y, 1.9 * unit, car.colour, car.place, car.car === 0);
  }
}

/** A line of words broken where it is too wide. */
export function broken(text: string, wide: number, k: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && closeWidth(`${last} ${word}`) * k <= wide) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** The title over the page: which race, and its name. */
export function title(game: Status): [string, string] {
  if (game.kind === "pair") return ["Head to head", "Points, of 8"];
  if (game.kind === "bonus") return ["Bonus race", "Beat the clock for a life"];
  if (game.race === 0) return ["Qualifying race", "Come first to get in"];
  if (game.race === LAST_RACE) return ["The last race", "Win it to be champion"];
  return [`Race ${game.race} of ${LAST_RACE}`, game.name];
}

/** The two lines about what comes next in the challenge. */
export function next(game: Status): string[] {
  if (game.kind !== "challenge" || game.race === 0 || game.race === LAST_RACE) return [];
  const lines: string[] = [];
  if (game.wins !== null) lines.push(`Win ${game.wins} more for a bonus race`);
  if (game.races !== null) lines.push(`Top two ${game.races} more ${game.races === 1 ? "time" : "times"}: a rival is out`);
  return lines;
}

/** The letters' sizes for a layout unit in device pixels: words, and headings and figures. */
export const sizes = (unit: number) => ({ word: Math.max(1, Math.round(unit * 0.56)), head: Math.max(1, Math.round(unit * 0.8)) });

class Column {
  y: number;
  private readonly s: Sheet;
  private readonly x: number;
  private readonly w: number;
  private readonly gap: number;
  constructor(s: Sheet, x: number, y: number, w: number, unit: number) {
    this.s = s;
    this.x = x;
    this.y = y;
    this.w = w;
    this.gap = Math.round(unit * 0.55);
  }
  space(n = 2): void {
    this.y += this.gap * n;
  }
  words(text: string, k: number, rgb: number): void {
    for (const line of broken(text, this.w, k)) {
      this.s.close(line, this.x, this.y, k, rgb);
      this.y += GLYPH_H * k + this.gap * 2;
    }
  }
  /** Words with a figure in the headings' size at the right. */
  figure(text: string, value: string, word: number, head: number): void {
    this.s.close(text, this.x, this.y + (head - word) * GLYPH_H, word, SOFT);
    this.s.close(value, this.x + this.w - closeWidth(value) * head, this.y, head, WHITE);
    this.y += GLYPH_H * head + this.gap * 2;
  }
}

/** The words beside the track during a race: the race, laps to go, the cars in their order, lives and what comes next. */
export function drawRace(s: Sheet, game: Status, unit: number): void {
  s.fill(0, 0, s.w, s.h, BACK);
  const { word, head } = sizes(unit);
  const pad = Math.round(unit * 1.2);
  const wide = s.w - pad * 2;
  const c = new Column(s, pad, pad, wide, unit);
  const [first, second] = title(game);
  c.words(first, broken(first, wide, head).length > 1 ? word : head, WHITE);
  if (second) c.words(second, word, GOLD);
  c.space();
  if (game.kind !== "bonus") {
    if (game.kind !== "pair") c.figure("Laps to go", String(game.laps), word, head);
    c.space();
    const r = Math.round(unit * 1.9);
    const high = Math.round(GLYPH_H * head + unit * 1.6);
    game.cars.forEach((car, i) => {
      const y = c.y + (high >> 1);
      mark(s, pad + Math.round(r * 1.5), y, r, car.colour, i + 1, car.car === 0);
      const x = pad + Math.round(r * 3.6);
      s.close(car.name || CAR_WORDS[car.colour & 3], x, y - ((GLYPH_H * head) >> 1), head, car.car === 0 ? GOLD : WHITE);
      if (game.kind === "pair") {
        const points = String(car.points);
        s.close(points, s.w - pad - closeWidth(points) * head, y - ((GLYPH_H * head) >> 1), head, WHITE);
      }
      c.y += high;
    });
    c.space();
  }
  if (game.kind !== "pair") c.figure("Lives", String(game.lives), word, head);
  c.space();
  for (const line of next(game)) c.words(line, word, SOFT);
}

/** Between the races: the state of the challenge and all eleven drivers. */
export function drawChallenge(s: Sheet, game: Status, unit: number): void {
  s.fill(0, 0, s.w, s.h, BACK);
  const { word, head } = sizes(unit);
  const pad = Math.round(unit * 2.5);
  const c = new Column(s, pad, pad, s.w - pad * 2, unit);
  const [first, second] = title(game);
  c.words(first, head, WHITE);
  if (second) c.words(second, word, GOLD);
  c.space(3);
  c.words(`Lives ${game.lives}`, head, WHITE);
  for (const line of next(game)) c.words(line, word, SOFT);
  c.space(3);
  const groups: [string, string, number][] = [
    ["In the race", names(game, "racing"), WHITE],
    ["Still to come", names(game, "waiting"), WHITE],
    ["Out", names(game, "out"), 0xff9a8a],
  ];
  if (game.drivers.length === 0) return;
  for (const [label, list, rgb] of groups) {
    if (!list) continue;
    c.words(label, word, GOLD);
    c.words(list, head, rgb);
    c.space(2);
  }
}

/** The drivers who stand so, in a line; the player among those in the race. */
export function names(game: Status, standing: "racing" | "waiting" | "out"): string {
  return game.drivers
    .filter((d) => d.standing === standing || (standing === "racing" && d.standing === "you"))
    .map((d) => (d.standing === "you" ? "You" : d.name))
    .join(", ");
}

/** How wide the words' column is beside a track of `track` pixels by `trackHigh` on a page of `w` by `h`: what the track leaves, and never too little for a name. */
export function wordsWidth(w: number, h: number, track: number, trackHigh: number, unit: number): number {
  const least = Math.round(unit * 48);
  return Math.max(least, w - Math.ceil((h * track) / trackHigh));
}
