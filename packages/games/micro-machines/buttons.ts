// Accelerate and brake on the lower shoulders as well as on the game's own buttons. X and Y stand for the two: the game reads a
// three-button pad and never sees them, so they are free to be a second place for B and A.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";

const [A, B, X, Y] = ["A", "B", "X", "Y"].map((name) => buttonMask(name));

export function mapButtons(_machine: Genesis, mask: number): number {
  return (mask & ~(X | Y)) | (mask & X ? B : 0) | (mask & Y ? A : 0);
}
