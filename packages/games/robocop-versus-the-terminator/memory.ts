// Where RoboCop Versus The Terminator keeps what this project reads: work RAM offsets of the American cartridge, read
// from its own code. A copy with other code is not touched (`knownCode`). Pure.
import { u16 as word } from "../shared/bytes.ts";

/** The level's map: a word a 16-pixel block, the block's place in the table of four cells at BLOCKS. */
export const LAYOUT = 0x0d44;
export const BLOCKS = 0x0024;
/** Bytes a row, blocks a row, pixels across; rows, pixels down. */
export const ROW_BYTES = 0x0016;
export const ROW_BLOCKS = 0x0018;
export const LEVEL_WIDTH = 0x001a;
export const ROWS = 0x001c;
export const LEVEL_HEIGHT = 0x001e;
export const CAMERA_X = 0x0056;
export const CAMERA_Y = 0x0058;
/** The level routine that scrolls the picture, and the level itself. */
export const SCROLLER = 0x000a;
export const LEVEL = 0x008c;
/** Steps once with every turn of the game's loop. */
export const TURN = 0x008e;
export const LIVES = 0x009c;
/** Not zero while RoboCop faces left. */
export const FACES_LEFT = 0x00a7;
/** The things of a level: records of $4A bytes; kind, health, place. */
export const THINGS = 0x0132;
export const THING_SIZE = 0x4a;

/** The game's own routine for each of its three uses of a button: fire, change guns, jump (its options move them). */
export const FIRE = 0x0034;
export const HEALTH = 0xf08c;
export const FULL_HEALTH = 0xf08d;
/** Turns until the next shot while fire is held; let go, it is 0 at once. */
export const WAIT = 0xf08f;
/** The direction in force: 0 up, then clockwise to 7; 8 none. */
export const AIM = 0xf09f;
/** Not zero: rising in a jump; on the ground, still so for the first third of a second of a jump; on a ladder; ducking; hanging from a wire. */
export const RISES = 0xf0a7;
export const ON_GROUND = 0xf0aa;
export const ON_LADDER = 0xf0b2;
export const DUCKS = 0xf0b7;
export const HANGS = 0xf0c1;
export const DYING = 0xf0ba;
/** Not zero in the stages that are flown. */
export const FLIES = 0xf0c5;
/** The list of sprites for the next picture, which begins with the status display, and how that begins. */
export const SPRITES = 0xf204;
export const DISPLAY = [0x008a, 0x0c01, 0xe3b5] as const;
/** Which of the two guns is in hand, and the two. */
export const HAND = 0xf1a9;
export const GUNS = 0xf1aa;

/** Two of the game's tables, a byte a gun: turns between shots with fire held, and what a hit takes. */
export const WAITS = 0x17d5c0;
export const HITS = 0x17d5c8;

const known = new WeakMap<Uint8Array, boolean>();
/** The code these addresses were read from: the pad into a direction, and a pick-up into the hand that is not in use. */
export function knownCode(rom: Uint8Array): boolean {
  let is = known.get(rom);
  if (is === undefined) {
    const has = (at: number, ...words: number[]): boolean => words.every((w, i) => word(rom, at + i * 2) === w);
    is =
      has(0x17f814, 0x4240, 0x4a39, 0x00ff, 0xf09d) &&
      has(0x17d68c, 0x1039, 0x00ff, 0xf08f) &&
      has(0x17fa00, 0x1a39, 0x00ff, 0xf1ac) &&
      has(0x1882ba, 0x4a39, 0x00ff, 0xf1a9);
    known.set(rom, is);
  }
  return is;
}
