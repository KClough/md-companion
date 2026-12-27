// The game's hand moved by the game's own buttons: to a place, to a lemming that walks on
// meanwhile, and the view every way. It only looks at work RAM; every step is a button held for
// the frame that follows. Pure.
//
// How the game takes them: the pad is read every frame, and the hand goes 2 to 5 pixels with it,
// faster the longer one way is held (level.ts). A press is counted then, and acted on at the
// game's own step some frames later, so one frame of a button is enough and the next press waits
// until the count is back at 0.
import { buttonMask } from "../../machine/src/genesis.ts";
import {
  FIELD_HAND_MAX_Y,
  HAND_MAX_X,
  PRESSED,
  TIP,
  aimReady,
  aiming,
  bLately,
  bombed,
  countOf,
  fan,
  fast,
  hand,
  inLevel,
  kindOf,
  lemming,
  nextStep,
  padRead,
  paused,
  sixButtons,
  skill,
  underHand,
  view,
  viewLimits,
} from "./level.ts";
import { AIMED, SKILL_KINDS } from "./skills.ts";

const LEFT = buttonMask("Left");
const RIGHT = buttonMask("Right");
const UP = buttonMask("Up");
const DOWN = buttonMask("Down");
const MASK = {
  A: buttonMask("A"),
  B: buttonMask("B"),
  C: buttonMask("C"),
  Start: buttonMask("Start"),
  X: buttonMask("X"),
  Y: buttonMask("Y"),
  Z: buttonMask("Z"),
} as const;
type Button = keyof typeof MASK;
/** Bits of the pad as the game keeps it. */
const READ: Record<Button, number> = { A: 0x10, B: 0x40, C: 0x80, Start: 0x20, X: 0x400, Y: 0x200, Z: 0x100 };

/**
 * Where the hand is for a lemming, from its feet: the game takes one whose x is 6 pixels to either
 * side of here and whose feet are 9 pixels above to 10 below.
 */
const TO_LEMMING = { x: -6, y: -12 };
/** The middle of a lemming on the picture, above its feet and right of its x. */
export const MIDDLE = { x: 2, y: -5 };

/** What the hand was asked to do. */
export type Order =
  /** The hand to a place of the console's picture, in the hand's own pixels. */
  | { kind: "move"; x: number; y: number }
  /** The same and a press there: the bar, and every screen that is no level. */
  | { kind: "click"; x: number; y: number }
  | { kind: "skill"; place: number }
  | { kind: "give"; at: number }
  /** Shoots at a place of the level, once the lemming is ready to. */
  | { kind: "aim"; x: number; y: number }
  /** Blows the fan at a place of the picture for so many frames. */
  | { kind: "blow"; x: number; y: number; frames: number }
  /** The view, by the level's place at the left and top of it. */
  | { kind: "view"; x: number; y: number }
  | { kind: "pause" }
  | { kind: "fast" }
  | { kind: "fan" }
  | { kind: "bomb" };

/** The signs right of the skills, in the hand's own pixels. */
const BOMB_SIGN = { x: 0x122, y: 0xa2 };
const FAST_SIGN = { x: 0x122, y: 0xb2 };
/** The middle of a skill's picture on the bar. */
const skillSign = (place: number) => ({ x: place * 32 + 9, y: 0xa8 });

/** The game's B may not go down yet: twice within its few steps means "fast forward". */
export const bWaits = (r: Uint8Array) => bLately(r) && !(padRead(r) & READ.B);

/** Which of the game's own two buttons, X (the one before) or Y (the next one), is the shorter way to a skill; empty places are passed by. */
export function wayTo(r: Uint8Array, place: number): "X" | "Y" {
  const steps = (way: number) => {
    let n = 0;
    for (let at = skill(r); at !== place && n < 8; n++)
      do at = (at + way + 8) & 7;
      while (!kindOf(r, at) && at !== place);
    return n;
  };
  return steps(1) <= steps(-1) ? "Y" : "X";
}

