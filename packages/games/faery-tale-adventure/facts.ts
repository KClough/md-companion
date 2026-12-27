// What the game keeps in work RAM about the brother on his way: his place, his figures, what he
// carries, and its menu. Read only. The figures' meaning is the cartridge's own code's.
import { s16, u16, u32 } from "../shared/bytes.ts";
import { ITEMS } from "./items.ts";

/** The top left of the picture and the brother, in pixels of the world. */
export const VIEW_X = 0xf19c;
export const VIEW_Y = 0xf19e;
export const HERO_X = 0xf1a0;
export const HERO_Y = 0xf1a2;
export const BRAVERY = 0xf1be;
export const LUCK = 0xf1c0;
export const KINDNESS = 0xf1c2;
export const WEALTH = 0xf1c4;
export const HUNGER = 0xf1c6;
export const TIREDNESS = 0xf1c8;
/** 1 Julian, 2 Phillip, 3 Kevin; 0 at the title and 4 once all three are lost. */
export const BROTHER = 0xf1ca;
/** The time of day, 0 to 23999 from midnight. */
export const CLOCK = 0xf1d2;
/** Not 0 while the picture fades, a map is open or something else holds the game up. */
export const HELD_UP = 0xf1ec;
/** Where the fairy would bring him back to: the last quiet place he stood. */
export const WAKE_X = 0xf1a4;
export const WAKE_Y = 0xf1a6;
const BAG = 0xefc0;
const VITALITY = 0xa58e;
const WEAPON = 0xa588;
const DOING = 0xa58c;
const DEAD = 15;
/** The game's window on the world; the parchment and the menu are below it. */
export const VIEW_W = 320;
export const VIEW_H = 144;

/** The pad as the game read it: up, down, left, right, B, C, A, Start from the lowest bit. */
export const PAD_READ = 0xef98;
export const MENU_OPEN = 0xefa2;
/** 0 Action, 1 Items; the choice in it; and paused by its own Pause. */
export const MENU = 0xefa4;
export const CHOICE = 0xefa6;
export const PAUSED = 0xefa8;
/** The weapon the Items menu would draw next. */
const NEXT_WEAPON = 0xefbc;

export const BROTHERS = ["", "Julian", "Phillip", "Kevin"] as const;

export const inPlay = (ram: Uint8Array): boolean => {
  const brother = u16(ram, BROTHER);
  return brother >= 1 && brother <= 3 && bagAt(ram) >= 0;
};
/** Each brother has a bag of his own, 36 bytes from the last. */
function bagAt(ram: Uint8Array): number {
  const at = u32(ram, BAG) & 0xffff;
  return at === 0xefc4 || at === 0xefe8 || at === 0xf00c ? at : -1;
}
export const dead = (ram: Uint8Array): boolean => ram[DOING] === DEAD;

export interface Figures {
  brother: string;
  vitality: number;
  /** 15 and a quarter of the bravery. */
  most: number;
  bravery: number;
  luck: number;
  kindness: number;
  wealth: number;
  hunger: number;
  tiredness: number;
  /** The weapon in hand as a place in ITEMS, or -1. */
  weapon: number;
  arrows: number;
  time: (typeof TIMES)[number];
}
export const TIMES = ["Night", "Morning", "Midday", "Evening"] as const;

export function figures(ram: Uint8Array): Figures {
  const bravery = Math.max(0, s16(ram, BRAVERY));
  const hour = Math.floor(u16(ram, CLOCK) / 1000);
  return {
    brother: BROTHERS[u16(ram, BROTHER)] ?? "",
    vitality: Math.max(0, s16(ram, VITALITY)),
    most: 15 + (bravery >> 2),
    bravery,
    luck: Math.max(0, s16(ram, LUCK)),
    kindness: Math.max(0, s16(ram, KINDNESS)),
    wealth: Math.max(0, s16(ram, WEALTH)),
    hunger: u16(ram, HUNGER),
    tiredness: u16(ram, TIREDNESS),
    weapon: ram[WEAPON] >= 1 && ram[WEAPON] <= 5 ? ram[WEAPON] - 1 : -1,
    arrows: ram[bagAt(ram) + 8],
    time: hour < 8 ? "Night" : hour < 12 ? "Morning" : hour < 18 ? "Midday" : "Evening",
  };
}

/** How often the fairy still brings him back: a death takes 5 luck, and with none left he is lost. */
export const livesLeft = (luck: number): number => Math.max(0, Math.floor((luck - 1) / 5));
/** In a hundred: how many of an enemy's blows miss. */
export const missedBlows = (bravery: number): number => Math.min(100, Math.round(((bravery + 1) / 256) * 100));
/** From here on wizards and priests help. */
export const KIND_ENOUGH = 10;
/** From these on the game says so, and past the last it takes vitality. */
export const HUNGRY = [35, 60, 100] as const;
export const TIRED = [50, 70, 160] as const;

export interface Carried {
  item: number;
  count: number;
  /** The Items menu would use it now: for a weapon only the one that menu draws next. */
  usable: boolean;
}
export function carried(ram: Uint8Array): Carried[] {
  const at = bagAt(ram);
  const next = u16(ram, NEXT_WEAPON);
  return ITEMS.flatMap((thing, item) => {
    const count = ram[at + item];
    if (!count) return [];
    const usable = thing.use === 0 ? item === next && ram[WEAPON] !== item + 1 : thing.use !== undefined;
    return [{ item, count, usable }];
  });
}
