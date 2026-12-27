// One tall table over two stacked screens: the part with no browser in it (tested in Node, test/talltable.test.ts).
//
// The game page draws the whole table once for each frame, in one picture (WideViewRules.tall), and cuts it once: the
// upper lines stay on its own screen, the lower ones cross to the panel page as colour numbers with the frame's number.
// Lines may be taken out between the two, for the gap between the screens. It uses a channel of its own, so that
// no other page is handed pictures. Any game whose rules have `tall` can use it.
//
//   who    game page -> panel page: is there a lower screen? Once a second, only while the player has it switched on
//   here   panel page -> game page: yes, this big; only while the page can be seen
//   away   panel page -> game page: hidden or closing
//   half   game page -> panel page: the lower half of a frame
//   drawn  panel page -> game page: that frame has been drawn, and how long after the upper half
//   stop   game page -> panel page: the ordinary picture is back, show the panels

export const TALL_CHANNEL = "md-companion-tall";

/** The whole table at once; as wide as the screens allow, scrolling; the ordinary picture. */
export type TallView = "whole" | "wide" | "one";
export const TALL_VIEWS: { value: TallView; label: string }[] = [
  { value: "whole", label: "Whole table" },
  { value: "wide", label: "Full width" },
  { value: "one", label: "One screen" },
];

/** The view a step away: -1 (Panel left) the next in the list, 1 the one before, round and round. */
export function stepView(now: TallView, delta: number, views: readonly { value: TallView }[] = TALL_VIEWS): TallView {
  const at = views.findIndex((v) => v.value === now);
  return views[(at + (delta < 0 ? 1 : -1) + views.length) % views.length].value;
}

/** A screen in its own pixels, and how many of them a millimetre takes (null: not known). */
export interface TallScreen {
  width: number;
  height: number;
  mm: number | null;
}

/** One half: its first line of the table, how many, and the screen's pixels a line takes. */
export interface Half {
  from: number;
  lines: number;
  scale: number;
}

/** Pairs of screens whose upper one is known in millimetres; the app tells the panel page only its own screen's. */
const UPPER_KNOWN = [{ upper: [1920, 1080], lower: [1280, 960], mm: 401 / 25.4 }];
const near = (a: number, b: number) => Math.abs(a - b) <= b * 0.02;

export function upperMm(upper: { width: number; height: number }, lower: { width: number; height: number }): number | null {
  const known = UPPER_KNOWN.find(
    (k) =>
      near(upper.width, k.upper[0]) && near(upper.height, k.upper[1]) && near(lower.width, k.lower[0]) && near(lower.height, k.lower[1]),
  );
  return known?.mm ?? null;
}

/**
 * Where to cut, and how big: a line of the table is equally tall in millimetres on both screens and the whole table is
 * shown, less `hidden` lines between the two. A screen of unknown size is taken to be as tall as the other.
 * `aspect` is a game pixel's width for its height; `correction` is the player's own, for the lower screen's millimetres.
 */
export function cutTable(
  upper: TallScreen,
  lower: TallScreen,
  table: { width: number; height: number },
  hidden: number,
  aspect = 1,
  correction = 1,
  /** As wide as the narrower screen allows: then the halves are a window at the head of the table (TallWindow moves it). */
  fullWidth = false,
): { upper: Half; lower: Half } {
  let up = upper.mm;
  let low = lower.mm;
  if (up === null && low === null) low = lower.height;
  if (up === null) up = (low! * upper.height) / lower.height;
  if (low === null) low = (up * lower.height) / upper.height;
  low *= correction;
  const shown = Math.max(2, table.height - hidden);
  const [tallUp, tallLow] = [upper.height / up, lower.height / low];
  const widest = Math.min(upper.width / up, lower.width / low) / (table.width * aspect);
  if (fullWidth) {
    const [above, below] = [tallUp, tallLow].map((tall) => Math.max(1, Math.floor(tall / widest + 1e-6)));
    if (above + below < shown)
      return {
        upper: { from: 0, lines: above, scale: widest * up },
        lower: { from: above + hidden, lines: below, scale: widest * low },
      };
  }
  const first = Math.min(shown - 1, Math.max(1, Math.round((shown * tallUp) / (tallUp + tallLow))));
  const line = Math.min(tallUp / first, tallLow / (shown - first), widest);
  return {
    upper: { from: 0, lines: first, scale: line * up },
    lower: { from: table.height - (shown - first), lines: shown - first, scale: line * low },
  };
}

