import { long } from "./map.ts";

/** The code this module was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  // The list builder's test of the place across, its end, and the list's way to the chip.
  [0x3940, 0x0c440180],
  [0x3976, 0x3078c156],
  [0x3706, 0x4bf900c0],
  // The plans, the camera and the drawer of columns.
  [0x7544, 0x45f8c200],
  [0x79be, 0x47f900ff],
  // The other player's hand and its list.
  [0xb502, 0x522e007d],
  [0xbe28, 0x00010201],
  [0xbe2c, 0x02000001],
];
export const sameCode = (rom: Uint8Array): boolean => rom.length >= 0x40000 && CODE.every(([at, code]) => long(rom, at) === code);
