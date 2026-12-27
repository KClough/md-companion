// The dog on a button of its own. On the console the attack button is held until the collar at the bottom of the
// screen is full, about 40 frames, and the dog goes when it is let go. The button here does that with one press:
// it holds the attack button and lets go once the game says that the dog is ready. Held longer, the dog waits,
// as with the attack button. The game's memory is only read.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { sameCode } from "./sprites.ts";

const [A, B, C, X] = ["A", "B", "C", "X"].map((b) => buttonMask(b));
/** The attack button, by the control type chosen in the game's options. */
const ATTACK = [B, C, A, B];
const TYPE = 0xca4;
/** 3 while a stage is shown. */
const SHOWN = 0xcb0;
/** Not 0 where the dog does not come along. */
const NO_DOG = 0x1026;
/** 9 once letting go sends the dog. */
const READY = 0x1397;
/** Given up after this many frames: the dog is held, or the player is. */
const GIVE_UP = 120;

class Dog {
  private held = false;
  /** Frames the attack button has been held for the player; 0 while it is not. */
  private frames = 0;
  give(ram: Uint8Array, mask: number): number {
    const asked = (mask & X) !== 0;
    const fresh = asked && !this.held;
    this.held = asked;
    mask &= ~X;
    if ((ram[SHOWN] & 3) !== 3 || ram[NO_DOG]) {
      this.frames = 0;
      return mask;
    }
    if (fresh) this.frames = 1;
    if (this.frames === 0) return mask;
    const attack = ATTACK[ram[TYPE] & 3];
    if (!asked && (ram[READY] === 9 || this.frames > GIVE_UP)) {
      this.frames = 0;
      return mask & ~attack;
    }
    this.frames++;
    return mask | attack;
  }
}

const dogs = new WeakMap<Uint8Array, Dog>();

export function mapButtons(machine: Genesis, mask: number): number {
  if (!sameCode(machine.rom)) return mask & ~X;
  let dog = dogs.get(machine.ram);
  if (!dog) dogs.set(machine.ram, (dog = new Dog()));
  return dog.give(machine.ram, mask);
}
