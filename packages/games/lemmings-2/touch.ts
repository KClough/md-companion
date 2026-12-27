// Lemmings 2 by touch (GameModule.menuInput): a tap on the picture works the game's own hand
// through the pad (hand.ts), never the game's memory. A tap on a skill chooses it, on a lemming
// gives it, on the ground only moves the hand; a drag looks round. With the fan in hand it blows
// where the finger is. On every other screen a tap presses what is under it. Any button of the
// player's own takes the hand back. Play with the pad is unchanged. Pure.
import type { MenuInput, MenuInputSession, MenuPicture } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { lemmings2Game } from "../catalogue/games.ts";
import { Hand, MIDDLE, handOf } from "./hand.ts";
import type { Order } from "./hand.ts";
import type { Lemming } from "./level.ts";
import { FIELD_Y, TIP, VIEW_H, VIEW_W, aiming, canTake, fan, inLevel, kindOf, lemmings, skill, view } from "./level.ts";
import { SKILL_KINDS } from "./skills.ts";

interface Point {
  x: number;
  y: number;
}
/** How far from a lemming's middle a finger may land, in the game's pixels (about 6 mm at Zoom 4x on a 5.4-inch screen). */
export const REACH = 14;
/** The bar in the console's picture: its pictures, and right of the skills two signs above two. */
const BAR_TOP = FIELD_Y + VIEW_H;
const SIGNS_LEFT = 256;
const SIGNS_MIDDLE = 288;
const SIGNS_LOWER = 192;
/** The two taps on the bomb count together within this many frames. */
const TWICE = 180;
/** How many frames the fan blows for a tap, and at most for a finger that stays down without moving. */
const PUFF = 40;
const BLOW = 300;

/** The lemming a finger meant at a place of the level: the nearest within reach that can take the skill. */
export function meant(all: readonly Lemming[], x: number, y: number, takes: (one: Lemming) => boolean): Lemming | null {
  let best: Lemming | null = null;
  let near = REACH;
  for (const one of all) {
    const d = Math.hypot(x - one.x - MIDDLE.x, y - one.y - MIDDLE.y);
    if (d <= near && takes(one)) {
      best = one;
      near = d;
    }
  }
  return best;
}

export class Lemmings2Touch implements MenuInputSession {
  /** The running game's hand (handOf), from the first tap on. */
  hand = new Hand();
  private notes: string[] = [];
  /** The machine frame of the last look; another next one means a loaded state or a rewind. */
  private seen = -1;
  private bombAt = -1;
  /** The drag under way: where it began, and the view then. */
  private dragged: { from: Point; view: Point } | null = null;

  tap(m: Genesis, px: number, py: number, picture: MenuPicture | null): boolean {
    this.seen = -1;
    const x = px - (picture?.left ?? 0),
      y = py - (picture?.top ?? 0);
    if (x < 0 || x >= VIEW_W || y < 0 || y >= 224) return false;
    const r = m.ram;
    // The hand's finger is 8 pixels into it, and the hand 8 pixels down the picture.
    const at = { x: x - TIP, y: y - FIELD_Y - TIP };
    if (!inLevel(r)) {
      this.ask(m, { kind: "click", ...at });
      return true;
    }
    if (y >= BAR_TOP) this.bar(m, x, y);
    else if (y < FIELD_Y) return false;
    else if (fan(r)) this.ask(m, { kind: "blow", ...at, frames: PUFF });
    else {
      const v = view(r);
      const lx = x + v.x,
        ly = y - FIELD_Y + v.y;
      const kind = kindOf(r, skill(r));
      const all = aiming(r) ? [] : lemmings(r);
      const one = meant(all, lx, ly, (l) => canTake(m.rom, l.doing, kind));
      if (!one && meant(all, lx, ly, () => true)) this.notes.push(`${SKILL_KINDS[kind]?.name ?? "This"}: not for that lemming now.`);
      if (aiming(r)) this.ask(m, { kind: "aim", x: lx, y: ly });
      else if (one) this.ask(m, { kind: "give", at: one.at });
      else this.ask(m, { kind: "move", ...at });
    }
    return true;
  }
  private bar(m: Genesis, x: number, y: number): void {
    if (x < SIGNS_LEFT) this.ask(m, { kind: "skill", place: x >> 5 });
    else if (y < SIGNS_LOWER) {
      if (x < SIGNS_MIDDLE) this.ask(m, { kind: "pause" });
      else this.bomb(m);
    } else this.ask(m, { kind: x < SIGNS_MIDDLE ? "fan" : "fast" });
  }
  private ask(m: Genesis, order: Order): void {
    this.hand = handOf(m.ram);
    this.hand.driver = this;
    this.hand.ask(order);
  }
  private bomb(m: Genesis): void {
    const again = this.bombAt >= 0 && m.frame >= this.bombAt && m.frame - this.bombAt < TWICE;
    this.bombAt = again ? -1 : m.frame;
    if (again) this.ask(m, { kind: "bomb" });
    else this.notes.push("Tap the bomb again to blow up every lemming.");
  }

