// The weapon each player holds and how long it still lasts, which the game counts down without showing it. Looks only.
import { FLIGHT, PART, ROUND, word } from "./map.ts";

/** A player's record: $30 bytes in a run, the next $30 in a flight; the second player's stands $60 on. */
const PLAYER = 0x91c6;
const IN_FLIGHT = 0x30;
const SECOND = 0x60;
const WEAPON = 0x1a;
/** Sixtieths of a second left, a word a player. */
const TIME = 0xcd2c;
/** A weapon lasts this long; the same one picked up again adds as much. */
export const LASTS = 600;
/** Bit 0: two players. */
const PLAYERS = 0xc889;
/** Negative once a player is out of the game. */
const OUT = 0xc886;

/** By the game's number. Each was fired and looked at. */
export const WEAPONS: readonly (readonly [string, string])[] = [
  ["Plain shots", "Straight ahead."],
  ["Spiral", "Blades circle you. Only for what is close."],
  ["Missile", "Straight ahead, with a big blast."],
  ["Wide Ring", "Rings that spread up and down."],
  ["Fireball", "Ahead and behind at once."],
  ["Beam", "A long beam straight ahead."],
  ["Big Fire", "Fire that grows as it circles you."],
];

export interface Held {
  weapon: number;
  /** Seconds left, begun ones counted; 0 without a weapon. */
  seconds: number;
  /** Of one weapon's time, in hundredths: 100 for more than one too. */
  share: number;
}
export interface Status {
  round: number;
  players: (Held | null)[];
}

/** Null outside a round. */
export function status(ram: Uint8Array): Status | null {
  const round = word(ram, ROUND);
  const flight = (ram[FLIGHT] & 0x80) !== 0;
  if (round < 1 || round > 9 || (word(ram, PART) & 0x7f) !== round * 2 - (flight ? 0 : 1)) return null;
  const held = (n: number): Held | null => {
    if (ram[OUT + n] & 0x80) return null;
    const weapon = ram[PLAYER + n * SECOND + (flight ? IN_FLIGHT : 0) + WEAPON];
    const time = word(ram, TIME + n * 2);
    if (weapon < 1 || weapon >= WEAPONS.length || time === 0 || time >= 0x8000) return { weapon: 0, seconds: 0, share: 0 };
    return { weapon, seconds: Math.ceil(time / 60), share: Math.min(100, Math.ceil((time * 100) / LASTS)) };
  };
  return { round, players: ram[PLAYERS] & 1 ? [held(0), held(1)] : [held(0)] };
}
