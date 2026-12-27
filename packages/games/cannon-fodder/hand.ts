// The squad's orders by the game's own buttons: the pointer steered to a place with the directions,
// then A to go there, B to shoot, both for a grenade or a rocket, and Start for the bar. It only
// looks at work RAM; every step is a button held for the frame that follows. Pure.
//
// How the game takes them: the directions move the pointer every frame, faster the longer one way
// is held (phase.ts), but it acts on a press only at its own step, every third frame or later. So A
// stays down until the game's note of it says it was taken.
import { buttonMask } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";
import {
  POINTER,
  SCREENS,
  barOpen,
  clampPointer,
  countOf,
  down,
  firing,
  gliding,
  heavy,
  inPhase,
  inPlay,
  inVehicle,
  leader,
  leaderTarget,
  orderFresh,
  pointer,
  pointerFor,
  pointerStep,
  pressTaken,
  screen,
  thing,
  throwAsked,
  weapon,
} from "./phase.ts";
import type { Heavy, Place, Thing } from "./phase.ts";

export const LEFT = buttonMask("Left");
export const RIGHT = buttonMask("Right");
export const UP = buttonMask("Up");
export const DOWN = buttonMask("Down");
export const A = buttonMask("A");
export const B = buttonMask("B");
export const C = buttonMask("C");
const START = buttonMask("Start");

/** What the hand was asked to do. Places are the map's, except where said. */
export type Order =
  /** `into` is a vehicle of the player's, by its place in the game's list. */
  | { kind: "go"; x: number; y: number; into?: number }
  /** Shoots at a thing of the game's list as long as it is there, or at a place, for so many frames. */
  | { kind: "shoot"; x: number; y: number; at: number; frames: number }
  /** Shoots at a place of the console's picture until told otherwise: where a finger is. */
  | { kind: "fire"; x: number; y: number }
  /** A grenade or a rocket; with neither named, the one the game has ready. */
  | { kind: "throw"; x: number; y: number; with?: Heavy }
  | { kind: "ready"; what: Heavy }
  /** Something on the game's own bar, by a place of the picture; `twice` for the white flag. */
  | { kind: "bar"; x: number; y: number; twice?: boolean }
  /** The game's other screens: these buttons one after another. */
  | { kind: "press"; buttons: ("A" | "Start" | "Left" | "Right")[] }
  /** The code of a mission, a letter after another, on the game's own screen for it. */
  | { kind: "code"; letters: string };

/** The middle of a man, a door or a vehicle on the map, from the left of its picture and its feet. */
export const middle = (one: Thing): Place =>
  one.kind === "vehicle" || one.kind === "enemyVehicle"
    ? { x: one.x + 16, y: one.y - one.up - 13 }
    : { x: one.x + 8, y: one.y - one.up - 7 };
/**
 * Where on a vehicle the pointer goes to have the squad get in, from its middle, one after another:
 * a man goes straight at the pointer, and one way there can be blocked where the next is not.
 */
const INTO = [
  { x: 0, y: 0 },
  { x: -8, y: 0 },
  { x: -8, y: 8 },
  { x: 8, y: 8 },
];

/**
 * Where the pointer goes for a grenade to come down at a place. The game gives a grenade one step in
 * the air for every 5 pixels to the pointer (and no fewer than 4), but it goes only about 4 a step
 * and slower with each, so with the pointer on the place itself it falls short by a third.
 */
export function grenadePointer(from: Place, to: Place): Place {
  const hand = { x: from.x + 3, y: from.y + 1 };
  const dx = to.x - hand.x,
    dy = to.y - hand.y,
    far = Math.hypot(dx, dy);
  if (far < 8) return to;
  let steps = 4;
  while (steps < 40 && 4.15 * steps * (1 - (steps - 1) / 100) < far) steps++;
  const by = Math.max(1, (steps * 5) / far);
  return { x: hand.x + dx * by, y: hand.y + dy * by + 2 };
}
/** A rocket comes down this far below the pointer. */
const ROCKET_LOW = 8;
/** The pointer's place nearest to one it cannot reach, on the line from a place of the picture. */
function along(from: Place, to: Place): Place {
  const room = (at: number, d: number, least: number, most: number) => (d > 0 ? (most - at) / d : d < 0 ? (least - at) / d : 1);
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const part = Math.min(1, room(from.x, dx, POINTER.left, POINTER.right), room(from.y, dy, POINTER.top, POINTER.bottom));
  return part > 0 ? { x: from.x + dx * part, y: from.y + dy * part } : clampPointer(to);
}

