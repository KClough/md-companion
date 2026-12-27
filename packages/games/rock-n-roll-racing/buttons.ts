// Both weapons on the shoulders as well, so that the thumb never leaves the accelerator. In a race the game gives X, Y
// and Z of a six-button pad one job, the nitro or the jump: X keeps it, Y stands for A (front weapon), Z for C (rear).
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";

const [A, C, Y, Z] = ["A", "C", "Y", "Z"].map((name) => buttonMask(name));

export function mapButtons(_machine: Pick<Genesis, "ram">, mask: number): number {
  if (mask & Y) mask |= A;
  if (mask & Z) mask |= C;
  return mask & ~(Y | Z);
}
