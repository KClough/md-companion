// Made-up cases, not play: puts Asha at a chosen place of any room of Monster World IV, for tests of the
// view at doors the button lists do not reach. The first door of the table in a copy of the cartridge is
// given that place, and the game is told in work RAM to go through it by its own dark door. Not a test file itself.

/** A copy of the cartridge whose first door leads to that place (the middle of a door's foot, in pixels). */
export function doorTo(rom: Uint8Array, area: number, room: number, x: number, y: number): Uint8Array {
  const copy = rom.slice();
  const table = (copy[0x7c021] << 16) | (copy[0x7c022] << 8) | copy[0x7c023];
  copy.set([x / 16 + 8, y / 16 + 8, area, room, 1, 1, 0, 0], table);
  return copy;
}

/** Tells the game, in free play, to go through that door. */
export function goThrough(ram: Uint8Array): void {
  ram[0xcc92] = 1;
  ram[0xcc93] = 5;
  ram[0x97ea] = ram[0x97eb] = 0;
}

/** True while Asha stands in that room in free play. */
export function standsIn(ram: Uint8Array, area: number, room: number): boolean {
  return ram[0x9f1a] === 0xc0 && ram[0xc716] === 0xc0 && ram[0xcbb3] === area && ram[0xcbb5] === room;
}

/** Where the city's three traders stand, and the story flags under which each of their shops opens (the scripts' own tests). */
export const TRADERS = {
  swords: { room: 12, x: 816, flags: [] },
  shields: { room: 12, x: 848, flags: [] },
  /** The second sword seller, late in the story: medicine too. */
  medicine: { room: 2, x: 224, flags: [0x3eb, 0x10b, 0x10c, 0x10d, 0x10e] },
  armour: { room: 14, x: 416, flags: [0x131, 0x3eb, 0x10b] },
  /** The same trader later: three pieces on the stands. */
  armourLater: { room: 14, x: 416, flags: [0x131, 0x3eb, 0x10b, 0x10c, 0x10d] },
} as const;

/** Sets a story flag as the game keeps it. */
export function setFlag(ram: Uint8Array, id: number): void {
  ram[0xccaa + (id >> 3)]! |= 1 << (id & 7);
}

/** Puts that much gold in Asha's purse. */
export function setGold(ram: Uint8Array, gold: number): void {
  for (let i = 0; i < 4; i++) ram[0xda7e + i] = (gold >>> (24 - 8 * i)) & 255;
}
