// The things beside the console's picture. The game lists what is up to 100 pixels past it, so most of the margins is
// drawn by its own list. Missing are the things it has not made yet (it makes one 50 pixels before the picture) and, in
// a very wide picture, those past the 100. Both are listed here, with their tiles from the cartridge.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16 } from "../shared/bytes.ts";
import { hidden, pieces, placed } from "./art.ts";
import { pixels } from "./map.ts";
import {
  AT_X,
  AT_Y,
  CAMERA_X,
  CAMERA_Y,
  FIRST_TILE,
  inLevel,
  LOOKS,
  LOOKS_2,
  NUMBER,
  PLACED,
  PLACED_SIZE,
  sameCode,
  SPRITES,
  THING_COUNT,
  THING_SIZE,
  THINGS,
  u16,
  u32,
} from "./memory.ts";
import { Waiting } from "./waiting.ts";

/** The game's sprite list for the next picture is finished, and it goes to the chip. */
const LISTED = 0x2826;
const SENT = 0x167c;
const MAX = 160;
const BANK_TILES = 0x800;
/** A thing in front of others has a smaller number here. */
const DEPTH = 0x25;
/** Nothing in the game is larger than this from its own place. */
const REACH = 112;

class List {
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
}

export class Things {
  /** Pixels wanted beside, above and under the console's picture. */
  left = 0;
  right = 0;
  top = 0;
  bottom = 0;
  shown = new List();
  /** Tiles from the cartridge, as video memory holds them. */
  readonly bank = new Uint8Array(BANK_TILES * 32);
  private making = new List();
  private readonly places = new Map<number, number>();
  private next = 0;
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;
  private readonly waiting: Waiting;

  constructor(machine: Genesis) {
    this.rom = machine.rom;
    this.ram = machine.ram;
    this.waiting = new Waiting(machine);
    if (!sameCode(machine.rom)) return;
    machine.onExec(LISTED, () => this.list());
    machine.onExec(SENT, () => {
      [this.shown, this.making] = [this.making, this.shown];
    });
  }

  /** After a jump to a saved moment. */
  forget(): void {
    this.waiting.forget();
    this.list();
    [this.shown, this.making] = [this.making, this.shown];
  }

  private list(): void {
    const { making, ram } = this;
    making.count = 0;
    if (this.left + this.right + this.top + this.bottom === 0 || !inLevel(ram)) return;
    const found: { thing: Uint8Array; at: number; x: number; y: number }[] = [];
    const look = (thing: Uint8Array, at: number): void => {
      if (u16(thing, at + LOOKS) & 0x20) return;
      const x = pixels(thing, at + AT_X) - s16(ram, CAMERA_X);
      const y = pixels(thing, at + AT_Y) - s16(ram, CAMERA_Y);
      if (x > -this.left - REACH && x < 320 + this.right + REACH && y > -this.top - REACH && y < 224 + this.bottom + REACH)
        found.push({ thing, at, x, y });
    };
    for (let i = 0, at = THINGS; i < THING_COUNT; i++, at += THING_SIZE) {
      if (!u16(ram, at)) continue;
      const x = pixels(ram, at + AT_X) - s16(ram, CAMERA_X);
      const y = pixels(ram, at + AT_Y) - s16(ram, CAMERA_Y);
      // The builder's own limits: inside them the game's list has it.
      if (x < -100 || x > 420 || y < -100 || y > 324) look(ram, at);
    }
    const west = s16(ram, CAMERA_X) - this.left - REACH;
    const north = s16(ram, CAMERA_Y) - this.top - REACH;
    const east = west + 320 + this.left + this.right + 2 * REACH;
    const south = north + 224 + this.top + this.bottom + 2 * REACH;
    for (let at = PLACED; at + PLACED_SIZE <= ram.length && u16(ram, at); at += PLACED_SIZE)
      for (const thing of this.waiting.near(at, west, north, east, south)) look(thing, 0);
    found.sort((a, b) => a.thing[a.at + DEPTH] - b.thing[b.at + DEPTH]);
    for (const f of found) this.add(making, f.thing, f.at, f.x, f.y);
  }

  private add(list: List, thing: Uint8Array, at: number, x: number, y: number): void {
    const looks = u16(thing, at + LOOKS);
    const looks2 = u16(thing, at + LOOKS_2);
    if (hidden(looks, looks2)) return;
    const all = pieces(this.rom, u32(thing, at + SPRITES) & 0xffffff);
    if (!all) return;
    for (const p of all) {
      if (list.count >= MAX) return;
      const [dx, dy] = placed(p, looks);
      const [px, py] = [x + dx, y + dy];
      if (px + 32 <= -this.left || px >= 320 + this.right || py + 32 <= -this.top || py >= 224 + this.bottom) continue;
      const word = ((((looks ^ looks2 ^ p.flips) & 0x9800) + p.look) & 0xf800) | this.tilesOf(p.from, p.tiles);
      // A size of $100 more says that the tile is in the bank.
      list.entries.set([px, py, p.size | 0x100, word], list.count++ * 4);
    }
  }

  private tilesOf(from: number, tiles: number): number {
    let at = this.places.get(from);
    if (at === undefined) {
      if (this.next + tiles > BANK_TILES) {
        this.next = 0;
        this.places.clear();
      }
      at = this.next;
      this.next += tiles;
      this.bank.set(this.rom.subarray(from, from + tiles * 32), at * 32);
      this.places.set(from, at);
    }
    return at;
  }
}

/** The number of a live thing in the list of what is placed, or -1. */
export const numberOf = (ram: Uint8Array, thing: number): number => s16(ram, thing + NUMBER);
export { FIRST_TILE };
