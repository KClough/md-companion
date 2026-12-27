// What the Map page shows: the whole level in the game's own art, the player's place, how many penguins are still to be
// freed and, once asked for, where they are and where every way out leads. Outside the factory: every door, what is
// behind it and whether it is finished, open or still shut. All of it from work RAM and the cartridge; nothing is written.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { levelCell, levelNumber, levelSize, levelUp, PLAYER_H, PLAYER_W, PLAYER_X, PLAYER_Y, sameCode, turnedOver } from "./level.ts";
import { LOOSE, LOOSE_COUNT, LOOSE_SIZE } from "./sprites.ts";

/** Where each level's description begins ($703C): its size, then runs of a step and what stands there ($78CA). */
const LEVELS = 0x43f78;
const END = 0x454e4421;
/** Not 0 for every level the player has left by a way out ($37C8). */
const LEFT = 0xb300;
/** Penguins still to be freed; the ways out open at 0 ($3790). */
const PENGUINS = 0xb4a6;
/** What still sleeps, and what is awake ($6452). */
const ASLEEP = 0xb4f6;
const AWAKE = 0x9c36;
const PENGUIN = 0xf000;

export type Kind = "on" | "out" | "side" | "again" | "penguin";
export interface Spot {
  /** In pixels of the picture of the level. */
  x: number;
  y: number;
  kind: Kind;
  /** The way out is shut while there are penguins to free. */
  waits: boolean;
}

/** Rooms with no way out but the one back to where the player came from. */
const SIDE_ROOMS = [0x16, 0x1f, 0x22, 0x23, 0x24, 0x2f, 0x35, 0x38, 0x47, 0x4c];
const BACK = 0xfe;

/** Every way out of a level as the cartridge has it: block across and down, and where it goes. From $FF00 on it waits for the penguins. */
export function waysOut(rom: Uint8Array, level: number): { x: number; y: number; to: number }[] {
  let at = u32(rom, LEVELS + level * 4);
  const across = u16(rom, at);
  const found: { x: number; y: number; to: number }[] = [];
  at += 4;
  for (let place = 0; u32(rom, at) !== END && at < rom.length - 5; at += 2) {
    const step = rom[at++];
    if (step === 0xff) {
      place += u16(rom, at);
      at += 2;
    } else place += step;
    const what = u16(rom, at);
    if (what >= 0xfe00 && what !== 0xffff) found.push({ x: place % across, y: (place / across) | 0, to: what });
  }
  return found;
}

export interface Door {
  /** Counted as the doors open; G for a guardian's. */
  mark: string;
  name: string;
  x: number;
  y: number;
  is: "done" | "open" | "shut";
}
/** The doors of the factory in the order they open: the first level behind each, what it is about, and the one to finish first ($7A46). */
const DOORS: readonly [level: number, name: string, after: number][] = [
  [0x01, "Sports", 0],
  [0x0c, "Teddy bears", 0],
  [0x10, "Guardian", 0x0c],
  [0x13, "Cakes and sweets", 0x10],
  [0x1c, "Toy trains", 0x10],
  [0x2b, "Guardian", 0x1c],
  [0x30, "Bath time", 0x2b],
  [0x05, "Toy cars", 0x2b],
  [0x11, "Guardian", 0x30],
  [0x25, "Building bricks", 0x11],
  [0x39, "Music", 0x25],
  [0x12, "Guardian", 0x39],
  [0x41, "Circus", 0x12],
  [0x2e, "Last guardian", 0x41],
];
/** A door nothing points to. It is always open, once. */
const HIDDEN_DOOR = 0x40;

/** The part of a level the picture holds, across: outside the factory without the bare snow on both sides, so that the doors come out larger. */
function part(level: number, across: number): { left: number; width: number } {
  return level === 0 ? { left: 256, width: 1696 } : { left: 0, width: across * 16 };
}

export interface Place {
  level: number;
  /** The player's middle, in pixels of the picture of the level. */
  x: number;
  y: number;
  penguins: number;
  /** Penguins and ways out. */
  spots: Spot[];
  /** Outside the factory only. */
  doors: Door[];
}

export function doors(rom: Uint8Array, ram: Uint8Array): Door[] {
  const places = waysOut(rom, 0);
  let count = 0;
  const all: Door[] = [];
  for (const [level, name, after] of DOORS) {
    const at = places.find((w) => (w.to & 0xff) === level);
    if (!at) continue;
    const mark = name.endsWith("uardian") ? "G" : String(++count);
    const is = ram[LEFT + level] ? "done" : after === 0 || ram[LEFT + after] ? "open" : "shut";
    all.push({ mark, name, x: at.x * 16 + 8 - part(0, 0).left, y: at.y * 16 + 8, is });
  }
  return all;
}

