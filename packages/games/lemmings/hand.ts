// The game's hand moved by the game's own buttons: to a place, to a lemming that walks on
// meanwhile, along the bar of jobs, and the view left and right. It only looks at work RAM; every
// step is a button held for the frame that follows. Pure.
//
// How the game takes them: the hand is read every frame and goes 1 to 4 pixels a frame, faster the
// longer any direction is held (SPEED). Everything else is read at the game's own step, about 13
// times a second, so a button is held until the game shows that it read it.
import { buttonMask } from "../../machine/src/genesis.ts";
import {
  HAND_MAX_X,
  HAND_MAX_Y,
  HELD_FOR,
  JOB,
  JOBS,
  JOB_COUNTS,
  PAD_READ,
  POINTED,
  VIEW_MAX,
  bombed,
  hand,
  inLevel,
  lemming,
  paused,
  status,
  view,
} from "./level.ts";

/** The game's table: pixels a frame after so many frames of holding, 15 being the most it counts. */
const SPEED = [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 4];
/** How far the hand goes in the next frame along a direction held then. */
export const nextStep = (r: Uint8Array) => SPEED[Math.min(15, r[HELD_FOR] + 1)];
/** Bits of the pad as the game keeps it. */
const READ_LEFT = 0x04;
const READ_RIGHT = 0x08;
const READ_B = 0x10;
const READ_C = 0x20;
const READ_START = 0x80;
/** A lemming's middle above its feet: the hand takes one from 11 above to its feet, 4 to each side. */
export const MIDDLE = 5;

const LEFT = buttonMask("Left");
const RIGHT = buttonMask("Right");
const UP = buttonMask("Up");
const DOWN = buttonMask("Down");
const A = buttonMask("A");
const B = buttonMask("B");
const C = buttonMask("C");
const START = buttonMask("Start");

/** What the hand was asked to do. Places are level pixels right of the view's left edge, and down. */
export type Order =
  | { kind: "move"; x: number; y: number }
  | { kind: "job"; job: number }
  | { kind: "give"; at: number }
  | { kind: "view"; x: number }
  | { kind: "rate"; to: number }
  | { kind: "pause" }
  | { kind: "bomb" };

/** The places on the bar, in the hand's own pixels: the middle of a picture 16 wide. */
const barX = (place: number) => place * 16 + 8;
const BAR_Y = 0xb8;

/** One frame's buttons on the way to another job: B with a direction, which the game must see go down while B is held. */
export function stepJob(r: Uint8Array, job: number): number {
  const right = (job - (r[JOB] & 7) + 8) % 8 <= 4;
  const read = r[PAD_READ];
  return read & (right ? READ_RIGHT : READ_LEFT) && !(read & READ_B) ? B : B | (right ? RIGHT : LEFT);
}

