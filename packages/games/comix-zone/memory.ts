// What Comix Zone keeps in work RAM, read the same way on the US, Europe and Japan releases
// (the routines sit at different ROM addresses, the variables do not move). Each was confirmed on
// the running game by the checks beside this file.

/** Health, a signed word: $04FF when full, zero or less when the hero is down. */
export const HEALTH = 0xbf04;
export const FULL_HEALTH = 0x04ff;
/** Continues left, a signed byte. A defeat takes one; below zero the game is over. */
export const CONTINUES = 0xbf06;
/** The page being played, 0 to 5 (two pages for each of the three episodes). */
export const PAGE = 0xbf1e;
/** The panel of the page the hero is in: its place in the page's own list of panels in the ROM, from 0. */
export const PANEL = 0xbf24;
/** The three item slots: each holds the address of the item's record, or 0 when empty. */
export const ITEM_SLOTS = [0xbefa, 0xbefc, 0xbefe] as const;
/** The low word of the pointer to the hero's record. */
export const HERO = 0xbf54;
/** The low word of the pointer to the record the hero last hit or was hit by. */
export const OPPONENT = 0xbf58;

/**
 * The game's own Control choices, a byte each: how A, B and C are dealt out (0 to 5) and what the
 * Custom button does (0 Block, 1 Shoulder smash, 2 Scissor kick, 3 Shaolin kick, 4 Macho yell).
 * The Europe and Japan releases keep a language byte before them, so theirs sit one byte later.
 */
export const CONTROL = {
  us: { buttons: 0xbfcd, custom: 0xbfce },
  europe: { buttons: 0xbfce, custom: 0xbfcf },
  japan: { buttons: 0xbfce, custom: 0xbfcf },
} as const;
/** The camera's top left corner on the page, signed words (it starts a little outside the page: -16, -8). */
export const CAMERA_X = 0xc004;
export const CAMERA_Y = 0xc002;

/** The pad word the game reads each frame: bit 15 is set while a six-button pad answers. */
export const PAD = 0xc18c;
export const sixButtonPad = (ram: Uint8Array): boolean => (ram[PAD] & 0x80) !== 0;

/** Offsets inside a record (the hero, an enemy, an item, a crate). */
export const REC = { flags: 0x0a, x: 0x0c, y: 0x0e, kind: 0x12, move: 0x28, strength: 0x3a } as const;

/** The strength the game gives a special move (the shoulder charge, the Custom moves): one that lands pays a fixed cost. */
export const CHARGE_STRENGTH = 0x0100;

export const u16 = (ram: Uint8Array, at: number): number => (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
export const s16 = (ram: Uint8Array, at: number): number => (u16(ram, at) << 16) >> 16;

export const health = (ram: Uint8Array): number => s16(ram, HEALTH);
export const continues = (ram: Uint8Array): number => (ram[CONTINUES] << 24) >> 24;
export const page = (ram: Uint8Array): number => u16(ram, PAGE);
export const panel = (ram: Uint8Array): number => u16(ram, PANEL);

/** Kinds of thing a record's kind word names, by its top nibble. */
export type Family = "fighter" | "solid" | "item" | "other";
export function family(kind: number): Family {
  const top = kind >> 12;
  if (top === 0) return "fighter";
  if (top === 1) return "solid";
  if (top === 3) return "item";
  return "other";
}

/** The items the first page hands out, by kind (the low byte counts through the item pictures). */
export const ITEM_NAMES: Record<number, string> = {
  0x3002: "Dynamite",
  0x3004: "Iced tea",
  0x3005: "Knife",
};

export interface Thing {
  /** The record's address in work RAM. */
  at: number;
  kind: number;
  x: number;
  y: number;
  move: number;
}

export function thing(ram: Uint8Array, at: number): Thing {
  return { at, kind: u16(ram, at + REC.kind), x: s16(ram, at + REC.x), y: s16(ram, at + REC.y), move: u16(ram, at + REC.move) };
}

/** The hero's record, or null before a page has started. */
export function hero(ram: Uint8Array): Thing | null {
  const at = u16(ram, HERO);
  return at >= 0x5000 && u16(ram, HERO - 2) === 0xffff ? thing(ram, at) : null;
}

/**
 * Every record in the page's working memory that looks live: the game keeps each one's position
 * twice (at $0C and again at $1A) with a pointer between. The memory is shared with picture data,
 * so a caller keeps only the kinds it knows.
 */
export function things(ram: Uint8Array): Thing[] {
  const out: Thing[] = [];
  for (let at = 0x5000; at < 0xbe00; at += 2) {
    // A record in use starts with a pointer into work RAM; a freed one keeps its other fields.
    if (u16(ram, at) !== 0xffff) continue;
    if (u16(ram, at + 0x16) !== 0xffff || u16(ram, at + 0x18) < 0x5000 || u16(ram, at + 8) !== 0 || u16(ram, at + 0x10) === 0) continue;
    if (u16(ram, at + 0x1a) !== u16(ram, at + REC.x) || u16(ram, at + 0x1c) !== u16(ram, at + REC.y)) continue;
    out.push(thing(ram, at));
  }
  return out;
}

/** The fighters checked so far, by kind: the first page's mutant and the hero's rat. */
export const MUTANT = 0x0008;
export const RAT = 0x000b;

/** The enemies standing in the panel: only the kinds checked so far (the first page's mutant). */
export function enemies(ram: Uint8Array): Thing[] {
  const me = u16(ram, HERO);
  return things(ram).filter((t) => t.at !== me && t.kind === MUTANT);
}

/** What each item slot holds: the item's kind, or 0 when the slot is empty. */
export function itemSlots(ram: Uint8Array): number[] {
  return ITEM_SLOTS.map((slot) => {
    const at = u16(ram, slot);
    return at ? u16(ram, at + REC.kind) : 0;
  });
}
