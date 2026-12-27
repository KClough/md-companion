// Cannon Fodder on a handheld's controller (GameModule.mapButtons): the left stick walks the squad,
// the right one aims and shoots, and one button throws. By the game's own buttons alone: the pointer
// is kept a little ahead of the leader the way a stick is pushed, and A or B pressed there. The
// directions, A, B, C and Start go through as they are, so the game plays as it always did. Pure.
import type { Sticks } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { cannonFodderGame } from "../catalogue/games.ts";
import { A, B, DOWN, Hand, LEFT, RIGHT, UP, handOf, toward } from "./hand.ts";
import {
  TIP,
  clampPointer,
  down,
  inPlay,
  inVehicle,
  leader,
  leaderTarget,
  onMap,
  orderFresh,
  pointer,
  pointerFor,
  pressTaken,
} from "./phase.ts";
import type { Place } from "./phase.ts";

const WAYS = LEFT | RIGHT | UP | DOWN;
/** The button that is no button of this game's: throws. */
export const THROW = buttonMask("X");
/** Less than this is a stick at rest. */
const REST = 0.35;
/** How far ahead of the leader the squad is sent, and how much of the way is left when the next order is due. */
const AHEAD = 40;
const DUE = 18;
/** With the other stick shooting, further: each order takes the pointer away from the enemy for a moment. */
const FAR_AHEAD = 72;
/** Near enough to stop at, and not on the leader himself: a press on him is no order. */
const STOP = 15;
/** How far from the leader the pointer is to shoot, and to throw. */
const AIM = 56;
const THROW_FAR = 88;
const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
const TURNED = cos(14);
const ON_WAY = cos(12);
const ON_AIM = cos(20);

interface Way {
  x: number;
  y: number;
}
const wayOf = (x: number, y: number): Way | null => {
  const far = Math.hypot(x, y);
  return far > REST ? { x: x / far, y: y / far } : null;
};
const alike = (a: Way, b: Way) => a.x * b.x + a.y * b.y;
const ahead = (from: Place, way: Way, far: number): Place => ({ x: from.x + way.x * far, y: from.y + way.y * far });

export class SquadPad {
  private readonly throwing = new Hand();
  private known: boolean | null = null;
  private wasThrow = false;
  /** The way the squad was last sent, until the stick is let go and the squad was stopped. */
  private sent: Way | null = null;
  private walking = false;
  private pressing = false;
  /** The way a stick last pointed; null once the directions or a tap moved the pointer. */
  private last: Way | null = null;
  private frame = -1;

  buttons(m: Genesis, mask: number, sticks?: Sticks): number {
    // Only on the cartridge whose memory was checked.
    this.known ??= cannonFodderGame.identify(m.rom).support === "supported";
    if (!this.known) return mask;
    const r = m.ram;
    // A loaded state or a rewind: what was under way there is not this.
    if (m.frame !== this.frame + 1) this.fresh();
    this.frame = m.frame;
    const press = (mask & THROW) !== 0;
    const pressed = press && !this.wasThrow;
    this.wasThrow = press;
    mask &= ~THROW;
    if (!inPlay(r)) {
      this.fresh();
      return mask;
    }
    const left = sticks ? wayOf(sticks.x, sticks.y) : null,
      right = sticks ? wayOf(sticks.rightX, sticks.rightY) : null;
    if (pressed && !this.throwing.busy) this.throw(r, right ?? left ?? this.last);
    if (this.throwing.busy) return this.throwing.pad(r, { buttons: 0, any: false });
    // The player's own A or B while a stick is pushed is the player's: only the directions are ours.
    if (right && !(mask & (A | B))) {
      this.last = right;
      return (mask & ~WAYS) | this.aim(r, right, left);
    }
    if (left && !(mask & (A | B))) {
      this.last = left;
      return (mask & ~WAYS) | this.walk(r, left, AHEAD);
    }
    if (mask & WAYS || handOf(r).busy) this.last = null;
    if (mask || handOf(r).busy) this.fresh();
    return mask | this.stop(r);
  }
  private fresh(): void {
    this.sent = null;
    this.walking = this.pressing = false;
  }

