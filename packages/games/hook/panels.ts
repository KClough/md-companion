// What the Map page shows: the room the player is in, in the game's own art, with their place; how long they can still
// fly and how far that carries; and, once asked for, where the level ends, where Tinker Bell waits, what lies about and
// which part of a cave a door leads to. All of it from work RAM and the cartridge; nothing is written.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { FLYING } from "./buttons.ts";
import {
  chipReady,
  isCave,
  levelCell,
  levelNumber,
  LEVELS,
  type Part,
  PLAYER_X,
  PLAYER_Y,
  ROOM,
  room,
  sameCode,
  TAKEN,
  things,
} from "./level.ts";

/** What the player does, and how fast across and down, in 256ths of a pixel a frame ($1A4A). */
const DOES = 0x8aa3;
const FLIES = 6;
const SPEED = 0x8764;
const FALL = 0x87e4;
/** The most the FLY bar holds, in frames ($149B0). */
export const FULL = 0x180;
/** Not 0 for each of the 64 things in play, and the place each has in the room's list. */
const USED = 0x8862;
const FROM = 0x8722;
/** The levels a game has. */
export const LEVEL_COUNT = LEVELS;
/** The level's colours as they are when it is light ($752E); some caves go dark. */
const COLOURS = 0x81a2;

/** What the lists call the things a player looks for. */
const ITEM = 0x4f;
const TINKER_BELL = 0x0f;
const DOOR = 0x48;
/** The Lost Boys who wait where a level ends, the line that ends the fifth level, and the last fight in the ship. */
const FRIENDS = 0x0a;
const LINE = 0x4e;
const FIGHT = 0x60;
/** The end line is a stretch of the level's top page, not the thing's own place ($1A0F8). */
const LINE_END = { x: 0x71c, y: 0x80 };
/** Parts of the levels made of rooms, each room's description with its place on the map ($6F66). */
const ROOMS = 0x7774;
const DESCRIPTIONS = 0x20acc;
const COUNTS: Record<number, number> = { 8: 14, 9: 19 };

export type Kind = "end" | "bell" | "door" | "power" | "allPower" | "morePower" | "sword" | "life" | "lives" | "points";
const ITEMS: Partial<Record<number, Kind>> = { 0: "allPower", 1: "power", 2: "morePower", 3: "sword", 4: "life", 5: "lives", 9: "points" };

export interface Spot {
  /** In pixels of the picture of the room. */
  x: number;
  y: number;
  kind: Kind;
  /** For a door: the letter of the part it leads to. */
  to?: string;
}

export interface Place {
  /** From 1. */
  level: number;
  /** The letter of the part of a cave, or "". */
  part: string;
  key: string;
  /** The player's middle, in pixels of the picture of the room. */
  x: number;
  y: number;
  /** Frames of flying left, and how far they carry across and up or down with the run held. */
  frames: number;
  across: number;
  down: number;
  spots: Spot[];
}

/** How far so many frames carry from a speed: the run adds a sixteenth of a pixel a frame, up to two pixels ($1B2E). */
export function carries(frames: number, speed: number): number {
  let far = 0;
  for (let v = speed; frames > 0; frames--) {
    v = Math.min(0x200, v + 0x10);
    far += v;
  }
  return far >> 8;
}

/** The part of the map a room of a cave has, as two words, and the letter it gets: in the order the doors first number them. */
function partOf(rom: Uint8Array, level: number, place: number): string {
  const seen: string[] = [];
  for (let n = 0; n <= Math.max(place, COUNTS[level] - 1); n++) {
    const at = DESCRIPTIONS + rom[u32(rom, ROOMS + level * 4) + n] * 64;
    const bounds = u16(rom, at + 6) + "/" + u16(rom, at + 8);
    if (!seen.includes(bounds)) seen.push(bounds);
    if (n === place) return String.fromCharCode(65 + seen.indexOf(bounds));
  }
  return "";
}

