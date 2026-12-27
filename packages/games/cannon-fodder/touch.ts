// Cannon Fodder by touch (GameModule.menuInput): a tap on the picture works the game's own pointer
// through the pad (hand.ts), never the game's memory. The ground: the squad goes there. An enemy:
// it shoots him. A building or an enemy vehicle: a grenade or a rocket, or shots without one. A
// finger that stays down: it shoots where the finger is. A tap on the grenade or the rocket of the
// bar: the next tap is where to throw. Any button of the player's own takes the pointer back. Pure.
import type { MenuInput, MenuInputSession, MenuPicture, TypingPrompt } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { cannonFodderGame } from "../catalogue/games.ts";
import { Hand, barPart, handOf, middle } from "./hand.ts";
import type { Order } from "./hand.ts";
import { BAR_W, SCREENS, SCREEN_H, SCREEN_W, countOf, heavy, inPhase, inPlay, inVehicle, mouse, onMap, screen, things } from "./phase.ts";
import type { Heavy, Kind, Thing } from "./phase.ts";

/** How far from the middle of a thing a finger may land, in the game's pixels (about 6 mm at Zoom 4x on a 5.4-inch screen). */
export const REACH = 14;
/** How long one tap keeps the squad shooting at most, in frames; it stops when the enemy falls. */
const VOLLEY = 90;
/** Two taps on the white flag count together within this many frames. */
const TWICE = 180;

/** Vehicles and buildings are larger than a man. */
const REACH_LARGE = 22;

const MEANT = new Set<Kind>(["enemy", "enemyVehicle", "building", "vehicle"]);
const HARD = new Set<Kind>(["enemyVehicle", "building"]);
/** The thing a finger meant at a place of the map, the nearest within reach; a building is its door. */
export function meant(all: readonly Thing[], at: { x: number; y: number }): Thing | null {
  let best: Thing | null = null,
    near = 1;
  for (const one of all) {
    if (!MEANT.has(one.kind)) continue;
    const m = middle(one),
      d = Math.hypot(at.x - m.x, at.y - m.y) / (one.kind === "enemy" ? REACH : REACH_LARGE);
    if (d <= near) {
      best = one;
      near = d;
    }
  }
  return best;
}

/** What a tap on a place of the map asks for; `armed` is a throw the player chose first. */
export function orderFor(r: Uint8Array, at: { x: number; y: number }, armed: Heavy | null): Order {
  if (armed) return { kind: "throw", ...at, with: armed };
  const one = meant(things(r), at);
  if (!one) return { kind: "go", ...at };
  if (one.kind === "vehicle") return inVehicle(r) ? { kind: "go", ...middle(one) } : { kind: "go", ...middle(one), into: one.at };
  if (HARD.has(one.kind) && heavy(r)) return { kind: "throw", ...middle(one) };
  return { kind: "shoot", ...middle(one), at: one.at, frames: VOLLEY };
}

/** What the player chose to throw with the next tap, one choice for the picture and the panel, by the game's work RAM. */
const armed = new WeakMap<Uint8Array, Heavy>();
export const armedFor = (r: Uint8Array): Heavy | null => armed.get(r) ?? null;
/** Chooses it, or puts it away when it was chosen already; the line to show the player. */
export function arm(r: Uint8Array, what: Heavy | null): string {
  const was = armedFor(r);
  armed.delete(r);
  if (!what || was === what) return "";
  if (!countOf(r, what)) return what === "rocket" ? "No rockets left." : "No grenades left.";
  armed.set(r, what);
  return what === "rocket" ? "Now tap where to fire the rocket." : "Now tap where to throw the grenade.";
}

export class CannonFodderTouch implements MenuInputSession {
  /** The running game's hand (handOf), from the first tap on. */
  hand = new Hand();
  private notes: string[] = [];
  /** The machine frame of the last look; another next one means a loaded state or a rewind. */
  private seen = -1;
  private flagAt = -1;