/** The ball may move this far, in lines, before the window follows. */
const SLACK = 20;
/** How quickly the window comes after it: a share of the way a frame. */
const PULL = 0.3;
/** The window stands still by the time the ball is this near the gap, and never lets it nearer to the top edge than half of it. */
const CLEAR = 32;
/** Lines the window moves in one frame, at most: a ball put somewhere else is glided to. */
const FASTEST = 24;
/** With more frames than this between two pictures (another view, a loaded state) it starts afresh. */
const APART = 60;

/**
 * The window on a table too tall for both screens: its first line. It holds the ball round the middle of the upper
 * screen, and stands at the foot of the table long before the ball comes to the gap. It counts the game's frames,
 * never the clock, so it stands while the game is paused and goes back with a rewind.
 */
export class TallWindow {
  private at = 0;
  private speed = 0;
  private goal = 0;
  private frame: number | null = null;

  /** The next picture starts afresh. */
  forget(): void {
    this.frame = null;
  }

  /** `ball`: its line on the table, or null; `upper`: lines on the upper screen; `most`: the window's lowest place. */
  step(frame: number, ball: number | null, upper: number, most: number): number {
    // Without a ball the window goes to the foot, where the next one begins.
    const aim = ball === null ? most + SLACK : ball - upper / 2;
    const apart = this.frame === null ? Infinity : Math.abs(frame - this.frame);
    this.frame = frame;
    const clamp = (line: number) => Math.min(most, Math.max(0, line));
    if (apart > APART) {
      this.goal = this.at = clamp(aim);
      this.speed = 0;
      return Math.round(this.at);
    }
    this.goal = clamp(Math.min(aim + SLACK, Math.max(aim - SLACK, this.goal)));
    for (let i = 0; i < apart; i++) {
      const was = this.at;
      this.speed += (this.goal - this.at) * PULL * PULL - this.speed * 2 * PULL;
      let next = this.at + this.speed;
      if (Math.abs(this.goal - next) < 0.5 && Math.abs(this.speed) < 0.5) next = this.goal;
      if (ball !== null) next = Math.min(ball - CLEAR / 2, Math.max(ball + CLEAR - upper, next));
      this.at = clamp(Math.min(was + FASTEST, Math.max(was - FASTEST, next)));
      this.speed = this.at - was;
    }
    return Math.round(this.at);
  }
}

/** The halves of a window that begins at line `by`. */
export const moved = (cut: { upper: Half; lower: Half }, by: number): { upper: Half; lower: Half } => ({
  upper: { ...cut.upper, from: cut.upper.from + by },
  lower: { ...cut.lower, from: cut.lower.from + by },
});

/** Where the mark goes: the ball's column while any of it is behind the gap, else -1. */
export function hingeMark(ball: { x: number; y: number; radius: number } | null, upper: Half, lower: Half, width: number): number {
  const [from, to] = [upper.from + upper.lines, lower.from];
  if (!ball || to <= from || ball.y + ball.radius <= from || ball.y - ball.radius >= to) return -1;
  return Math.min(width - 1, Math.max(0, Math.round(ball.x)));
}

const MOST_COLOURS = 256;
const keys = new Uint32Array(4096);
const names = new Int16Array(4096);

/** A part of a picture as one number a pixel, and the colours they stand for. */
export function packPart(
  pixels: Uint32Array,
  stride: number,
  x: number,
  y: number,
  width: number,
  height: number,
  into: Uint8Array,
): Uint32Array<ArrayBuffer> {
  names.fill(-1);
  const colours = new Uint32Array(MOST_COLOURS);
  let count = 0;
  let last = 0;
  let name = -1;
  for (let j = 0, at = 0; j < height; j++) {
    const row = (y + j) * stride + x;
    for (let i = 0; i < width; i++) {
      const colour = pixels[row + i];
      if (colour !== last || name < 0) {
        let slot = ((colour >>> 4) & 15) | ((colour >>> 8) & 0xf0) | ((colour >>> 12) & 0xf00);
        while (names[slot] >= 0 && keys[slot] !== colour) slot = (slot + 1) & 4095;
        // shortcut: past 256 colours a new one is shown as the first; the console has 64, or 192 with shadow and light.
        if (names[slot] < 0 && count < MOST_COLOURS) {
          keys[slot] = colour;
          colours[count] = colour;
          names[slot] = count++;
        }
        name = Math.max(0, names[slot]);
        last = colour;
      }
      into[at++] = name;
    }
  }
  return colours.slice(0, count);
}

