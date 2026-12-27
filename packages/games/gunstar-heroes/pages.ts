// The Weapons and Guardian pages and the palace's board as plain pixels. Pure: a tool sees what the player sees.
import type { Box, Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import { type Guardian, type Kind, type Palace, SQUARES } from "./guardians.ts";
import { type Arms, COLOURS, type Figure, NAMES, nameOf, SHOTS, shotOf, take } from "./weapons.ts";

// The top strip's blue, made dark enough to read on.
const BACK = 0x0a1838;
const BAND = 0x12254f;
const LINE = 0x5f86d8;
const TEXT = 0xffffff;
const HAND_BACK = 0x5a4600;
const YELLOW = 0xffd84a;
const GOOD = 0x79e08a;
const BAD = 0xff9a5a;
const BUTTON = 0x1f3f86;
const BUTTON_ON = 0x7a5c00;

/** Device pixels a letter pixel for a height of about Size 4 on the handheld's second screen. */
export const letters = (unit: number): number => Math.max(1, Math.round(unit * 0.52));
const step = (k: number): number => GLYPH_H * k + Math.round(k * 2.5);

/** Marks the letters lack, a row of bits each; the letters leave them open. */
const MARKS: Record<string, readonly number[]> = { "+": [0, 0, 2, 7, 2, 0, 0], ">": [0, 4, 2, 1, 2, 4, 0], "/": [0, 1, 1, 2, 2, 4, 4] };
function put(s: Sheet, words: string, x: number, y: number, k: number, rgb: number): void {
  s.close(words, x, y, k, rgb);
  for (let i = 0; i < words.length; i++) {
    const left = x + (i ? closeWidth(words.slice(0, i)) + 1 : 0) * k;
    MARKS[words[i]]?.forEach((bits, row) => {
      for (let col = 0; col < 3; col++) if (bits & (4 >> col)) s.fill(left + col * k, y + row * k, k, k, rgb);
    });
  }
}
const centred = (s: Sheet, words: string, b: Box, y: number, k: number, rgb: number): void =>
  put(s, words, b.x + ((b.w - closeWidth(words) * k) >> 1), y, k, rgb);

/** Words on as many lines as they need. */
export function lines(words: string, k: number, w: number): string[] {
  const out: string[] = [];
  for (const word of words.split(" ")) {
    const last = out[out.length - 1];
    if (last !== undefined && closeWidth(`${last} ${word}`) * k <= w) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}
/** Writes them and says where the next line would go. */
function write(s: Sheet, words: string, x: number, y: number, w: number, k: number, rgb: number): number {
  for (const line of lines(words, k, w)) {
    put(s, line, x, y, k, rgb);
    y += step(k);
  }
  return y;
}
/** The biggest letters, up to `most`, at which the words fit beside each other. */
const fitting = (words: string, w: number, most: number): number =>
  Math.max(1, Math.min(most, Math.floor(w / Math.max(1, closeWidth(words)))));

function button(s: Sheet, b: Box, words: string[], k: number, on: boolean): void {
  s.fill(b.x, b.y, b.w, b.h, on ? BUTTON_ON : BUTTON);
  s.frame(b, Math.max(2, Math.round(k / 2)), on ? YELLOW : LINE);
  const top = b.y + ((b.h - step(k) * words.length + Math.round(k * 2.5)) >> 1);
  words.forEach((line, i) => {
    centred(s, line, b, top + i * step(k), Math.min(k, fitting(line, b.w - 4 * k, k)), on ? YELLOW : TEXT);
  });
}
export const inside = (b: Box, x: number, y: number): boolean => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

/** Two small squares in the colours of the marks in the strip. */
function marks(s: Sheet, of: readonly number[], x: number, y: number, k: number): void {
  of.forEach((w, i) => {
    s.fill(x + i * 5 * k, y + k, 4 * k, 5 * k, COLOURS[w]);
  });
}

export interface WeaponTaps {
  /** What the switch button gives, by `firing`; empty with one weapon in hand. */
  firing: { box: Box; firing: number }[];
  rows: { box: Box; shot: number }[];
}
const sentenceEnd = (more: string): string => (more ? ` ${more}` : "");

export function drawWeapons(s: Sheet, a: Arms, figures: readonly Figure[], picked: number | null, unit: number): WeaponTaps {
  const pad = Math.round(unit * 1.2);
  // 260 letter pixels are what the table's widest names and its headings take.
  const k = Math.max(1, Math.min(letters(unit), Math.floor((s.w - 2 * pad) / 260)));
  s.fill(0, 0, s.w, s.h, BACK);
  const taps: WeaponTaps = { firing: [], rows: [] };
  const now = shotOf(a.hand);
  const next = a.lies ? take(a.hand, a.lies) : null;
  const after = next ? shotOf(next.hand) : -1;

  // The table takes what it needs from the bottom up; what is above it is for the moment.
  const named = SHOTS.map((shot) => shot.of.map((w) => NAMES[w]).join("+"));
  const name = pad + 11 * k;
  const nameEnd = name + Math.max(...named.map(closeWidth)) * k;
  const heads = ["Hit", "Hits/s", "Harm/s", "Reach", "Seek", "Wall"];
  const wide = heads.map((head) => closeWidth(head) * k);
  const gap = Math.max(k, Math.floor((s.w - pad - nameEnd - wide.reduce((sum, w) => sum + w, 0)) / heads.length));
  /** The right end of each column. */
  const ends = wide.map((_, i) => nameEnd + wide.slice(0, i + 1).reduce((sum, w) => sum + w + gap, 0));
  const row = Math.max(step(k), Math.min(Math.round(unit * 5.2), Math.floor((s.h * 0.68) / (SHOTS.length + 1))));
  const top = s.h - row * (SHOTS.length + 1);
  const inRow = (y: number): number => y + ((row - GLYPH_H * k) >> 1);
  const cells = (words: readonly (string | boolean)[], y: number, rgb: number): void =>
    words.forEach((cell, i) => {
      if (typeof cell === "string") put(s, cell, ends[i] - closeWidth(cell) * k, y, k, rgb);
      else if (cell) s.fill(ends[i] - (wide[i] >> 1) - 3 * k, y + (k >> 1), 6 * k, 6 * k, rgb);
    });
  s.fill(0, top, s.w, row, BAND);
  put(s, "Shot", pad, inRow(top), k, YELLOW);
  cells(heads, inRow(top), YELLOW);
  SHOTS.forEach((shot, i) => {
    const y = top + row * (i + 1);
    const box = { x: 0, y, w: s.w, h: row };
    taps.rows.push({ box, shot: i });
    if (i === now) s.fill(0, y, s.w, row, HAND_BACK);
    else if (i % 2) s.fill(0, y, s.w, row, BAND);
    if (i === after && i !== now) s.frame(box, Math.max(2, k >> 1), GOOD);
    else if (i === picked) s.frame(box, Math.max(2, k >> 1), LINE);
    const f = figures[i];
    const ink = i === now ? YELLOW : i === after ? GOOD : TEXT;
    marks(s, shot.of, pad, inRow(y), k);
    put(s, named[i], name, inRow(y), k, ink);
    const reach = shot.reach >= 320 ? "Far" : shot.reach > 140 ? "Half" : "Short";
    cells([String(f.hit), String(f.hits), String(f.near), reach, shot.seeks, shot.walls], inRow(y), ink);
  });

  let y = pad;
  const width = s.w - 2 * pad;
  if (a.room) {
    const half = Math.floor((s.w - 3 * pad) / 2);
    const way = [
      { fixed: false, head: "Free shot", text: "You run on while you fire. You shoot the way you go." },
      { fixed: true, head: "Fixed shot", text: "You stand still while you fire and aim all round." },
    ];
    const deep = Math.max(...way.map((v) => lines(v.text, k, half - 2 * pad).length));
    const h = pad * 2 + step(Math.round(k * 1.4)) + deep * step(k);
    way.forEach((v, i) => {
      const b = { x: pad + i * (half + pad), y, w: half, h };
      const on = a.room!.fixed === v.fixed;
      s.fill(b.x, b.y, b.w, b.h, on ? HAND_BACK : BAND);
      s.frame(b, Math.max(2, k >> 1), on ? YELLOW : LINE);
      put(s, v.head, b.x + pad, b.y + pad, Math.round(k * 1.4), on ? YELLOW : TEXT);
      write(s, v.text, b.x + pad, b.y + pad + step(Math.round(k * 1.4)), half - 2 * pad, k, TEXT);
    });
    y += h + pad;
  } else if (a.hand.first && a.hand.second) {
    const all = [1, 2, 3];
    const w = Math.floor((s.w - (all.length + 1) * pad) / all.length);
    const h = Math.max(step(k) * 2 + pad, Math.round(unit * 11));
    all.forEach((firing, i) => {
      const box = { x: pad + i * (w + pad), y, w, h };
      const shot = shotOf({ ...a.hand, firing });
      const harm = figures[shot]?.near ?? 0;
      button(s, box, [nameOf(shot), `${harm} a second`], k, firing === a.hand.firing);
      taps.firing.push({ box, firing });
    });
    y += h + pad;
  } else if (now >= 0) {
    put(s, nameOf(now), pad, y, Math.round(k * 1.6), YELLOW);
    y += step(Math.round(k * 1.6));
    if (!next) y = write(s, "One weapon. Pick up a second to fire both as one.", pad, y, width, k, TEXT) + (pad >> 1);
  } else y = write(s, "Nothing in hand. You can still throw and slide.", pad, y, width, k, TEXT);

  if (next && after >= 0) {
    // Before and after, in the place of the words.
    const harm = [now >= 0 ? figures[now].near : 0, figures[after].near];
    put(s, `On the ground: ${NAMES[a.lies]}`, pad, y, k, GOOD);
    const how = `Take it: Down and ${a.shotButton}`;
    put(s, how, s.w - pad - closeWidth(how) * k, y, k, TEXT);
    y += step(k);
    const big = fitting(`${nameOf(after)}  ${harm[0]} > ${harm[1]} a second`, width, Math.round(k * 1.3));
    put(s, nameOf(after), pad, y, big, TEXT);
    const figuresText = `${harm[0]} > ${harm[1]} a second`;
    put(s, figuresText, s.w - pad - closeWidth(figuresText) * big, y, big, harm[1] > harm[0] ? GOOD : harm[1] < harm[0] ? BAD : TEXT);
    y += step(big);
    write(s, next.left ? `You leave ${NAMES[next.left]}.` : "You leave nothing.", pad, y, width, k, TEXT);
    return taps;
  }
  const about = picked ?? now;
  if (about >= 0 && y < top) {
    const f = figures[about];
    const far = f.far === f.near ? "" : f.far ? `Far away ${f.far} a second.` : "Far away nothing.";
    const words = lines(`${picked === null ? "" : `${nameOf(about)}: `}${SHOTS[about].does}${sentenceEnd(far)}`, k, width);
    words.push(...lines("Counted near by, on one that stands still.", k, width));
    for (const line of words) {
      if (y + (GLYPH_H + 1) * k > top) break;
      put(s, line, pad, y, k, TEXT);
      y += step(k);
    }
  }
  return taps;
}

export interface GuardianView extends Guardian {
  /** What it began with, where the page saw it begin. */
  full: number | null;
}
export function drawGuardian(
  s: Sheet,
  g: GuardianView,
  a: Arms | null,
  figures: readonly Figure[],
  show: boolean,
  unit: number,
): Box | null {
  const k = letters(unit);
  const pad = Math.round(unit * 2);
  const width = s.w - 2 * pad;
  s.fill(0, 0, s.w, s.h, BACK);
  let y = pad;
  const head = fitting(g.name, width, Math.round(k * 2.2));
  put(s, g.name, pad, y, head, YELLOW);
  y += step(head);
  if (g.form) {
    put(s, `Form ${g.form.number} of ${g.form.of}`, pad, y, Math.round(k * 1.3), TEXT);
    y += step(Math.round(k * 1.3));
  }
  y += pad;
  const number = String(g.strength).replace(/\B(?=(\d{3})+$)/g, ",");
  const big = Math.min(
    Math.round(k * 6),
    Math.floor((s.h * 0.27) / GLYPH_H),
    Math.floor((width - closeWidth("left") * k * 1.5) / (closeWidth(number) + 3)),
  );
  const low = g.full !== null && g.strength * 4 <= g.full;
  put(s, number, pad, y, big, low ? GOOD : TEXT);
  put(s, "left", pad + (closeWidth(number) + 3) * big, y + (GLYPH_H * big - GLYPH_H * k * 1.5), Math.round(k * 1.5), TEXT);
  y += GLYPH_H * big + pad;
  if (g.full !== null) {
    const bar = { x: pad, y, w: width, h: Math.round(unit * 6) };
    s.fill(bar.x, bar.y, bar.w, bar.h, BAND);
    s.fill(bar.x, bar.y, Math.round((bar.w * Math.min(g.strength, g.full)) / g.full), bar.h, low ? GOOD : YELLOW);
    s.frame(bar, Math.max(2, k >> 1), LINE);
    y += bar.h + pad;
  }
  const shot = a ? shotOf(a.hand) : -1;
  const harm = shot >= 0 ? (figures[shot]?.near ?? 0) : 0;
  if (harm)
    y = write(s, `${nameOf(shot)}: about ${Math.max(1, Math.round(g.strength / harm))} seconds of hits.`, pad, y, width, k, TEXT) + pad;
  if (!g.how) return null;
  const box = { x: pad, y: 0, w: width, h: Math.round(unit * 13) };
  box.y = s.h - pad - box.h;
  const said = Math.round(k * 1.25);
  button(s, box, [show ? "Hide how to beat it" : "Show how to beat it"], said, show);
  // With many words the letters give way before the words do.
  if (show) write(s, g.how, pad, y, width, y + lines(g.how, said, width).length * step(said) > box.y ? k : said, GOOD);
  return box;
}

const FILLS: Record<Kind, number> = { start: 0x3a4a6a, fight: 0xa83a1c, items: 0x1f7a34, bare: 0x8a3a8a, back: 0x4a4a4a, black: 0x1c3f9a };
const SHORT: Record<Kind, string> = { start: "Start", fight: "Fight", items: "Item", bare: "No gun", back: "Back", black: "Boss" };
/** The board's places: eight along the top, two down the right side, eight back along the bottom, the start on the left. */
export const place = (i: number): { column: number; row: number } =>
  i === 0 ? { column: 0, row: 1 } : i <= 8 ? { column: i - 1, row: 0 } : i <= 10 ? { column: 7, row: i - 8 } : { column: 18 - i, row: 3 };

export function drawPalace(s: Sheet, p: Palace, names: boolean, picked: number | null, unit: number): { squares: Box[]; names: Box } {
  const k = letters(unit);
  const pad = Math.round(unit * 0.8);
  s.fill(0, 0, s.w, s.h, BACK);
  const button_ = { x: 0, y: s.h - Math.round(unit * 12), w: s.w, h: Math.round(unit * 12) };
  // Three lines of words stay free under the board.
  const board = button_.y - step(k) * 4 - pad * 2;
  const [w, h] = [Math.floor((s.w + pad) / 8) - pad, Math.floor((board + pad) / 4) - pad];
  const squares = p.squares.map((square, i) => {
    const { column, row } = place(i);
    const b = { x: column * (w + pad), y: row * (h + pad), w, h };
    s.fill(b.x, b.y, b.w, b.h, square.done ? BAND : FILLS[square.kind]);
    // What the next throw can reach.
    const near = i > p.here && i <= p.here + 6;
    if (near) s.frame(b, Math.max(3, k), YELLOW);
    if (i === p.here) {
      s.frame(b, Math.max(4, Math.round(k * 1.6)), TEXT);
      s.fill(b.x, b.y, b.w, step(k) + k, TEXT);
      centred(s, "You", b, b.y + k, fitting("You", b.w - 2 * k, k), 0x000000);
    } else centred(s, String(i), b, b.y + 2 * k, k, TEXT);
    const words = square.done ? ["Done"] : names ? square.on : SHORT[square.kind].split(" ");
    const top = b.y + step(k) + k + ((b.h - step(k) - k - words.length * step(k)) >> 1);
    words.forEach((word, n) => {
      centred(s, word, b, top + n * step(k), fitting(word, b.w - 2 * k, k), square.done ? GOOD : TEXT);
    });
    if (i === picked) s.frame({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 }, Math.max(3, k), GOOD);
    return b;
  });
  // The middle of the board, as in the palace, is for words.
  const middle = { x: w + pad, y: 0, w: 6 * (w + pad), h: 0 };
  const said = lines(
    p.here < SQUARES - 1 ? "A throw takes you 1 to 6 on: the squares framed yellow." : "The last square.",
    k,
    middle.w * 0.8,
  );
  said.forEach((line, i) => {
    centred(s, line, middle, 2 * h + pad + (pad >> 1) + Math.round((i - said.length / 2) * step(k)), k, YELLOW);
  });
  const about = p.squares[picked ?? p.here];
  const n = picked ?? p.here;
  let y = board + pad;
  if (names) {
    put(s, `${n ? `${n}  ` : ""}${about.name}${about.done ? ", done" : ""}`, 0, y, k, YELLOW);
    y += step(k);
    write(s, about.how, 0, y, s.w, k, TEXT);
  } else write(s, "Red: a fight. Green: a weapon and vitality. Done: nothing is left there.", 0, y, s.w, k, TEXT);
  button(s, button_, [names ? "Hide what waits" : "Show what waits on each square"], k, names);
  return { squares, names: button_ };
}
