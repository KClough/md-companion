// The right stick looks round and one more button stretches, both by the game's own buttons. Standing still, Down and
// the stretching button together move the picture down, and with Left or Right to that side as well ($2E10); the stick
// holds them. While the player walks, jumps, stretches or drives, the stick does nothing. The game's memory is only read.
import type { Sticks } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { levelSize, sameCode } from "./level.ts";

const [UP, DOWN, LEFT, RIGHT, A, B, C, X] = ["Up", "Down", "Left", "Right", "A", "B", "C", "X"].map((b) => buttonMask(b));
/** The choice made for the buttons in the game's hidden menu, and a button that stretches in each ($828). */
const LAYOUT = 0xb4f2;
const STRETCH = [C, A, C, C];
/** Speed sideways and up or down; how far the player is stretched; what they drive or wear; flying; bit 1: on the ground. */
const SPEED = 0xb424;
const FALL = 0xb428;
const LONG = 0xb434;
const DRIVES = 0xb482;
const FLIES = [0xb472, 0xb47a];
const TOUCHES = 0xb41b;
const PUSHED = 0.4;

/** Standing still on the ground, as the game asks before it looks round. */
function stands(ram: Uint8Array): boolean {
  if (levelSize(ram) === null || !(ram[TOUCHES] & 2)) return false;
  return (
    u32(ram, SPEED) === 0 && u32(ram, FALL) === 0 && u16(ram, LONG) === 0 && u16(ram, DRIVES) === 0 && FLIES.every((at) => ram[at] === 0)
  );
}

export function mapButtons(machine: Pick<Genesis, "rom" | "ram">, mask: number, sticks?: Sticks): number {
  const { rom, ram } = machine;
  const more = (mask & X) !== 0;
  mask &= ~X;
  if (!sameCode(rom)) return mask;
  const stretch = STRETCH[ram[LAYOUT] & 3];
  if (more) return mask | stretch;
  const x = sticks?.rightX ?? 0;
  const y = sticks?.rightY ?? 0;
  if (mask & (UP | DOWN | LEFT | RIGHT | A | B | C) || Math.max(Math.abs(x), y) < PUSHED || y < -PUSHED || !stands(ram)) return mask;
  return mask | DOWN | stretch | (x <= -PUSHED ? LEFT : x >= PUSHED ? RIGHT : 0);
}
