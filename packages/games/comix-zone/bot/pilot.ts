// Presses the pad for a written route: each method is one kind of step, done by
// reading the game's memory and holding buttons, and it says whether the step went as written.
// Nothing here writes to the game.

import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { enemies, FULL_HEALTH, family, health, hero, ITEM_SLOTS, itemSlots, panel, type Thing, things, u16 } from "../memory.ts";

/** Solid things of the first page, by kind: the burning drum, the manhole cover, the rat's cage and the stand under it. */
export const DRUM = 0x1009;
export const MANHOLE = 0x100d;
export const CAGE = 0x100e;
export const CAGE_STAND = 0x100f;
/** Further on in the first page: plain drums, a hatch in a wooden floor, its switch, and a crate that can be pushed. */
export const PLAIN_DRUM = 0x1008;
export const HATCH = 0x100b;
export const SWITCH = 0x4000;
export const CRATE = 0x1004;
/** Fighters that keep above a punch's reach: the mutant that leaps, and the creature that clings to a round door. */
export const LEAPER = 0x0004;
/** A second fighter of the upper way, beside the mutant. */
export const BRUISER = 0x0007;
export const CLINGER = 0x0005;

export type FightEnd = "won" | "down" | "limit";

export class Pilot {
  readonly machine: Genesis;
  /** Called once per frame, after it ran (a test reads the game here). */
  onFrame: (() => void) | null = null;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  get ram(): Uint8Array {
    return this.machine.ram;
  }

  frame(buttons = ""): void {
    this.machine.setButtons(0, buttons ? buttonMask(buttons) : 0);
    this.machine.runFrame();
    this.onFrame?.();
  }

  hold(buttons: string, frames: number): void {
    for (let i = 0; i < frames; i++) this.frame(buttons);
  }

  wait(frames: number): void {
    this.hold("", frames);
  }

  /** A press and a rest, so the game sees the button let go. */
  tap(buttons: string, hold = 6, rest = 24): void {
    this.hold(buttons, hold);
    this.wait(rest);
  }

  private me(): Thing {
    const h = hero(this.ram);
    if (!h) throw new Error("no hero record: the page has not started");
    return h;
  }

  /**
   * From power-on: opens the game's own Control screen from the title, moves its Custom choice
   * `steps` places to the right (Block, Shoulder smash, Scissor kick, Shaolin kick, Macho yell)
   * and returns to the title. The Europe and Japan releases list Language above Control.
   * `deal` first moves the row above it, which deals Attack, Jump and the third job to A, B and C,
   * that many places to the right.
   */
  chooseCustom(steps: number, languageFirst: boolean, deal = 0): void {
    this.wait(300);
    this.tap("Start", 8, 150);
    this.tap("Start", 8, 400);
    this.tap("Down", 20, 40);
    this.tap("Start", 8, 120);
    if (languageFirst) this.tap("Down", 8, 40);
    this.tap("Start", 8, 90);
    for (let i = 0; i < deal; i++) this.tap("Right", 8, 40);
    this.tap("Down", 8, 40);
    for (let i = 0; i < steps; i++) this.tap("Right", 8, 40);
    this.tap("Start", 8, 90);
    this.tap("Start", 8, 120);
  }

  /** From power-on: Start at the title and through the opening, until the first panel is in play. */
  reachFirstPanel(limit = 3600): boolean {
    for (let f = 0; f < limit; f++) {
      if (hero(this.ram) && health(this.ram) === FULL_HEALTH) {
        this.wait(300);
        return true;
      }
      this.frame(f % 160 >= 150 && f >= 300 ? "Start" : "");
    }
    return false;
  }

  /**
   * Walks until the hero's x is within 3 of `x`. When something stops him first, lets the pad go
   * for a moment (he does not turn while leaning on a wall) and says whether he is within `near`.
   */
  walkTo(x: number, near = 3, limit = 600): boolean {
    let last = this.me().x;
    let still = 0;
    for (let f = 0; f < limit; f++) {
      const dx = x - this.me().x;
      if (Math.abs(dx) <= 3) return true;
      this.frame(dx > 0 ? "Right" : "Left");
      const now = this.me().x;
      still = now === last ? still + 1 : 0;
      last = now;
      if (still > 20) break;
    }
    this.wait(12);
    return Math.abs(x - this.me().x) <= near;
  }

  /** The things lying on the floor that can be picked up, left to right. */
  floorItems(): Thing[] {
    const inHand = new Set(ITEM_SLOTS.map((slot) => u16(this.ram, slot)));
    return things(this.ram)
      .filter((t) => family(t.kind) === "item" && !inHand.has(t.at))
      .sort((a, b) => a.x - b.x);
  }

  /** Picks up every item on the floor of the panel (Down while standing on it). Returns how many slots are full. */
  pickUpAll(): number {
    for (const item of this.floorItems()) {
      if (!this.walkTo(item.x, 16)) continue;
      this.wait(10);
      this.hold("Down", 10);
      this.wait(40);
    }
    return itemSlots(this.ram).filter(Boolean).length;
  }

