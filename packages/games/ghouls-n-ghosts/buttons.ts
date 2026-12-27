// Fire up and fire down on a button each. On the console that is up or down held and the fire button pressed, and with
// left or right held as well the shot goes ahead instead. A press here lets go of the other directions, holds up or
// down with the fire button for a moment, and gives the pad back. The game's memory is only read.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { codeOf } from "./code.ts";

const [UP, DOWN, B, X, Y] = ["Up", "Down", "B", "X", "Y"].map((b) => buttonMask(b));
const WAYS = buttonMask("Up Down Left Right");
const DOING = 0xf600;
const PAUSED = 0xf63a;
/** Frames: a fire button that is already held is let go first, so that the game sees it pressed; then the press. */
const RELEASE = 2;
const PRESS = 4;

class Shots {
  private held = 0;
  private way = 0;
  private frames = 0;
  private firing = false;
  give(ram: Uint8Array, mask: number): number {
    const asked = mask & (X | Y);
    const fresh = asked & ~this.held;
    this.held = asked;
    mask &= ~(X | Y);
    const wasFiring = this.firing;
    this.firing = (mask & B) !== 0;
    if ((ram[DOING] & 0x1c) !== 0xc || ram[PAUSED] || ram[PAUSED + 1]) {
      this.frames = 0;
      return mask;
    }
    if (fresh && this.frames === 0) {
      this.way = fresh & X ? UP : DOWN;
      this.frames = wasFiring ? RELEASE + PRESS : PRESS;
    }
    if (this.frames === 0) return mask;
    this.frames--;
    const aimed = (mask & ~WAYS) | this.way;
    this.firing = this.frames < PRESS;
    return this.firing ? aimed | B : aimed & ~B;
  }
}

const shots = new WeakMap<Uint8Array, Shots>();

export function mapButtons(machine: Genesis, mask: number): number {
  let mine = shots.get(machine.ram);
  if (!mine) shots.set(machine.ram, (mine = new Shots()));
  return codeOf(machine.rom) ? mine.give(machine.ram, mask) : mask & ~(X | Y);
}
