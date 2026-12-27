// Lemmings on a handheld's controller (GameModule.mapButtons): the left stick moves the hand as
// fast as it is pushed, the right one the view, and two buttons step along the jobs. By the game's own buttons alone: the
// hand's speed is the game's (hand.ts), slowed by letting go for a frame, and a step along the jobs
// is B with a direction, the view A with one. The D-pad, A, B, C and Start go through as they are. Pure.
import type { Sticks } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { lemmingsGame } from "../catalogue/games.ts";
import { nextStep, stepJob } from "./hand.ts";
import { JOB, inLevel, twoPlayers } from "./level.ts";

const LEFT = buttonMask("Left");
const RIGHT = buttonMask("Right");
const UP = buttonMask("Up");
const DOWN = buttonMask("Down");
const WAYS = LEFT | RIGHT | UP | DOWN;
/** A held: the view; B held: the jobs. The game holds the hand still for both. */
const LOOKS = buttonMask("A");
const HOLDS = LOOKS | buttonMask("B");
/** The two buttons the console does not have: the job before and the next one. */
const BEFORE = buttonMask("X");
const NEXT = buttonMask("Z");
const OWN = BEFORE | NEXT | buttonMask("Y") | buttonMask("Mode");
/** Less than this is a stick at rest; from FULL on it is pushed all the way. */
const REST = 0.15;
const FULL = 0.95;
/** The right stick moves the view from here on: the game knows one speed for it. */
const LOOK = 0.4;
/** The game's own best, in pixels a frame. */
const FASTEST = 4;
/** A step that the game does not take within this many frames is dropped. */
const PATIENCE = 60;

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
    const speed = FASTEST * push * push;
    const step = nextStep(r);
    const owed = (was: number, part: number) => Math.max(-FASTEST, Math.min(FASTEST, was + part * speed));
    this.x = owed(this.x, stick.x / far);
    this.y = owed(this.y, stick.y / far);
    let ways = 0;
    if (Math.abs(this.x) >= step) {
      ways |= this.x < 0 ? LEFT : RIGHT;
      this.x -= Math.sign(this.x) * step;
    }
    if (Math.abs(this.y) >= step) {
      ways |= this.y < 0 ? UP : DOWN;
      this.y -= Math.sign(this.y) * step;
    }
    return ways;
  }
}

export class LemmingsPad {
  private readonly stick = new StickHand();
  private was = 0;
  private job = -1;
  private left = 0;
  private known: boolean | null = null;
  buttons(m: Genesis, mask: number, sticks?: Sticks): number {
    const fresh = mask & ~this.was;
    this.was = mask;
    const out = mask & ~OWN;
    // Only on the cartridge whose memory was checked.
    this.known ??= lemmingsGame.identify(m.rom).support === "supported";
    if (!this.known || !inLevel(m.ram) || twoPlayers(m.ram)) {
      this.job = -1;
      return out;
    }
    const r = m.ram;
    const now = r[JOB] & 7;
    const way = (fresh & NEXT ? 1 : 0) - (fresh & BEFORE ? 1 : 0);
    if (way) {
      this.job = ((this.job < 0 ? now : this.job) + way + 8) & 7;
      this.left = PATIENCE;
    }
    if (this.job === now || --this.left < 0) this.job = -1;
    // The hand stands still for the few frames of a step, as it does with B held by the player.
    if (this.job >= 0) return (out & ~(WAYS | HOLDS)) | stepJob(r, this.job);
    if (!sticks || out & HOLDS) return out;
    if (Math.abs(sticks.rightX) > LOOK) return (out & ~WAYS) | LOOKS | (sticks.rightX < 0 ? LEFT : RIGHT);
    if (Math.hypot(sticks.x, sticks.y) <= REST) return out;
    return (out & ~WAYS) | this.stick.ways(r, sticks);
  }
}

const pads = new WeakMap<Genesis, LemmingsPad>();
export function mapButtons(m: Genesis, mask: number, sticks?: Sticks): number {
  let pad = pads.get(m);
  if (!pad) pads.set(m, (pad = new LemmingsPad()));
  return pad.buttons(m, mask, sticks);
}
