// The flippers on L1 and R1 as well as on the game's own buttons. X and Y stand for the two: the game reads a
// three-button pad and never sees them, so they are free to be a second place for its flippers.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";

/** The game's own option for its buttons (a byte the interrupt reads at $D3DB4): 0 A left, B right, C both; 1 B both, C right; 2 A both, B left, C right. */
const LAYOUT = 0xf8d7;
const LEFT = ["A", "A", "B"];
const RIGHT = ["B", "C", "C"];

export function mapButtons(machine: Pick<Genesis, "ram">, mask: number): number {
  const layout = machine.ram[LAYOUT] % 3;
  const [x, y] = [buttonMask("X"), buttonMask("Y")];
  if (mask & x) mask |= buttonMask(LEFT[layout]);
  if (mask & y) mask |= buttonMask(RIGHT[layout]);
  return mask & ~(x | y);
}
