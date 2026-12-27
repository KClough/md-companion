// Fire again and again on the lower right shoulder. The game fires once a press, on either of its two fire buttons. X stands for the
// shoulder: the game reads a three-button pad and never sees it, so holding it presses C for the player, about seven times a second.
// The game's own buttons stay as they are.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";

const [C, X] = ["C", "X"].map((name) => buttonMask(name));
/** Frames down, and frames up, of one press. */
const HALF = 4;
/** The frame at which the shoulder went down. */
const since = new WeakMap<Genesis, number>();

export function mapButtons(machine: Genesis, mask: number): number {
  if (!(mask & X)) {
    since.delete(machine);
    return mask;
  }
  let from = since.get(machine);
  if (from === undefined || from > machine.frame) since.set(machine, (from = machine.frame));
  return (mask & ~X) | ((machine.frame - from) % (HALF * 2) < HALF ? C : 0);
}
