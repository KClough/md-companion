// What Lemmings keeps of the level being played, read from work RAM. The
// level is 512 x 160 pixels; the console shows 240 of them, from 8 pixels inside its 256 x 224
// picture. Pure, and it only looks.
import { u16 } from "../shared/bytes.ts";

export const LEVEL_W = 512;
export const LEVEL_H = 160;
/** The part of the level the console shows, and where it starts in the console's picture. */
export const VIEW_W = 240;
export const FIELD_X = 8;
export const FIELD_Y = 8;
/** The furthest right the view goes. */
export const VIEW_MAX = 0x10f;
/** The furthest the hand goes (level pixels right of the view's left, and down). */
export const HAND_MAX_X = 0xef;
export const HAND_MAX_Y = 0xbf;

// The first player's record.
const VIEW = 0xf46a;
const HAND_X = 0xf46c;
const HAND_Y = 0xf46e;
export const PAD_READ = 0xf47a;
export const POINTED = 0xf485;
export const JOB = 0xf488;
export const JOB_COUNTS = 0xf48a;
export const HELD_FOR = 0xf493;
// The level's record.
const BOMBED = 0xf4cd;
const TWO_PLAYERS = 0xf4d3;
const PAUSED = 0xf4d9;
const TOTAL = 0xf4dd;
const SAVED_PERCENT = 0xf4df;
const NEEDED_PERCENT = 0xf4e0;
const OUT_SO_FAR = 0xf4e2;
const RATE_LEAST = 0xf4e3;
const RATE = 0xf4e6;
const MINUTES = 0xf4e7;
const SECONDS = 0xf4e8;
// The hand's sprite, as the game sends it to the picture chip.
const HAND_SPRITE_Y = 0xfb80;
const HAND_SPRITE_X = 0xfb86;
/** The game's copy of the picture chip's register for 256 or 320 pixels a line. */
const WIDTH_REGISTER = 0xfa5d;
const LEMMINGS = 0xe6b4;
/** Where lemmings come in: four places (x, y), the same one over again where there are fewer. */
const ENTRANCES = 0xf4fe;
/** What each square of 4 x 4 pixels does to a lemming, two squares a byte, 64 bytes a row. */
const SQUARES = 0x7800;
const SQUARE_EXIT = 1;
/** The ground, a picture in three planes of a bit a pixel, 64 bytes a row, as it is now; and its eight colours. */
export const PLANES = [0x0000, 0x2800, 0x5000] as const;
export const PLANE_BYTES = 0x2800;
const COLOURS = 0xfb00;
/** More than this many at once and the records would run into the next ones: not a level. */
const MOST = 100;

/** The jobs in the order of the bar, left to right. */
export const JOBS = ["Climber", "Floater", "Bomber", "Blocker", "Builder", "Basher", "Miner", "Digger"] as const;

export interface Lemming {
  /** Its place in the game's list (from 0). */
  at: number;
  /** Its feet, in level pixels. */
  x: number;
  y: number;
  /** What it is doing, the game's own number. */
  doing: number;
  climber: boolean;
  floater: boolean;
  blocker: boolean;
  /** Counting down to blow up. */
  fuse: boolean;
}

/** Things a lemming is doing after which nothing can be asked of it: hit the ground, drowned or burnt. */
export const LOST = new Set([0x03, 0x0c]);
export const BLOCKING = 0x0e;
/** What a job looks like once the lemming does it, for the jobs that are something it is doing. */
export const DOING: Record<number, number> = { 3: BLOCKING, 4: 0x11, 5: 0x12, 6: 0x0f, 7: 0x0d };

/** The level's screen with the hand on it: the only screen this game draws 256 wide. */
export function inLevel(r: Uint8Array): boolean {
  return (
    (r[WIDTH_REGISTER] & 1) === 0 &&
    u16(r, HAND_SPRITE_X) === u16(r, HAND_X) + 0x80 &&
    u16(r, HAND_SPRITE_Y) === u16(r, HAND_Y) + 0x80 &&
    u16(r, VIEW) <= VIEW_MAX
  );
}
export const twoPlayers = (r: Uint8Array) => r[TWO_PLAYERS] !== 0;
export const paused = (r: Uint8Array) => r[PAUSED] !== 0;
export const bombed = (r: Uint8Array) => r[BOMBED] !== 0;
export const view = (r: Uint8Array) => u16(r, VIEW);
export const hand = (r: Uint8Array) => ({ x: u16(r, HAND_X), y: u16(r, HAND_Y) });

