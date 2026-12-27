// The right stick and one shoulder. On foot the stick looks up and down, as Up and Down do while Bubsy stands, but it
// never goes through a door or throws a switch, which Up does too. Pushed to a side with the ballzooka in hand it turns him
// there and fires one shot. In a plane it fires ahead, and drops a pie when pushed down. X, which the game's three-button
// pad does not have, picks the next item, on the console a chord of Down and C. All of this only presses the game's own
// buttons, as its options have them. The game's memory is only read.
import type { Sticks } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { BOSS, FLIGHT, HUB, sameCode, WORLD, zones } from "./map.ts";
import { THINGS, TYPE, X as PLACE_X, Y as PLACE_Y } from "./sprites.ts";

const [A, B, C, X, Y, Z, UP, DOWN, LEFT, RIGHT] = ["A", "B", "C", "X", "Y", "Z", "Up", "Down", "Left", "Right"].map((b) => buttonMask(b));
/** Bit 7: the options have changed A and B round. */
const OPTIONS = 0x361;
/** What the game waits for: bit 5 is C, bit 1 Down, together for one of the two, by the options. */
const USE = 0x3c8;
const CHANGE = 0x3ca;
/** The item in hand, 1 the ballzooka, and how many shots there are. */
const ITEM = 0x41c;
export const SHOTS = 0x434;
const GUN = 1;
/** Bubsy's speed, across and down, what he does (2 to 4: in the air), and bit 3: he faces left. */
const SPEED = THINGS + 0x4a;
const DOES = THINGS + 0x52;
const FACES = THINGS + 1;
/** How far the stick has to be pushed. */
const PUSHED = 0.5;
/** The chord is held this many frames, however long the button is. */
const CHORD = 3;

const held = new WeakMap<Uint8Array, number>();

function inZone(ram: Uint8Array, rom: Uint8Array): boolean {
  const x = u16(ram, THINGS + PLACE_X) >> 3;
  const y = u16(ram, THINGS + PLACE_Y) >> 3;
  return zones(ram, rom).some((z) => x >= z.left && x <= z.right && y >= z.top && y <= z.bottom);
}

export function mapButtons(machine: Pick<Genesis, "ram" | "rom">, mask: number, sticks?: Sticks): number {
  const { ram, rom } = machine;
  const next = mask & X;
  // Y and Z come with the stick's first push, as a tap.
  const [toLeft, toRight] = [mask & Y, mask & Z];
  mask &= ~(X | Y | Z);
  if (!sameCode(rom)) return mask;
  const frames = next ? (held.get(ram) ?? 0) + 1 : 0;
  held.set(ram, frames);
  const world = u16(ram, WORLD);
  if (world <= HUB || world > BOSS) return mask;
  if (frames > 0 && frames <= CHORD) return mask | C | (u16(ram, CHANGE) & 2 ? DOWN : 0);
  const { rightX = 0, rightY = 0 } = sticks ?? {};
  const [across, down] = [Math.abs(rightX), Math.abs(rightY)];
  const aside = across >= down;
  const left = toLeft !== 0 || (aside && rightX <= -PUSHED);
  const right = toRight !== 0 || (aside && rightX >= PUSHED);
  const up = !aside && rightY <= -PUSHED;
  const low = !aside && rightY >= PUSHED;
  if (!left && !right && !up && !low) return mask;
  const facesLeft = (ram[FACES] & 8) !== 0;
  if (world === FLIGHT || u16(ram, THINGS + TYPE) !== 0) {
    const changed = (ram[OPTIONS] & 0x80) !== 0;
    if (low) return mask | (changed ? A : B);
    return left === facesLeft && !up ? mask | (changed ? B : A) : mask;
  }
  const does = ram[DOES];
  const stands = u16(ram, SPEED) === 0 && u16(ram, SPEED + 2) === 0 && (does < 2 || does > 4);
  if (mask & (A | B | C | UP | DOWN | LEFT | RIGHT) || !stands) return mask;
  if (low) return mask | DOWN;
  if (up) return inZone(ram, rom) ? mask : mask | UP;
  if (u16(ram, ITEM) !== GUN || u16(ram, SHOTS) === 0) return mask;
  if (left !== facesLeft) return mask | (left ? LEFT : RIGHT);
  return mask | C | (u16(ram, USE) & 2 ? DOWN : 0);
}
