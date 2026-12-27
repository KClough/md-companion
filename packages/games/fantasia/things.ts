// What stands in a part: the list in the cartridge, and what the game has already brought out, used up or sent away.
import { u16, u32 } from "../shared/bytes.ts";
import { isTall } from "./level.ts";

/** The list of the part: how many, then six bytes each ($45C4). */
const LIST = 0x8ee;
/** A bit for each: awake now, used up or gone, brought out by something else. */
const AWAKE = 0x464;
const GONE = 0x468;
const OUT = 0x46c;
/** A thing placed out of sight is there once the player has set this off at or past its place; the other way round where the picture's edge is $A0. */
const PASSED = 0x73e;
const EDGE = 0x766;

export const NOTE = 0x2c;
export const STONE = 0x1f;
export const DOOR = 0x40;

export interface Thing {
  /** Its number in the list. */
  n: number;
  x: number;
  /** Its foot. */
  y: number;
  type: number;
  /** What touching or beating it does; $60 taken away it is the game's own number for that ($5350). */
  act: number;
  /** How it moves, and which way it looks. */
  move: number;
  awake: boolean;
  gone: boolean;
  /** Not there yet: something else brings it out. */
  hidden: boolean;
}

const bit = (ram: Uint8Array, list: number, n: number): boolean => (ram[(u32(ram, list) & 0xffff) + (n >> 3)] & (1 << (n & 7))) !== 0;

export function things(rom: Uint8Array, ram: Uint8Array): Thing[] {
  const list = u32(ram, LIST);
  if (list < 0x200 || list >= rom.length - 2) return [];
  const count = Math.min(160, u16(rom, list));
  const tall = isTall(ram);
  const all: Thing[] = [];
  for (let n = 0; n < count; n++) {
    const at = list + 2 + n * 6;
    const word = u16(rom, at);
    const along = (word & 0x7ff) * 8;
    const other = (rom[at + 2] & 0x7f) * 8;
    const passed = u16(ram, PASSED);
    const reached = u16(ram, EDGE) === 0xa0 ? passed <= along : passed >= along;
    all.push({
      n,
      x: tall ? other : along,
      y: tall ? along : other,
      type: rom[at + 5] & 0x7f,
      act: rom[at + 3] & 0x9f,
      move: rom[at + 4],
      awake: bit(ram, AWAKE, n),
      gone: bit(ram, GONE, n),
      hidden: !(word & 0x8000) && !reached && !bit(ram, OUT, n),
    });
  }
  return all;
}

/** Touching or beating one of these brings out everything hidden near by ($5478, $54D4). */
const BRINGS_OUT = [5, 11];
/** Four bytes for each kind of thing ($D9C2): how much it takes, 0 for what is only touched, the harm it does, and its points. */
export const KINDS = 0xd9c2;
export type How = "stand" | "touch" | "beat";

/** What brings out a hidden thing: the nearest one that does so and is still there. */
export function bringer(rom: Uint8Array, all: readonly Thing[], hidden: Thing): { x: number; y: number; how: How } | null {
  let best: Thing | null = null;
  // Only what the game has awake comes out, so the two are less than a screen apart.
  let near = 300;
  for (const t of all) {
    if (t.gone || t.hidden || !BRINGS_OUT.includes(t.act)) continue;
    const far = Math.hypot(t.x - hidden.x, t.y - hidden.y);
    if (far < near) {
      near = far;
      best = t;
    }
  }
  return best && { x: best.x, y: best.y, how: best.type === STONE ? "stand" : rom[KINDS + best.type * 4] === 0 ? "touch" : "beat" };
}
