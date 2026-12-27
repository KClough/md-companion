// What the Map page draws beside and over the maze's picture: the clock, the air, lives and letters, and the marks. Plain boxes
// of pixels in our own letters, so that what a test draws is what a player sees. Pure.
import { closeWidth, GLYPH_H, GLYPH_W, glyph } from "../shared/smallletters.ts";
import type { Sheet } from "../shared/sheet.ts";
import { LETTERS, ROUNDS, type Status } from "./level.ts";

/** Something that fills boxes of pixels: a Sheet, or a canvas. */
export interface Paint {
  fill(x: number, y: number, w: number, h: number, rgb: number): void;
}

const BACK = 0x10131c;
const INK = 0x0a0a0a;
const WHITE = 0xffffff;
const SOFT = 0xdfe8ff;
const GOLD = 0xffd84a;
const LATE = 0xff6a55;
const WATER = 0x6cc8ff;
const YOU = 0xf02c20;
const KIWI = 0x1f9a3c;
const WARP = 0x9a3cf0;
/** The six letters as the game paints them. */
const LETTER_COLOURS = [0xe81878, 0x2e6a10, 0xc81414, 0xd86a00, 0x5a6474, 0x20242c];
/** The chaser is near: from here the clock is red. */
const NEAR = 30;

function disc(p: Paint, x: number, y: number, r: number, rgb: number): void {
  for (let row = -r; row <= r; row++) {
    const half = Math.round(Math.sqrt(r * r - row * row));
    p.fill(x - half, y + row, half * 2 + 1, 1, rgb);
  }
}

/** A disc with a letter on it, or none, in a white rim. `r` in pixels. */
export function mark(p: Paint, x: number, y: number, r: number, rgb: number, letter = ""): void {
  x = Math.round(x);
  y = Math.round(y);
  r = Math.round(r);
  const rim = Math.max(1, Math.round(r * 0.16));
  disc(p, x, y, r + rim * 2, INK);
  disc(p, x, y, r + rim, WHITE);
  disc(p, x, y, r, rgb);
  const k = Math.max(1, Math.round((r * 1.3) / GLYPH_H));
  glyph(letter)?.forEach((bits, row) => {
    for (let col = 0; col < GLYPH_W; col++)
      if (bits & (16 >> col)) p.fill(x - Math.floor(2.5 * k) + col * k, y - Math.floor(3.5 * k) + row * k, k, k, WHITE);
  });
}

