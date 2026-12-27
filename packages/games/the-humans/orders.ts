// What a tap asks for, done by the game's own buttons, one frame at a time: another human, an
// action of the bar, the strength of a throw or a jump. It only looks at work RAM; every step is a
// button held for the frame that follows. Pure.
//
// How the game takes them: once a pass, most often a frame, it reads the pad, and a button counts
// when it goes down. A takes the human before this one in its list, C the next action, B does it.
// So a press is held until the game shows it saw it, and let go until it saw that too.
import { buttonMask } from "../../machine/src/genesis.ts";
import {
  DO,
  DOING,
  SIDEWAYS,
  THING,
  bar,
  box,
  canDo,
  charging,
  chosen,
  held,
  human,
  humans,
  inPlay,
  jumping,
  strength,
  supporting,
  throwing,
  tilt,
  titleRow,
  waving,
} from "./level.ts";
import type { Human } from "./level.ts";

const LEFT = buttonMask("Left");
const RIGHT = buttonMask("Right");
const UP = buttonMask("Up");
const DOWN = buttonMask("Down");
const MASK = { A: buttonMask("A"), B: buttonMask("B"), C: buttonMask("C"), Start: buttonMask("Start") } as const;
type Button = keyof typeof MASK;
const SEEN: Record<Button, number> = { Start: 0x80, A: 0x40, C: 0x20, B: 0x10 };

/** A jump has sixteen lengths, a throw four; the game counts four for every frame B is down. */
export const JUMPS = 16;
export const THROWS = 4;
const FULL = 0x100;

export type Order =
  | { kind: "human"; at: number }
  /** The next human or action, or the one before: 1 or -1. */
  | { kind: "step"; what: "human" | "action"; way: number }
  | { kind: "do"; action: number }
  /** Throws or jumps as hard as this, from 0. */
  | { kind: "go"; power: number }
  | { kind: "aim"; tilt: number }
  /** Ends an aim, a wave or a ladder. */
  | { kind: "stop" }
  /** A row of the box over a pause, or of the title's menu. */
  | { kind: "row"; row: number }
  | { kind: "press"; button: "Start" | "A" };

const NOTHING: Record<number, string> = {
  [DO.ladder]: "No room to stand still here.",
  [DO.pick]: "Nothing to pick up here.",
  [DO.throw]: "No room to throw here.",
  [DO.jump]: "No room to jump here.",
  [DO.lower]: "The rope can't go down here.",
};
/** Frames the game gets to show what a press did. */
const WAIT = 6;

export class Orders {
  /** Who asked last, and so whose look at the game presses the buttons. */
  driver: unknown = null;
  private order: Order | null = null;
  private age = 0;
  private presses = 0;
  private since = 0;
  private before = "";
  private notes: string[] = [];
  /** The side each human last looked to, for one who faces the player. */
  private readonly faced = new Map<number, number>();
  get busy(): boolean {
    return this.order !== null;
  }
  takeNotes(): string[] {
    return this.notes.splice(0);
  }
  cancel(): void {
    this.order = null;
  }
  ask(order: Order): void {
    this.order = order;
    this.age = this.presses = this.since = 0;
    this.before = "";
  }
  private done(note = ""): number {
    if (note) this.notes = [note];
    this.order = null;
    return 0;
  }
  /** The button for one frame, once the game saw it let go; else 0. */
  private press(r: Uint8Array, button: Button): number {
    if (held(r) & SEEN[button]) return 0;
    this.presses++;
    return MASK[button];
  }

  /** The buttons for the frame that follows. A button of the player's own ends the order. */
  pad(r: Uint8Array, mine: { buttons: number; any: boolean }): number {
    const playing = inPlay(r);
    const me = playing ? human(r, chosen(r)) : null;
    if (me && me.doing <= DOING.left) this.faced.set(me.at, me.doing);
    const order = this.order;
    if (!order) return 0;
    if (mine.any || mine.buttons) return this.done();
    // The longest is the whole length of a jump, about a second.
    if (++this.age > 200) return this.done();
    if (order.kind === "row") return this.row(r, order.row);
    if (order.kind === "press") {
      // Outside a level the game keeps no list of what it saw: down for some frames, then up.
      return this.age <= 5 ? MASK[order.button] : this.done();
    }
    if (!playing) return this.done();
    switch (order.kind) {
      case "human":
        return this.human(r, order.at);
      case "step":
        return this.step(r, order.what, order.way);
      case "do":
        return me ? this.act(r, me, order.action) : this.done();
      case "go":
        return me ? this.go(r, me, order.power) : this.done();
      case "aim":
        return me && throwing(me.doing) ? this.aim(r, me, order.tilt) : this.done();
      case "stop":
        if (!me || !(throwing(me.doing) || jumping(me.doing) || waving(me.doing) || supporting(me.doing))) return this.done();
        // A supporter stands up when told to go; the others when told to look at the player.
        return supporting(me.doing) ? this.side(me.at) : charging(r) ? DOWN | MASK.B : DOWN;
    }
  }

