// Lemmings by touch (GameModule.menuInput): a tap on the picture works the game's own hand through
// the pad (hand.ts), never the game's memory. A tap on a job chooses it, on a lemming gives it the
// chosen job, on the ground only moves the hand; a drag moves the view, and so does a tap on the
// bar's small map. Any button of the player's own takes the hand back. Play with the pad is
// unchanged. Pure.
import type { MenuInput, MenuInputSession, MenuPicture } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { lemmingsGame } from "../catalogue/games.ts";
import { Hand, MIDDLE, handOf } from "./hand.ts";
import type { Order } from "./hand.ts";
import type { Lemming } from "./level.ts";
import { DOING, FIELD_X, FIELD_Y, JOB, LEVEL_H, LOST, VIEW_W, inLevel, lemmings, status, twoPlayers, view } from "./level.ts";

interface Point {
  x: number;
  y: number;
}
/** How far from a lemming's middle a finger may land, in the game's pixels (about 6 mm at Zoom 4x on a 5.4-inch screen). */
export const REACH = 14;
/** The bar in the hand's own pixels: its pictures start at 176, and the line of figures above takes the lower half of a tap. */
const BAR_TOP = 164;
const BAR_MAP = 200;
/** The two taps on the bomb count together within this many frames. */
const TWICE = 180;

/** Whether the game would let this lemming take the job, as far as its record says. */
export function canTake(one: Lemming, job: number): boolean {
  if (LOST.has(one.doing)) return false;
  if (job === 0) return !one.climber;
  if (job === 1) return !one.floater;
  if (job === 2) return !one.fuse;
  return !one.blocker && one.doing !== DOING[job];
}
/** The lemming a finger meant at a place of the level: the nearest within reach that can take the job. */
export function meant(all: readonly Lemming[], x: number, y: number, job: number): Lemming | null {
  let best: Lemming | null = null;
  let near = REACH;
  for (const one of all) {
    const d = Math.hypot(x - one.x, y - (one.y - MIDDLE));
    if (d <= near && canTake(one, job)) {
      best = one;
      near = d;
    }
  }
  return best;
}

export class LemmingsTouch implements MenuInputSession {
  /** The running game's hand (handOf), from the first tap on. */
  hand = new Hand();
  private notes: string[] = [];
  /** The machine frame of the last look; another next one means a loaded state or a rewind. */
  private seen = -1;
  private bombAt = -1;
  /** The drag under way: where it began, and the view then. */
  private dragged: { from: Point; view: number } | null = null;

  tap(m: Genesis, x: number, y: number, picture: MenuPicture | null): boolean {
    return this.at(m, x, y, picture, false);
  }
  private at(m: Genesis, px: number, py: number, picture: MenuPicture | null, hold: boolean): boolean {
    if (!inLevel(m.ram)) return false;
    this.seen = -1;
    const r = m.ram;
    if (twoPlayers(r)) {
      this.notes.push("Taps work in the one-player game.");
      return false;
    }
    const x = px - (picture?.left ?? 0) - FIELD_X,
      y = py - (picture?.top ?? 0) - FIELD_Y;
    if (y >= BAR_TOP) return this.bar(m, x, hold);
    if (x < 0 || x >= VIEW_W || y < 0 || y >= LEVEL_H) return false;
    const one = meant(lemmings(r), x + view(r), y, r[JOB] & 7);
    if (one) this.ask(m, { kind: "give", at: one.at });
    else this.ask(m, { kind: "move", x, y });
    return true;
  }
  private bar(m: Genesis, x: number, hold: boolean): boolean {
    if (x >= BAR_MAP) {
      this.look(m, (x - BAR_MAP) * 16);
      return true;
    }
    const place = Math.max(0, x >> 4);
    if (place < 2) this.rate(m, place ? 1 : -1, hold);
    else if (place < 10) this.ask(m, { kind: "job", job: place - 2 });
    else if (place === 10) this.ask(m, { kind: "pause" });
    else this.bomb(m);
    return true;
  }
  private ask(m: Genesis, order: Order): void {
    this.hand = handOf(m.ram);
    this.hand.driver = this;
    this.hand.ask(order);
  }
  /** Lemmings come out faster or slower: 5 for a tap, all the way for a hold. */
  private rate(m: Genesis, way: 1 | -1, hold: boolean): void {
    this.ask(m, { kind: "rate", to: hold ? (way > 0 ? 99 : 0) : status(m.ram).rate + way * 5 });
  }
  /** The view, with a place of the level (its x) in the middle. */
  private look(m: Genesis, x: number): void {
    this.ask(m, { kind: "view", x: x - VIEW_W / 2 });
  }
  private bomb(m: Genesis): void {
    const again = this.bombAt >= 0 && m.frame >= this.bombAt && m.frame - this.bombAt < TWICE;
    this.bombAt = again ? -1 : m.frame;
    if (again) this.ask(m, { kind: "bomb" });
    else this.notes.push("Tap the bomb again to blow up every lemming.");
  }

  /** A finger dragging: the level goes with it as fast as the game scrolls. */
  drag(m: Genesis, from: Point, now: Point, picture: MenuPicture): boolean {
    if (!inLevel(m.ram) || twoPlayers(m.ram)) return false;
    if (from.y - picture.top - FIELD_Y >= BAR_TOP) return false;
    if (!this.hand.busy) this.seen = -1;
    if (this.dragged?.from !== from) this.dragged = { from, view: view(m.ram) };
    this.ask(m, { kind: "view", x: this.dragged.view + from.x - now.x });
    return true;
  }
  gesture(m: Genesis, points: readonly Point[], picture: MenuPicture, hold: boolean): boolean {
    if (hold) return this.at(m, points[0].x, points[0].y, picture, true);
    const last = this.dragged;
    this.dragged = null;
    if (!last) return this.drag(m, points[0], points[points.length - 1], picture);
    // The view is on its way already (drag): only the last of the way is new.
    if (this.hand.busy) this.ask(m, { kind: "view", x: last.view + last.from.x - points[points.length - 1].x });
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
  label: "Tap to give jobs",
  hint: "Tap a job, then a lemming. Tap the ground to move the hand there. Drag to look left and right. Any button takes the hand back.",
  controls:
    "Tap a job on the bar, then tap a lemming: the hand goes to it and gives it the job. A tap on the ground only moves the hand; a drag, or a tap on the small map, moves the view. Slower and faster change by 5 at a tap; hold for all the way. The bomb wants two taps. Tap the paw prints to pause: you can still look round and choose a job. Any button of yours stops the hand.",
  onWithTouch: true,
  open: (rom) => (lemmingsGame.identify(rom).support === "supported" ? new LemmingsTouch() : null),
};
