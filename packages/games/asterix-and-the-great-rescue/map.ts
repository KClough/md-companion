// What the Map page shows: the foreground of the whole stage in the game's own tiles, and Asterix or Obelix on it. All
// of it is read from work RAM and video memory.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { status } from "./status.ts";
import { areaCells, cellEntry, EU_DELTA, mapShown, playableRows, US_DELTA } from "./wideview.ts";

/** The player's place, with 112 pixels of padding as the game's objects have. */
const PLAYER_X = 0xac6c;
const PLAYER_Y = 0xac70;
const PADDING = 112;
/** From the height the game keeps (the top of the head) to the middle of the body. */
const TO_MIDDLE = 24;
const CAMERA_X = 0xab96;
const CAMERA_Y = 0xab9c;

export interface Place {
  /** The key of the room's picture. */
  room: string;
  /** The player, and the console's picture, in pixels of the room. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}

/** The two releases keep this at different places; the frame rate and timer words tell them apart, as for Status. */
const deltaOf = (ram: Uint8Array): number => (u16(ram, 0xabb2) === 60 ? US_DELTA : EU_DELTA);

function roomKey(ram: Uint8Array, delta: number): string {
  const world = delta ? 0xcab2 : 0xcc34;
  return `room ${u16(ram, world) + 1}-${u16(ram, world + 2) + 1}`;
}

export function place(ram: Uint8Array): Place | null {
  if (!status(ram)) return null;
  const delta = deltaOf(ram);
  return {
    room: roomKey(ram, delta),
    x: u16(ram, PLAYER_X + delta) - PADDING,
    y: u16(ram, PLAYER_Y + delta) - PADDING + TO_MIDDLE,
    screenX: u16(ram, CAMERA_X + delta),
    screenY: u16(ram, CAMERA_Y + delta),
  };
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  return artMapWatch({
    areaSize: (_rom, ram) => {
      const delta = deltaOf(ram);
      const [cells] = areaCells(ram, delta);
      return cells ? [cells * 8, playableRows(ram, delta) * 8] : null;
    },
    areaKey: (_rom, ram) => roomKey(ram, deltaOf(ram)),
    // A room of one screen and every other screen fail here, and get no map.
    inPlay: (m) => status(m.ram) !== null && mapShown(m, deltaOf(m.ram)),
    // The foreground alone: the background moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (rom, ram, _layer, x, y) => cellEntry(ram, rom, deltaOf(ram), 0, x, y),
  })(machine, sink);
}

export interface MapView {
  status: ReturnType<typeof status>;
  at: Place | null;
  /** The key of the room's picture, or "" while there is none. */
  art: string;
  stored: boolean;
}

export function observer(store: PanelStore): PageObserver<MapView> {
  let at: Place | null = null;
  let now: MapView["status"] = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  return {
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram) {
        at = place(ram);
        now = status(ram);
      }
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
      const shown = at && scene === built && built === at.room ? art : "";
      return { status: now, at, art: shown, stored: shown !== "" && stored === shown };
    },
  };
}