  private throw(r: Uint8Array, way: Way | null): void {
    const from = leader(r);
    const p = pointer(r);
    // Where a stick points; else where the pointer is, as the game has it.
    const to = way && from ? ahead({ x: from.x + 8, y: from.y - 7 }, way, THROW_FAR) : onMap(r, p.x + TIP, p.y);
    this.throwing.ask({ kind: "throw", ...to });
    this.fresh();
  }

  /** A press of A under way: down until the game has acted on it. */
  private holdA(r: Uint8Array): number {
    if (!this.pressing) return 0;
    if (!pressTaken(r)) return A;
    this.pressing = false;
    return 0;
  }

  private walk(r: Uint8Array, way: Way, far: number): number {
    const at = leader(r);
    if (!at) return 0;
    const feet = { x: at.x + 6, y: at.y };
    const ways = toward(r, clampPointer(pointerFor(r, ahead(feet, way, far))));
    this.walking = true;
    const press = this.holdA(r);
    if (press) return press | ways;
    if (!this.due(r, way, at)) return ways;
    // On the way there already is good enough: the squad turns with the pointer.
    const p = pointer(r),
      tip = onMap(r, p.x + TIP, p.y);
    const dx = tip.x - feet.x,
      dy = tip.y - feet.y,
      off = Math.hypot(dx, dy);
    if (off < far / 2 || alike({ x: dx / off, y: dy / off }, way) < ON_WAY) return ways;
    // An order too soon after the last is added to it, and the squad would go the old way first.
    if (down(r, "A") || down(r, "B") || pressTaken(r) || (orderFresh(r) && !inVehicle(r))) return ways;
    this.sent = way;
    this.pressing = true;
    return A | ways;
  }
  /** Another order is needed: the stick turned, or the squad is nearly where it was sent. */
  private due(r: Uint8Array, way: Way, at: Place): boolean {
    if (!this.sent || alike(this.sent, way) < TURNED) return true;
    const to = leaderTarget(r);
    return Math.hypot(to.x - at.x, to.y - at.y) < DUE;
  }

  private aim(r: Uint8Array, way: Way, left: Way | null): number {
    const at = leader(r);
    if (!at) return 0;
    if (left && (this.pressing || this.due(r, left, at))) return this.walk(r, left, FAR_AHEAD);
    if (!left && this.walking) {
      const stop = this.stop(r);
      if (stop) return stop;
    }
    const middle = { x: at.x + 8, y: at.y - 7 };
    const ways = toward(r, clampPointer(pointerFor(r, ahead(middle, way, AIM))));
    const p = pointer(r),
      tip = onMap(r, p.x + TIP, p.y);
    const dx = tip.x - middle.x,
      dy = tip.y - middle.y,
      off = Math.hypot(dx, dy);
    const on = off > 14 && alike({ x: dx / off, y: dy / off }, way) > ON_AIM;
    return on && !down(r, "A") ? B | ways : ways;
  }

  /** The stick was let go: the squad is told to stop where it is, unless it is nearly there. */
  private stop(r: Uint8Array): number {
    if (!this.walking) return 0;
    const press = this.holdA(r);
    if (press) return press;
    const at = leader(r),
      way = this.sent;
    const to = leaderTarget(r);
    if (!at || !way || Math.hypot(to.x - at.x, to.y - at.y) < STOP + 4) {
      this.fresh();
      return 0;
    }
    const near = clampPointer(pointerFor(r, ahead({ x: at.x + 6, y: at.y }, way, STOP)));
    const ways = toward(r, near);
    const p = pointer(r);
    if (Math.hypot(near.x - p.x, near.y - p.y) > 5) return ways;
    if (down(r, "A") || down(r, "B") || pressTaken(r) || (orderFresh(r) && !inVehicle(r))) return ways;
    this.pressing = true;
    return A;
  }
}

const pads = new WeakMap<Genesis, SquadPad>();
export function mapButtons(m: Genesis, mask: number, sticks?: Sticks): number {
  let pad = pads.get(m);
  if (!pad) pads.set(m, (pad = new SquadPad()));
  return pad.buttons(m, mask, sticks);
}