export function lemming(r: Uint8Array, at: number): Lemming | null {
  if (at < 0 || at >= Math.min(r[OUT_SO_FAR], MOST)) return null;
  const a = LEMMINGS + at * 16;
  const flags = r[a + 5];
  if (flags & 8) return null; // gone: saved or dead
  return {
    at,
    x: u16(r, a),
    y: r[a + 2],
    doing: r[a + 7],
    climber: (flags & 2) !== 0,
    floater: (flags & 4) !== 0,
    blocker: r[a + 7] === BLOCKING,
    fuse: r[a + 8] !== 0,
  };
}
export function lemmings(r: Uint8Array): Lemming[] {
  const all: Lemming[] = [];
  for (let i = 0; i < Math.min(r[OUT_SO_FAR], MOST); i++) {
    const one = lemming(r, i);
    if (one) all.push(one);
  }
  return all;
}

export interface LevelStatus {
  total: number;
  cameOut: number;
  savedPercent: number;
  neededPercent: number;
  rate: number;
  rateLeast: number;
  minutes: number;
  seconds: number;
  job: number;
  counts: number[];
  paused: boolean;
}
export function status(r: Uint8Array): LevelStatus {
  return {
    total: r[TOTAL],
    cameOut: r[OUT_SO_FAR],
    savedPercent: r[SAVED_PERCENT],
    neededPercent: r[NEEDED_PERCENT],
    rate: r[RATE],
    rateLeast: r[RATE_LEAST],
    minutes: r[MINUTES],
    seconds: r[SECONDS],
    job: r[JOB] & 7,
    counts: Array.from(r.subarray(JOB_COUNTS, JOB_COUNTS + 8)),
    paused: paused(r),
  };
}

export interface Place {
  x: number;
  y: number;
}
export function entrances(r: Uint8Array): Place[] {
  const all: Place[] = [];
  for (let i = 0; i < 4; i++) {
    const at = { x: u16(r, ENTRANCES + i * 4), y: u16(r, ENTRANCES + i * 4 + 2) };
    if (at.x < LEVEL_W && at.y < LEVEL_H && !all.some((one) => one.x === at.x && one.y === at.y)) all.push(at);
  }
  return all;
}
/** The exits: the middle of the foot of each group of exit squares. */
export function exits(r: Uint8Array): Place[] {
  const all: { left: number; right: number; bottom: number }[] = [];
  for (let row = 0; row < LEVEL_H / 4; row++)
    for (let col = 0; col < LEVEL_W / 4; col++) {
      const two = r[SQUARES + row * 64 + (col >> 1)];
      if ((col & 1 ? two & 15 : two >> 4) !== SQUARE_EXIT) continue;
      const x = col * 4,
        y = row * 4 + 4;
      const near = all.find((one) => x >= one.left - 8 && x <= one.right + 8 && y - one.bottom <= 8);
      if (near) {
        near.left = Math.min(near.left, x);
        near.right = Math.max(near.right, x + 4);
        near.bottom = Math.max(near.bottom, y);
      } else all.push({ left: x, right: x + 4, bottom: y });
    }
  return all.map((one) => ({ x: (one.left + one.right) >> 1, y: one.bottom }));
}
/** The ground's eight colours as 0xRRGGBB; colour 0 is the empty air. */
export function groundColours(r: Uint8Array): number[] {
  return Array.from({ length: 8 }, (_, i) => {
    const c = u16(r, COLOURS + i * 2);
    const part = (shift: number) => ((c >> shift) & 7) * 0x24;
    return (part(1) << 16) | (part(5) << 8) | part(9);
  });
}
