// Three things the pad needs a chord or several presses for, each on one button, and always by the game's own buttons:
//   X  the slide: Down, the side he faces and C.
//   Y  the next weapon. The game's A does that too, but not while fire is held: then it changes the way of shooting.
//      A tap on the Weapons page asks for a weapon by the same road (`wish`).
//   The right stick stands still and shoots where it points. The game has two ways of shooting, one that walks and one
//      that stands, and A with fire held goes from one to the other: this is pressed as the stick is pushed, and again
//      once it is let go, so the player's own choice comes back. With the left stick pushed as well he keeps running.
// The game's memory is only read. Player 1 only.
import type { Sticks } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { DEMO, GAME_STEP, knownCode, RAM } from "./facts.ts";

const [UP, DOWN, LEFT, RIGHT, A, B, C, X, Y, START] = ["Up", "Down", "Left", "Right", "A", "B", "C", "X", "Y", "Start"].map((b) =>
  buttonMask(b),
);
const SIDES = LEFT | RIGHT;
const WAYS = UP | DOWN | SIDES;
/** The eight ways, clockwise from up. */
const EIGHT = [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT];
/** How far the right stick has to be pushed. */
const PUSHED = 0.4;

/** Counts the game's turns; it stands still while the game is busy. */
const TURN = 0xa000;
/** The buttons as the game read them on its last turn: its bit 6 is A. */
const READ = 0xa060;
const READ_A = 0x40;
/** Not 0 where the game itself takes no weapon button. */
const NO_CHANGE = 0xa0e3;
/** Not 0 while a scene plays or a text waits: the pad answers that then. */
const SCENE = 0xa0d9;
/** The way of shooting: 0 walks, anything else stands. */
const STANDS = RAM.p1Weapons + 2;
/** What he does, in the player's own object, and what is under his feet and either side of them. */
const DOES = RAM.p1Obj + 2;
const SLIDES = 7;
const FLOOR = [0x6e, 0x70, 0x7f].map((o) => RAM.p1Obj + o);
const FLAGS = RAM.p1Obj + 0x1c;
const FACES_LEFT = 0x10;

export const SLOTS = 6;
/** Turns a wish may take. A wish the game has not met by then is dropped. */
const GIVE_UP = 60;

/** Bit `slot` of the weapons held. Bit 5, the bomb, is there only while one is left. */
export const holds = (ram: Uint8Array, slot: number): boolean => slot >= 0 && slot < SLOTS && (ram[RAM.p1Weapons + 1] & (1 << slot)) !== 0;

const inPlay = (ram: Uint8Array): boolean =>
  u16(ram, GAME_STEP) === 0x0d && !ram[DEMO] && !ram[NO_CHANGE] && !ram[SCENE] && u16(ram, RAM.p1Obj) !== 0 && ram[RAM.p1Lives] > 0;

/** The way the right stick points, or 0. */
export function aimOf(sticks?: Sticks): number {
  if (!sticks || Math.hypot(sticks.rightX, sticks.rightY) < PUSHED) return 0;
  return EIGHT[(Math.round((Math.atan2(sticks.rightX, -sticks.rightY) * 4) / Math.PI) + 8) & 7];
}

class Hands {
  private held = 0;
  private turn = -1;
  /** The weapon asked for, or -1, and the turns it has taken. */
  wanted = -1;
  private waited = 0;
  private slide = 0;
  /** The stick has changed the way of shooting, and has to change it back. */
  private changed = false;
  /** Turns since the stick was let go. */
  private rest = 0;
  private out = 0;

  wish(ram: Uint8Array, slot: number): void {
    if (!holds(ram, slot)) return;
    this.wanted = slot;
    this.waited = 0;
  }

  give(ram: Uint8Array, mask: number, sticks?: Sticks): number {
    let fresh = mask & ~this.held;
    this.held = mask;
    mask &= ~(X | Y);
    if (!inPlay(ram)) {
      this.wanted = -1;
      this.slide = 0;
      // A new life or another stage keeps the way of shooting, so what is owed stays owed.
      this.out = 0;
      return mask;
    }
    const aim = aimOf(sticks);
    // The stick holds fire, and A would then change the way of shooting: it is the next weapon still.
    if (aim && mask & A) {
      if (fresh & A) fresh |= Y;
      mask &= ~A;
    }
    if (fresh & Y) this.wish(ram, next(ram, this.wanted < 0 ? ram[RAM.p1Weapons] : this.wanted));
    if (fresh & X && FLOOR.some((at) => ram[at] !== 0)) this.slide = 4;
    const turn = u16(ram, TURN);
    // Between two turns of the game the same is held, so that each press is read once and read whole.
    if (turn !== this.turn) {
      this.turn = turn;
      this.out = this.decide(ram, mask, aim);
      return this.out;
    }
    return this.wanted >= 0 || this.slide || aim || this.changed ? this.out | (mask & START) : mask;
  }

  private decide(ram: Uint8Array, mask: number, aim: number): number {
    const readA = (ram[READ] & READ_A) !== 0;
    if (this.slide) {
      this.slide--;
      if (u16(ram, DOES) !== SLIDES) {
        const side = mask & SIDES || (ram[FLAGS] & FACES_LEFT ? LEFT : RIGHT);
        // C has to be seen let go before it counts as pressed.
        return (mask & ~(WAYS | A | C)) | DOWN | side | (this.slide & 1 ? C : 0);
      }
      this.slide = 0;
    }
    if (this.wanted >= 0) {
      if (ram[RAM.p1Weapons] === this.wanted || !holds(ram, this.wanted) || ++this.waited > GIVE_UP) this.wanted = -1;
      // A alone: with fire held it would be the other thing.
      else return (mask & ~(A | B)) | (readA ? 0 : A);
    }
    const stands = ram[STANDS] !== 0;
    if (!aim) {
      if (!this.changed) return mask;
      if (!stands) this.changed = false;
      // A moment later, so that a charged shot has left; and not into the player's own A.
      else if (++this.rest > 6 && !readA && !(mask & A)) return mask | A | B;
      return mask;
    }
    this.rest = 0;
    const walk = mask & SIDES;
    const side = aim & SIDES;
    const runs = walk !== 0 && (side === 0 || side === walk);
    const want = !runs;
    let out = (mask & ~WAYS) | B | (runs ? walk | (aim & (UP | DOWN)) : aim);
    if (want !== stands && (want || this.changed)) {
      if (!readA) out |= A;
      if (want) this.changed = true;
    }
    return out;
  }
}

/** The next weapon he holds after `from`, or -1. */
function next(ram: Uint8Array, from: number): number {
  for (let i = 1; i < SLOTS; i++) if (holds(ram, (from + i) % SLOTS)) return (from + i) % SLOTS;
  return -1;
}

const hands = new WeakMap<Uint8Array, Hands>();
const handsOf = (ram: Uint8Array): Hands => {
  let own = hands.get(ram);
  if (!own) hands.set(ram, (own = new Hands()));
  return own;
};

/** Asks for a weapon he holds: the game's button is pressed until it is in his hand. `ram` is the machine's own. */
export const wish = (ram: Uint8Array, slot: number): void => handsOf(ram).wish(ram, slot);

/** The weapon on its way to his hand, or -1. */
export const wished = (ram: Uint8Array): number => hands.get(ram)?.wanted ?? -1;

export function mapButtons(machine: Genesis, mask: number, sticks?: Sticks): number {
  if (!knownCode(machine.rom)) return mask & ~(X | Y);
  return handsOf(machine.ram).give(machine.ram, mask, sticks);
}