  /** A finger dragging: the level goes with it as fast as the game scrolls; the fan blows at it. */
  drag(m: Genesis, from: Point, now: Point, picture: MenuPicture): boolean {
    if (!inLevel(m.ram)) return false;
    if (from.y - picture.top >= BAR_TOP) return false;
    if (!this.hand.busy) this.seen = -1;
    if (fan(m.ram)) {
      this.ask(m, { kind: "blow", x: now.x - picture.left - TIP, y: now.y - picture.top - FIELD_Y - TIP, frames: BLOW });
      return true;
    }
    if (this.dragged?.from !== from) this.dragged = { from, view: view(m.ram) };
    const start = this.dragged.view;
    this.ask(m, { kind: "view", x: start.x + from.x - now.x, y: start.y + from.y - now.y });
    return true;
  }
  gesture(m: Genesis, points: readonly Point[], picture: MenuPicture, hold: boolean): boolean {
    if (hold) return this.tap(m, points[0].x, points[0].y, picture);
    const last = this.dragged,
      end = points[points.length - 1];
    this.dragged = null;
    if (!inLevel(m.ram)) return false;
    // The finger is off the picture: the fan stops with it.
    if (fan(m.ram)) {
      if (this.hand.driver === this) this.hand.cancel();
      return true;
    }
    if (!last) return this.drag(m, points[0], end, picture);
    // The view is on its way already (drag): only the last of the way is new.
    if (this.hand.busy) this.ask(m, { kind: "view", x: last.view.x + last.from.x - end.x, y: last.view.y + last.from.y - end.y });
    return true;
  }
  key(): boolean {
    return false;
  }
  pad(m: Genesis, held: { buttons: number; any: boolean }): number {
    const jumped = this.seen >= 0 && m.frame !== this.seen + 1;
    this.seen = m.frame;
    if (this.hand.driver !== this) return 0;
    if (jumped) this.hand.cancel();
    return this.hand.pad(m.ram, held);
  }
  cancel(): void {
    if (this.hand.driver === this) this.hand.cancel();
    this.seen = this.bombAt = -1;
    this.dragged = null;
  }
  takeNotes(): string[] {
    return this.notes.splice(0).concat(this.hand.takeNotes());
  }
}

export const menuInput: MenuInput = {
  label: "Tap to give skills",
  hint: "Tap a skill, then a lemming. Tap the ground to move the hand there. Drag to look round. Any button takes the hand back.",
  controls:
    "Tap a skill on the bar, then tap a lemming: the hand goes to it and gives it the skill. After an archer or a roper, tap where to shoot. A tap on the ground only moves the hand; a drag looks round, every way. Tap the fan, then tap or drag where it is to blow; tap it again to put it away. The bomb wants two taps. Tap the paw prints to pause: you can still look round and choose a skill, and giving one goes on with the game. Tap the signs on the game's other screens to press them. Any button of yours stops the hand.",
  onWithTouch: true,
  open: (rom) => (lemmings2Game.identify(rom).support === "supported" ? new Lemmings2Touch() : null),
};