export class Hand {
  /** Who asked last, and so whose look at the game moves the hand: the taps on the picture or the panel. */
  driver: unknown = null;
  private orders: Order[] = [];
  private age = 0;
  private still = 0;
  private lastView = -1;
  private pressing = false;
  private presses = 0;
  private counted = -1;
  private wait = 0;
  private wasPaused = false;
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
  /** A new order takes the place of what was asked before, except that a job asked for is still chosen first. */
  ask(order: Order): void {
    const now = this.orders[0];
    if (order.kind !== "job" && now?.kind === "job") this.orders = [now, order];
    else if (order.kind === "pause" && now?.kind === "give") {
      this.orders = [order, now];
      this.fresh();
    } else if (order.kind === "view" && now?.kind === "view") now.x = order.x;
    else {
      this.orders = [order];
      this.fresh();
    }
  }
  private fresh(): void {
    this.age = this.still = this.presses = this.wait = 0;
    this.lastView = this.counted = -1;
    this.pressing = false;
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
    // But not Start on a game that stands still: the lemming asked for meanwhile is what the player goes on for.
    if ((held.any || held.buttons) && !(paused(r) && order.kind === "give" && !(held.buttons & ~START))) {
      this.cancel();
      return 0;
    }
    if (!inLevel(r)) {
      this.cancel();
      return 0;
    }
    if (this.age++ === 0) this.wasPaused = paused(r);
    // Nothing here takes longer than the view from end to end; a lemming asked for in a pause is waited for.
    if (this.age > 420 && !(order.kind === "give" && paused(r))) return this.done("The hand did not get there.");
    switch (order.kind) {
      case "move": {
        const to = this.toward(r, order.x, order.y);
        return to || this.done();
      }
      case "job":
        return (r[JOB] & 7) === order.job ? this.done() : stepJob(r, order.job);
      case "view":
        return this.scroll(r, order.x);
      case "rate": {
        const s = status(r);
        const to = Math.max(s.rateLeast, Math.min(99, order.to));
        if (s.rate === to || paused(r)) return this.done();
        return this.toward(r, barX(s.rate < to ? 1 : 0), BAR_Y) || C;
      }
      case "pause":
        // Start, held until the game stands still or goes on.
        return paused(r) !== this.wasPaused ? this.done() : r[PAD_READ] & READ_START && !this.pressing ? 0 : this.press(START);
      case "bomb": {
        if (bombed(r)) return this.done();
        const to = this.toward(r, barX(11), BAR_Y);
        if (to) return to;
        // Twice in quick succession, as the game wants it.
        return this.click(r) ? C : 0;
      }
      case "give":
        return this.give(r, order.at);
    }
  }
  private press(button: number): number {
    this.pressing = true;
    return button;
  }
  /** C down until the game has read it, then up until it has read that. */
  private click(r: Uint8Array): boolean {
    const read = (r[PAD_READ] & READ_C) !== 0;
    if (this.pressing && read) {
      this.pressing = false;
      this.presses++;
    } else if (!this.pressing && !read) this.pressing = true;
    return this.pressing;
  }

  /** The directions that bring the hand to a place; 0 once it is there. */
  private toward(r: Uint8Array, x: number, y: number): number {
    const at = hand(r);
    const step = nextStep(r);
    const dx = x - at.x,
      dy = Math.max(0, Math.min(HAND_MAX_Y, y)) - at.y;
    const go = (d: number, less: number, more: number) =>
      Math.abs(d) * 2 <= step && Math.abs(d) < step ? 0 : d < 0 ? less : d > 0 ? more : 0;
    return go(dx, LEFT, RIGHT) | go(dy, UP, DOWN);
  }

  /** The view, 8 pixels a step of the game; it stops at the nearest step to the place asked. */
  private scroll(r: Uint8Array, to: number): number {
    const now = view(r);
    const d = Math.max(0, Math.min(VIEW_MAX, to)) - now;
    this.still = now === this.lastView ? this.still + 1 : 0;
    this.lastView = now;
    if (Math.abs(d) <= 4 || this.still > 20) return this.done();
    return A | (d < 0 ? LEFT : RIGHT);
  }

  private give(r: Uint8Array, at: number): number {
    const one = lemming(r, at);
    if (!one) return this.done("That lemming is gone.");
    const job = r[JOB] & 7;
    const count = r[JOB_COUNTS + job];
    if (this.counted < 0) {
      if (!count) return this.done(`No ${JOBS[job].toLowerCase()}s left.`);
      this.counted = count;
    }
    if (count < this.counted) return this.done();
    const x = one.x - view(r);
    const steer = this.toward(r, x, one.y - MIDDLE);
    if (paused(r)) {
      this.age = 1;
      return x < 0 || x > HAND_MAX_X ? 0 : steer;
    }
    const h = hand(r);
    const on = h.x >= x - 4 && h.x < x + 4 && h.y >= one.y - 11 && h.y <= one.y;
    if (!on && !this.pressing) {
      this.wait = 0;
      return steer;
    }
    // The game says which lemming the hand has. Where several stand on one spot it may name another: then that one, as with the pad.
    this.wait++;
    const has = r[POINTED];
    if (this.presses >= 3) return this.wait > 12 ? this.done(`That lemming cannot be a ${JOBS[job].toLowerCase()} now.`) : steer;
    if (this.pressing || has === at + 1 || (has && this.wait > 10)) return (this.click(r) ? C : 0) | steer;
    return steer;
  }
}

const hands = new WeakMap<Uint8Array, Hand>();
/** The one hand of a running game, by its work RAM: taps on the picture and on the panel ask the same one. */
export function handOf(ram: Uint8Array): Hand {
  let one = hands.get(ram);
  if (!one) hands.set(ram, (one = new Hand()));
  return one;
}
