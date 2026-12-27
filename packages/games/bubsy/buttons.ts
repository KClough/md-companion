// Looking round with the right stick, and gliding on a shoulder. The game moves its picture to a side while C and that
// side are held, up while Up is held, and down while Down is. C stops a running Bubsy dead, and in the air it takes the
// steering away, so the stick looks only while he is on the ground and nothing else is held. X, Y and Z, which the game's
// three-button pad does not have, stand for gliding and for looking left and right. The game's memory is only read.
import type { Sticks } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { sameCode } from "./map.ts";

const [A, B, C, X, Y, Z, UP, DOWN, LEFT, RIGHT] = ["A", "B", "C", "X", "Y", "Z", "Up", "Down", "Left", "Right"].map((b) => buttonMask(b));
/** Bit 1: on the ground. */
const BODY = 0x22;
/** The button that glides: the options can change it with the one that jumps. */
const GLIDE = 0x5e;
const GLIDE_IS_B = 0x80;
/** How far the stick has to be pushed. */
const PUSHED = 0.5;

export function mapButtons(machine: Pick<Genesis, "ram" | "rom">, mask: number, sticks?: Sticks): number {
  const { ram, rom } = machine;
  // Y and Z also come with the stick's first push, as a tap.
  const [left, right] = [mask & Y, mask & Z];
  const glide = mask & X;
  mask &= ~(X | Y | Z);
  if (!sameCode(rom)) return mask;
  if (glide) mask |= ram[GLIDE] & GLIDE_IS_B ? B : A;
  if (mask & (A | B | UP | DOWN | LEFT | RIGHT) || (ram[BODY] & 2) === 0) return mask;
  const { rightX = 0, rightY = 0 } = sticks ?? {};
  const pushed = Math.max(Math.abs(rightX), Math.abs(rightY)) >= PUSHED;
  if (pushed && Math.abs(rightY) > Math.abs(rightX)) return mask | (rightY < 0 ? UP : DOWN);
  if (left || (pushed && rightX < 0)) return mask | C | LEFT;
  if (right || pushed) return mask | C | RIGHT;
  return mask;
}
