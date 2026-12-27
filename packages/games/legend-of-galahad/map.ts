// A level's ground and what lies in it, read from work RAM. A level is one sheet of 240 by 96 blocks of 16 pixels. Most
// have two parts on the same sheet, the open country and the caves behind a door, each with tiles of its own: only the
// part the player is in can be drawn, so each part is known by its place on the sheet.
import { s16, u16, u32 } from "../shared/bytes.ts";
import { A_PART, CAMERA_X, CAMERA_Y, KEY, level, LEVEL, PACKED, PART, THING, THINGS } from "./memory.ts";

export const ACROSS = 240;
export const DOWN = 96;
const SHEET = 0x3000;
/** Where the pairs of blocks are, four bytes each, in the levels that are held that way. */
const PAIRS = 0x51c0;
/** The first tile of block 0, in the last colours, before the sprites that ask for it. */
const FIRST = 0x6020;

/** The block at a place, without looking whether the place is on the sheet. */
export function block(ram: Uint8Array, x: number, y: number): number {
  if (ram[PACKED] !== 1) return ram[SHEET + y * ACROSS + x];
  const at = SHEET + (y >> 1) * 180 + (x >> 2) * 3;
  const pair = x & 2 ? u16(ram, at + 1) & 0xfff : u16(ram, at) >> 4;
  return ram[PAIRS + pair * 4 + (y & 1) * 2 + (x & 1)];
}

/** The chip's entry for a cell of 8 pixels of the sheet. */
export const entry = (ram: Uint8Array, x: number, y: number): number => FIRST + block(ram, x >> 1, y >> 1) * 4 + (y & 1) * 2 + (x & 1);

/** By level: from a column on, the second part is above this row (96: all of the column). No line: one part only. */
const SECOND: Record<number, readonly (readonly [number, number])[]> = {
  1: [[0, 31]],
  2: [
    [0, 48],
    [57, 53],
    [121, 48],
    [205, 0],
  ],
  3: [
    [91, 40],
    [169, 96],
  ],
  4: [
    [150, 43],
    [180, 51],
  ],
  5: [[133, 45]],
  6: [[179, 96]],
  7: [[98, 96]],
  8: [[160, 96]],
  9: [[117, 30]],
  10: [[119, 96]],
  11: [
    [155, 22],
    [162, 96],
  ],
  12: [[162, 96]],
  13: [[176, 72]],
  15: [
    [159, 84],
    [176, 96],
  ],
  16: [[146, 96]],
  17: [[184, 96]],
  18: [
    [120, 32],
    [131, 96],
  ],
  19: [[168, 96]],
};

/** The part a block belongs to: 0 or 1. */
export function partAt(at: number, x: number, y: number): number {
  let above = 0;
  for (const [from, row] of SECOND[at] ?? []) if (x >= from) above = row;
  return y < above ? 1 : 0;
}

/** Each part's ground on the sheet with five rows of air over it: left, top, and the first column and row past it, in blocks. */
export type Room = readonly [number, number, number, number];
const ROOMS: Record<number, readonly Room[]> = {
  1: [
    [0, 46, 205, 93],
    [178, 1, 231, 28],
  ],
  2: [
    [0, 28, 240, 96],
    [11, 0, 186, 53],
  ],
  3: [
    [0, 0, 158, 96],
    [91, 0, 230, 96],
  ],
  4: [
    [0, 0, 240, 96],
    [150, 0, 229, 44],
  ],
  5: [
    [0, 0, 240, 96],
    [133, 2, 221, 41],
  ],
  6: [
    [0, 0, 167, 96],
    [179, 0, 240, 96],
  ],
  7: [
    [0, 0, 75, 94],
    [98, 4, 222, 90],
  ],
  8: [
    [0, 0, 159, 96],
    [168, 1, 239, 96],
  ],
  9: [
    [3, 0, 240, 96],
    [117, 0, 237, 28],
  ],
  10: [
    [0, 0, 119, 96],
    [119, 0, 239, 95],
  ],
  11: [
    [0, 1, 161, 96],
    [155, 0, 237, 95],
  ],
  12: [
    [1, 0, 161, 96],
    [162, 0, 238, 95],
  ],
  13: [
    [0, 0, 180, 96],
    [176, 1, 239, 66],
  ],
  14: [[5, 0, 105, 96]],
  15: [
    [0, 0, 159, 96],
    [159, 7, 240, 84],
  ],
  16: [
    [0, 0, 136, 91],
    [146, 9, 239, 68],
  ],
  17: [
    [3, 0, 177, 95],
    [184, 11, 240, 49],
  ],
  18: [
    [1, 0, 131, 96],
    [120, 0, 240, 96],
  ],
  19: [
    [0, 0, 168, 94],
    [168, 0, 238, 92],
  ],
  20: [[18, 6, 189, 95]],
  21: [[25, 27, 139, 95]],
};
export const room = (ram: Uint8Array): Room | null => ROOMS[level(ram)]?.[ram[PART] & 1] ?? null;

