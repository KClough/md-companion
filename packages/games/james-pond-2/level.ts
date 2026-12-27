// A level as the game keeps it: a map of 16 x 16 blocks in work RAM, unpacked from the cartridge when the level begins
// and changed as things move, break and come back.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";

/** The map begins at the foot of work RAM, a word a block; its width and height in blocks. */
const STRIDE = 0xb496;
const ROWS = 0xb498;
/** Where the level's blocks lie in the cartridge, and the place of each of the 512 among them ($DFC). */
const BLOCKS = 0xb4e4;
const BLOCK_AT = 0x7348;
/** The number a block's tile has in video memory; only the tiles the level uses are sent there. */
const TILE_AT = 0xd000;
/** The level under way; 0 is the outside of the factory. */
export const LEVEL = 0xb4d2;
/** Not 0 while a level is up: the interrupt then sets the scroll from the camera ($78E). */
const UP = 0xb4ca;
/** Not 0 in the levels that stand on their head: the picture is turned over, the map is not ($B34). */
const OVER = 0xb4b6;
/** The camera the next picture is made for, and where the player stands, with their width and height. */
export const CAMERA_X = 0x8f6a;
export const CAMERA_Y = 0x8f6c;
export const PLAYER_X = 0xb3da;
export const PLAYER_Y = 0xb3dc;
export const PLAYER_W = 0xb45c;
export const PLAYER_H = 0xb45e;

/** Bits of a word of the map: it stands on its head; something can stand on it. */
const TURNED = 0x200;
/** Bits of a block's own word that go on to the chip: in front, turned over, turned round. */
const KEEP = 0x9800;

/** The routines this reads the same way as, where the known copy has them: a block to its four cells, the lists of things. */
export function sameCode(rom: Uint8Array): boolean {
  return (
    u32(rom, 0xdfc) === 0x1238b4b6 && u32(rom, 0x6398) === 0x30388fb0 && u32(rom, 0x6214) === 0x0c780012 && u32(rom, 0x927c) === 0x4df89734
  );
}

export const levelNumber = (ram: Uint8Array): number => u16(ram, LEVEL);
export const turnedOver = (ram: Uint8Array): boolean => ram[OVER] !== 0;

/** Blocks across and down, or null when no level is in memory. */
export function levelSize(ram: Uint8Array): [number, number] | null {
  const across = u16(ram, STRIDE);
  const down = u16(ram, ROWS);
  return ram[UP] !== 0 && across >= 20 && down >= 14 && across * down <= 0x4000 ? [across, down] : null;
}

/** The word of the map for a block, 0 outside it. */
export function blockWord(ram: Uint8Array, x: number, y: number): number {
  const across = u16(ram, STRIDE);
  return x < 0 || y < 0 || x >= across || y >= u16(ram, ROWS) ? 0 : u16(ram, (y * across + x) * 2);
}

/** What the chip is given for a quarter of a block: `right` and `low` say which. */
export function blockCell(rom: Uint8Array, ram: Uint8Array, word: number, right: number, low: number): number {
  const turned = (word & TURNED) !== 0;
  const at = u32(ram, BLOCKS) + u16(rom, BLOCK_AT + (word & 0x1ff) * 2) + right * 0x30 + (turned ? 1 - low : low) * 2;
  const own = u16(rom, at);
  const entry = (own & KEEP) | (u16(ram, TILE_AT + (own & 0x7ff) * 2) & 0x7ff);
  return turned ? entry ^ 0x1000 : entry;
}

/** The chip's entry for an 8 x 8 cell of the level, as it is shown: counted from the top of the picture, also on its head. */
export function levelCell(rom: Uint8Array, ram: Uint8Array, x: number, y: number): number {
  if (!turnedOver(ram)) return blockCell(rom, ram, blockWord(ram, x >> 1, y >> 1), x & 1, y & 1);
  const from = u16(ram, ROWS) * 2 - 1 - y;
  return blockCell(rom, ram, blockWord(ram, x >> 1, from >> 1), x & 1, from & 1) ^ 0x1000;
}

/** A level is up and lit. */
export function levelUp({ ram, vdp }: Genesis): boolean {
  return levelSize(ram) !== null && (vdp.reg[1] & 0x40) !== 0 && vdp.reg[16] === 1 && vdp.reg[2] === 0x30;
}
