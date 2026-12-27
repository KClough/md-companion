// How fast the game runs in the player: the choices on the menu's Speed page, how many frames
// to run for the time that has passed, and when sound can play. (When the opening before the
// title screen is over is for the game module to say: GameModule.titleReady.) Plain logic, nothing here
// touches the page; tested in Node (test/player-ui.test.ts).

import type { MenuChoice } from "./menu.ts";

/**
 * Fast forward (Tab, Shift+Tab, the right shoulder), in times the console's speed. The default
 * is 8x, not the first choice: the list reads best from slow to fast.
 */
export const FAST_SPEEDS: MenuChoice[] = [2, 4, 8, 16].map((n) => ({ value: String(n), label: `${n}x` }));
export const FAST_DEFAULT = "8";

/**
 * What the fast-forward button does: Hold runs fast while it is held (the default); Steps raises
 * the speed a step with each press (FAST_STEPS), and a long press goes back to
 * normal. A game module may make Steps its default (GameModule.speedSteps).
 */
export const FAST_BUTTON: MenuChoice[] = [
  { value: "hold", label: "Hold" },
  { value: "steps", label: "Steps" },
];
/** The speeds a press steps through with the button on Steps; after the last, normal again. */
export const FAST_STEPS = [1, 2, 4, 8, 16];
/** A press held this long (ms) with the button on Steps goes back to normal speed. */
export const STEP_LONG_PRESS_MS = 600;

/** The speed after one more press on Steps: the next step up, and after the fastest, normal. */
export function nextStep(speed: number): number {
  const i = FAST_STEPS.indexOf(speed);
  return i < 0 || i === FAST_STEPS.length - 1 ? 1 : FAST_STEPS[i + 1];
}

/** The speed after one press of the rewind button on Steps while sped up: the next step down, then normal. */
export function prevStep(speed: number): number {
  const i = FAST_STEPS.indexOf(speed);
  return i <= 0 ? 1 : FAST_STEPS[i - 1];
}

/**
 * The speed the badge shows: the one asked for, and, when the device ran well short of it over
 * the last second (less than 85%), the speed it reached, so a phone that cannot keep up at 16x
 * says so instead of claiming 16x. `reached` is in times the console's speed; NaN when unknown.
 */
export function speedLabel(asked: number, reached: number): string {
  if (!(reached > 0) || reached >= asked * 0.85) return `${asked}x`;
  return `${asked}x (this device keeps up at ${Math.max(1, Math.round(reached))}x)`;
}

/** A steady speed for ordinary play, as a fraction of the console's. */
export const GAME_SPEEDS: MenuChoice[] = [0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => ({ value: String(n), label: `${Math.round(n * 100)}%` }));
export const GAME_DEFAULT = "1";

/** How fast the simulated 68000 runs against the rest of the console (Genesis.cpuSpeed). */
export const CPU_SPEEDS: MenuChoice[] = [1, 1.5, 2].map((n) => ({ value: String(n), label: `${Math.round(n * 100)}%` }));
export const CPU_DEFAULT = "1";

/** The speed to run at now: fast forward when it is on, else the steady game speed. */
export function currentSpeed(fastOn: boolean, fastSpeed: number, gameSpeed: number): number {
  return fastOn ? fastSpeed : gameSpeed;
}

/**
 * Sound plays only at the console's own speed. Faster or slower, the game makes more or fewer
 * samples than the speakers play in the same time; played as they come they would pile up or
 * run out (crackle and a growing delay), and stretched to fit they would change pitch, which is
 * worse to listen to than nothing. So at any other speed the samples are made and thrown away.
 */
export function soundPlays(speed: number): boolean {
  return speed === 1;
}

/** At most this many frames' worth of real time is run in one go, per unit of speed. */
const MAX_FRAMES_PER_TICK = 4;

/** Even scrolling: a refresh whose length is within this fraction of a game frame counts as one frame. */
const EVEN_WITHIN = 0.15;
/** Even scrolling: a frame runs once this fraction of it is owed, so up to a quarter of a frame early. */
const EVEN_FROM = 0.75;

/**
 * Turns real time into frames to run. Time owed carries over between calls, so 75% runs three
 * frames for every four the display shows. When the page falls far behind (a hidden tab, a slow
 * machine at 16x) the debt is dropped instead of being caught up in a burst.
 *
 * On a 60 Hz screen a refresh lasts almost exactly one game frame, so the time owed sits close to a
 * whole number for seconds on end, and a small wobble in the refresh gives 0, 2, 0, 2 frames where
 * 1, 1, 1, 1 was meant. `even` (the Even scrolling setting) runs such a frame a little early. That
 * moves when a frame runs, never how many run: the time owed is counted as before and may go a
 * little below zero.
 */