/** The directions that bring the pointer to a place of its own; 0 once it is there. */
export function toward(r: Uint8Array, to: Place): number {
  const at = pointer(r);
  const dx = to.x - at.x,
    dy = to.y - at.y;
  // As near as one more step would leave it: the slowest step is 2 pixels.
  const step = pointerStep(r, Math.sign(dx), Math.sign(dy));
  const goes = (d: number, by: number) => Math.abs(d) * 2 > Math.abs(by);
  return (goes(dx, step.x) ? (dx < 0 ? LEFT : RIGHT) : 0) | (goes(dy, step.y) ? (dy < 0 ? UP : DOWN) : 0);
}

/** The letters of a mission's code as they are chosen on the game's screen for it; 0 for none yet. */
const CODE = 0x280e;
/** The bar's parts as the game lists them for its pointer: where each is, in the console's picture. */
const PARTS = 0x2a08;
const PART_BYTES = 16;
interface Part {
  x: number;
  y: number;
  w: number;
  h: number;
  at: number;
}
function partAt(r: Uint8Array, x: number, y: number): Part | null {
  for (let at = PARTS; at < PARTS + 32 * PART_BYTES && r[at] === 0; at += PART_BYTES) {
    const part = { x: u16(r, at + 4), w: u16(r, at + 6), y: u16(r, at + 8), h: u16(r, at + 10), at };
    if (part.h < 200 && x >= part.x && x <= part.x + part.w && y >= part.y && y <= part.y + part.h) return part;
  }
  return null;
}
/** The routines behind the parts of the bar that mean something here; the rest are the squads and their men. */
const BEHIND: Partial<Record<number, "flag" | "map" | Heavy>> = { 0x12424: "flag", 0x124a2: "map", 0x126a2: "grenade", 0x1278e: "rocket" };
export function barPart(r: Uint8Array, x: number, y: number): "flag" | "map" | Heavy | "squad" | null {
  const part = partAt(r, x, y);
  return part && (BEHIND[u32(r, part.at + 12)] ?? "squad");
}

export class Hand {
  /** Who asked last, and so whose look at the game moves the pointer: the picture, the panel or the throw button. */
  driver: unknown = null;
  private order: Order | null = null;
  private age = 0;
  /** How far the order is, and since when. */
  private stage = 0;
  private since = 0;
  private count = 0;
  private was = 0;
  private from: Place | null = null;
  private notes: string[] = [];

  get busy(): boolean {
    return this.order !== null;
  }
  get doing(): Order["kind"] | null {
    return this.order?.kind ?? null;
  }
  takeNotes(): string[] {
    return this.notes.splice(0);
  }
  cancel(): void {
    this.order = null;
    this.fresh();
  }
  /** A new order takes the place of the last. */
  ask(order: Order): void {
    const now = this.order;
    this.order = order;
    // The finger only moved: the shooting goes on.
    if (now?.kind === "fire" && order.kind === "fire") this.age = 1;
    else this.fresh();
  }
  private fresh(): void {
    this.age = this.stage = this.since = this.count = this.was = 0;
    this.from = null;
  }
  private done(note = ""): number {
    if (note) this.notes = [note];
    this.cancel();
    return 0;
  }
  private next(stage = this.stage + 1): void {
    this.stage = stage;
    this.since = this.age;
  }

  /** The buttons for the frame that follows. A button of the player's own takes the pointer back. */
  pad(r: Uint8Array, held: { buttons: number; any: boolean }): number {
    const order = this.order;
    if (!order) return 0;
    this.age++;
    if (held.any || held.buttons) return this.done();
    if (order.kind === "press") return this.press(r, order.buttons);
    if (order.kind === "bar") return this.bar(r, order);
    if (order.kind === "code") return this.code(r, order.letters);
    if (!inPlay(r)) return this.done();
    // Nothing takes longer than this, a finger that stays down apart: that one is let go when it lifts.
    if (this.age > (order.kind === "fire" || order.kind === "go" ? 1500 : 300)) return this.done();
    switch (order.kind) {
      case "go":
        return order.into === undefined ? this.go(r, order) : this.getIn(r, order.into);
      case "shoot":
        return this.shoot(r, order);
      case "fire":
        return B | toward(r, clampPointer({ x: order.x - 16, y: order.y }));
      case "throw":
        return this.throwAt(r, order);
      case "ready":
        return this.ready(r, order.what) ?? this.done();
    }
  }