/** What a chest or an enemy leaves, by number ($26B22). */
const COINS = [0, 2, 10, 50, 100, 500, 1000, 0, 0, 0, 0, 0, 100, 500];
const KEY_THING = 14;
const FINDS: Record<number, [string, string]> = {
  7: ["A", "Armour, 1 hit point"],
  8: ["F", "Daggers fly farther"],
  9: ["L", "Extra life"],
  10: ["X", "Deadly: costs a life"],
  11: ["B", "Rune bomb"],
};
const SHOP = 0x01;
const CHEST = 0x20;
const LOOSE = 0x0e;
const PORTAL = 0x21;
const HURT_KINDS = [2, 3, 4];

export interface Mark {
  letter: string;
  x: number;
  y: number;
}
export interface Line {
  letter: string;
  text: string;
}

export interface Place {
  /** The level, and the part of it: the picture's name. */
  key: string;
  level: number;
  /** All in pixels of the part's picture. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  /** The portal key is in hand. */
  hasKey: boolean;
  /** The key is in the level's other part. */
  keyPast: boolean;
  shop: Mark | null;
  /** Only once asked for: the key, the portal, the doors, what the chests hold. */
  marks: Mark[];
  lines: Line[];
}

/** Doors between the parts: the camera's place, in blocks across and rows, where Down goes through. */
const DOORS = [
  [0x0f68, 0x0f6c],
  [0x0f70, 0x0f74],
];
/** The player's middle in the picture. */
export const PLAYER_X = 160;
export const PLAYER_Y = 100;

export const areaKey = (ram: Uint8Array): string => `level ${u16(ram, LEVEL)}.${ram[PART] & 1}`;

export function place(ram: Uint8Array): Place | null {
  const at = room(ram);
  if (!at) return null;
  const now = level(ram);
  const part = ram[PART] & 1;
  const left = at[0] * 16;
  const top = at[1] * 16;
  const hasKey = ram[KEY] === 1;
  const screenX = u16(ram, CAMERA_X) - left;
  const screenY = u16(ram, CAMERA_Y) - top;
  const marks: Mark[] = [];
  const counts = new Map<string, { text: string; count: number; coins: number }>();
  let shop: Mark | null = null;
  let elsewhere = false;
  const add = (letter: string, text: string, x: number, y: number, coins = 0): void => {
    // Some wait outside the ground until something in the level brings them in.
    const outside = x < 0 || y < 0 || x > (at[2] - at[0]) * 16 || y > (at[3] - at[1]) * 16;
    if (outside && letter !== "K") return;
    if (!outside) marks.push({ letter, x, y });
    const line = counts.get(letter) ?? { text, count: 0, coins: 0 };
    line.count++;
    line.coins += coins;
    counts.set(letter, line);
  };
  for (let i = 0; i < 2 * A_PART; i++) {
    const thing = THINGS + i * THING;
    const kind = u16(ram, thing + 0x28);
    const holds = u16(ram, thing + 0x3c);
    if (!u16(ram, thing) || !kind) continue;
    const does = u16(ram, thing + 0x2a);
    const chest = (kind === CHEST && does === 6) || (kind === LOOSE && holds > 6);
    const key = holds === KEY_THING && (chest || HURT_KINDS.includes(does));
    if (Math.floor(i / A_PART) !== part) {
      elsewhere ||= key;
      continue;
    }
    const x = s16(ram, thing) - 16 - left + (u16(ram, thing + 4) >> 1);
    const y = s16(ram, thing + 2) - top + (u16(ram, thing + 6) >> 1);
    if (kind === SHOP) {
      shop = { letter: "S", x, y };
      counts.set("S", { text: "Shop: press Down", count: 1, coins: 0 });
    } else if (kind === PORTAL) add("P", hasKey ? "Portal: press Down" : "Portal, needs the key", x, y);
    else if (key) add("K", chest ? "The key" : "An enemy has the key", x, y);
    else if (chest && COINS[holds]) add("C", "coins", x, y, COINS[holds]);
    else if (chest && FINDS[holds]) add(FINDS[holds][0], FINDS[holds][1], x, y);
  }
  if (SECOND[now]) {
    const [column, row] = DOORS[part];
    const x = (u16(ram, column) + 1) * 16 + PLAYER_X - left;
    const y = (u32(ram, row - 2) / ACROSS) * 16 + PLAYER_Y - top;
    add("D", part ? "Door back: press Down" : "Door in: press Down", x, y);
  }
  const lines = [...counts].map(([letter, { text, count, coins }]) => ({
    letter,
    text: coins ? `${coins.toLocaleString("en-US")} ${text}` : count > 1 ? `${text} (${count})` : text,
  }));
  const order = "KPDSALBFCX";
  lines.sort((a, b) => order.indexOf(a.letter) - order.indexOf(b.letter));
  return {
    key: areaKey(ram),
    level: now,
    x: screenX + PLAYER_X,
    y: screenY + PLAYER_Y,
    screenX,
    screenY,
    hasKey,
    keyPast: elsewhere && !hasKey,
    shop,
    marks,
    lines,
  };
}