export class FramePacer {
  owed = 0;

  /** Frames to run now (never below 0), after `elapsedMs` of real time at `speed` times the console's rate. */
  due(elapsedMs: number, speed: number, frameMs: number, even = false): number {
    this.owed += (elapsedMs * speed) / frameMs;
    const limit = Math.max(1, Math.ceil(MAX_FRAMES_PER_TICK * speed));
    const early = even && speed === 1 && Math.abs(elapsedMs - frameMs) <= EVEN_WITHIN * frameMs && this.owed >= EVEN_FROM && this.owed < 1;
    const run = early ? 1 : Math.max(0, Math.min(Math.floor(this.owed), limit));
    this.owed -= run;
    if (this.owed > limit) this.owed = 0;
    return run;
  }

  reset(): void {
    this.owed = 0;
  }
}

/** A refresh this many milliseconds after the one before is a long gap: the device or the browser missed one. */
export const LONG_GAP_MS = 25;

/** What the screen was given over one stretch of play, about a second. */
export interface Pictures {
  /** The real length of the stretch (ms): what the rates are divided by. */
  lengthMs: number;
  /** Refreshes of the page. */
  ticks: number;
  /** Frames the game ran. */
  game: number;
  /** Pictures handed to the browser (not proof that the screen showed them). */
  shown: number;
  /** Refreshes that brought no new picture. */
  held: number;
  /** Frames run but never handed over, at an ordinary refresh and after a long gap (LONG_GAP_MS). */
  skipped: number;
  skippedLong: number;
  /** The longest time between two pictures (ms); 0 when there were not two. */
  longestGap: number;
}

/** Counts game frames against the pictures shown, one refresh of the page at a time. */
export class PictureCounter {
  private start: number;
  private lastShown = NaN;
  private counts: Omit<Pictures, "lengthMs"> = PictureCounter.none();

  constructor(now: number) {
    this.start = now;
  }

  private static none(): Omit<Pictures, "lengthMs"> {
    return { ticks: 0, game: 0, shown: 0, held: 0, skipped: 0, skippedLong: 0, longestGap: 0 };
  }

  /** One refresh at `now`, `elapsedMs` after the last: `ran` frames, and whether the last of them was shown. */
  tick(now: number, elapsedMs: number, ran: number, shown: boolean): void {
    const c = this.counts;
    c.ticks++;
    c.game += ran;
    if (shown) {
      c.shown++;
      if (now - this.lastShown > c.longestGap) c.longestGap = now - this.lastShown;
      this.lastShown = now;
    } else c.held++;
    const lost = ran - (shown ? 1 : 0);
    if (elapsedMs >= LONG_GAP_MS) c.skippedLong += lost;
    else c.skipped += lost;
  }

  /** Starts the count again. Called while the game stands still (paused, a menu). */
  restart(now: number): void {
    this.start = now;
    this.lastShown = NaN;
    this.counts = PictureCounter.none();
  }

  /** Returns what was counted since the last call, and starts a new count. */
  take(now: number): Pictures {
    const taken = { lengthMs: now - this.start, ...this.counts };
    this.start = now;
    this.counts = PictureCounter.none();
    return taken;
  }
}

/** `count` over `lengthMs`, as a rate per second. */
export function perSecond(count: number, lengthMs: number): number {
  return lengthMs > 0 ? (count * 1000) / lengthMs : 0;
}

/**
 * The frame-rate line's part about pictures. Held and skipped pictures are a sign of trouble only when the screen and
 * the game run at about the same rate. At another speed, for a 50 Hz game or on a faster screen they are normal, and
 * the line says so. `ordinary`: the game runs at the console's own speed.
 */
export function pictureLine(p: Pictures, ordinary: boolean, frameMs: number): string {
  const expected = !ordinary || frameMs > 17.5 || perSecond(p.ticks, p.lengthMs) > 63;
  return [
    `game ${perSecond(p.game, p.lengthMs).toFixed(1)}`,
    `shown ${perSecond(p.shown, p.lengthMs).toFixed(1)}`,
    `held ${p.held}`,
    `skipped ${p.skipped + p.skippedLong}${expected ? " (normal here)" : ""}`,
    `longest gap ${p.longestGap ? `${p.longestGap.toFixed(0)} ms` : "-"}`,
  ].join(" · ");
}

/** Skipping the opening is given up after this many frames (about 33 seconds of game time) if the title never comes. */
export const OPENING_GIVE_UP_FRAMES = 2000;
