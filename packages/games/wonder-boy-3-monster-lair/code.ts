import { long } from "./map.ts";

/** The code this module was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  // The lists of the rounds and the drawer of columns.
  [0x128de, 0x41f90002],
  [0x12c22, 0x3c316000],
  // The two passes over the things, where one past the edge is left out, and the way to the chip.
  [0x103ac, 0x082e0004],
  [0x106ee, 0x08000004],
  [0x10410, 0x6100048e],
  [0x1059e, 0x026e7fff],
  // The lists of enemies, and the weapon's time.
  [0xd064, 0x21fc0002],
  [0x146ac, 0x3abc0258],
  [0x146d8, 0x49f8cd2c],
];
export const sameCode = (rom: Uint8Array): boolean => rom.length >= 0x80000 && CODE.every(([at, code]) => long(rom, at) === code);
