// Fire on a second button, so that a thumb stays free for the jump and the grenade while a finger shoots. The game
// reads three buttons only; X is given to it as the one its own options have chosen for firing.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u32 } from "../shared/bytes.ts";
import { sameCode } from "./stage.ts";

const [A, B, C, X] = ["A", "B", "C", "X"].map((b) => buttonMask(b));
/** The routine that asks for the fire button, and the one there is for A and for C. Any other: B. */
const FIRE = 0x1454;
const ASKS_A = 0xff866;
const ASKS_C = 0xff8ae;

export function mapButtons(machine: Genesis, mask: number): number {
  if (!(mask & X)) return mask;
  if (!sameCode(machine.rom)) return mask & ~X;
  const asks = u32(machine.ram, FIRE);
  return (mask & ~X) | (asks === ASKS_A ? A : asks === ASKS_C ? C : B);
}
