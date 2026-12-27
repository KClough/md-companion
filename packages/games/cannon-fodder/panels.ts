// What the second screen shows of Cannon Fodder, read from work RAM a few times a second, and what
// a tap there does: the same hand as the taps on the picture (hand.ts), by the game's own buttons.
// It writes nothing to the game's memory. Pure.
import type { HeldInput, PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { cannonFodderGame } from "../catalogue/games.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { SentOnce, firstKey } from "../shared/sentonce.ts";
import type { Sent } from "../shared/sentonce.ts";
import { groundNumbers, landOf } from "./ground.ts";
import { clampPointer, inPhase, inPlay, leader, mouse, pointerFor, status, things, vehicleWord, view } from "./phase.ts";
import type { Heavy, Kind, PhaseStatus, Place } from "./phase.ts";
import { handOf } from "./hand.ts";
import type { Hand } from "./hand.ts";
import { arm, armedFor, orderFor } from "./touch.ts";

export interface Mark {
  kind: Kind;
  x: number;
  y: number;
  /** What a vehicle is, in a word. */
  word?: string;
}
export interface PhaseView extends PhaseStatus {
  view: Place;
  leader: Place | null;
  marks: Mark[];
  /** What the next tap throws. */
  armed: Heavy | null;
}
export interface Ground {
  /** Another number whenever the ground changed. */
  key: number;
  columns: number;
  rows: number;
  colours: number[];
  /** For each square the number of its picture (two bytes, the high one first), and the pictures, as base64. */
  squares: string;
  pictures: string;
}
export interface CannonFodderViews {
  /** Null outside a phase. */
  phase: PhaseView | null;
  /** The whole of it when it is new or was asked for, otherwise only its key (shared/sentonce.ts). */
  ground: Sent<Ground> | null;
}

export function phaseView(ram: Uint8Array): PhaseView | null {
  if (!inPhase(ram)) return null;
  return {
    ...status(ram),
    view: view(ram),
    leader: leader(ram),
    marks: things(ram).map(({ kind, type, x, y, up }) => ({
      kind,
      x,
      y: y - up,
      ...(kind === "vehicle" || kind === "enemyVehicle" ? { word: vehicleWord(type) } : {}),
    })),
    armed: armedFor(ram),
  };
}

export class CannonFodderLogic implements PanelLogic<CannonFodderViews> {
  private readonly rom: Uint8Array | null;
  private ground: Ground | null = null;
  private numbers: Uint16Array | null = null;
  private readonly once = new SentOnce<Ground>();
  private ram: Uint8Array | null = null;
  private hand: Hand | null = null;
  constructor(rom: Uint8Array | null) {
    this.rom = rom && cannonFodderGame.identify(rom).support === "supported" ? rom : null;
  }
  observe(ram: Uint8Array): CannonFodderViews {
    const phase = this.rom && phaseView(ram);
    const numbers = phase && groundNumbers(ram);
    if (!phase || !numbers || !this.rom) return { phase: null, ground: null };
    // The ground is unpacked only when one of these numbers has changed since the last look.
    const was = this.numbers;
    if (!this.ground || was?.length !== numbers.length || numbers.some((n, i) => n !== was[i])) {
      const land = landOf(ram, this.rom);
      if (!land) return { phase: null, ground: null };
      this.numbers = numbers;
      this.ground = {
        key: (this.ground?.key ?? firstKey()) + 1,
        columns: land.columns,
        rows: land.rows,
        colours: land.colours,
        squares: bytesToBase64(land.squares),
        pictures: bytesToBase64(land.pictures),
      };
    }
    return { phase, ground: this.once.part(this.ground) };
  }
  /** A tap on the panel: `arm` a grenade or a rocket for the next tap, or `at` a place of the map. */
  act(action: unknown): void {
    if (this.once.asked(action)) return;
    const { ram, hand } = this;
    if (!ram || !hand || !inPlay(ram) || mouse(ram) || typeof action !== "object" || action === null) return;
    const a = action as { arm?: unknown; at?: { x?: unknown; y?: unknown } };
    if (a.arm === "grenade" || a.arm === "rocket") {
      arm(ram, a.arm);
      if (armedFor(ram)) this.ask(hand, { kind: "ready", what: a.arm });
    } else if (a.at && Number.isFinite(a.at.x) && Number.isFinite(a.at.y)) {
      const at = { x: Number(a.at.x), y: Number(a.at.y) };
      const there = pointerFor(ram, at),
        near = clampPointer(there);
      // Out of the game's picture nothing can be shot at: the squad goes towards it.
      const seen = Math.abs(near.x - there.x) + Math.abs(near.y - there.y) < 24;
      this.ask(hand, seen ? orderFor(ram, at, armedFor(ram)) : { kind: "go", ...at });
      if (seen) arm(ram, null);
    }
  }
  private ask(hand: Hand, order: Parameters<Hand["ask"]>[0]): void {
    hand.driver = this;
    hand.ask(order);
  }
  pad(ram: Uint8Array, held: HeldInput): number {
    if (!this.rom) return 0;
    this.ram = ram;
    this.hand = handOf(ram);
    return this.hand.driver === this ? this.hand.pad(ram, held) : 0;
  }
}
export const openPanels = (setup: PanelSetup): CannonFodderLogic => new CannonFodderLogic(setup.rom);