  /** Holds a direction until the game counts the hero in panel `n`, then lets the entry finish. */
  toPanel(n: number, direction = "Right", limit = 900): boolean {
    for (let f = 0; f < limit; f++) {
      if (panel(this.ram) === n) {
        this.hold(direction, 30);
        this.wait(30);
        return true;
      }
      this.frame(direction);
    }
    return false;
  }

  /**
   * Fights until no enemy has stood in the panel for `quiet` frames. Walks to the nearest enemy,
   * kicks low in short presses, and jumps when something solid is in the way. It never steps
   * away from an enemy: a step back near a panel's edge can leave the panel.
   */
  fight(limit = 9000, quiet = 150, kinds: readonly number[] | null = null): FightEnd {
    // The mutant of the first panels, or the kinds a later step names (those near the hero's height).
    const foesNow = (): Thing[] => {
      if (!kinds) return enemies(this.ram);
      const me = this.me();
      return things(this.ram).filter((t) => t.at !== me.at && kinds.includes(t.kind) && Math.abs(t.y - me.y) < 150);
    };
    let none = 0;
    let lastX = this.me().x;
    let blocked = 0;
    for (let f = 0; f < limit; f++) {
      if (health(this.ram) <= 0) return "down";
      const me = this.me();
      const foes = foesNow();
      if (!foes.length) {
        if (++none >= quiet) return "won";
        this.frame();
        continue;
      }
      none = 0;
      const foe = foes.sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x))[0];
      const dx = foe.x - me.x;
      const toward = dx > 0 ? "Right" : "Left";
      if (Math.abs(dx) > 44) {
        blocked = me.x === lastX ? blocked + 1 : 0;
        lastX = me.x;
        if (blocked > 30) {
          this.hold(`${toward}+B`, 30);
          blocked = 0;
        } else this.frame(toward);
      } else {
        const phase = f % 10;
        this.frame(phase < 4 ? `${toward}+Down+A` : phase < 6 ? toward : "");
      }
    }
    return "limit";
  }

  /**
   * Uppercuts (Up and the attack button) fighters of one kind until none is left. With `post`
   * the hero waits at that x and strikes when one comes within reach (a creature that draws back
   * to where he cannot follow); without it he walks up to the nearest.
   */
  uppercut(kind: number, post: number | null = null, reach = 44, limit = 6000, quiet = 150): FightEnd {
    let none = 0;
    for (let f = 0; f < limit; f++) {
      if (health(this.ram) <= 0) return "down";
      const me = this.me();
      const foe = things(this.ram)
        .filter((t) => t.kind === kind && t.at !== me.at && Math.abs(t.y - me.y) < 200)
        .sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x))[0];
      if (!foe) {
        if (++none >= quiet) return "won";
        this.frame();
        continue;
      }
      none = 0;
      const dx = foe.x - me.x;
      const toward = dx > 0 ? "Right" : "Left";
      if (Math.abs(dx) <= reach) {
        this.hold(toward, 2);
        this.hold("Up+A", 6);
        this.wait(14);
        f += 21;
      } else if (post === null) this.frame(toward);
      else if (Math.abs(post - me.x) > 6) this.frame(post > me.x ? "Right" : "Left");
      else this.frame();
    }
    return "limit";
  }

  /** The nearest thing of this kind on the page, wherever the hero stands, or null. */
  find(kind: number): Thing | null {
    const me = this.me();
    const found = things(this.ram)
      .filter((t) => t.kind === kind && t.at !== me.at)
      .sort((a, b) => Math.abs(a.x - me.x) + Math.abs(a.y - me.y) - Math.abs(b.x - me.x) - Math.abs(b.y - me.y));
    return found[0] ?? null;
  }

  /**
   * The nearest solid thing of this kind in the hero's panel, or null. A broken one is moved far
   * below the page, or stays where it stood with its move word at $FFFF.
   */
  solid(kind: number): Thing | null {
    const me = this.me();
    const found = things(this.ram)
      .filter((t) => t.kind === kind && t.move !== 0xffff && Math.abs(t.y - me.y) < 150)
      .sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x));
    return found[0] ?? null;
  }

  /**
   * Attacks a solid thing until it is gone: stands `reach` to one side of it, turns to it and
   * presses `attack` in short presses. Returns the presses used, or -1 when it still stands at
   * the limit.
   */
  breakSolid(kind: number, attack: string, reach = 34, limit = 60): number {
    for (let n = 0; n < limit; n++) {
      const target = this.solid(kind);
      if (!target) {
        // The record can blink out while the thing shakes: gone means gone for a second.
        let gone = true;
        for (let f = 0; f < 60 && gone; f++) {
          this.frame();
          if (this.solid(kind)) gone = false;
        }
        if (gone) return n;
        continue;
      }
      const me = this.me();
      const side = me.x <= target.x ? -1 : 1;
      const toward = side < 0 ? "Right" : "Left";
      if (Math.abs(Math.abs(target.x - me.x) - reach) > 6) this.walkTo(target.x + side * reach, 8, 120);
      this.hold(toward, 2);
      this.hold(attack, 4);
      // Long enough for a thing that just broke to be taken away before the next look.
      this.wait(60);
    }
    return -1;
  }
}