  private human(r: Uint8Array, at: number): number {
    if (chosen(r) === at) return this.done();
    const to = human(r, at);
    if (!to || to.doing === DOING.trapped) return this.done();
    if (charging(r)) return this.done("Let go of the throw or jump first.");
    return this.presses > 12 ? this.done() : this.press(r, "A");
  }
  private step(r: Uint8Array, what: "human" | "action", way: number): number {
    if (what === "action") {
      const up = bar(r);
      if (!up || up.actions.length < 2) return this.done();
      // The one before is every other one after.
      const more = way > 0 ? 1 : up.actions.length - 1;
      return this.presses >= more ? this.done() : this.press(r, "C");
    }
    const all = humans(r).filter((one) => one.doing !== DOING.trapped);
    const now = all.findIndex((one) => one.at === chosen(r));
    if (now < 0 || all.length < 2) return this.done();
    this.ask({ kind: "human", at: all[(now + way + all.length) % all.length].at });
    return this.human(r, (this.order as { at: number }).at);
  }

  private side(at: number): number {
    return this.faced.get(at) === DOING.left ? LEFT : RIGHT;
  }
  private act(r: Uint8Array, me: Human, action: number): number {
    const up = bar(r);
    const place = up?.actions.indexOf(action) ?? -1;
    const shown = [me.doing, me.holds, up?.list, me.x].join();
    if (this.since) {
      // Done as soon as anything shows; the human's own step to a side is no answer.
      if (shown !== this.before) return this.done();
      return ++this.since > WAIT ? this.done(NOTHING[action]) : 0;
    }
    if (!up || place < 0) return this.done();
    if ((action === DO.wave && waving(me.doing)) || (action === DO.ladder && supporting(me.doing))) {
      this.ask({ kind: "stop" });
      return 0;
    }
    if (!canDo(r, action)) return this.done(this.why(me, action));
    if (up.at !== place) return this.presses > 8 ? this.done() : this.press(r, "C");
    // What needs a side to face does nothing for a human who looks at the player.
    const sideways = SIDEWAYS.has(action) || (action === DO.burn && me.holds === THING.torch);
    if (sideways && me.doing === DOING.standing) return this.side(me.at);
    if (held(r) & 0x1f) return 0;
    this.before = shown;
    this.since = 1;
    return this.press(r, "B");
  }
  private why(me: Human, action: number): string {
    if (me.doing > DOING.standing && me.doing !== 0x0f) return "Not while this one is busy.";
    if (action === DO.burn && me.holds === THING.torch) return "No bush to burn here.";
    if (action >= DO.burn) return "Another human must stand by the witch doctor.";
    return NOTHING[action] ?? "";
  }

  private go(r: Uint8Array, me: Human, power: number): number {
    const steps = throwing(me.doing) ? THROWS : jumping(me.doing) ? JUMPS : 0;
    if (!steps) return this.done();
    const each = FULL / steps;
    // Its middle, so that a frame more or less is the same to the game.
    const enough = Math.max(0, Math.min(steps - 1, power)) * each + each / 2;
    if (charging(r) && strength(r) >= enough) return this.done();
    return !charging(r) && !this.presses && held(r) & SEEN.B ? 0 : (this.presses++, MASK.B);
  }
  private aim(r: Uint8Array, me: Human, to: number): number {
    if (charging(r) || tilt(r) === to) return this.done();
    // Leaning back aims higher: the way the human does not face.
    const back = me.doing === 0x12 ? LEFT : RIGHT;
    return tilt(r) < to ? back : back ^ LEFT ^ RIGHT;
  }

  private row(r: Uint8Array, row: number): number {
    const title = titleRow(r);
    if (title !== null) {
      const d = row * 16 + 8 - title;
      if (Math.abs(d) > 5) return d < 0 ? UP : DOWN;
      return this.presses++ < 5 ? MASK.A : this.done();
    }
    const up = box(r);
    if (!up) return this.done();
    if (this.since) return ++this.since > 6 ? this.done() : MASK.A;
    if (up.row === row || this.age > 120) {
      // The button must be up again first, or the box would take the same press twice.
      this.since = 1;
      return MASK.A;
    }
    // One row for each push, with a rest between.
    return this.age % 24 < 4 ? (row < up.row ? UP : DOWN) : 0;
  }
}

const running = new WeakMap<Uint8Array, Orders>();
/** The one set of orders of a running game, by its work RAM: taps on the picture and on the panel ask the same one. */
export function ordersOf(ram: Uint8Array): Orders {
  let one = running.get(ram);
  if (!one) running.set(ram, (one = new Orders()));
  return one;
}
