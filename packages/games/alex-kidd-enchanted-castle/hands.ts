// A match of rock, paper, scissors. The other player's hand is no matter of luck: while the music plays it steps
// through a fixed list of sixteen ($BE28 in the checked cartridge), one step every so many frames, from where the last
// match left it, and it stops when the music does. So the hand it will show follows from what work RAM holds, all
// through the time in which the player may still choose. (The Telepathy Ball shows only the hand it is on now.)
import { word } from "./map.ts";

const DOING = 0xc141;
const MATCH = 5;
/** What the player's figure does: choosing while the music plays, a last second after it, and showing the hand. */
const PLAYER = 0xd024;
const CHOOSING = 0x44;
const LAST_SECOND = 0x48;
const SHOWING = 0x4c;
const LEFT = 0xd02e;
const SECOND = 60;
/** The other player: 2 while its hand steps, 3 when it is shown. */
const OTHER = 0xe101;
const OTHER_SHOWN = 0xe124;
/** Frames between two steps, and frames left of this one. */
const EVERY = 0xe12c;
const WAIT = 0xe12d;
const STEP = 0xc37d;
/** Not 0 in a gambling house: there a jump button ends the music early. */
const HOUSE = 0xc1a5;

export type Hand = "rock" | "paper" | "scissors";
/** The game's own numbers for the hands. */
export const HANDS: readonly Hand[] = ["rock", "scissors", "paper"];
/** The hand that beats each. */
export const BEATS: Readonly<Record<Hand, Hand>> = { scissors: "rock", rock: "paper", paper: "scissors" };

export interface Match {
  /** The hand the other player will show, or shows; null before the music starts. */
  other: Hand | null;
  /** The hands are on the table. */
  shown: boolean;
  /** A jump button ends the music early, which can change the hand. */
  house: boolean;
}

/** The list the other player's hand steps through, from the cartridge. */
const LIST = 0xbe28;

export function match(rom: Uint8Array, ram: Uint8Array): Match | null {
  if (((ram[DOING] >> 2) & 31) !== MATCH) return null;
  const house = ram[HOUSE] !== 0;
  const doing = ram[PLAYER];
  const other = ram[OTHER] & 0x7f;
  if (other === 3) return { other: HANDS[ram[OTHER_SHOWN]] ?? null, shown: true, house };
  if (other !== 2 || (doing !== CHOOSING && doing !== LAST_SECOND && doing !== SHOWING)) return { other: null, shown: false, house };
  const left = (doing === SHOWING ? 0 : word(ram, LEFT)) + (doing === CHOOSING ? SECOND : 0);
  const every = ram[EVERY] + 1;
  const wait = ram[WAIT];
  const steps = left > wait ? 1 + Math.floor((left - wait - 1) / every) : 0;
  return { other: HANDS[rom[LIST + ((ram[STEP] + steps) & 15)]] ?? null, shown: false, house };
}
