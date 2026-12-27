// The Weapons, Heroes and Ways pages as plain pixels. Pure: a test or a tool sees what the player sees.
import type { Box, Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import { BOMB, type Guardian, HEROES, type Part, type Way, type Weapon } from "./facts.ts";

const BACK = 0x0b1018;
const PLATE = 0x18222f;
const LINE = 0x4d6480;
const TEXT = 0xffffff;
/** What he does not hold: still light enough to read. */
const AWAY = 0xa9ccff;
const CHOSEN = 0xffd21e;
const CHOSEN_BOX = 0x4a3a00;
const HERE = 0x155c33;
const HERE_LINE = 0x6df09a;
const NEAR = 0xff9d3c;
const FAR = 0x5fc4ff;
const BLOOD = 0xff5a4a;
const LETTERS = ["", "A", "B", "C", "D", ""];
/** The bars' full length. */
const MOST = 350;

export interface WeaponsView {
  hero: number;
  /** The one in hand, and the one a tap asked for that is not there yet, or -1. */
  hand: number;
  wanted: number;
  /** Bit by slot: 0 the first gun, 1 to 4 the boxes A to D, 5 the bomb. */
  held: number;
  bombs: number;
  /** Two players: the game takes the weaker table of harm. */
  both: boolean;
  /** What one hit takes, by slot. */
  hits: number[];
  cases: number[];
  guardians: Guardian[];
  /** A tap takes a weapon: player 1 only. */
  taps: boolean;
}

/** Device pixels a letter pixel for about Size 4 on the handheld's second screen, less where the page is small. */
const letters = (s: Sheet, unit: number): number =>
  Math.max(1, Math.min(Math.round(unit * 0.52), Math.floor(s.w / 300), Math.floor(s.h / 225)));
const fitting = (words: string, w: number, most: number): number =>
  Math.max(1, Math.min(most, Math.floor(w / Math.max(1, closeWidth(words)))));

function bar(s: Sheet, x: number, y: number, w: number, h: number, part: number, rgb: number): void {
  s.fill(x, y, w, h, 0x05080c);
  s.fill(x, y, Math.max(0, Math.min(1, part)) * w, h, rgb);
}
/** Words on as many lines as they need. */
function wrap(words: string, w: number, k: number): string[] {
  const out: string[] = [];
  for (const word of words.split(" ")) {
    const line = out.length ? `${out[out.length - 1]} ${word}` : word;
    if (out.length && closeWidth(line) * k <= w) out[out.length - 1] = line;
    else out.push(word);
  }
  return out;
}

/** The rows of the page, by slot: the first gun is there only while no weapon has taken its box. */
export const rowsOf = (held: number): number[] => (held & 1 ? [0, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5]);

function guardians(s: Sheet, v: WeaponsView, b: Box, k: number): void {
  const pad = k * 3;
  const gun = v.hand === BOMB.slot ? null : HEROES[v.hero].weapons[v.hand];
  const each = Math.floor(b.h / v.guardians.length);
  v.guardians.forEach((g, i) => {
    const y = b.y + i * each;
    const big = v.guardians.length === 1;
    const n = big ? k * 2 : Math.round(k * 1.5);
    const count = `${g.left} of ${g.full}`;
    s.close(big ? "Guardian" : `Guardian ${i + 1}`, pad, y + pad + (n - k) * GLYPH_H, k, TEXT);
    s.close(count, s.w - pad - closeWidth(count) * n, y + pad, n, TEXT);
    const top = y + pad * 2 + n * GLYPH_H;
    const seconds = gun ? Math.ceil(g.left / (v.both ? gun.two : gun.one)[0]) : 0;
    const foot = big && gun ? GLYPH_H * k + pad : 0;
    bar(s, pad, top, s.w - pad * 2, Math.max(k * 2, each - (top - y) - pad - foot), g.left / g.full, BLOOD);
    if (foot) s.close(`${gun!.name}, close up, about ${seconds} second${seconds === 1 ? "" : "s"}`, pad, y + each - foot, k, NEAR);
  });
}

/** Draws the page and gives where a tap takes which weapon. */
export function drawWeapons(s: Sheet, v: WeaponsView, unit: number): { slot: number; box: Box }[] {
  const k = letters(s, unit);
  const pad = k * 3;
  const hero = HEROES[v.hero];
  s.fill(0, 0, s.w, s.h, BACK);
  const head = GLYPH_H * k * 2 + pad * 3;
  const foot = Math.round(s.h * 0.23);
  const rows = rowsOf(v.held);
  const high = Math.floor((s.h - head - foot) / rows.length);
  const badge = Math.round(s.w * 0.075);
  const far = s.w - Math.round(s.w * 0.19);
  const near = far - Math.round(s.w * 0.19);
  const hit = near - Math.round(s.w * 0.12);
  const wide = Math.round(s.w * 0.17);
  s.close(hero.name, pad, pad, k * 2, TEXT);
  const low = pad * 2 + GLYPH_H * k;
  s.close("Harm", hit, pad, k, TEXT);
  s.close("a hit", hit, low, k, TEXT);
  s.close("a second", near, pad, k, NEAR);
  s.close("close up", near, low, k, NEAR);
  s.close("a second", far, pad, k, FAR);
  s.close("far off", far, low, k, FAR);
  const taps: { slot: number; box: Box }[] = [];
  rows.forEach((slot, i) => {
    const b = { x: 0, y: head + i * high, w: s.w, h: high - k };
    const has = (v.held & (1 << slot)) !== 0;
    const inHand = v.hand === slot;
    const flies = v.cases.includes(slot);
    s.fill(b.x, b.y, b.w, b.h, flies ? HERE : inHand ? CHOSEN_BOX : PLATE);
    const box = { x: pad, y: b.y + k * 2, w: badge - pad, h: b.h - k * 4 };
    if (has) s.fill(box.x, box.y, box.w, box.h, inHand ? CHOSEN : LINE);
    else s.frame(box, k, LINE);
    const mark = slot === BOMB.slot ? String(v.bombs) : LETTERS[slot] || "A";
    const m = Math.round(k * 1.75);
    s.closeCentred(mark, box, box.y + ((box.h - GLYPH_H * m) >> 1), m, has ? (inHand ? 0x201400 : TEXT) : AWAY);
    const w: Pick<Weapon, "name" | "does"> = slot === BOMB.slot ? { name: "Bomb", does: "Hits the whole screen" } : hero.weapons[slot];
    const colour = inHand ? CHOSEN : has ? TEXT : AWAY;
    const room = hit - badge - pad * 2;
    const n = fitting(w.name, room, Math.round(k * 1.25));
    // A bomb is one more. A weapon he has already is worth points only.
    const does = !flies ? w.does : slot === BOMB.slot ? "Flying now, one more" : has ? "Flying now, only points" : "Flying now, new";
    const y = b.y + ((b.h - GLYPH_H * (n + k) - pad) >> 1);
    s.close(w.name, badge + pad, y, n, colour);
    s.close(does, badge + pad, y + GLYPH_H * n + pad, fitting(does, room, k), flies ? HERE_LINE : colour);
    const figure = Math.round(k * 1.5);
    const top = b.y + ((b.h - GLYPH_H * figure - k * 5) >> 1);
    s.close(String(v.hits[slot]), hit, top, figure, colour);
    if (slot === BOMB.slot) {
      const words = `About ${v.both ? BOMB.two : BOMB.one} each`;
      s.close(words, near, b.y + ((b.h - GLYPH_H * k) >> 1), fitting(words, s.w - near - pad, k), colour);
    } else {
      const [close, away] = v.both ? hero.weapons[slot].two : hero.weapons[slot].one;
      s.close(String(close), near, top, figure, colour);
      bar(s, near, top + GLYPH_H * figure + k * 2, wide, k * 3, close / MOST, NEAR);
      s.close(String(away), far, top, figure, colour);
      bar(s, far, top + GLYPH_H * figure + k * 2, wide, k * 3, away / MOST, FAR);
    }
    if (inHand || v.wanted === slot) s.frame(b, k, inHand ? CHOSEN : TEXT);
    if (has && v.taps) taps.push({ slot, box: b });
  });
  const below = { x: 0, y: s.h - foot, w: s.w, h: foot };
  if (v.guardians.length) guardians(s, v, below, k);
  else {
    const lines = [
      v.taps ? "Tap a weapon you have to take it in hand." : "Player 2's weapons.",
      "Losing a life loses the weapon in hand,",
      "unless you have the Tweak that keeps it.",
    ];
    lines.forEach((line, i) => {
      s.closeCentred(line, below, below.y + pad * 2 + i * (GLYPH_H * k + pad * 2), k, TEXT);
    });
  }
  return taps;
}

/** The four heroes side by side; `chosen` are the ones under the players' marks. */
export function drawHeroes(s: Sheet, chosen: readonly number[], unit: number): void {
  const k = letters(s, unit);
  const pad = k * 2;
  const line = GLYPH_H * k + k * 2;
  s.fill(0, 0, s.w, s.h, BACK);
  const wide = Math.floor(s.w / HEROES.length);
  const foot = line * 2 + pad * 2;
  const top = GLYPH_H * k * 2 + pad * 3;
  const facts = line * 3 + pad;
  const each = Math.floor((s.h - foot - top - facts) / 4);
  HEROES.forEach((hero, i) => {
    const b = { x: i * wide + (k >> 1), y: 0, w: wide - k, h: s.h - foot };
    const on = chosen.includes(i);
    s.fill(b.x, b.y, b.w, b.h, on ? CHOSEN_BOX : PLATE);
    s.closeCentred(hero.name, b, pad * 2, k * 2, on ? CHOSEN : TEXT);
    const inside = b.w - pad * 2;
    const x = b.x + pad;
    const lines = [...wrap(hero.size, inside, k), ...wrap(hero.moves, inside, k)];
    lines.forEach((words, n) => {
      const same = n < wrap(hero.size, inside, k).length ? hero.size === "Normal" : hero.moves === "One jump";
      s.closeCentred(words, b, top + n * line, k, same ? TEXT : CHOSEN);
    });
    hero.weapons.slice(1).forEach((w, n) => {
      const y = top + facts + n * each;
      s.fill(b.x, y, b.w, Math.max(1, k >> 1), LINE);
      const letter = LETTERS[n + 1];
      const after = (closeWidth(letter) + 4) * k;
      s.close(letter, x, y + pad, k, CHOSEN);
      wrap(w.name, inside - after, k).forEach((words, l) => {
        s.close(words, x + after, y + pad + l * line, k, TEXT);
      });
      const low = y + each - k * 3 - pad;
      const half = Math.floor((inside - pad) / 2);
      [NEAR, FAR].forEach((rgb, side) => {
        const at = x + side * (half + pad);
        s.close(String(w.one[side]), at, low - GLYPH_H * k - k, k, rgb);
        bar(s, at, low, half, k * 3, w.one[side] / MOST, rgb);
      });
    });
    if (on) s.frame(b, k, CHOSEN);
  });
  const y = s.h - foot + pad;
  const keys: [string, number][] = [
    ["Harm a second", TEXT],
    ["close up,", NEAR],
    ["far off.", FAR],
    ["You find A to D on the way.", TEXT],
  ];
  let x = pad;
  for (const [words, rgb] of keys) {
    s.close(words, x, y, k, rgb);
    x += (closeWidth(words) + 4) * k;
  }
  const alike = "All run and slide alike, and start with the same gun.";
  s.close(alike, pad, y + line, fitting(alike, s.w - pad * 2, k), TEXT);
}

interface Road {
  first: Way["first"];
  part: Part;
  choice: string;
  place: string;
  ends: string;
}
const ROADS: readonly Road[] = [
  { first: "highway", part: "nest", choice: "Fight on", place: "The alien nest", ends: "You destroy the alien and get out." },
  { first: "highway", part: "station", choice: "Surrender", place: "The space station", ends: "You save the Earth and die up there." },
  {
    first: "research",
    part: "base",
    choice: "Fight on",
    place: "The sea and the island base",
    ends: "Refuse the colonel and go home a hero. Join him and it is game over.",
  },
  { first: "research", part: "train", choice: "Surrender", place: "The army train", ends: "You beat the colonel and ride home." },
];

/** Draws the page and gives its button: the ways show only when asked for. */
export function drawWays(s: Sheet, way: Way | null, shown: boolean, unit: number): Box {
  // On a low page the letters shrink until the longest road is there to its last word.
  for (let k = letters(s, unit); ; k--) {
    const { button, bottom } = waysAt(s, way, shown, k);
    if (bottom <= s.h || k === 1) return button;
  }
}
function waysAt(s: Sheet, way: Way | null, shown: boolean, k: number): { button: Box; bottom: number } {
  const pad = k * 3;
  const line = GLYPH_H * k + k * 2;
  s.fill(0, 0, s.w, s.h, BACK);
  const button = (words: string, y: number, n: number): Box => {
    const w = closeWidth(words) * n + pad * 6;
    const b = { x: shown ? s.w - w : (s.w - w) >> 1, y, w, h: GLYPH_H * n + pad * 4 };
    s.fill(b.x, b.y, b.w, b.h, LINE);
    s.frame(b, k, TEXT);
    s.closeCentred(words, b, b.y + ((b.h - GLYPH_H * n) >> 1), n, TEXT);
    return b;
  };
  if (!shown) {
    const all = { x: 0, y: 0, w: s.w, h: s.h };
    ["Your choices lead to other stages", "and to six endings.", "This page tells all of them."].forEach((words, i) => {
      s.closeCentred(words, all, Math.round(s.h * 0.24) + i * (line + pad), k, TEXT);
    });
    return { button: button("Show the ways", Math.round(s.h * 0.56), Math.round(k * 1.5)), bottom: 0 };
  }
  const place = (b: Box, words: readonly string[], here: boolean, open = true): void => {
    s.fill(b.x, b.y, b.w, b.h, here ? CHOSEN_BOX : PLATE);
    s.frame(b, here ? k : Math.max(1, k >> 1), here ? CHOSEN : LINE);
    const y = b.y + ((b.h - line * words.length + k * 2) >> 1);
    words.forEach((w, i) => {
      s.closeCentred(w, b, y + i * line, k, here ? CHOSEN : open ? TEXT : AWAY);
    });
  };
  const back = button("Hide", 0, k);
  const gap = k * 2;
  const half = (s.w - gap) >> 1;
  const row = back.h;
  place({ x: 0, y: 0, w: back.x - gap, h: row }, ["1. The city. Then you choose"], way?.part === "city");
  let y = row + gap;
  const two = line * 2 + pad * 4;
  const first = way?.first ?? null;
  place({ x: 0, y, w: half, h: two }, ["Chase Joe", "2. The highway"], way?.part === "highway", first !== "research");
  place(
    { x: half + gap, y, w: half, h: two },
    ["Save the center", "2. The way to the center"],
    way?.part === "research",
    first !== "highway",
  );
  y += two + gap;
  place({ x: 0, y, w: half, h: row }, ["3. The junkyard"], way?.part === "junkyard");
  place({ x: half + gap, y, w: half, h: row }, ["4. The jungle"], way?.part === "jungle");
  y += row + gap;
  const arena = ["Hidden door in the shaft of the junkyard, to arena fights.", "They end the game too. You are lost in the past."];
  const most = Math.max(...arena.map(closeWidth)) * k;
  place(
    { x: 0, y, w: s.w, h: most > s.w ? line * 3 + pad * 2 : two },
    most > s.w ? arena.flatMap((w) => wrap(w, s.w - pad * 2, k)) : arena,
    way?.part === "arena",
  );
  y += two + gap;
  s.closeCentred("At the end of the jungle you choose again", { x: 0, y, w: s.w, h: line }, y + k, k, TEXT);
  y += line + gap;
  let bottom = 0;
  const quarter = Math.floor((s.w - gap * 3) / 4);
  ROADS.forEach((r, i) => {
    const b = { x: i * (quarter + gap), y, w: quarter, h: s.h - y };
    const open = first === null || first === r.first;
    const here = way?.part === r.part;
    s.fill(b.x, b.y, b.w, b.h, here ? CHOSEN_BOX : PLATE);
    s.frame(b, here ? k : Math.max(1, k >> 1), here ? CHOSEN : LINE);
    const inside = b.w - k * 4;
    let at = b.y + pad;
    const say = (words: string, rgb: number): void => {
      for (const w of wrap(words, inside, k)) {
        s.closeCentred(w, b, at, k, open ? rgb : AWAY);
        at += line;
      }
      at += k * 2;
    };
    say(r.first === "highway" ? "After Joe" : "After the center", TEXT);
    say(r.choice, NEAR);
    say(`5. ${r.place}`, TEXT);
    say(r.ends, HERE_LINE);
    bottom = Math.max(bottom, at);
  });
  return { button: back, bottom };
}