function spots(rom: Uint8Array, ram: Uint8Array, level: number, part: Part): Spot[] {
  const found: Spot[] = [];
  const add = (x: number, y: number, kind: Kind, to?: string): void => {
    if (x < part.left || x >= part.right || y < part.top || y >= part.bottom) return;
    found.push({ x: x - part.left, y: y - part.top, kind, ...(to ? { to } : {}) });
  };
  const inPlay = new Set<number>();
  for (let n = 16; n < 64; n++) if (ram[USED + n]) inPlay.add(ram[FROM + n]);
  const friends: [number, number][] = [];
  for (const t of things(rom, level, ram[ROOM])) {
    if (t.kind === FRIENDS) friends.push([t.x, t.y]);
    else if (t.kind === LINE) add(LINE_END.x, LINE_END.y, "end");
    else if (t.kind === FIGHT) add(t.x, t.y - 24, "end");
    else if (t.kind === TINKER_BELL) add(t.x, t.y - 8, "bell");
    else if (t.kind === DOOR && COUNTS[level]) add(t.x, t.y - 16, "door", partOf(rom, level, t.value));
    else if (t.kind === ITEM) {
      const kind = ITEMS[t.value];
      // Out of the list and not in play: the player has it.
      if (kind && (ram[TAKEN + t.index] === 0 || inPlay.has(t.index))) add(t.x, t.y - 8, kind);
    }
  }
  if (friends.length) add(friends[friends.length >> 1][0], friends[0][1] - 24, "end");
  return found;
}

const areaKey = (level: number, part: Part): string => `level ${level}: ${part.left}-${part.right}, ${part.top}-${part.bottom}`;

export function place(rom: Uint8Array, ram: Uint8Array): Place | null {
  const part = sameCode(rom) ? room(ram) : null;
  const level = levelNumber(ram);
  if (!part || level >= LEVELS) return null;
  const frames = Math.min(FULL, u16(ram, FLYING));
  const flies = ram[DOES] === FLIES;
  return {
    level: level + 1,
    part: isCave(ram) ? partOf(rom, level, ram[ROOM]) : "",
    key: areaKey(level, part),
    x: Math.max(0, Math.min(part.right - part.left, u16(ram, PLAYER_X) - part.left)),
    y: Math.max(0, Math.min(part.bottom - part.top, u16(ram, PLAYER_Y) - 20 - part.top)),
    frames,
    across: carries(frames, flies ? u16(ram, SPEED) : 0x100),
    down: carries(frames, flies ? u16(ram, FALL) : 0x100),
    spots: spots(rom, ram, level, part),
  };
}

/** The ground has its own colours: no fade, and not one of the caves' dark stretches. */
function light({ ram, vdp }: Genesis): boolean {
  let same = 0;
  for (let n = 1; n < 16; n++) if (vdp.cram[n] === u16(ram, COLOURS + n * 2)) same++;
  return same >= 12;
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  return artMapWatch({
    areaSize: (_rom, ram) => {
      const part = room(ram);
      return part && [part.right - part.left, part.bottom - part.top];
    },
    areaKey: (_rom, ram) => {
      const part = room(ram);
      return part ? areaKey(levelNumber(ram), part) : "";
    },
    inPlay: (m) => sameCode(m.rom) && room(m.ram) !== null && levelNumber(m.ram) < LEVELS && chipReady(m) && light(m),
    // The colours that some levels turn round are not the ground's first ones.
    settleSum: (cram) => cram.subarray(1, 16).reduce((sum, c) => sum + (c >> 8) + ((c >> 4) & 15) + (c & 15), 0),
    // The ground alone: what is behind it repeats and moves at a speed of its own. One entry for both planes.
    cell: (_rom, ram, _layer, x, y) => {
      const part = room(ram);
      return part ? levelCell(ram, 0, x + part.left / 8, y + part.top / 8) : 0;
    },
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the room's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked for the way out and what lies about. */
  show: boolean;
}
/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "way-out-shown";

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
        // In a dark stretch of a cave the last picture stays.
        if (e.kind === ART_SCENE_EVENT && e.fields.on === "1") scene = e.fields.key;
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
      const key = at && scene === built && built === at.key ? art : "";
      return { at, art: key, stored: key !== "" && stored === key, show };
    },
  };
}