  private getIn(r: Uint8Array, at: number): number {
    const one = thing(r, at);
    // The man walks to it and climbs in by himself; nothing more to press then.
    if (!one || inVehicle(r) || this.count >= INTO.length)
      return this.done(one && !inVehicle(r) ? "The squad cannot get to it from here." : "");
    if (this.stage === 2) {
      if (this.age - this.since < 30) return 0;
      const now = leader(r),
        to = leaderTarget(r);
      // On his way still, or stopped by something: then the next place.
      if (now && Math.hypot(to.x - now.x, to.y - now.y) > 3) return 0;
      this.count++;
      this.next(0);
      return 0;
    }
    const m = middle(one),
      by = INTO[this.count];
    return this.pressAt(r, clampPointer(pointerFor(r, { x: m.x + by.x, y: m.y + by.y })));
  }
  /** The pointer to a place of its own and A there, until the game has acted on it: stage 2 then. */
  private pressAt(r: Uint8Array, to: Place): number {
    if (this.stage === 1) {
      if (!pressTaken(r) && this.age - this.since < 30) return A;
      this.next();
      return 0;
    }
    const ways = toward(r, to);
    if (ways) return ways;
    // A button still down is no new press, and an order too soon after the last would only be added to it.
    if (down(r, "A") || down(r, "B") || pressTaken(r) || (orderFresh(r) && !inVehicle(r))) return 0;
    this.next(1);
    return A;
  }
  private go(r: Uint8Array, to: Place): number {
    const there = pointerFor(r, to),
      near = clampPointer(there);
    const beyond = Math.abs(near.x - there.x) + Math.abs(near.y - there.y) > 2;
    if (this.stage === 2) {
      if (!beyond) return this.done();
      // The place is outside the picture: as the squad and the view go there, the order is given again.
      this.from ??= leader(r);
      if (this.age - this.since < 40) return toward(r, near);
      const now = leader(r);
      if (!now || !this.from || Math.hypot(now.x - this.from.x, now.y - this.from.y) < 6)
        return this.done("The squad cannot get there by itself.");
      this.from = null;
      this.next(0);
    }
    return this.pressAt(r, near);
  }

  private shoot(r: Uint8Array, order: Extract<Order, { kind: "shoot" }>): number {
    const one = order.at < 0 ? null : thing(r, order.at);
    if (order.at >= 0 && !one) return this.done();
    const to = clampPointer(pointerFor(r, one ? middle(one) : order));
    const at = pointer(r);
    const near = Math.hypot(to.x - at.x, to.y - at.y) < 14;
    if (near && !this.stage) this.next();
    if (this.stage && this.age - this.since > order.frames) return this.done();
    return toward(r, to) | (this.stage ? B : 0);
  }

  /** The button that makes a weapon the one B with A throws; null once it is. */
  private ready(r: Uint8Array, what: Heavy): number | null {
    if (weapon(r) === what || !countOf(r, what)) return null;
    if (this.age - this.since > 40) return null;
    // One press, seen by the game at its next step.
    return down(r, "C") || this.count ? 0 : (this.count++, C);
  }

  private throwAt(r: Uint8Array, order: Extract<Order, { kind: "throw" }>): number {
    if (!this.stage) {
      const what = order.with ?? heavy(r);
      if (!what || !countOf(r, what))
        return this.done(what === "rocket" ? "No rockets left." : what ? "No grenades left." : "No grenades or rockets.");
      const press = this.ready(r, what);
      if (press !== null) return press;
      this.next();
    }
    const total = countOf(r, "grenade") + countOf(r, "rocket");
    const from = leader(r);
    if (!from) return this.done();
    const to = weapon(r) === "grenade" ? grenadePointer(from, order) : { x: order.x, y: order.y - ROCKET_LOW };
    const ways = toward(r, clampPointer(along(pointerFor(r, from), pointerFor(r, to))));
    if (this.stage === 1) {
      if (ways) return ways;
      this.was = total;
      this.next();
    }
    // B alone first: A in the same frame would be an order to go.
    if (this.stage === 2) {
      if (firing(r) && !down(r, "A")) this.next();
      return B;
    }
    if (this.stage === 3) {
      if (throwAsked(r) || total < this.was) this.next();
      return A | B;
    }
    // Until it has left.
    if (total < this.was || this.age - this.since > 90) return this.done();
    return B | ways;
  }

