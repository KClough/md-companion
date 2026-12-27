// Where the game keeps what the pages and the wider picture read. One version is known, sold in the US and Europe.
import { u16, u32 } from "../shared/bytes.ts";

/** 1 to 21; 22 is the end. */
export const LEVEL = 0x1432;
/** 1 in the level's second part: the caves, reached by a door, with art and things of its own. */
export const PART = 0x0f41;
/** 1 where the level's map is held in pairs of blocks. */
export const PACKED = 0x0136;
/** The top left corner of the picture, in pixels of the level's map. */
export const CAMERA_X = 0x0fbc;
export const CAMERA_Y = 0x0fc0;
/** 1 while the picture stands still and is not play: the shop, the stories. */
export const STILL = 0x050c;
export const COINS = 0x146c;
export const BOMBS = 0x146a;
/** Hits the armour still takes; one more is the end. And what a new life begins with. */
export const ARMOUR = 0x1470;
export const NEW_LIFE = 0x1474;
export const SWORD = 0x147c;
/** 0 easy, 1 normal, 2 hard. */
export const DIFFICULTY = 0x14e2;
/** The portal key is in hand. */
export const KEY = 0x1428;
/** The shop's own: the thing on show, and the picture pointed at. */
export const ON_SHOW = 0x145d;
/** The colours a screen is about to be shown in; the shop's are in the cartridge. */
const COLOURS = 0x05b0;
const SHOP_COLOURS = 0xc45a;

/** The things of a level: 25 to a part, 68 bytes each. */
export const THINGS = 0x22b8;
export const THING = 0x44;
export const A_PART = 25;

const SAMPLES: readonly (readonly [number, number])[] = [
  [0x1a9cc, 0xffff0fba],
  [0x33eae, 0xffff3000],
  [0x2884, 0xffff1442],
  [0xb766, 0x01f403e8],
  [0x26b2c, 0xffff146c],
  [0x274a2, 0x000274da],
];

/** The code and the tables these addresses come from. */
export const knownLayout = (rom: Uint8Array): boolean => rom.length >= 0x100000 && SAMPLES.every(([at, value]) => u32(rom, at) === value);

export const inShop = (rom: Uint8Array, ram: Uint8Array): boolean => {
  if (u16(ram, STILL) !== 1 || ram[ON_SHOW] > 11) return false;
  for (let i = 0; i < 32; i++) if (ram[COLOURS + i] !== rom[SHOP_COLOURS + i]) return false;
  return true;
};

/** A level is on the screen, or a shop in it. */
export const level = (ram: Uint8Array): number => {
  const n = u16(ram, LEVEL);
  return n >= 1 && n <= 21 ? n : 0;
};