export function unpackPart(px: Uint8Array, colours: Uint32Array, into: Uint32Array): void {
  for (let i = 0; i < px.length; i++) into[i] = colours[px[i]];
}

export interface HalfMessage {
  kind: "half";
  session: string;
  /** The game's frame both halves were cut from. */
  frame: number;
  width: number;
  lines: number;
  scale: number;
  aspect: number;
  mark: number;
  colours: Uint32Array<ArrayBuffer>;
  px: Uint8Array<ArrayBuffer>;
  /** When the upper half was drawn, on the clock both pages share (sharedNow). */
  at: number;
}

export type TallMessage =
  | { kind: "who" | "stop"; session: string }
  | { kind: "here"; session: string; width: number; height: number; mm: number }
  | { kind: "away" }
  | HalfMessage
  | { kind: "drawn"; session: string; frame: number; late: number };

/** Milliseconds on a clock that is the same in every page of one device. */
export const sharedNow = (): number => performance.timeOrigin + performance.now();

const WHO_MS = 1000;
/** A lower screen that has not answered for this long is gone. */
const GONE_MS = 2500;
/** Halves sent and not yet drawn, at most. While it is full, frames are not sent at all: the next to go is the newest. */
const IN_FLIGHT = 2;
/** With no word of a half for this long it is taken as lost. */
const LOST_MS = 500;

/** The game page's end: who is there, and whether another half may be sent. */
export class TallLink {
  readonly session: string;
  screen: TallScreen | null = null;
  /** The last second's halves: milliseconds from the upper half's drawing to the lower's. */
  late = { mean: 0, worst: 0 };
  /** The lower screen came, went or changed its size. */
  onChange: () => void = () => {};
  private readonly post: (m: TallMessage) => void;
  private readonly now: () => number;
  private heardAt = -Infinity;
  private askedAt = -Infinity;
  private sentAt = -Infinity;
  private waiting = 0;
  private sum = { count: 0, total: 0, worst: 0 };

  constructor(session: string, post: (m: TallMessage) => void, now: () => number) {
    this.session = session;
    this.post = post;
    this.now = now;
  }

  receive(m: TallMessage): void {
    if (m.kind === "away") {
      this.lose();
      return;
    }
    if (!("session" in m) || m.session !== this.session) return;
    if (m.kind === "here") {
      this.heardAt = this.now();
      const was = this.screen;
      this.screen = { width: m.width, height: m.height, mm: m.mm > 0 ? m.mm : null };
      if (!was || was.width !== m.width || was.height !== m.height || was.mm !== this.screen.mm) this.onChange();
    } else if (m.kind === "drawn") {
      this.waiting = Math.max(0, this.waiting - 1);
      this.sum.count++;
      this.sum.total += m.late;
      this.sum.worst = Math.max(this.sum.worst, m.late);
    }
  }

  /** Call often while the player has the tall table on. */
  look(): void {
    const now = this.now();
    if (this.screen && now - this.heardAt > GONE_MS) this.lose();
    if (now - this.askedAt < WHO_MS) return;
    this.askedAt = now;
    this.post({ kind: "who", session: this.session });
    if (this.sum.count) this.late = { mean: this.sum.total / this.sum.count, worst: this.sum.worst };
    this.sum = { count: 0, total: 0, worst: 0 };
  }

  private lose(): void {
    this.waiting = 0;
    if (!this.screen) return;
    this.screen = null;
    this.onChange();
  }

  /** May a half go now? */
  free(): boolean {
    if (this.waiting > 0 && this.now() - this.sentAt > LOST_MS) this.waiting = 0;
    return this.screen !== null && this.waiting < IN_FLIGHT;
  }

  send(half: HalfMessage): void {
    this.waiting++;
    this.sentAt = this.now();
    this.post(half);
  }

  stop(): void {
    this.waiting = 0;
    this.post({ kind: "stop", session: this.session });
  }
}