  tap(m: Genesis, px: number, py: number, picture: MenuPicture | null): boolean {
    const x = px - (picture?.left ?? 0),
      y = py - (picture?.top ?? 0);
    const r = m.ram;
    if (x < 0 || x >= SCREEN_W || y < 0 || y >= SCREEN_H || mouse(r)) return false;
    if (!inPhase(r)) {
      // The hill has a picture to load a code with at its left top, and one to be told a code at its right.
      const hill = screen(r) === SCREENS.hill && y < 40;
      if (screen(r) === SCREENS.load) return false;
      this.ask(m, { kind: "press", buttons: hill && x < 48 ? ["Left", "A"] : hill && x >= 272 ? ["Right", "A"] : ["Start"] });
      return true;
    }
    if (!inPlay(r)) {
      // The game's own map, "mission complete" and the like: Start goes on.
      this.ask(m, { kind: "press", buttons: ["Start"] });
      return true;
    }
    if (x < BAR_W) return this.bar(m, x, y);
    const what = armedFor(r);
    this.ask(m, orderFor(r, onMap(r, x, y), what));
    armed.delete(r);
    return true;
  }
  private bar(m: Genesis, x: number, y: number): boolean {
    const part = barPart(m.ram, x, y);
    if (part === "grenade" || part === "rocket") {
      const line = arm(m.ram, part);
      if (line) this.notes.push(line);
      if (armedFor(m.ram)) this.ask(m, { kind: "ready", what: part });
    } else if (part === "flag") {
      const again = this.flagAt >= 0 && m.frame >= this.flagAt && m.frame - this.flagAt < TWICE;
      this.flagAt = again ? -1 : m.frame;
      if (again) this.ask(m, { kind: "bar", x, y, twice: true });
      else this.notes.push("Tap the white flag again to give up this phase.");
    } else if (part) this.ask(m, { kind: "bar", x, y });
    return part !== null;
  }
  private ask(m: Genesis, order: Order): void {
    if (!this.hand.busy || this.hand.driver !== this) this.seen = -1;
    this.hand = handOf(m.ram);
    this.hand.driver = this;
    this.hand.ask(order);
  }

  /** A finger that stays down: the squad shoots where it is, until it is gone. */
  private fire(m: Genesis, x: number, y: number, picture: MenuPicture): boolean {
    if (!inPlay(m.ram)) return false;
    this.ask(m, { kind: "fire", x: Math.max(BAR_W, x - picture.left), y: y - picture.top });
    return true;
  }
  finger(m: Genesis, at: { x: number; y: number } | null, picture: MenuPicture): void {
    if (at) {
      if (at.x - picture.left >= BAR_W) this.fire(m, at.x, at.y, picture);
    } else if (this.hand.driver === this && this.hand.doing === "fire") this.hand.cancel();
  }
  drag(m: Genesis, from: { x: number; y: number }, now: { x: number; y: number }, picture: MenuPicture): boolean {
    return from.x - picture.left >= BAR_W && this.fire(m, now.x, now.y, picture);
  }
  gesture(): boolean {
    // All of it was told already, and the end of it by `finger`.
    return true;
  }
  key(): boolean {
    return false;
  }
  /** The screen for a mission's code: typed in one go with the system's keyboard. */
  typingPrompt(m: Genesis): TypingPrompt | null {
    if (screen(m.ram) !== SCREENS.load || mouse(m.ram)) return null;
    return {
      id: "code",
      kind: "name",
      label: "Mission code",
      maxLength: 5,
      chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
      text: "",
      hint: "5 letters",
    };
  }
  typeText(m: Genesis, text: string): { dropped: string } {
    const letters = text.toUpperCase().replace(/[^A-Z]/g, "");
    if (letters.length === 5) this.ask(m, { kind: "code", letters });
    else this.notes.push("A mission code has 5 letters.");
    return { dropped: "" };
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
    this.seen = this.flagAt = -1;
  }
  takeNotes(): string[] {
    return this.notes.splice(0).concat(this.hand.takeNotes());
  }
}

export const menuInput: MenuInput = {
  label: "Tap to lead the squad",
  hint: "Tap the ground to go there, an enemy to shoot. Hold a finger down to keep shooting. Any button takes the pointer back.",
  controls:
    "Tap the ground and the squad goes there. Tap an enemy and it shoots. Hold a finger down, and slide it, to keep shooting where the finger is. Tap the grenade or the rocket on the bar, then tap where it goes; with one in hand, a tap on a building or an enemy vehicle throws it too. Tap your own vehicle to get in, and again to get out. Tap a man's name on the bar to pick him, then the squad's badge to split the squad. The white flag wants two taps. A tap goes on through the game's other screens. Any button of yours stops all this.",
  onWithTouch: true,
  open: (rom) => (cannonFodderGame.identify(rom).support === "supported" ? new CannonFodderTouch() : null),
};
