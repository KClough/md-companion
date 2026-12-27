// The game's menu worked by its own buttons, for a tap on a panel: B opens it (and turns from Action
// to Items), the pad walks to the choice, C takes it, and the menu closes by itself. The game stands
// still while its menu is open. Only the pad is pressed; nothing is written. Pure.
import { buttonMask } from "../../machine/src/genesis.ts";
import type { HeldInput } from "../../companion-kit/src/pagepanels.ts";
import { CHOICE, HELD_UP, MENU, MENU_OPEN, PAD_READ, PAUSED, dead, inPlay } from "./facts.ts";

export const ACTION = 0;
export const ITEMS_MENU = 1;
export interface Order {
  menu: typeof ACTION | typeof ITEMS_MENU;
  choice: number;
}
/** The places in the Action menu that a panel offers. */
export const TAKE = 2;
export const LOOK = 3;
export const GIVE_GOLD = 6;
export const TALK = 7;

/** Where up and down lead from each place, as the game has it; left and right go one back and one on. */
const DOWN = [
  [2, 4, 6, 7, 8, 9, 3, 0, 5, 1],
  [7, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 0, 1, 2, 3],
];
const UP = [
  [7, 9, 0, 6, 1, 8, 2, 3, 4, 5],
  [11, 12, 13, 14, 1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10],
];
const [UP_KEY, DOWN_KEY, LEFT, RIGHT, B, C] = ["Up", "Down", "Left", "Right", "B", "C"].map((name) => buttonMask(name));
/** The same buttons as the game writes them down. */
const READ_B = 0x10;
const READ_C = 0x20;
/** A command that has not gone through after this many frames is given up. */
const TOO_LONG = 240;

/** The direction that starts the shortest way from one place of a menu to another. */
export function towards(menu: number, from: number, to: number): number {
  const count = DOWN[menu].length;
  const seen = new Set([from]);
  let front: [at: number, first: number][] = [[from, 0]];
  while (front.length) {
    const next: typeof front = [];
    for (const [at, first] of front) {
      if (at === to) return first;
      for (const [key, step] of [
        [LEFT, (at + count - 1) % count],
        [RIGHT, (at + 1) % count],
        [UP_KEY, UP[menu][at]],
        [DOWN_KEY, DOWN[menu][at]],
      ]) {
        if (seen.has(step)) continue;
        seen.add(step);
        next.push([step, first || key]);
      }
    }
    front = next;
  }
  return 0;
}

export class Hand {
  private order: Order | null = null;
  private age = 0;
  private chosen = false;

  get busy(): boolean {
    return this.order !== null;
  }
  ask(order: Order): void {
    if (this.order) return;
    this.order = order;
    this.age = 0;
    this.chosen = false;
  }
  /** The buttons for the frame that follows. A button of the player's own takes the hand back. */
  pad(ram: Uint8Array, held: HeldInput): number {
    const order = this.order;
    if (!order) return 0;
    if (held.any || held.buttons || !inPlay(ram) || dead(ram) || ram[PAUSED] || this.age++ > TOO_LONG) return this.done();
    // A fade, or a map the game holds up: the menu does not answer until it is over.
    if (ram[HELD_UP]) return this.chosen ? this.done() : 0;
    const read = ram[PAD_READ];
    if (!ram[MENU_OPEN]) return this.chosen ? this.done() : read & READ_B ? 0 : B;
    // A button counts when it goes down: one the game still has as held is let go first.
    if (ram[MENU] !== order.menu) return read & READ_B ? 0 : B;
    const way = towards(order.menu, ram[CHOICE], order.choice);
    if (way) return way;
    this.chosen = true;
    return read & READ_C ? 0 : C;
  }
  private done(): number {
    this.order = null;
    return 0;
  }
}