export class Hand {
  /** Who asked last, and so whose look at the game moves the hand: the taps on the picture or the panel. */
  driver: unknown = null;
  private orders: Order[] = [];
  private age = 0;
  private still = 0;
  private last = { x: -1, y: -1 };
  private presses = 0;
  private down = 0;
  /** What was true when the order began: a flag to be turned over, or a count to go down. */
  private before = -1;
  private wasInLevel = false;
  private notes: string[] = [];

  get busy(): boolean {
    return this.orders.length > 0;
  }
  takeNotes(): string[] {
    return this.notes.splice(0);
  }
  cancel(): void {
    this.orders = [];
    this.fresh();
  }
  /** A new order takes the place of what was asked before, except that a skill asked for is still chosen first. */
  ask(order: Order): void {
    const now = this.orders[0];
    if (order.kind !== "skill" && now?.kind === "skill") this.orders = [now, order];
    else if (now && now.kind === order.kind && (now.kind === "view" || now.kind === "blow")) {
      Object.assign(now, order);
      this.age = 1;
      this.still = 0;
    } else {
      this.orders = [order];
      this.fresh();
    }
  }
  private fresh(): void {
    this.age = this.still = this.presses = this.down = 0;
    this.last = { x: -1, y: -1 };
    this.before = -1;
  }
  private done(note = ""): number {
    if (note) this.notes = [note];
    this.orders.shift();
    this.fresh();
    return 0;
  }

  /** The buttons for the frame that follows. A button of the player's own takes the hand back. */
  pad(r: Uint8Array, held: { buttons: number; any: boolean }): number {
    const order = this.orders[0];
    if (!order) return 0;
    const playing = inLevel(r);
    if (this.age++ === 0) this.wasInLevel = playing;
    if (held.any || held.buttons || playing !== this.wasInLevel || (!playing && order.kind !== "click")) {
      this.cancel();
      return 0;
    }
    // Nothing here takes longer than the view from end to end.
    if (this.age > 480) return this.done("The hand did not get there.");
    switch (order.kind) {
      case "move":
        return this.toward(r, order.x, order.y) || this.done();
      case "click":
        return this.click(r, order);
      case "skill":
        return this.choose(r, order.place);
      case "give":
        return this.give(r, order.at);
      case "aim":
        return this.aim(r, order);
      case "blow":
        return this.blow(r, order);
      case "view":
        return this.look(r, order);
      case "pause":
        return this.turnOver(r, paused(r), "Start");
      case "fast":
        if (sixButtons(r)) return this.turnOver(r, fast(r), "Z");
        return this.turned(fast(r)) ? this.done() : this.click(r, FAST_SIGN);
      case "fan":
        // Twice: once alone means "follow this lemming".
        return this.turnOver(r, fan(r), "C");
      case "bomb": {
        if (bombed(r)) return this.done();
        const to = this.toward(r, BOMB_SIGN.x, BOMB_SIGN.y);
        // Twice in quick succession, as the game wants it.
        return to || this.press(r, "A");
      }
    }
  }

  /** The button for one frame, once the game has acted on the last press and seen the button up; else 0. */
  private press(r: Uint8Array, button: Button): number {
    if (r[PRESSED[button]] || padRead(r) & READ[button] || this.down === this.age - 1) return 0;
    this.down = this.age;
    this.presses++;
    return MASK[button];
  }
  private turned(flag: boolean): boolean {
    if (this.before < 0) this.before = Number(flag);
    return this.before !== Number(flag);
  }
  private turnOver(r: Uint8Array, flag: boolean, button: Button): number {
    if (this.turned(flag)) return this.done();
    return this.presses > 6 ? this.done() : this.press(r, button);
  }

  /** The directions that bring the hand to a place; 0 once it is there. */
  private toward(r: Uint8Array, x: number, y: number): number {
    const at = hand(r);
    const go = (d: number, down: boolean, less: number, more: number) => {
      const step = nextStep(r, down, d);
      return Math.abs(d) * 2 <= step ? 0 : d < 0 ? less : more;
    };
    return go(Math.max(0, Math.min(HAND_MAX_X, x)) - at.x, false, LEFT, RIGHT) | go(Math.max(0, y) - at.y, true, UP, DOWN);
  }
  private click(r: Uint8Array, to: { x: number; y: number }): number {
    const at = hand(r);
    this.still = at.x === this.last.x && at.y === this.last.y ? this.still + 1 : 0;
    this.last = at;
    // A screen with no hand on it takes the press alone.
    const ways = this.still > 12 ? 0 : this.toward(r, to.x, to.y);
    if (ways && !this.presses) return ways;
    if (this.presses && !r[PRESSED.A]) return this.done();
    return this.presses ? 0 : this.press(r, "A");
  }

