// Aiming with the right stick, and the bike on one button. The game has a button to fire left and one to fire right;
// the stick holds the one for its side. X, Y and Z are the game's own (bike left, special weapon, bike right). Mode,
// which the game does not read, does the next useful thing with the bike, by the game's own buttons:
//   away from it     drives it to the player for as long as it is held
//   standing on it   goes in
//   joined           changes to the next weapon, once a press
// Everything goes through the control type chosen in the game's options. The game's memory is only read.
import type { Sticks } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 as word } from "../shared/bytes.ts";
import {
  BIKE_STATE,
  BIKE_X,
  CHANGING,
  DOCK_X,
  findWords,
  HAS_BIKE,
  HAS_DOCK,
  JOINED,
  LOST,
  PAD,
  PLAYER_X,
  SCENE,
  STAGE_PLAY,
  TYPE,
  TYPE_CHOSEN,
} from "./memory.ts";

const [A, B, C, X, Y, Z, MODE, DOWN] = ["A", "B", "C", "X", "Y", "Z", "Mode", "Down"].map((b) => buttonMask(b));
const FIRST = [A, C, B];
const SECOND = [X, Y, Z];
/** How far the right stick has to be pushed to a side, and how near the bike is near enough. */
const PUSHED = 0.4;
const NEAR = 8;
/** The dock takes the player in from this near. */
const AT_DOCK = 16;
/** A change of weapon the game has not taken after this many frames is dropped. */
const GIVE_UP = 60;

interface Types {
  /** Two tables of eight bytes a control type: what A, C and B (bits 2, 1, 0) mean, and X, Y and Z. */
  first: number;
  second: number;
  /** The game has six types; from the fourth on the two groups change places. */
  six: boolean;
}

/** `move.w d7,(pad after the control type).l`, the end of the routine that turns the pad round. */
const STORE = [0x33c7, 0x00ff, PAD];
/** `move.w (type in force).l,d0` a little earlier, in the copies with six types. */
const STORE_TYPE = [0x33c6, 0x00ff, TYPE];
const found = new WeakMap<Uint8Array, Types | null>();

/** Where this copy's control types lie; null for one whose code is not known. */
export function types(rom: Uint8Array): Types | null {
  let known = found.get(rom);
  if (known === undefined) {
    const end = findWords(rom, STORE, 0x4000, 0x5400);
    const tables: number[] = [];
    // `lea table(pc),a0`, twice.
    for (let at = end - 0x80; end > 0 && at < end; at += 2)
      if (word(rom, at) === 0x41fa) tables.push(at + 2 + ((word(rom, at + 2) << 16) >> 16));
    known = tables.length === 2 ? { first: tables[0], second: tables[1], six: findWords(rom, STORE_TYPE, end - 0x80, end) > 0 } : null;
    // The first type is the plain one: a copy without it is another game.
    if (known && ![0, 1, 2, 3, 4, 5, 6, 7].every((v) => rom[known!.first + v] === v && rom[known!.second + v] === v)) known = null;
    found.set(rom, known);
  }
  return known;
}

/** The pad's button that does something, by the control type in force. */
interface Uses {
  fireLeft: number;
  fireRight: number;
  bikeLeft: number;
  bikeRight: number;
  nextWeapon: number;
}
function uses(rom: Uint8Array, ram: Uint8Array, at: Types): Uses {
  const type = word(ram, at.six ? TYPE : TYPE_CHOSEN);
  const swapped = at.six && type > 2;
  const button = (first: boolean, meaning: number): number => {
    const table = (first ? at.first : at.second) + type * 8;
    const bit = [0, 1, 2].find((n) => rom[table + (4 >> n)] === meaning);
    return bit === undefined ? 0 : (first ? FIRST : SECOND)[bit];
  };
  return {
    fireLeft: button(!swapped, 4),
    fireRight: button(!swapped, 2),
    bikeLeft: button(swapped, 4),
    bikeRight: button(swapped, 1),
    nextWeapon: button(true, swapped ? 2 : 1),
  };
}

class Hands {
  private held = false;
  /** Frames since a change of weapon was asked for; 0 with none waiting. */
  private asked = 0;
  private down = false;

  give(ram: Uint8Array, use: Uses, mask: number, sticks?: Sticks): number {
    const mode = (mask & MODE) !== 0;
    const fresh = mode && !this.held;
    this.held = mode;
    mask &= ~MODE;
    if (ram[SCENE] !== STAGE_PLAY || word(ram, LOST) !== 0) {
      this.asked = 0;
      return mask;
    }
    const aside = sticks?.rightX ?? 0;
    // A and C come with the stick's first push (the player sends them as a tap): they are the stick's here.
    if (Math.abs(aside) > PUSHED) mask = (mask & ~(A | C | use.fireLeft | use.fireRight)) | (aside < 0 ? use.fireLeft : use.fireRight);
    if (word(ram, JOINED) !== 0) return this.change(ram, use, mask, fresh);
    this.asked = 0;
    if (!mode) return mask;
    const dock = word(ram, HAS_DOCK) !== 0;
    const state = word(ram, BIKE_STATE);
    const away = word(ram, dock ? DOCK_X : BIKE_X) - word(ram, PLAYER_X);
    if (dock ? Math.abs(away) <= AT_DOCK : state === 1) return mask | DOWN;
    if (dock || state !== 0 || word(ram, HAS_BIKE) === 0 || Math.abs(away) <= NEAR) return mask;
    return (mask & ~(use.bikeLeft | use.bikeRight)) | (away > 0 ? use.bikeLeft : use.bikeRight);
  }

  /** One press of the game's own button for the next weapon, once it has seen the button up and the last change is over. */
  private change(ram: Uint8Array, use: Uses, mask: number, fresh: boolean): number {
    if (fresh) {
      this.asked = 1;
      this.down = false;
    }
    if (this.asked === 0) return mask;
    const seen = (word(ram, PAD) & 0x1002) !== 0;
    if (++this.asked > GIVE_UP || (this.down && seen)) {
      this.asked = 0;
      return mask & ~use.nextWeapon;
    }
    if (!this.down && (seen || word(ram, CHANGING) !== 0)) return mask & ~(use.nextWeapon | B | Y);
    this.down = true;
    return mask | use.nextWeapon;
  }
}

const hands = new WeakMap<Uint8Array, Hands>();

export function mapButtons(machine: Genesis, mask: number, sticks?: Sticks): number {
  const { rom, ram } = machine;
  const at = types(rom);
  if (!at) return mask;
  let own = hands.get(ram);
  if (!own) hands.set(ram, (own = new Hands()));
  return own.give(ram, uses(rom, ram, at), mask, sticks);
}
