// What the second screen shows, read from work RAM and the cartridge's own tables. Pure, looks only.
import { u16 as word } from "../shared/bytes.ts";
import { CAMERA_X, CAMERA_Y, DISPLAY, FULL_HEALTH, GUNS, HAND, HEALTH, HITS, LIVES, SPRITES, THING_SIZE, THINGS, WAITS } from "./memory.ts";

/**
 * The guns in the game's own order. The game shows them as small marks only, so the names are ours; `mark` is where the
 * mark's four tiles lie in the cartridge. `balls` is how many shots one pull sends out.
 */
export const KINDS: readonly { name: string; does: string; mark: number; balls: number }[] = [
  { name: "Pistol", does: "The one he starts with", mark: 0x106d48, balls: 1 },
  { name: "ED gun", does: "A stream of bullets", mark: 0x106dc8, balls: 1 },
  { name: "Pulse gun", does: "Slow, with the hardest hit", mark: 0x68d80, balls: 1 },
  { name: "Rockets", does: "Straight ahead", mark: 0x106ec8, balls: 1 },
  { name: "White beam", does: "Straight ahead", mark: 0x69400, balls: 1 },
  { name: "Seekers", does: "Find the enemy by themselves", mark: 0xfd178, balls: 1 },
  { name: "Red laser", does: "Fast, straight ahead", mark: 0x107048, balls: 1 },
  { name: "Fireballs", does: "Three at once, spreading out", mark: 0x68d00, balls: 3 },
];
/** The colours of the marks, from the second on, as the chip takes them. */
const COLOURS = 0x1011e6;
/** The kinds of thing that put a gun into the free hand: the first is gun 1. */
const FIRST_PICK_UP = 0x72;
const THING_COUNT = 33;

export interface Gun {
  id: number;
  name: string;
  does: string;
  /** What one hit takes, and how many go out at a time. */
  hit: number;
  balls: number;
  /** Shots a second with fire held, and what they take in that time; tenths. */
  speed: number;
  damage: number;
}
export interface Status {
  health: number;
  full: number;
  lives: number;
  hand: Gun;
  other: Gun;
  /** A gun lying in the picture now. */
  near: Gun | null;
}

export function gun(rom: Uint8Array, id: number): Gun {
  const { name, does, balls } = KINDS[id];
  const hit = rom[HITS + id];
  // The game counts the wait down to 0 and shoots on the next turn; it takes a turn a picture, 50 a second in Europe.
  const speed = (rom[0x1f0] === 0x45 ? 50 : 60) / (rom[WAITS + id] + 1);
  return { id, name, does, hit, balls, speed: Math.round(speed * 10) / 10, damage: Math.round(speed * hit * balls * 10) / 10 };
}

/** Null where no status display stands: before the first level, and between two. */
export function status(ram: Uint8Array, rom: Uint8Array): Status | null {
  const full = ram[FULL_HEALTH];
  if (!full || ram[HEALTH] > full || DISPLAY.some((part, i) => word(ram, SPRITES + i * 2) !== part)) return null;
  const hand = ram[HAND] & 1;
  const [mine, other] = [ram[GUNS + hand], ram[GUNS + (hand ^ 1)]];
  if (mine >= KINDS.length || other >= KINDS.length) return null;
  let near: Gun | null = null;
  for (let i = 0, at = THINGS; i < THING_COUNT; i++, at += THING_SIZE) {
    const id = ram[at] - FIRST_PICK_UP + 1;
    if (id < 1 || id >= KINDS.length) continue;
    const x = word(ram, at + 2) - word(ram, CAMERA_X);
    const y = word(ram, at + 4) - word(ram, CAMERA_Y) - 0x100;
    if (x > -16 && x < 320 && y > -32 && y < 224) near = gun(rom, id);
  }
  return { health: ram[HEALTH], full, lives: ram[LIVES], hand: gun(rom, mine), other: gun(rom, other), near };
}

/** A gun's mark is so many pixels across and down. */
export const MARK = 16;
/** The pixels of a gun's mark, $FFRRGGBB in the game's own colours, 0 where it is open. */
export function markPixels(rom: Uint8Array, id: number): Uint32Array {
  const out = new Uint32Array(MARK * MARK);
  for (let y = 0; y < MARK; y++)
    for (let x = 0; x < MARK; x++) {
      // Two tiles down, then the two beside them.
      const at = KINDS[id].mark + (x >> 3) * 64 + y * 4 + ((x & 7) >> 1);
      const ink = x & 1 ? rom[at] & 15 : rom[at] >> 4;
      if (!ink) continue;
      const colour = word(rom, COLOURS + (ink - 1) * 2);
      const part = (shift: number): number => ((colour >> shift) & 7) * 36;
      out[y * MARK + x] = (0xff000000 | (part(1) << 16) | (part(5) << 8) | part(9)) >>> 0;
    }
  return out;
}
