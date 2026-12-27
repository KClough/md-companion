// The flippers on the upper shoulders and the nudge on the lower right one. X, Y and Z stand for them: the game reads a
// three-button pad and never sees those three.
import { buttonMask } from "../../machine/src/genesis.ts";

const STAND_FOR = (
  [
    ["X", "Left"],
    ["Y", "C"],
    ["Z", "B"],
  ] as const
).map(([from, to]) => [buttonMask(from), buttonMask(to)] as const);

export function mapButtons(mask: number): number {
  for (const [from, to] of STAND_FOR) if (mask & from) mask = (mask & ~from) | to;
  return mask;
}
