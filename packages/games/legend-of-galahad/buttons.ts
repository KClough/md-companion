// The sword on a second button, so that a finger can hold it for a blade's special while the thumb jumps. The game reads
// three buttons; X is given to it as the one its options have chosen for the sword.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { knownLayout } from "./memory.ts";

const [A, B, X] = ["A", "B", "X"].map((b) => buttonMask(b));
/** 0: A for the sword, B to jump. 1: B for the sword, C to jump. */
const LAYOUT = 0x14d8;

export function mapButtons(machine: Genesis, mask: number): number {
  if (!(mask & X)) return mask;
  const rest = mask & ~X;
  if (!knownLayout(machine.rom)) return rest;
  return rest | (u16(machine.ram, LAYOUT) === 1 ? B : A);
}
