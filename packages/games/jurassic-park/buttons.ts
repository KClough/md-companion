// The weapon before and the next one on buttons of their own, and any weapon by a tap. The game has one button for this,
// which goes round the weapons that have something left, one a press. Here that button is pressed for the player, one read
// of the pad at a time, until the wanted weapon is the one in use. The game's memory is only read.
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { CHOSEN, CONTROLS, COUNTS, inLevel, PAD, PAD_NEXT, RAPTOR, RECORDING, sameCode, TURNS, u16, u32, WEAPONS } from "./memory.ts";

const [A, B, C, X, Y] = ["A", "B", "C", "X", "Y"].map((b) => buttonMask(b));
/** The game's button for the next weapon, by control type. */
const NEXT = [C, C, B, C, B, A, A];
/** A wish the game has not met after this many frames is dropped. */
const GIVE_UP = 180;

const counted = (ram: Uint8Array, weapon: number): boolean => weapon >= 1 && weapon <= WEAPONS && ram[COUNTS + weapon] > 0;

/** The next weapon with something left, on from `from` in one direction. */
export function neighbour(ram: Uint8Array, from: number, way: 1 | -1): number {
  for (let i = 1; i <= WEAPONS; i++) {
    const n = ((((from || (way > 0 ? 0 : 1)) - 1 + way * i) % WEAPONS) + WEAPONS) % WEAPONS;
    if (counted(ram, n + 1)) return n + 1;
  }
  return 0;
}

export class Chooser {
  /** The weapon on its way, or 0. */
  wanted = 0;
  private down = false;
  private waited = 0;
  private turn = -1;

  ask(ram: Uint8Array, weapon: number): void {
    if (!counted(ram, weapon)) return;
    this.wanted = weapon;
    this.waited = 0;
  }

  /** The buttons to press in this frame. */
  press(ram: Uint8Array): number {
    if (!this.wanted) return 0;
    if (!inLevel(ram) || ram[RAPTOR] || ram[RECORDING] || !counted(ram, this.wanted) || ++this.waited > GIVE_UP) return this.stop();
    const turn = u32(ram, TURNS);
    if (turn === this.turn) {
      // A slow moment, or the game is paused: then nothing is pressed and the wish stays.
      if (this.waited > 4 && !this.down) this.waited--;
      return this.down ? this.button(ram) : 0;
    }
    this.turn = turn;
    const seen = (ram[PAD] & PAD_NEXT) !== 0;
    if (this.down) this.down = !seen;
    else if (!seen) {
      if (u16(ram, CHOSEN) === this.wanted) return this.stop();
      this.down = true;
    }
    return this.down ? this.button(ram) : 0;
  }

  private stop(): number {
    this.wanted = 0;
    this.down = false;
    return 0;
  }

  private button(ram: Uint8Array): number {
    return NEXT[u16(ram, CONTROLS)] ?? 0;
  }
}

class Shoulders {
  readonly chooser = new Chooser();
  private held = 0;

  give(ram: Uint8Array, mask: number): number {
    const now = mask & (X | Y);
    const fresh = now & ~this.held;
    this.held = now;
    mask &= ~(X | Y);
    if (fresh) this.chooser.ask(ram, neighbour(ram, this.chooser.wanted || u16(ram, CHOSEN), fresh & Y ? 1 : -1));
    return mask | this.chooser.press(ram);
  }
}

const shoulders = new WeakMap<Uint8Array, Shoulders>();

export function mapButtons(machine: Genesis, mask: number): number {
  const { rom, ram } = machine;
  if (!sameCode(rom)) return mask;
  let own = shoulders.get(ram);
  if (!own) shoulders.set(ram, (own = new Shoulders()));
  return own.give(ram, mask);
}
