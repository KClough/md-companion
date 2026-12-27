// The Fighters, Moves and Foes pages as plain pixels. Pure: a test or a tool sees what the player sees.
import type { Box, Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import { FIGHTERS, type Fighter, type Find, type Foe, LIFE, MOVES, type MoveId, PRICE, type Weapon } from "./facts.ts";

const BACK = 0x0b1018;
const PLATE = 0x18222f;
const LINE = 0x4d6480;
const TEXT = 0xffffff;
const CHOSEN = 0xffd21e;
const CHOSEN_BOX = 0x4a3a00;
const BEST = 0x6df09a;
const HARM = 0xff9d3c;
const BLOOD = 0xff5a4a;
/** The two players' marks. */
const PLAYER = [0xff8f80, 0x8fb8ff];

/** The words for the console's buttons as the player has them; "" where nothing is set. */
export type Buttons = Record<"A" | "B" | "C" | "X" | "Y", string>;

export interface Side {
  /** 0 or 1, and the fighter's number. */
  player: number;
  fighter: number;
  weapon: Weapon | null;
}
export interface FoesView {
  foes: (Foe & { full: number })[];
  sides: Side[];
  ground: Find[];
  /** The player asked how a guardian is beaten, and what is hidden. */
  help: boolean;
}

/** Device pixels a letter pixel for about Size 4 on the handheld's second screen, less where the page is small. */
const letters = (s: Sheet, unit: number): number =>
  Math.max(1, Math.min(Math.round(unit * 0.52), Math.floor(s.w / 300), Math.floor(s.h / 205)));
const fitting = (words: string, w: number, most: number): number =>
  Math.max(1, Math.min(most, Math.floor(w / Math.max(1, closeWidth(words)))));
const rightTo = (s: Sheet, words: string, x: number, y: number, k: number, rgb: number): void =>
  s.close(words, x - closeWidth(words) * k, y, k, rgb);

const COST = `Special: ${PRICE} strength if it hits. Forward: always ${PRICE}.`;
const FIGURES: { name: string; of: (f: Fighter) => number }[] = [
  { name: "Walks in a second", of: (f) => f.walk },
  { name: "Jumps up", of: (f) => f.jump },
  { name: "Reach of a blow", of: (f) => f.reach },
  ...MOVES.map(({ id, name }) => ({ name, of: (f: Fighter) => f.harm[id] })),
];

/** The four side by side; `chosen` holds the fighter under each player's mark. */
export function drawFighters(s: Sheet, chosen: readonly number[], unit: number): void {
  const k = letters(s, unit);
  const pad = k * 2;
  s.fill(0, 0, s.w, s.h, BACK);
  const head = GLYPH_H * k * 2 + pad * 2;
  const foot = GLYPH_H * k + pad * 2;
  const high = Math.floor((s.h - head - foot) / (FIGURES.length + 1));
  const first = Math.round(s.w * 0.36);
  const wide = Math.floor((s.w - first) / FIGHTERS.length);
  FIGHTERS.forEach((f, i) => {
    const b = { x: first + i * wide, y: 0, w: wide - k, h: s.h - foot };
    const on = chosen.includes(i);
    s.fill(b.x, b.y, b.w, b.h, on ? CHOSEN_BOX : PLATE);
    const n = fitting("Skate", b.w - pad * 2, k * 2);
    s.closeCentred(f.name, b, head - pad - GLYPH_H * n, n, on ? CHOSEN : TEXT);
    if (on) s.frame(b, k, CHOSEN);
  });
  let y = head;
  FIGURES.forEach(({ name, of }, n) => {
    if (n === 3) {
      s.close("Harm of", pad, y + ((high - GLYPH_H * k) >> 1), k, HARM);
      s.fill(0, y, s.w, Math.max(1, k >> 1), LINE);
      y += high;
    }
    const at = y + ((high - GLYPH_H * k) >> 1);
    s.close(name, pad, at, k, TEXT);
    const all = FIGHTERS.map(of);
    const best = Math.max(...all);
    all.forEach((figure, i) => {
      const b = { x: first + i * wide, y, w: wide - k, h: high };
      s.closeCentred(String(figure), b, at, k, figure === best ? BEST : TEXT);
    });
    y += high;
  });
  const words = COST;
  s.close(words, pad, s.h - foot + pad, fitting(words, s.w - pad * 2, k), TEXT);
}

/** How a move is made, with the player's own buttons. */
export function pressOf(id: MoveId, buttons: Buttons): string {
  const { B, C, X, Y } = buttons;
  if (id === "back") return X ? `${X}, or ${B} and ${C}` : `${B} and ${C} together`;
  const words = MOVES.find((m) => m.id === id)!.press.replace(/\{([ABC])\}/g, (_, b: "A" | "B" | "C") => buttons[b]);
  return id === "forward" && Y ? `${Y}, or ${words}` : words;
}

const weaponWords = (w: Weapon): string =>
  `${w.name}: ${w.harm ? `${w.harm} a blow` : "throw it"}, ${w.falls ? `may fall ${w.falls} more time${w.falls === 1 ? "" : "s"}` : "gone at the next fall"}`;

/** Every move of the fighter in hand; with two players both. */
export function drawMoves(s: Sheet, sides: readonly Side[], buttons: Buttons, unit: number): void {
  const k = letters(s, unit);
  const pad = k * 2;
  s.fill(0, 0, s.w, s.h, BACK);
  const armed = sides.filter((p) => p.weapon);
  const line = GLYPH_H * k + pad * 2;
  const head = GLYPH_H * k * 2 + pad * 2;
  const foot = line * (1 + armed.length);
  const high = Math.floor((s.h - head - foot) / MOVES.length);
  const column = Math.round(s.w * 0.15);
  const press = Math.round(s.w * 0.34);
  const end = s.w - column * sides.length;
  s.close(sides.length > 1 ? "Moves" : (FIGHTERS[sides[0]?.fighter ?? 0]?.name ?? ""), pad, pad, k * 2, CHOSEN);
  sides.forEach((p, i) => {
    const b = { x: end + i * column, y: 0, w: column, h: head };
    const name = sides.length > 1 ? FIGHTERS[p.fighter].name : "Harm";
    const n = fitting(name, column - pad, sides.length > 1 ? Math.round(k * 1.5) : k);
    s.closeCentred(name, b, head - pad - GLYPH_H * n, n, sides.length > 1 ? PLAYER[p.player] : HARM);
  });
  MOVES.forEach(({ id, name }, n) => {
    const y = head + n * high;
    s.fill(0, y, s.w, high - Math.max(1, k >> 1), PLATE);
    const at = y + ((high - GLYPH_H * k) >> 1);
    s.close(name, pad, at, fitting(name, press - pad * 2, k), TEXT);
    const words = pressOf(id, buttons);
    s.close(words, press, at, fitting(words, end - press - pad, k), CHOSEN);
    sides.forEach((p, i) => {
      const figure = Math.round(k * 1.25);
      const b = { x: end + i * column, y, w: column, h: high };
      s.closeCentred(String(FIGHTERS[p.fighter].harm[id]), b, y + ((high - GLYPH_H * figure) >> 1), figure, HARM);
    });
  });
  let y = s.h - foot + pad;
  for (const p of armed) {
    const words = `${sides.length > 1 ? `${FIGHTERS[p.fighter].name}'s ` : ""}${weaponWords(p.weapon!)}`;
    s.close(words, pad, y, fitting(words, s.w - pad * 2, k), BEST);
    y += line;
  }
  s.close(COST, pad, y, fitting(COST, s.w - pad * 2, k), TEXT);
}

const times = (n: number): string => (n === 1 ? "once" : `${n} times`);
/** What helps against a guardian, from the figures of the two. */
export function helpAgainst(foe: Foe, fighter: Fighter): string[] {
  const best = (["forward", "dash", "throw", "charge"] as const)
    .map((id) => ({ name: MOVES.find((m) => m.id === id)!.name, harm: fighter.harm[id] }))
    .sort((a, b) => b.harm - a.harm)
    .slice(0, 2)
    .map(({ name, harm }) => `${name} ${times(Math.ceil(foe.left / harm))}`);
  const reach = !foe.reach
    ? []
    : foe.reach >= fighter.reach
      ? [`It reaches ${foe.reach}, your fist ${fighter.reach}: do not wait for it.`]
      : [`Your fist reaches ${fighter.reach}, its blows ${foe.reach}: strike first.`];
  return [
    `Beats it: ${best.join(" or ")}.`,
    ...reach,
    "Blows miss off your line: step up or down.",
    "While your special runs nothing can hit you.",
  ];
}

/** Draws the page and gives the button for the help, or null where nobody needs it. */
export function drawFoes(s: Sheet, v: FoesView, unit: number): Box | null {
  const k = letters(s, unit);
  const pad = k * 3;
  const line = GLYPH_H * k + pad;
  s.fill(0, 0, s.w, s.h, BACK);
  const guardian = v.foes.find((f) => f.guardian);
  const fighter = FIGHTERS[v.sides[0]?.fighter ?? 0];

  // At the foot: what lies about and what is in the hands.
  const low = [
    ...v.sides.flatMap((p) =>
      p.weapon
        ? [{ words: `${v.sides.length > 1 ? `${FIGHTERS[p.fighter].name}: ` : "In hand. "}${weaponWords(p.weapon)}`, rgb: BEST }]
        : [],
    ),
    ...v.ground
      .filter((g) => v.help || g.what !== LIFE)
      .slice(0, 3)
      .map((g) => ({ words: `On the ${g.where}: ${typeof g.what === "string" ? g.what : weaponWords(g.what)}`, rgb: CHOSEN })),
  ];
  const foot = low.length ? low.length * line + pad : 0;
  low.forEach(({ words, rgb }, i) => {
    s.close(words, pad, s.h - foot + pad + i * line, fitting(words, s.w - pad * 2, k), rgb);
  });

  let button: Box | null = null;
  let bottom = s.h - foot;
  if (guardian || v.ground.some((g) => g.what === LIFE)) {
    const words = v.help ? "Hide" : guardian ? "How to beat it" : "Show what is hidden";
    const lines = v.help && guardian ? helpAgainst(guardian, fighter) : [];
    const h = GLYPH_H * k + pad * 3;
    bottom -= h + lines.length * line + pad;
    const w = closeWidth(words) * k + pad * 6;
    button = { x: v.help ? s.w - w : (s.w - w) >> 1, y: bottom + pad, w, h };
    s.fill(button.x, button.y, button.w, button.h, LINE);
    s.frame(button, k, TEXT);
    s.closeCentred(words, button, button.y + ((h - GLYPH_H * k) >> 1), k, TEXT);
    if (v.help && guardian) s.close(`Against ${guardian.name}`, pad, button.y + ((h - GLYPH_H * k) >> 1), k, CHOSEN);
    lines.forEach((l, i) => {
      s.close(l, pad, button!.y + h + pad + i * line, fitting(l, s.w - pad * 2, k), TEXT);
    });
  }
  if (!v.foes.length) {
    s.closeCentred("Nobody left on the screen.", { x: 0, y: 0, w: s.w, h: bottom }, (bottom - GLYPH_H * k) >> 1, k, TEXT);
    return button;
  }
  // A guardian takes the room of two, and no row grows past a fifth of the page.
  const parts = v.foes.reduce((n, f) => n + (f.guardian ? 2 : 1), 0);
  const part = Math.min(Math.floor(bottom / parts), Math.floor(s.h / 5));
  let y = 0;
  for (const f of v.foes) {
    const high = part * (f.guardian ? 2 : 1);
    s.fill(0, y, s.w, high - k, PLATE);
    if (f.guardian) s.frame({ x: 0, y, w: s.w, h: high - k }, k, BLOOD);
    const big = Math.max(1, Math.min(f.guardian ? k * 2 : Math.round(k * 1.5), Math.floor((high - pad * 3) / 2 / GLYPH_H)));
    s.close(f.name, pad, y + pad, big, f.guardian ? CHOSEN : TEXT);
    const count = f.left === f.full ? String(f.left) : `${f.left} of ${f.full}`;
    rightTo(s, count, s.w - pad, y + pad, big, TEXT);
    if (f.hit) {
      const from = pad * 3 + closeWidth(f.name) * big;
      const words = `hits for up to ${f.hit}, reaches ${f.reach}`;
      const n = fitting(words, s.w - from - closeWidth(count) * big - pad * 3, k);
      s.close(words, from, y + pad + (big - n) * GLYPH_H, n, HARM);
    }
    const top = y + pad * 2 + big * GLYPH_H;
    const w = s.w - pad * 2;
    const h = Math.max(k, y + high - k - pad - top);
    s.fill(pad, top, w, h, 0x05080c);
    s.fill(pad, top, (w * f.left) / Math.max(1, f.full), h, BLOOD);
    y += high;
  }
  return button;
}
