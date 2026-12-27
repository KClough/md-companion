// The Weapons page, drawn pixel by pixel in our own letters, so that what a test draws is what a player sees: the missile
// weapon in hand with what is left of it, the blade, and what each of the five missile weapons does. Pure.
import { u16 } from "../shared/bytes.ts";
import { type Box, packed, type Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import { type Arms, AXE, DAGGER, DYNAMITE, nameOf, PISTOL, RIFLE, STAKE, SWORD } from "./stage.ts";

/** Pictures of the things to pick up, 32 x 32 in 16 tiles, down and then across, and the colours the stages give them. */
const ART = 0x7b2b8;
const COLOURS = 0x6b3f8;
const MARK = 32;

/** What each does, as measured in the game. Every one costs a creature one point a hit. */
const DOES: Readonly<Record<number, string>> = {
  [STAKE]: "Fly fast and straight ahead",
  [AXE]: "Rise and fall in a high arc",
  [DYNAMITE]: "Lobbed far, bursts into four",
  [PISTOL]: "Straight, and the quickest to fire again",
  [RIFLE]: "Five pellets that spread as they fly",
};
const ORDER = [STAKE, AXE, DYNAMITE, PISTOL, RIFLE];

/** The pictures the page needs, small enough to be sent along: the 16 colours, and for each kind a letter a pixel (0: see-through). */
export interface Pictures {
  colours: number[];
  kinds: Record<number, string>;
}
export function pictures(rom: Uint8Array): Pictures {
  const colours = Array.from({ length: 16 }, (_, c) => {
    const word = u16(rom, COLOURS + c * 2);
    const level = (at: number): number => ((word >> at) & 7) * 36;
    return (level(1) << 16) | (level(5) << 8) | level(9);
  });
  const kinds: Record<number, string> = {};
  for (const kind of [DAGGER, ...ORDER, SWORD]) {
    let dots = "";
    for (let y = 0; y < MARK; y++)
      for (let x = 0; x < MARK; x++) {
        const pair = rom[ART + kind * 512 + ((x >> 3) * 4 + (y >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
        dots += (x & 1 ? pair & 15 : pair >> 4).toString(16);
      }
    kinds[kind] = dots;
  }
  return { colours, kinds };
}

const BACK = 0x120d12;
const WHITE = 0xffffff;
const GOLD = 0xffd27a;
const GREEN = 0x6dff9a;
const RED = 0xff9a7a;

export function draw(s: Sheet, game: Arms, feared: number, guardian: boolean, art: Pictures, unit: number): void {
  const word = Math.max(1, Math.round(unit * 0.5));
  const head = Math.max(1, Math.round(unit * 0.8));
  const words = (text: string, x: number, y: number, k: number, rgb: number, wide: number, side = 0): void => {
    while (k > 1 && closeWidth(text) * k > wide) k--;
    s.close(text, Math.round(x - closeWidth(text) * k * side), Math.round(y), k, rgb);
  };
  // Each as large as fits: the picture without the empty rows and columns round it.
  const mark = (kind: number, x: number, y: number, size: number): void => {
    const dots = [...(art.kinds[kind] ?? "")].flatMap((dot, i) =>
      dot === "0" ? [] : [{ x: i % MARK, y: Math.floor(i / MARK), rgb: art.colours[Number.parseInt(dot, 16)] }],
    );
    if (!dots.length) return;
    const [x0, y0] = [Math.min(...dots.map((d) => d.x)), Math.min(...dots.map((d) => d.y))];
    const [w, h] = [Math.max(...dots.map((d) => d.x)) + 1 - x0, Math.max(...dots.map((d) => d.y)) + 1 - y0];
    const k = Math.max(1, Math.floor(size / Math.max(w, h)));
    const [left, top] = [Math.round(x - (k * w) / 2), Math.round(y - (k * h) / 2)];
    for (const d of dots) s.fill(left + (d.x - x0) * k, top + (d.y - y0) * k, k, k, d.rgb);
  };
  const box = (b: Box, back: number, rim: number): void => {
    s.fill(b.x, b.y, b.w, b.h, back);
    s.frame(b, Math.max(2, Math.round(unit * 0.35)), rim);
  };
  s.px.fill(packed(BACK));
  const pad = Math.round(1.5 * unit);
  const w = s.w - 2 * pad;
  // In hand.
  const top = { x: pad, y: pad, w, h: Math.round(Math.min(s.h * 0.27, 30 * unit)) };
  const low = game.left <= 3;
  const has = game.missile > 0;
  box(top, 0x33200a, has && !low ? GOLD : RED);
  const size = Math.min(top.h * 0.85, 24 * unit);
  const at = top.x + 2 * unit + size / 2;
  mark(has ? game.missile : game.sword, at, top.y + top.h / 2, size);
  const left = at + size / 2 + 2 * unit;
  const wide = top.x + top.w - 2 * unit - left;
  const gap = (top.h - 2 * GLYPH_H * head - GLYPH_H * word) / 4;
  words(has ? nameOf(game.missile) : "No missiles", left, top.y + gap, head, WHITE, wide);
  words(has ? `${game.left} left` : game.none, left, top.y + 2 * gap + GLYPH_H * head, head, has && !low ? GOLD : RED, wide);
  words(`${nameOf(game.sword)}: never runs out`, left, top.y + 3 * gap + 2 * GLYPH_H * head, word, WHITE, wide);
  // What picking one up means.
  const foot = 2 * GLYPH_H * word + 1.5 * unit;
  words("Hold Down on a weapon to pick it up. You get ten,", pad, s.h - pad - foot, word, WHITE, w);
  words("and it replaces the missiles you carry.", pad, s.h - pad - GLYPH_H * word, word, WHITE, w);
  // All five.
  const from = top.y + top.h + pad;
  const row = (s.h - pad - foot - pad - from) / ORDER.length;
  ORDER.forEach((kind, i) => {
    const y = Math.round(from + row * i);
    const b = { x: pad, y, w, h: Math.floor(row - unit * 0.6) };
    const mine = kind === game.missile;
    const best = kind === feared;
    if (mine || best) box(b, best ? 0x0c2a18 : 0x33200a, best ? GREEN : GOLD);
    mark(kind, b.x + 7 * unit, b.y + b.h / 2, Math.min(b.h, 11 * unit));
    const x = b.x + 14 * unit;
    const room = b.w - 16 * unit;
    const space = (b.h - 2 * GLYPH_H * word) / 3;
    words(nameOf(kind), x, b.y + space, word, best ? GREEN : mine ? GOLD : WHITE, room * 0.4);
    if (best)
      words(
        guardian ? "Best on this guardian" : "Best on the next guardian",
        b.x + b.w - 2 * unit,
        b.y + space,
        word,
        GREEN,
        room * 0.62,
        1,
      );
    words(DOES[kind], x, b.y + 2 * space + GLYPH_H * word, word, WHITE, room);
  });
}