  private bar(r: Uint8Array, order: Extract<Order, { kind: "bar" }>): number {
    if (!inPhase(r) || this.age > 400) return this.done();
    const open = barOpen(r);
    const tap = (mask: number, stage: number): number => {
      this.next(stage);
      return mask;
    };
    const waited = this.age - this.since;
    switch (this.stage) {
      case 0:
        return open ? tap(0, 2) : tap(START, 1);
      case 1:
        // Two frames down; then until the game opened it.
        if (waited < 3 && !open) return START;
        if (!open || down(r, "Start") || gliding(r)) return waited > 60 ? this.done() : 0;
        this.next();
        return 0;
      case 2: {
        if (gliding(r) || waited < 3) return 0;
        const at = pointer(r),
          x = at.x + 16,
          part = partAt(r, order.x, order.y);
        if (!part || !open || ++this.count > 24) return tap(START, 5);
        const inside = x >= part.x && x <= part.x + part.w && at.y >= part.y && at.y <= part.y + part.h;
        // A list of men is one part with a row of 12 pixels a man.
        if (inside && (part.h <= 24 || Math.abs(at.y - order.y) <= 6)) return tap(A, 3);
        const level = at.y >= part.y && at.y <= part.y + part.h;
        return tap(level && !inside ? (x > order.x ? LEFT : RIGHT) : at.y > order.y ? UP : DOWN, 2);
      }
      case 3:
        if (waited < 4) return A;
        if (waited < 9) return 0;
        if (!order.twice) return tap(0, 4);
        return waited < 13 ? A : tap(0, 4);
      case 4:
        if (waited < 8) return 0;
        return barOpen(r) ? tap(START, 5) : this.done();
      default:
        return waited < 3 ? START : this.done();
    }
  }

  private press(r: Uint8Array, buttons: ("A" | "Start" | "Left" | "Right")[]): number {
    if (this.age === 1) this.was = screen(r);
    const button = buttons[this.stage];
    // The game's own map leaves the bar open behind it.
    if (!button && inPhase(r) && !inPlay(r) && this.age < 120) {
      if (barOpen(r) && !this.count) this.count = this.age;
      return this.count && this.age - this.count < 3 ? START : 0;
    }
    if (!button || this.age > 120 || (this.stage && screen(r) !== this.was)) return this.done();
    const waited = this.age - this.since;
    if (waited <= 3) return buttonMask(button);
    // The pointer of the hill glides from one picture to the other.
    if (waited < 8 || gliding(r)) return 0;
    this.next();
    return 0;
  }

  /** Up and down change the letter under the pointer by one, right goes to the next, A takes the code. */
  private code(r: Uint8Array, letters: string): number {
    if (screen(r) !== SCREENS.load || this.age > 1500) return this.done();
    const waited = this.age - this.since;
    if (waited <= 2) return this.was;
    if (waited < 8 || gliding(r)) return 0;
    // `was` is the button of this turn, `count` the letter under the pointer.
    const now = r[CODE + this.count],
      want = letters.charCodeAt(this.count);
    if (now !== want) {
      const steps = (want - Math.max(65, now) + 26) % 26;
      this.was = !now || steps <= 13 ? UP : DOWN;
    } else if (this.count < letters.length - 1) {
      this.was = RIGHT;
      this.count++;
    } else {
      if (this.was === A) return this.done();
      this.was = A;
    }
    this.next();
    return 0;
  }
}

const hands = new WeakMap<Uint8Array, Hand>();
/** The one hand of a running game, by its work RAM: the picture, the panel and the throw button ask the same one. */
export function handOf(ram: Uint8Array): Hand {
  let one = hands.get(ram);
  if (!one) hands.set(ram, (one = new Hand()));
  return one;
}