export function place(rom: Uint8Array, ram: Uint8Array): Place | null {
  const size = sameCode(rom) ? levelSize(ram) : null;
  const level = levelNumber(ram);
  if (!size || level >= 0x50) return null;
  const spots: Spot[] = [];
  const add = (x: number, y: number, kind: Kind, waits = false): void => {
    // A way out may be some blocks wide.
    if (kind !== "penguin" && spots.some((s) => s.kind === kind && Math.abs(s.x - x) <= 16 && Math.abs(s.y - y) <= 16)) return;
    spots.push({ x, y, kind, waits });
  };
  const penguins = u16(ram, PENGUINS);
  for (const { x, y, to } of waysOut(rom, level)) {
    const next = to & 0xff;
    if (level === 0 ? next !== HIDDEN_DOOR || ram[LEFT + next] : to >= 0xff00 && next !== 0 && next !== BACK && ram[LEFT + next]) continue;
    const kind =
      level === 0 ? "side" : next === level ? "again" : next === 0 ? "out" : next === BACK || SIDE_ROOMS.includes(next) ? "side" : "on";
    add(x * 16 + 8, y * 16 + 8, next === BACK ? "again" : kind, to >= 0xff00 && penguins > 0);
  }
  for (let at = ASLEEP, n = 0; n < 84 && !(ram[at] & 0x80); n++, at += 6)
    if (u16(ram, at + 4) === PENGUIN) add(u16(ram, at) + 8, u16(ram, at + 2) + 8, "penguin");
  for (let at = AWAKE, n = 0; n < 32; n++, at += 44)
    if (ram[at + 1] === 0 && ram[at + 0x14] === 0 && !(ram[at + 11] & 0x80)) add(u16(ram, at + 2) + 16, u16(ram, at + 6) + 16, "penguin");
  const over = turnedOver(ram);
  const turn = (y: number): number => (over ? size[1] * 16 - y : y);
  const { left, width } = part(level, size[0]);
  for (const s of spots) {
    s.x -= left;
    s.y = turn(s.y);
  }
  return {
    level,
    x: Math.max(level === 0 ? 48 : 0, Math.min(width, u16(ram, PLAYER_X) + (u16(ram, PLAYER_W) >> 1) - left)),
    y: turn(u16(ram, PLAYER_Y) + (u16(ram, PLAYER_H) >> 1)),
    penguins,
    spots,
    doors: level === 0 ? doors(rom, ram) : [],
  };
}

/** The memory with every piece of the level that has come loose back in its place ($8F84). */
function whole(ram: Uint8Array): Uint8Array {
  const copy = ram.slice();
  const across = u16(ram, 0xb496);
  for (let n = 0, at = LOOSE; n < LOOSE_COUNT; n++, at += LOOSE_SIZE) {
    const what = u16(ram, at);
    const home = u32(ram, at + 0x1a) & 0xffff;
    if (what === 0 || what >= 0xe000 || home === 0) continue;
    const first = ((u16(ram, home + 2) >> 4) + 1) * across + (u16(ram, home) >> 4);
    const shape = ram[at + 0x1f];
    for (let i = 0; i < (shape === 1 ? 8 : 4); i++) {
      const word = u16(ram, at + 10 + i * 2);
      if (word === 0) break;
      const to = (first + (shape === 1 ? i : shape === 2 ? i * across : (i & 1) + (i >> 1) * across)) * 2;
      if (to >= 0x8000) break;
      copy[to] = word >> 8;
      copy[to + 1] = word & 0xff;
    }
  }
  return copy;
}

const areaKey = (level: number): string => "level " + level;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  let still: Uint8Array = machine.ram;
  return artMapWatch({
    areaSize: (_rom, ram) => {
      const size = levelSize(ram);
      return size && [part(levelNumber(ram), size[0]).width, size[1] * 16];
    },
    areaKey: (_rom, ram) => areaKey(levelNumber(ram)),
    inPlay: (m) => sameCode(m.rom) && levelUp(m) && levelNumber(m.ram) < 0x50,
    prepare: (m) => {
      still = whole(m.ram);
      return true;
    },
    // The ground alone: what is behind it repeats and moves at a speed of its own. One entry for both planes.
    cell: (rom, _ram, _layer, x, y) => levelCell(rom, still, x + part(levelNumber(still), 0).left / 8, y),
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the level's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked for the penguins and the ways out. */
  show: boolean;
}
/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "ways-out-shown";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<MapView> {
  let at: Place | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let show = false;
  let asked = false;
  void store
    .get(SHOW_KEY)
    .then((bytes) => {
      if (!asked) show = bytes?.[0] === 1;
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const to = (action as Partial<SwitchShow> | null)?.show;
      if (typeof to !== "boolean") return;
      asked = true;
      show = to;
      void store.set(SHOW_KEY, Uint8Array.of(to ? 1 : 0)).catch(() => {});
    },
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram) at = place(rom, ram);
      for (const e of events) {
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key : "";
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        built = e.fields.areaKey;
        art = picture.key;
        rememberArtPicture(art, picture.bytes);
        void store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (art === picture.key) stored = picture.key;
          })
          .catch(() => {});
      }
    },
    views() {
      const key = at && scene === built && built === areaKey(at.level) ? art : "";
      return { at, art: key, stored: key !== "" && stored === key, show };
    },
  };
}
