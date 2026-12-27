// Lemmings 2 on a handheld's controller (GameModule.mapButtons): the left stick moves the hand as
// fast as it is pushed, the right one the view, every way. By the game's own buttons alone: the
// hand's speed is the game's (level.ts), slowed by letting go for a frame, and the view is B with a
// direction. Every button goes through as it is. Pure.
import type { Sticks } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { lemmings2Game } from "../catalogue/games.ts";
import { bWaits } from "./hand.ts";
import { FASTEST, inLevel, nextStep } from "./level.ts";

const LEFT = buttonMask("Left");
const RIGHT = buttonMask("Right");
const UP = buttonMask("Up");
const DOWN = buttonMask("Down");
const WAYS = LEFT | RIGHT | UP | DOWN;
/** B held: the directions move the view, and the hand stands still. */
const LOOKS = buttonMask("B");
/** Less than this is a stick at rest; from FULL on it is pushed all the way. */
const REST = 0.15;
const FULL = 0.95;
/** The right stick moves the view from here on: the game knows one speed for it. */
const LOOK = 0.4;

/** The directions for the next frame that carry the hand at the speed and slant of the stick. */
export class StickHand {
  private x = 0;
  private y = 0;
  ways(r: Uint8Array, stick: { x: number; y: number }): number {
    const far = Math.max(Math.abs(stick.x), Math.abs(stick.y));
    const push = Math.min(1, (Math.hypot(stick.x, stick.y) - REST) / (FULL - REST));
    if (!(push > 0)) {
      this.x = this.y = 0;
      return 0;
    }
    // Slow for the first half of the way, where a lemming is picked out; the game's own best at the end.
    // And never more than the longer way can go yet, or the hand would leave the stick's slant.
    const across = Math.abs(stick.x) >= Math.abs(stick.y);
    const speed = Math.min(FASTEST * push * push, nextStep(r, !across, across ? stick.x : stick.y));
    const owed = (was: number, part: number) => Math.max(-FASTEST, Math.min(FASTEST, was + part * speed));
    this.x = owed(this.x, stick.x / far);
    this.y = owed(this.y, stick.y / far);
    let ways = 0;
    const stepX = nextStep(r, false, this.x),
      stepY = nextStep(r, true, this.y);
    if (Math.abs(this.x) >= stepX) {
      ways |= this.x < 0 ? LEFT : RIGHT;
      this.x -= Math.sign(this.x) * stepX;
    }
    if (Math.abs(this.y) >= stepY) {
      ways |= this.y < 0 ? UP : DOWN;
      this.y -= Math.sign(this.y) * stepY;
    }
    return ways;
  }
}

export class Lemmings2Pad {
  private readonly stick = new StickHand();
  private known: boolean | null = null;
  private turn = false;
  buttons(m: Genesis, mask: number, sticks?: Sticks): number {
    // Only on the cartridge whose memory was checked.
    this.known ??= lemmings2Game.identify(m.rom).support === "supported";
    if (!this.known || !sticks || mask & LOOKS || !inLevel(m.ram)) return mask;
    const { rightX, rightY } = sticks;
    if (Math.hypot(rightX, rightY) > LOOK) {
      // The game moves the view one way at a time: for a slant the two take turns, a frame each.
      const across = rightX < 0 ? LEFT : RIGHT,
        up = rightY < 0 ? UP : DOWN;
      const slant = Math.abs(rightX) * 2 > Math.abs(rightY) && Math.abs(rightY) * 2 > Math.abs(rightX);
      this.turn = !this.turn;
      const way = (slant ? this.turn : Math.abs(rightX) > Math.abs(rightY)) ? across : up;
      // Two pushes in quick succession would be the game's two B, its fast forward: the second waits.
      return (mask & ~WAYS) | (bWaits(m.ram) ? 0 : LOOKS | way);
    }
    if (Math.hypot(sticks.x, sticks.y) <= REST) return mask;
    return (mask & ~WAYS) | this.stick.ways(m.ram, sticks);
  }
}

const pads = new WeakMap<Genesis, Lemmings2Pad>();
export function mapButtons(m: Genesis, mask: number, sticks?: Sticks): number {
  let pad = pads.get(m);
  if (!pad) pads.set(m, (pad = new Lemmings2Pad()));
  return pad.buttons(m, mask, sticks);
}
