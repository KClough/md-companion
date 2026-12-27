// Flying in one press, and running on a shoulder. The game takes off on a second press of its jump button in the air,
// so C, which it does not read, gives both presses, with the gap the game needs between them. Another jump lets go, as
// always. X is a second place for the sword, which held is also the run. The game's memory is only read.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { sameCode } from "./level.ts";

const [A, B, C, X] = ["A", "B", "C", "X"].map((b) => buttonMask(b));
/** What the player does ($E68): 1 stands, 2 walks, 3 ducks, 4 is in the air, 6 flies. */
const DOES = 0x8aa3;
const STANDS = 1;
const AIR = 4;
const FLIES = 6;
/** The buttons as the game last read them ($37B2); bit 7: the jump. */
const HELD = 0x805d;
const JUMP = 0x80;
/** Frames of flying left. */
export const FLYING = 0xdd7a;

export function mapButtons(machine: Pick<Genesis, "rom" | "ram">, mask: number): number {
  const { rom, ram } = machine;
  const fly = (mask & C) !== 0;
  if (mask & X) mask |= A;
  mask &= ~(X | C);
  if (!fly || mask & B || !sameCode(rom)) return mask;
  const does = ram[DOES];
  if (does === FLIES) return mask;
  // With nothing to fly on, in the water and on a rope it is the jump button.
  if (u16(ram, FLYING) === 0 || does < STANDS || does > AIR) return mask | B;
  return ram[HELD] & JUMP ? mask : mask | B;
}