/** Everything over the maze's picture. `to` gives a place in the maze in the paint's pixels, `unit` the page's layout unit in them. */
export function marks(
  p: Paint,
  game: Status,
  secrets: boolean,
  to: (x: number, y: number) => { x: number; y: number },
  unit: number,
  you = game.you,
): void {
  if (secrets) {
    for (const { x, y, letter } of game.letters) {
      const at = to(x, y);
      mark(p, at.x, at.y, 1.7 * unit, LETTER_COLOURS[LETTERS.indexOf(letter)], letter);
    }
  }
  // A way that stands open is no secret any more.
  if (game.warp && (secrets || game.warp.shots === 0)) {
    const from = to(game.warp.x, game.warp.y);
    if (game.warp.to === game.round) {
      // Dots from the hidden way to where it comes out.
      const out = to(game.warp.out.x, game.warp.out.y);
      const n = Math.max(1, Math.round(Math.hypot(out.x - from.x, out.y - from.y) / (2.2 * unit)));
      for (let i = 1; i < n; i++) {
        const [x, y] = [from.x + ((out.x - from.x) * i) / n, from.y + ((out.y - from.y) * i) / n];
        disc(p, Math.round(x), Math.round(y), Math.round(0.6 * unit), INK);
        disc(p, Math.round(x), Math.round(y), Math.round(0.42 * unit), WHITE);
      }
      mark(p, out.x, out.y, 1.2 * unit, WARP);
    }
    mark(p, from.x, from.y, 1.9 * unit, WARP, "W");
  }
  if (game.kiwi) {
    const kiwi = to(game.kiwi.x, game.kiwi.y);
    mark(p, kiwi.x, kiwi.y, 1.9 * unit, KIWI, "K");
  }
  const at = to(you.x, you.y);
  mark(p, at.x, at.y, 1.5 * unit, YOU);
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

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
export const title = ({ round }: Status): string => (ROUNDS[round] === "Final" ? "Final round" : `Round ${ROUNDS[round]}`);
/** What the hidden way is, in words. */
export function warpWords({ warp, round }: Status): string {
  if (!warp) return "No hidden way in this round";
  const out = warp.to === round ? "the dot" : ROUNDS[warp.to] === "Final" ? "the final round" : `round ${ROUNDS[warp.to]}`;
  if (warp.shots === 0) return `Walk into W: it leads to ${out}`;
  return `Shoot W ${warp.shots} ${warp.shots === 1 ? "time" : "times"}: a way to ${out}`;
}

/** How wide the words' column is beside a maze of `maze` pixels by `mazeHigh` on a page of `w` by `h`: what the maze leaves, and never too little. */
export function wordsWidth(w: number, h: number, maze: number, mazeHigh: number, unit: number): number {
  return Math.max(Math.round(unit * 48), w - Math.ceil((h * maze) / mazeHigh));
}

/** The words beside the maze. A sheet wider than high has them in two columns. */
export function drawWords(s: Sheet, game: Status, secrets: boolean, unit: number): void {
  s.fill(0, 0, s.w, s.h, BACK);
  const word = Math.max(1, Math.round(unit * 0.56));
  const head = Math.max(1, Math.round(unit * 0.8));
  const big = Math.max(2, Math.round(unit * 1.7));
  const pad = Math.round(unit * 1.4);
  const gap = Math.round(unit * 1.1);
  const two = s.w > s.h;
  const wide = (two ? s.w >> 1 : s.w) - pad * 2;
  let x = pad;
  let y = pad;
  const words = (text: string, k: number, rgb: number): void => {
    for (const line of broken(text, wide, k)) {
      s.close(line, x, y, k, rgb);
      y += GLYPH_H * k + gap;
    }
  };
  words(title(game), head, WHITE);
  y += gap;
  if (game.seconds > 0) {
    words("Chaser in", word, GOLD);
    words(clock(game.seconds), big, game.seconds <= NEAR ? LATE : WHITE);
  } else {
    words("The chaser is here!", head, LATE);
  }
  // Air only while some is missing; its room stays, so that nothing below jumps.
  const air = y + gap;
  if (game.air !== null) {
    y = air;
    s.close("Air", x, y + (big - word) * GLYPH_H, word, WATER);
    const figure = String(game.air);
    s.close(figure, x + wide - closeWidth(figure) * big, y, big, game.air <= 5 ? LATE : WATER);
  }
  y = air + GLYPH_H * big + gap * 2;
  if (two) {
    x += s.w >> 1;
    y = pad;
  }
  const lives = String(game.lives);
  s.close("Lives", x, y + (head - word) * GLYPH_H, word, SOFT);
  s.close(lives, x + wide - closeWidth(lives) * head, y, head, WHITE);
  y += GLYPH_H * head + gap * 2;
  // The six letters: the player's in their colours, the others hollow.
  const each = Math.floor(wide / 6);
  const r = Math.min(Math.round(unit * 2), Math.floor(each * 0.42));
  [...LETTERS].forEach((letter, i) => {
    const at = x + each * i + (each >> 1);
    if (game.held[i]) mark(s, at, y + r, r * 0.86, LETTER_COLOURS[i], letter);
    else {
      disc(s, at, y + r, r, 0x7f8aa0);
      disc(s, at, y + r, r - Math.max(2, Math.round(unit * 0.25)), BACK);
      const k = Math.max(1, Math.round((r * 1.1) / GLYPH_H));
      s.close(letter, at - Math.floor(2.5 * k), y + r - Math.floor(3.5 * k), k, SOFT);
    }
  });
  y += r * 2 + gap * 2;
  const legend = (rgb: number, letter: string, text: string): void => {
    const q = Math.round(unit * 1.8);
    mark(s, x + Math.round(q * 1.4), y + q, q, rgb, letter);
    s.close(text, x + Math.round(q * 3.4), y + q - ((GLYPH_H * word) >> 1), word, SOFT);
    y += q * 2 + gap;
  };
  legend(YOU, "", "You");
  if (game.kiwi) legend(KIWI, "K", "Kiwi to free");
  else legend(WARP, "W", "The way out");
  y += gap >> 1;
  if (secrets || game.warp?.shots === 0) words(warpWords(game), word, SOFT);
  else words("All six letters: a life", word, SOFT);
}
