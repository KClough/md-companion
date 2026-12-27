// Two moves that need two buttons at once, each on one button, by the game's own buttons:
//   X  the blow behind the fighter: B and C together.
//   Y  the forward special: A with the side he faces, or the side the player holds. It has no button until one is given.
// The game's memory is only read. Player 1 only.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { PLAYERS, sceneNow, STREET } from "./facts.ts";
import { romTables } from "./wideview.ts";

const [LEFT, RIGHT, A, B, C, X, Y] = ["Left", "Right", "A", "B", "C", "X", "Y"].map((b) => buttonMask(b));
const SIDES = LEFT | RIGHT;
const [ME] = PLAYERS;
/** Frames the two are held, so that the game reads them on one of its turns; before them it has to see them let go. */
const HELD = 4;

interface Hands {
  known: boolean;
  before: number;
  left: number;
  chord: number;
}
const hands = new WeakMap<Uint8Array, Hands>();

export function mapButtons({ rom, ram }: Genesis, mask: number): number {
  let own = hands.get(ram);
  if (!own) hands.set(ram, (own = { known: romTables(rom) !== null, before: 0, left: 0, chord: 0 }));
  const fresh = mask & ~own.before;
  own.before = mask;
  const plain = mask & ~(X | Y);
  const state = u16(ram, ME);
  // From $32 on he is out of the fight.
  if (!own.known || sceneNow(ram) !== STREET || !state || state >= 0x32) {
    own.left = 0;
    return plain;
  }
  if (fresh & (X | Y)) {
    own.chord = fresh & X ? B | C : A | (mask & SIDES || (ram[ME + 0x0f] & 1 ? RIGHT : LEFT));
    own.left = HELD + (plain & own.chord & (A | B | C) ? 2 : 0);
  }
  if (!own.left) return plain;
  const press = own.left-- <= HELD;
  const rest = plain & ~(A | B | C | (own.chord & SIDES ? SIDES : 0));
  return press ? rest | own.chord : rest;
}
