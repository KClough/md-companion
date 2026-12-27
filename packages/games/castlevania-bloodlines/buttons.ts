// Two chords of the game on a button each, always by the game's own buttons:
//   X  the strong throw of the special item: Up and C.
//   Y  the way up that only this hunter has. John: the whip slantwise up in the air, which catches a ceiling and swings
//      him across as long as the button is held (Up and A). Eric: the high leap on the spear (Down, and once he ducks, B).
// The game's memory is only read, and the player's own A, B and C stay what they are.
import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { hasSpriteLayout } from "./sprites.ts";

const [UP, DOWN, LEFT, RIGHT, A, B, C, X, Y] = ["Up", "Down", "Left", "Right", "A", "B", "C", "X", "Y"].map((b) => buttonMask(b));
const SCENE = 0x90d0;
const PLAY = 4;
const HUNTER = 0xfb08;
/** What the hunter does, and which part of it: 0 stands, 1 with part 0 ducks, 2 walks, $19 the leap on the spear. */
const DOES = 0x9ca0;
const PART = 0x9ca8;
const DUCKS = 1;
const WALKS = 2;
const LEAPS = 0x19;
/** Frames Up is held with the throw: the game reads both on one frame, and Up alone would climb stairs. */
const THROW = 4;
/** Frames Eric ducks before B counts for the leap, and how long Y is tried. */
const LOW = 10;
const GIVE_UP = 30;

class Hands {
  private held = 0;
  private throwing = 0;
  private leaping = 0;
  private low = 0;

  give(ram: Uint8Array, mask: number): number {
    const fresh = mask & ~this.held;
    this.held = mask;
    let out = mask & ~(X | Y);
    if (u16(ram, SCENE) !== PLAY) {
      this.throwing = this.leaping = 0;
      return out;
    }
    if (fresh & X) this.throwing = THROW;
    if (this.throwing) {
      this.throwing--;
      out = (out & ~DOWN) | UP | C;
    }
    if (u16(ram, HUNTER) !== 1) return mask & Y ? (out & ~DOWN) | UP | A : out;
    const does = u16(ram, DOES);
    // In the air, on stairs and in a blow the leap cannot begin, and he keeps his own buttons.
    if (fresh & Y && does <= WALKS) {
      this.leaping = GIVE_UP;
      this.low = 0;
    }
    if (!this.leaping) return out;
    this.leaping--;
    if (does === LEAPS) {
      this.leaping = 0;
      return out;
    }
    // He ducks first; B on the same frame as Down would be a plain jump.
    out = (out & ~(UP | LEFT | RIGHT | A | B)) | DOWN;
    this.low = does === DUCKS && u16(ram, PART) === 0 ? this.low + 1 : 0;
    return this.low > LOW ? out | B : out;
  }
}

const hands = new WeakMap<Uint8Array, Hands>();

export function mapButtons(machine: Genesis, mask: number): number {
  if (!hasSpriteLayout(machine.rom)) return mask & ~(X | Y);
  let own = hands.get(machine.ram);
  if (!own) hands.set(machine.ram, (own = new Hands()));
  return own.give(machine.ram, mask);
}
