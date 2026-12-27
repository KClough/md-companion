// Where Jurassic Park keeps what this project reads: work RAM offsets, the same in the American, European and Japanese
// cartridges, and places in the cartridge. The European and Japanese ones are the American one with two bytes taken out
// near $46000, so everything after that lies two bytes lower there. Nothing here changes anything.
import { u16, u32 } from "../shared/bytes.ts";

/** The level under way; not zero while the player is the raptor; the difficulty (0 to 2); not zero while a recording plays. */
export const LEVEL = 0x0ae6;
export const RAPTOR = 0xc028;
export const DIFFICULTY = 0xcb7e;
export const RECORDING = 0xc333;
/** Counts the turns of a level: it stands still while the game is paused. */
export const TURNS = 0xc056;
/** The player's thing, and the level's record: both 0 outside a level. */
export const PLAYER = 0xc00c;
export const RECORD = 0x0ade;
/** Energy: bars left (3 at most) and what is left of the last one (32 at most). */
export const BARS = 0x0052;
export const ENERGY = 0x0054;
export const BAR = 32;

/** Eight bytes, a count for each weapon from 1; then the one in use, a word. */
export const COUNTS = 0x003a;
export const CHOSEN = 0x0044;
export const WEAPONS = 7;
/** The control type, and what the game last read from the pad, turned round by it. Bit 5 is the next weapon. */
export const CONTROLS = 0x0006;
export const PAD = 0x07bd;
export const PAD_NEXT = 0x20;

/** The things alive: 50 records of $56 bytes. */
export const THINGS = 0x0aec;
export const THING_SIZE = 0x56;
export const THING_COUNT = 50;
/** In one: its kind, its sprite list, its looks, its place in eighths of a pixel, its first tile. */
export const SPRITES = 0x0c;
export const LOOKS = 0x1c;
export const LOOKS_2 = 0x1e;
export const FIRST_TILE = 0x20;
export const AT_X = 0x28;
export const AT_Y = 0x2a;
/** Its number in the list of what is placed in the level, or $FFFF. */
export const NUMBER = 0x54;

/** What is placed in the level: records of $22 bytes, ended by a word of 0. */
export const PLACED = 0xccc4;
export const PLACED_SIZE = 0x22;

/** The camera in pixels. */
export const CAMERA_X = 0x2438;
export const CAMERA_Y = 0x243a;

/** Code the addresses were read from, by place in the American cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  [0x2890, 0x9a7900ff],
  [0x567e, 0x2f077e00],
  [0x40424, 0x4bf900ff],
  [0xf08cc, 0x08390005],
  [0xf0926, 0x33c000ff],
  [0xf88c8, 0x53310000],
];
const EARLY = 0x46000;

const known = new WeakMap<Uint8Array, number>();
/** What to add to a place after $46000 in the American cartridge: 0 or -2; NaN for a copy with other code. */
export function shift(rom: Uint8Array): number {
  let by = known.get(rom);
  if (by === undefined) {
    by = [0, -2].find((d) => rom.length >= 0x200000 && CODE.every(([at, code]) => u32(rom, at < EARLY ? at : at + d) === code)) ?? NaN;
    known.set(rom, by);
  }
  return by;
}
export const sameCode = (rom: Uint8Array): boolean => !Number.isNaN(shift(rom));

/** A level is loaded and its player is there: not the title, the story, the island's map. */
export const inLevel = (ram: Uint8Array): boolean =>
  u32(ram, PLAYER) === 0xff0000 + THINGS && u32(ram, RECORD) !== 0 && (ram[THINGS] === 1 || ram[THINGS] === 2);

/** The parts of the island, by level: what the game's own story calls them. */
const PLACES = ["Jungle", "Power station", "Power station", "Power station", "River", "Pumping station", "Canyon", "Volcano"];
export function placeName(level: number): string {
  if (level < PLACES.length) return PLACES[level];
  if (level < 0x0d) return "Visitor centre";
  return ["Jungle", "Power station", "Pumping station", "Canyon"][level - 0x0d] ?? "Visitor centre";
}

export { u16, u32 };
