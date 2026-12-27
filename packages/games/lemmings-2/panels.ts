// What the second screen shows of Lemmings 2, read from work RAM a few times a second, and what a
// tap there does: the same hand as the taps on the picture (hand.ts), by the game's own buttons. It
// writes nothing to the game's memory. Pure.
import type { HeldInput, PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { lemmings2Game } from "../catalogue/games.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { SentOnce, firstKey } from "../shared/sentonce.ts";
import type { Sent } from "../shared/sentonce.ts";
import { handOf } from "./hand.ts";
import type { Hand, Order } from "./hand.ts";
import {
  BLOCK_BYTES,
  BLOCK_H,
  BLOCK_W,
  VIEW_H,
  VIEW_W,
  colours,
  entrances,
  exits,
  inLevel,
  lemmings,
  mapShape,
  pictureOf,
  picturePlace,
  shownPart,
  status,
  view,
} from "./level.ts";
import type { LevelStatus, Place } from "./level.ts";

export interface LevelView extends LevelStatus {
  /** The level's place at the left and top of the game's picture. */
  view: Place;
  /** Two numbers a lemming: x and y of its feet. */
  lemmings: number[];
  ins: Place[];
  outs: Place[];
}
/** The level as the game would draw it: its blocks of 16 x 8 pixels, each picture sent once. */
export interface Ground {
  /** Another number whenever the ground or its colours changed. */
  key: number;
  /** The level's place at the picture's left and top. */
  x: number;
  y: number;
  columns: number;
  rows: number;
  colours: number[];
  /** For each block the number of its picture (two bytes, the high one first), and the pictures, as base64. */
  blocks: string;
  pictures: string;
}
export interface Lemmings2Views {
  /** Null outside a level. */
  level: LevelView | null;
  /** The whole of it when it is new or was asked for, otherwise only its key (shared/sentonce.ts). */
  ground: Sent<Ground> | null;
}

export function levelView(ram: Uint8Array): LevelView | null {
  if (!inLevel(ram)) return null;
  return {
    ...status(ram),
    view: view(ram),
    lemmings: lemmings(ram).flatMap((one) => [one.x, one.y]),
    ins: entrances(ram),
    outs: exits(ram),
  };
}

/** The ground's place, colours and block pictures, before they are encoded as `Ground`. */
interface Raw extends Omit<Ground, "key" | "blocks" | "pictures"> {
  /** For each block, the game's own number of its picture. */
  numbers: Uint16Array;
  /** The distinct picture numbers in the order they are met, and the bytes of those pictures one after another. */
  order: number[];
  pictures: Uint8Array;
}
/** The ground now, or `was` itself when nothing changed. Called at every look, so the pictures are gathered only on a change. */
function rawGround(ram: Uint8Array, rom: Uint8Array, was: Raw | null): Raw | null {
  const shape = mapShape(ram);
  if (!shape) return null;
  const part = shownPart(ram, shape);
  const place = { x: part.column * BLOCK_W, y: part.row * BLOCK_H, columns: part.columns, rows: part.rows, colours: colours(ram) };
  const numbers = new Uint16Array(part.columns * part.rows);
  for (let row = 0, at = 0; row < part.rows; row++)
    for (let column = 0; column < part.columns; column++, at++) numbers[at] = pictureOf(ram, shape, part.column + column, part.row + row);
  if (
    was &&
    was.x === place.x &&
    was.y === place.y &&
    was.columns === place.columns &&
    was.rows === place.rows &&
    was.colours.every((c, i) => c === place.colours[i]) &&
    was.numbers.every((n, i) => n === numbers[i]) &&
    samePictures(ram, rom, was)
  )
    return was;
  const order = [...new Set(numbers)];
  const pictures = new Uint8Array(order.length * BLOCK_BYTES);
  for (const [i, picture] of order.entries()) {
    const { from, at } = picturePlace(ram, rom, picture);
    pictures.set(from.subarray(at, at + BLOCK_BYTES), i * BLOCK_BYTES);
  }
  return { ...place, numbers, order, pictures };
}
/** True if the pictures still have the same bytes: the game can change a picture in work RAM without changing its number. */
function samePictures(ram: Uint8Array, rom: Uint8Array, was: Raw): boolean {
  for (let i = 0; i < was.order.length; i++) {
    const { from, at } = picturePlace(ram, rom, was.order[i]);
    for (let b = 0; b < BLOCK_BYTES; b++) if ((from[at + b] ?? 0) !== was.pictures[i * BLOCK_BYTES + b]) return false;
  }
  return true;
}
function groundOf({ numbers, order, pictures, ...place }: Raw, key: number): Ground {
  const at = new Map(order.map((picture, i) => [picture, i]));
  const blocks = new Uint8Array(numbers.length * 2);
  for (let i = 0; i < numbers.length; i++) {
    const number = at.get(numbers[i])!;
    blocks[i * 2] = number >> 8;
    blocks[i * 2 + 1] = number & 255;
  }
  return { key, ...place, blocks: bytesToBase64(blocks), pictures: bytesToBase64(pictures) };
}

export class Lemmings2Logic implements PanelLogic<Lemmings2Views> {
  private readonly rom: Uint8Array | null;
  private ground: Ground | null = null;
  private raw: Raw | null = null;
  private readonly once = new SentOnce<Ground>();
  private hand: Hand | null = null;
  constructor(rom: Uint8Array | null) {
    this.rom = rom && lemmings2Game.identify(rom).support === "supported" ? rom : null;
  }
  observe(ram: Uint8Array): Lemmings2Views {
    const level = this.rom && levelView(ram);
    const raw = level && this.rom && rawGround(ram, this.rom, this.raw);
    if (!level || !raw) return { level: null, ground: null };
    if (!this.ground || raw !== this.raw) this.ground = groundOf(raw, (this.ground?.key ?? firstKey()) + 1);
    this.raw = raw;
    return { level, ground: this.once.part(this.ground) };
  }
  /** A tap on the panel: `skill` (its place on the bar), `do` a sign of the bar, or `look` with the level's place to bring to the middle. */
  act(action: unknown): void {
    if (this.once.asked(action)) return;
    if (!this.hand || typeof action !== "object" || action === null) return;
    const a = action as { skill?: unknown; do?: unknown; look?: { x?: unknown; y?: unknown } };
    let order: Order | null = null;
    if (typeof a.skill === "number" && Number.isInteger(a.skill) && a.skill >= 0 && a.skill < 8) order = { kind: "skill", place: a.skill };
    else if (a.do === "pause" || a.do === "fast" || a.do === "fan") order = { kind: a.do };
    else if (a.look && Number.isFinite(a.look.x) && Number.isFinite(a.look.y))
      order = { kind: "view", x: Number(a.look.x) - VIEW_W / 2, y: Number(a.look.y) - VIEW_H / 2 };
    if (!order) return;
    this.hand.driver = this;
    this.hand.ask(order);
  }
  pad(ram: Uint8Array, held: HeldInput): number {
    if (!this.rom) return 0;
    this.hand = handOf(ram);
    return this.hand.driver === this ? this.hand.pad(ram, held) : 0;
  }
}
export const openPanels = (setup: PanelSetup): Lemmings2Logic => new Lemmings2Logic(setup.rom);
