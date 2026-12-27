// What the Map page shows: the ground of the whole stage in the game's own tiles, the player's place, and the doors
// of the last maze with where each comes out. All of it is read from work RAM and the cartridge.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { Layer, s16, word } from "./map.ts";
import { sameCode } from "./sprites.ts";
import { DOING } from "./wideview.ts";

const STAGE = 0xff20;
const PLAYER_X = 0xc010;
const PLAYER_Y = 0xc014;
const CAMERA_X = 0xe090;
const CAMERA_Y = 0xe0b0;
/** The stage with the doors, counted from 0, and their table: nine words a door, four doors a room. */
export const MAZE = 22;
const DOORS = 0x3bb26;
const ROOMS = 8;
/** The room that ends the stage: it has no door, and one door leads to it. */
const LAST_ROOM = 8;

export interface Door {
  /** The door's top left corner, in pixels of the stage. It is 48 wide and 64 high. */
  x: number;
  y: number;
  /** Where the player comes out. */
  toX: number;
  toY: number;
  /** Counts the doors of its room, from 0. */
  nth: number;
  /** The door to the end of the stage. */
  out: boolean;
}

/** The doors of the last maze, from the cartridge. */
export function doors(rom: Uint8Array): Door[] {
  if (!sameCode(rom)) return [];
  const at = (a: number): number => (rom[a] << 8) | rom[a + 1];
  const list: Door[] = [];
  for (let i = 0; i < ROOMS * 4; i++) {
    const a = DOORS + i * 18;
    const room = at(a + 4);
    if (room <= LAST_ROOM) list.push({ x: at(a), y: at(a + 2), toX: at(a + 6), toY: at(a + 8), nth: i & 3, out: room === LAST_ROOM });
  }
  return list;
}

export interface Place {
  /** Counted from 0: three to a district. */
  stage: number;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}

export function place(ram: Uint8Array): Place | null {
  if (word(ram, DOING) !== 2) return null;
  const at = (a: number): number => s16(word(ram, a));
  return { stage: word(ram, STAGE), x: at(PLAYER_X), y: at(PLAYER_Y), screenX: at(CAMERA_X), screenY: at(CAMERA_Y) };
}

/** The doors the player sees on the console's picture. */
export function inView(all: readonly Door[], at: Place): Door[] {
  return all.filter((d) => d.x + 48 > at.screenX && d.x < at.screenX + 320 && d.y + 64 > at.screenY && d.y < at.screenY + 224);
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const ground = new Layer(machine.ram, 0);
  return artMapWatch({
    areaSize: () => {
      ground.read();
      return ground.width && ground.height ? [ground.width * 8, ground.height * 8] : null;
    },
    areaKey: (_rom, ram) => "stage " + word(ram, STAGE),
    inPlay: (m) => sameCode(m.rom) && word(m.ram, DOING) === 2 && (m.vdp.reg[1] & 0x40) !== 0 && word(m.ram, STAGE) < 24,
    // The ground alone: what is behind it moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (_rom, _ram, _layer, x, y) => ground.entry(x, y),
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** Only in the last maze. */
  doors: Door[];
  /** The player asked to see where the doors lead. */
  lead: boolean;
}

/** What the switch under the maze asks for. */
export interface SwitchLead {
  lead: boolean;
}
/** The switch as the player left it, one byte. */
export const LEAD_KEY = "doors-lead";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<MapView> {
  const maze = doors(rom);
  let at: Place | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let lead = false;
  let asked = false;
  void store
    .get(LEAD_KEY)
    .then((bytes) => {
      if (!asked) lead = bytes?.[0] === 1;
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const to = (action as Partial<SwitchLead> | null)?.lead;
      if (typeof to !== "boolean") return;
      asked = true;
      lead = to;
      void store.set(LEAD_KEY, Uint8Array.of(to ? 1 : 0)).catch(() => {});
    },
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram) at = place(ram);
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
      const key = at && scene === built && built === "stage " + at.stage ? art : "";
      return { at, art: key, stored: key !== "" && stored === key, doors: at?.stage === MAZE ? maze : [], lead };
    },
  };
}
