// What the second screen shows of Lemmings, read from work RAM a few times a second, and what a tap
// there does: the same hand as the taps on the picture (hand.ts), by the game's own buttons. It
// writes nothing to the game's memory. Pure.
import type { HeldInput, PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { lemmingsGame } from "../catalogue/games.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { SentOnce, firstKey } from "../shared/sentonce.ts";
import type { Sent } from "../shared/sentonce.ts";
import { handOf } from "./hand.ts";
import type { Hand, Order } from "./hand.ts";
import { PLANES, PLANE_BYTES, VIEW_W, entrances, exits, groundColours, inLevel, lemmings, status, twoPlayers, view } from "./level.ts";
import type { LevelView } from "./picture.ts";

export interface Ground {
  /** Another number whenever the ground or its colours changed. */
  key: number;
  colours: number[];
  /** The three planes one after another, as base64. */
  b64: string;
}
export interface LemmingsViews {
  /** Null outside a one-player level. */
  level: LevelView | null;
  /** The whole of it when it is new or was asked for, otherwise only its key (shared/sentonce.ts). */
  ground: Sent<Ground> | null;
}

/** The planes of the ground one after another. */
export function planesOf(ram: Uint8Array): Uint8Array {
  const out = new Uint8Array(PLANES.length * PLANE_BYTES);
  for (const [i, at] of PLANES.entries()) out.set(ram.subarray(at, at + PLANE_BYTES), i * PLANE_BYTES);
  return out;
}

export function levelView(ram: Uint8Array): LevelView | null {
  if (!inLevel(ram) || twoPlayers(ram)) return null;
  const s = status(ram);
  const all = lemmings(ram);
  return {
    out: all.length,
    savedPercent: s.savedPercent,
    neededPercent: s.neededPercent,
    minutes: s.minutes,
    seconds: s.seconds,
    job: s.job,
    counts: s.counts,
    paused: s.paused,
    view: view(ram),
    lemmings: all.flatMap((one) => [one.x, one.y, one.fuse ? 2 : one.blocker ? 1 : 0]),
    ins: entrances(ram),
    outs: exits(ram),
  };
}

export class LemmingsLogic implements PanelLogic<LemmingsViews> {
  private readonly known: boolean;
  private planes: Uint8Array | null = null;
  private ground: Ground | null = null;
  private readonly once = new SentOnce<Ground>();
  private hand: Hand | null = null;
  constructor(rom: Uint8Array | null) {
    this.known = !!rom && lemmingsGame.identify(rom).support === "supported";
  }
  observe(ram: Uint8Array): LemmingsViews {
    const level = this.known ? levelView(ram) : null;
    if (!level) return { level: null, ground: null };
    const planes = planesOf(ram),
      colours = groundColours(ram);
    const was = this.planes;
    if (!this.ground || !was || planes.some((byte, i) => byte !== was[i]) || colours.some((c, i) => c !== this.ground!.colours[i])) {
      this.planes = planes;
      this.ground = { key: (this.ground?.key ?? firstKey()) + 1, colours, b64: bytesToBase64(planes) };
    }
    return { level, ground: this.once.part(this.ground) };
  }
  /** A tap on the panel: `job`, `pause`, or `look` with the level's x to bring to the middle. */
  act(action: unknown): void {
    if (this.once.asked(action)) return;
    if (!this.hand || typeof action !== "object" || action === null) return;
    const a = action as { job?: unknown; pause?: unknown; look?: unknown };
    let order: Order | null = null;
    if (typeof a.job === "number" && Number.isInteger(a.job) && a.job >= 0 && a.job < 8) order = { kind: "job", job: a.job };
    else if (typeof a.look === "number" && Number.isFinite(a.look)) order = { kind: "view", x: a.look - VIEW_W / 2 };
    else if (a.pause === true) order = { kind: "pause" };
    if (!order) return;
    this.hand.driver = this;
    this.hand.ask(order);
  }
  pad(ram: Uint8Array, held: HeldInput): number {
    if (!this.known) return 0;
    this.hand = handOf(ram);
    return this.hand.driver === this ? this.hand.pad(ram, held) : 0;
  }
}
export const openPanels = (setup: PanelSetup): LemmingsLogic => new LemmingsLogic(setup.rom);