  private choose(r: Uint8Array, place: number): number {
    // The fan is put away first: with it in hand no skill is given.
    if (fan(r)) return this.presses > 6 ? this.done() : this.press(r, "C");
    if (skill(r) === place || !kindOf(r, place)) return this.done();
    if (!sixButtons(r)) return this.click(r, skillSign(place));
    return this.press(r, wayTo(r, place));
  }

  /**
   * The view, 2 pixels a frame while B is held; the game stops it at the level's edges. It moves one
   * way at a time, across before up or down, so the longer way left has each frame.
   */
  private look(r: Uint8Array, to: { x: number; y: number }): number {
    const now = view(r),
      edge = viewLimits(r);
    this.still = now.x === this.last.x && now.y === this.last.y ? this.still + 1 : 0;
    this.last = now;
    const dx = Math.max(edge.left, Math.min(edge.right, to.x)) - now.x,
      dy = Math.max(edge.top, Math.min(edge.bottom, to.y)) - now.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= 3 || this.still > 30) return this.done();
    const ways = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? LEFT : RIGHT) : dy < 0 ? UP : DOWN;
    if (bWaits(r)) {
      this.still = 0;
      return 0;
    }
    return MASK.B | ways;
  }

  private blow(r: Uint8Array, order: { x: number; y: number; frames: number }): number {
    if (!fan(r) || --order.frames < 0) return this.done();
    this.age = 1;
    return MASK.A | this.toward(r, order.x, Math.min(FIELD_HAND_MAX_Y, order.y));
  }

  private aim(r: Uint8Array, at: { x: number; y: number }): number {
    if (!aiming(r)) return this.done();
    const v = view(r);
    const to = this.toward(r, at.x - v.x - TIP, Math.min(FIELD_HAND_MAX_Y, at.y - v.y - TIP));
    if (!aimReady(r)) {
      // Shot, or still getting the bow out, which a pause holds up.
      if (paused(r)) return this.done("Tap the paw prints to go on, then tap where to shoot.");
      return this.presses ? this.done() : to;
    }
    if (to) return to;
    // The game takes no shot at a place too near or behind a wall, and gives six tries.
    return this.presses > 2 ? this.done("No shot from there. Tap another place.") : this.press(r, "A");
  }

  private give(r: Uint8Array, at: number): number {
    const one = lemming(r, at);
    const place = skill(r),
      kind = kindOf(r, place);
    const name = SKILL_KINDS[kind]?.name ?? "";
    const left = countOf(r, place);
    if (this.before < 0) {
      if (!left) return this.done(name ? `${name}: none left.` : "");
      this.before = left;
    }
    if (left < this.before) return this.done(AIMED.has(kind) ? "Now tap where to shoot." : "");
    if (!one) return this.done("That lemming is gone.");
    const v = view(r);
    const steer = this.toward(r, one.x - v.x + TO_LEMMING.x, Math.min(FIELD_HAND_MAX_Y, one.y - v.y + TO_LEMMING.y));
    const h = hand(r);
    const dx = h.x + v.x + 16 - one.x,
      dy = h.y + v.y + 16 - one.y;
    const on = dx >= 4 && dx < 16 && dy >= -6 && dy < 14;
    if (!on || !underHand(r) || h.y > FIELD_HAND_MAX_Y) return steer;
    if (this.presses >= 3 && !r[PRESSED.A]) return this.done(`${name}: not for that lemming now.`);
    return steer | this.press(r, "A");
  }
}

const hands = new WeakMap<Uint8Array, Hand>();
/** The one hand of a running game, by its work RAM: taps on the picture and on the panel ask the same one. */
export function handOf(ram: Uint8Array): Hand {
  let one = hands.get(ram);
  if (!one) hands.set(ram, (one = new Hand()));
  return one;
}
