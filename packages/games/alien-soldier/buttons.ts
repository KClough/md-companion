// Dash, Counter and Shot mode on buttons of their own. The game has three buttons and hides three of its
// moves behind combinations:
//   Zero Teleport (dash)   down and jump together; head down on a ceiling, up and jump
//   Counter Force          shot twice, the second within sixteen frames
//   shot mode              down and weapon select together; on a ceiling, up
// X, Y and Z press those for the player, one read of the pad at a time, and wait for the game to have
// seen each step (it keeps what it read in work RAM). The game's memory is only read. What the player
// holds goes through as it is, but for the one or two buttons a step needs.
//
// Down and jump alone on a thin floor drops through it, and with a direction held dashes: so a dash with no
// direction held is given the one the hero faces.

import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 as word } from "../shared/bytes.ts";
import {
  CHOOSING,
  FREEZE,
  HERO_LOOK,
  inHand,
  JUMP_SOURCE,
  knownCode,
  PAD_HELD,
  SELECT_SOURCE,
  SHOT_SOURCE,
  WEAPON_STATE,
} from "./memory.ts";

const [UP, DOWN, LEFT, RIGHT, X, Y, Z] = ["Up", "Down", "Left", "Right", "X", "Y", "Z"].map((b) => buttonMask(b));
const EXTRAS = X | Y | Z;
/** A move the game has not taken after this many frames is dropped. */
const GIVE_UP = 60;

interface Move {
  /** The bit the game keeps for the button (after its options screen), and where it says which of the pad's gives it. */
  bit: number;
  source: number;
  /** Presses still to make. */
  presses: number;
  /** With down held (up on a ceiling), and with a direction. */
  low: boolean;
  aimed: boolean;
  /** The button was down in the last frame given. */
  down: boolean;
  age: number;
}

const make = (button: number): Move => {
  const move = { presses: 1, low: true, aimed: false, down: false, age: 0 };
  if (button === X) return { ...move, bit: 5, source: JUMP_SOURCE, aimed: true };
  if (button === Y) return { ...move, bit: 4, source: SHOT_SOURCE, presses: 2, low: false };
  return { ...move, bit: 6, source: SELECT_SOURCE };
};

class Presser {
  private held = 0;
  /** The move being made, and at most one more asked for meanwhile. */
  private moves: Move[] = [];
  private readonly ram: Uint8Array;
  constructor(ram: Uint8Array) {
    this.ram = ram;
  }

  give(mask: number): number {
    const { ram } = this;
    const asked = mask & EXTRAS & ~this.held;
    this.held = mask & EXTRAS;
    mask &= ~EXTRAS;
    // In the weapon wheel down and the buttons choose a weapon.
    if (!inHand(ram) || word(ram, WEAPON_STATE) >= CHOOSING) {
      this.moves.length = 0;
      return mask;
    }
    for (const button of [X, Y, Z]) if (asked & button && this.moves.length < 2) this.moves.push(make(button));
    let move = this.moves[0];
    if (!move) return mask;
    const seen = (ram[PAD_HELD] >> move.bit) & 1;
    if (move.down && seen) {
      move.down = false;
      if (--move.presses === 0) {
        this.moves.shift();
        move = this.moves[0];
        if (!move) return mask;
      }
    }
    if (++move.age > GIVE_UP) {
      this.moves.shift();
      return mask;
    }
    const button = 1 << (ram[move.source] & 7);
    // A press counts only when the game has seen the button up, and not while a hard hit holds the game still.
    if (!move.down && ((ram[PAD_HELD] >> move.bit) & 1 || ram[FREEZE] < 0x80)) return mask & ~button;
    move.down = true;
    if (move.low) mask = (mask & ~(UP | DOWN)) | (ram[HERO_LOOK] & 0x10 ? UP : DOWN);
    if (move.aimed && !(mask & (LEFT | RIGHT))) mask |= ram[HERO_LOOK] & 8 ? RIGHT : LEFT;
    return mask | button;
  }
}

const pressers = new WeakMap<Uint8Array, Presser>();

export function mapButtons(machine: Genesis, mask: number): number {
  if (!knownCode(machine.rom)) return mask;
  let presser = pressers.get(machine.ram);
  if (!presser) pressers.set(machine.ram, (presser = new Presser(machine.ram)));
  return presser.give(mask);
}
