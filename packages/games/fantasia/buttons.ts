// One button for the jump on an enemy. The only blow that costs no spell is to come down on something with Down held,
// and Down counts only while falling: pressed sooner it does nothing. The extra button is the jump, and from the moment
// the player falls Down as well. Both are the game's own buttons, also where they were moved in its options.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { partSize, sameCode } from "./level.ts";

const [DOWN, A, B, C, X] = ["Down", "A", "B", "C", "X"].map((b) => buttonMask(b));
/** The pad's bit for the jump, as the options left it ($2596), and what stands for it here. */
const JUMP = 0x427;
const BUTTONS: Record<number, number> = { 0x40: A, 0x10: B, 0x20: C };
/** What the player is doing ($2A7E): falling, and falling with Down held. */
const DOES = 0x848;
const FALLS = [5, 9];

export function mapButtons(machine: Pick<Genesis, "rom" | "ram">, mask: number): number {
  if (!(mask & X)) return mask;
  mask &= ~X;
  const { rom, ram } = machine;
  if (!sameCode(rom) || partSize(rom, ram) === null) return mask;
  return mask | (BUTTONS[ram[JUMP]] ?? C) | (FALLS.includes(u16(ram, DOES)) ? DOWN : 0);
}
