// What the pages show: how many notes this world still asks for and what they are, the spells left, and the part of the
// world as a map. The game counts no notes while you play: at the end of a world it takes the score, and every 2,000 of
// it (20,000 as the screen shows it) is a note. All of it from work RAM and the cartridge; nothing is written.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import {
  CAMERA_X,
  CAMERA_Y,
  GOES,
  isTall,
  PART,
  PARTS,
  partSize,
  partUp,
  planeCell,
  PLAYER_H,
  PLAYER_W,
  PLAYER_X,
  PLAYER_Y,
  sameCode,
  WORLD,
  WORLDS,
} from "./level.ts";
import { bringer, DOOR, type How, NOTE, STONE, things } from "./things.ts";

/** The score in tens, and how often it has gone past 99,999 of them ($60BA). */
const SCORE = 0x856;
const SCORE_OVER = 0x2450;
/** Notes the game had counted when the last world was passed ($BDCE). */
const COUNTED = 0x245e;
/** 0 to 2: Easy, Normal, Hard. */
const DIFFICULTY = 0x744;
/** What the first world asks for at each, in the cartridge's picture of work RAM; every world asks for two more ($B92E). */
const ASKED = 0x7c000 + 0x244c;
const NOTE_SCORE = 2000;
/** More than this is never counted at the end of one world ($BE28). */
const MOST = 15;
const MAGIC = 0x836;
/** Where the doors of each world lead: ten bytes for each part, six for each door ($4DFA). */
const DOORS = 0x454;
/** A thing that is there but not drawn until the player stands on it ($5894, $54E8). */
const UNSEEN = 0x0f;

export interface Notes {
  world: number;
  have: number;
  need: number;
  /** Points, as the game's screen shows them, until there are enough. */
  toGo: number;
  difficulty: number;
  /** What every world asks for. */
  asks: number[];
  /** How many notes the blue one's points are. */
  blue: number;
}

export const asks = (rom: Uint8Array, world: number, difficulty: number): number => rom[ASKED + difficulty] + world * 2;

export function notes(rom: Uint8Array, ram: Uint8Array): Notes {
  const world = ram[WORLD];
  const difficulty = Math.min(2, ram[DIFFICULTY]);
  const score = ram[SCORE_OVER] * 100000 + u32(ram, SCORE);
  const need = asks(rom, world, difficulty);
  const counted = ram[COUNTED];
  return {
    world,
    have: Math.max(0, Math.min(MOST, Math.floor(score / NOTE_SCORE) - counted)),
    need,
    toGo: Math.max(0, (counted + need) * NOTE_SCORE - score) * 10,
    difficulty,
    asks: Array.from({ length: WORLDS }, (_, w) => asks(rom, w, difficulty)),
    blue: difficulty + 1,
  };
}

export type Kind = "end" | "part" | "bonus" | "note" | "hidden";
export interface Spot {
  /** In pixels of the picture of the part. */
  x: number;
  y: number;
  kind: Kind;
  /** The part a door leads to, counted from 1. */
  to: number;
  /** What brings a hidden note out. */
  by: { x: number; y: number; how: How } | null;
}

export interface Place {
  world: number;
  part: number;
  /** Parts of the world, the bonus room left out. */
  parts: number;
  /** The player's middle. */
  x: number;
  y: number;
  notes: Notes;
  magic: number;
  /** Doors and notes: shown once asked for. */
  spots: Spot[];
  /** Stones to stand on, by their left top corner; the unseen ones only once asked for. */
  stones: { x: number; y: number; unseen: boolean }[];
}

/** The part behind the door on this screen of the part under way, as the game looks it up; -1 where it has none. */
function doorTo(ram: Uint8Array, screen: number): number {
  const at = (u32(ram, DOORS + ram[WORLD] * 4) & 0xffff) + ram[PART] * 10;
  const list = u32(ram, at + 2) & 0xffff;
  for (let n = 0; n < ram[at]; n++) if (ram[list + n * 6] === screen) return ram[list + n * 6 + 1];
  return -1;
}

export function place(rom: Uint8Array, ram: Uint8Array): Place | null {
  const size = sameCode(rom) && ram[PART] !== GOES ? partSize(rom, ram) : null;
  if (!size) return null;
  const tall = isTall(ram);
  const last = ram[PARTS] - 1;
  const spots: Spot[] = [];
  const stones: Place["stones"] = [];
  const all = things(rom, ram);
  for (const t of all) {
    if (t.type === DOOR) {
      const to = doorTo(ram, Math.floor(tall ? t.y / 256 : t.x / 320));
      if (to >= 0) spots.push({ x: t.x + 12, y: t.y - 16, kind: to > last ? "end" : to === last ? "bonus" : "part", to: to + 1, by: null });
    } else if (t.type === NOTE && !t.gone) {
      const by = t.hidden ? bringer(rom, all, t) : null;
      spots.push({ x: t.x + 8, y: t.y - 8, kind: t.hidden ? "hidden" : "note", to: 0, by });
    } else if (t.type === STONE && !t.gone) stones.push({ x: t.x, y: t.y - 16, unseen: t.act === UNSEEN });
  }
  return {
    world: ram[WORLD],
    part: ram[PART],
    parts: last,
    x: Math.max(0, Math.min(size[0] * 8, u16(ram, CAMERA_X) + u16(ram, PLAYER_X) + (u16(ram, PLAYER_W) >> 1))),
    y: Math.max(0, Math.min(size[1] * 8, u16(ram, CAMERA_Y) + u16(ram, PLAYER_Y) - (u16(ram, PLAYER_H) >> 1))),
    notes: notes(rom, ram),
    magic: u16(ram, MAGIC),
    spots,
    stones,
  };
}

const areaKey = (world: number, part: number): string => `world ${world} part ${part}`;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  return artMapWatch({
    areaSize: (rom, ram) => {
      const size = partSize(rom, ram);
      return size && [size[0] * 8, size[1] * 8];
    },
    areaKey: (_rom, ram) => areaKey(ram[WORLD], ram[PART]),
    inPlay: (m) => sameCode(m.rom) && m.ram[PART] !== GOES && partUp(m),
    // The ground alone: what passes in front of it has a speed of its own. One entry for both planes.
    cell: (rom, ram, _layer, x, y) => planeCell(rom, ram, 0, x, y),
  })(machine, sink);
}

export interface View {
  at: Place | null;
  /** The key of the picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked for the notes, the doors and the unseen stones. */
  show: boolean;
}
/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "notes-shown";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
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
      // The old page stays while a part is loaded anew.
      if (ram && (ram[PART] !== GOES || ram[WORLD] >= WORLDS)) at = place(rom, ram);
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
      const key = at && scene === built && built === areaKey(at.world, at.part) ? art : "";
      return { at, art: key, stored: key !== "" && stored === key, show };
    },
  };
}
