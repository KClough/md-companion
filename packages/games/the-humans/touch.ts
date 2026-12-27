// The Humans by touch (GameModule.menuInput): a tap on a human takes that one over, a tap on a
// picture of the bar does that action, and the title, the boxes and the pages between levels take
// a tap too. All of it by the game's own buttons (orders.ts); play with the pad is unchanged. Pure.
import type { MenuInput, MenuInputSession, MenuPicture } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { humansGame } from "../catalogue/games.ts";
import { VIEW_H, VIEW_W, bar, box, dialling, humans, inLevel, inPlay, titleRow, view } from "./level.ts";
import type { Human } from "./level.ts";
import { ordersOf } from "./orders.ts";
import type { Order, Orders } from "./orders.ts";

/** How far from a human's middle a finger may land, in the game's pixels. */
export const REACH = 20;
/** The bar's pictures: how far apart they are, and what one more adds to the width of them all. */
const PICTURE_STEP = 37;
const PICTURE_WIDTH = 35;

/** The human a finger meant at a place of the level: the nearest within reach that can be played. */
export function meant(all: readonly Human[], x: number, y: number, reach = REACH): Human | null {
  let best: Human | null = null;
  let near = reach;
  for (const one of all) {
    const d = Math.hypot(x - one.x - 8, y - one.y - 12);
    if (d <= near) {
      best = one;
      near = d;
    }
  }
  return best;
}
/** The place on the bar under a finger, of so many; -1 beside them. */
export function barPlace(count: number, x: number): number {
  const middle = ((VIEW_W - (count * PICTURE_WIDTH - 12)) >> 1) + 14;
  const place = Math.floor((x - middle) / PICTURE_STEP + 0.5);
  return place >= 0 && place < count ? place : -1;
}

export class HumansTouch implements MenuInputSession {
  orders: Orders | null = null;
  private notes: string[] = [];
  /** The machine frame of the last look; another next one means a loaded state or a rewind. */
  private seen = -1;

  tap(m: Genesis, px: number, py: number, picture: MenuPicture | null): boolean {
    const r = m.ram;
    const y = py - (picture?.top ?? 0);
    // With widescreen the level goes on past the console's picture, and the bar stands in the middle of it all.
    const inBar = y >= VIEW_H && inPlay(r);
    const x = px - (inBar && picture ? ((m.renderer?.outWidth ?? VIEW_W) - VIEW_W) >> 1 : (picture?.left ?? 0));
    if (y < 0 || y >= 224) return false;
    if (titleRow(r) !== null) {
      // Five rows of 16 pixels, the first around line 137.
      const row = Math.round((y - 137) / 16);
      return row >= 0 && row < 5 && this.ask(m, { kind: "row", row });
    }
    const up = box(r);
    if (up) {
      if (!up.rows) return this.ask(m, { kind: "press", button: "A" });
      const row = Math.floor((y - up.top) / 16);
      return row >= 0 && row < up.rows && this.ask(m, { kind: "row", row });
    }
    // The password's wheel of letters is left to the pad: any button there takes a letter.
    if (dialling(r)) return false;
    if (!inLevel(r)) return this.ask(m, { kind: "press", button: "Start" });
    if (!inPlay(r)) return false;
    if (inBar) {
      const list = bar(r);
      const place = list ? barPlace(list.actions.length, x) : -1;
      return place >= 0 && this.ask(m, { kind: "do", action: list!.actions[place] });
    }
    const v = view(r);
    const one = meant(humans(r), x + v.x, y + v.y);
    if (!one) return false;
    if (one.doing === 0x1d) {
      this.notes.push("This one is trapped: walk another human there.");
      return true;
    }
    return this.ask(m, { kind: "human", at: one.at });
  }
  private ask(m: Genesis, order: Order): boolean {
    this.seen = -1;
    this.orders = ordersOf(m.ram);
    this.orders.driver = this;
    this.orders.ask(order);
    return true;
  }
  key(): boolean {
    return false;
  }
  pad(m: Genesis, held: { buttons: number; any: boolean }): number {
    const jumped = this.seen >= 0 && m.frame !== this.seen + 1;
    this.seen = m.frame;
    if (this.orders?.driver !== this) return 0;
    if (jumped) this.orders.cancel();
    return this.orders.pad(m.ram, held);
  }
  cancel(): void {
    if (this.orders?.driver === this) this.orders.cancel();
    this.seen = -1;
  }
  takeNotes(): string[] {
    const own = this.notes.splice(0);
    return this.orders?.driver === this ? own.concat(this.orders.takeNotes()) : own;
  }
}

export const menuInput: MenuInput = {
  label: "Tap a human to play them",
  hint: "Tap a human to take over that one. Tap a picture on the bar to do that action. Any button of yours comes first.",
  controls:
    "Tap a human to take over that one, however many stand between. Tap a picture on the bar to do it at once: the game's own choosing with C and doing with B are pressed for you. Tap the rows of the title and of a pause to choose them, and any other page to go on. The second screen has the whole level and larger buttons.",
  onWithTouch: true,
  open: (rom) => (humansGame.identify(rom).support === "supported" ? new HumansTouch() : null),
};
