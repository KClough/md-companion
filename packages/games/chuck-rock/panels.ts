// What the Map page shows: the ground of the whole stage in the game's own tiles, and Chuck's place on it. All of it
// is read from work RAM and video memory.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { Layers, s16, STAGE_HEIGHT, word } from "./map.ts";
import { CAMERA_X, CAMERA_Y, sameCode } from "./sprites.ts";
import { groundShown } from "./wideview.ts";

const WORLD = 0x05ba;
const STAGE = 0x05bc;
/** Not zero in a guardian's place, which is one screen. */
const GUARDIAN = 0x05be;
/** Chuck, counted from the first corner of what the game keeps round the camera. */
const PLAYER_X = 0x0680;
const PLAYER_Y = 0x0684;
/** From there to the middle of Chuck, less the border of seven blocks. */
const OFFSET = 32 - 112;

export interface Place {
  /** The key of the stage's picture. */
  stage: string;
  /** The middle of Chuck, and the console's picture, in pixels of the stage. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}

const key = (ram: Uint8Array): string => `stage ${word(ram, WORLD)}-${word(ram, STAGE)}`;

/** Where Chuck is; it means something only while the stage's picture is on the screen. */
export function place(ram: Uint8Array): Place {
  const [screenX, screenY] = [word(ram, CAMERA_X), word(ram, CAMERA_Y)];
  return {
    stage: key(ram),
    x: s16(word(ram, PLAYER_X)) + (screenX & ~15) + OFFSET,
    y: s16(word(ram, PLAYER_Y)) + (screenY & ~15) + OFFSET,
    screenX,
    screenY,
  };
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const layers = new Layers(machine.ram, machine.rom);
  return artMapWatch({
    areaSize: () => {
      const length = layers.measure();
      return length > 320 ? [length, STAGE_HEIGHT] : null;
    },
    areaKey: (_rom, ram) => key(ram),
    inPlay: (m) => sameCode(m.rom) && word(m.ram, GUARDIAN) === 0 && groundShown(m, layers),
    // The ground alone: what is behind it moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (_rom, _ram, _layer, x, y) => layers.ground(x, y),
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
}

export function observer(store: PanelStore): PageObserver<MapView> {
  let at: Place | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  return {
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
      const shown = at && scene === built && built === at.stage ? art : "";
      return { at: shown ? at : null, art: shown, stored: shown !== "" && stored === shown };
    },
  };
}
