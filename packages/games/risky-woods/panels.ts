// What the Map page shows: the ground of the whole stage in the game's own tiles, and the player's place on it. All
// of it is read from work RAM and video memory. The other things of the stage are not shown.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { FIELD, foreground, mapEnd, readStage, word, type Stage } from "./map.ts";

/** The address of the player's record: x at +0 counted along the stage, y at +4 down the picture, at the head. */
const PLAYER = 0x1106;
/** From the record's y down to the middle of the figure. */
const BODY = 28;

const s16 = (v: number): number => (v << 16) >> 16;
const blank = (): Stage => ({ number: 0, width: 0, blocks: 0, tiles: 0, words: false });

export interface Place {
  /** The game's own number of the stage, 1 to 12. */
  stage: number;
  /** The player, and the left edge of the console's picture, in pixels of the stage. */
  x: number;
  y: number;
  screenX: number;
}

/** A stage under way, not the demo, which plays on the same maps. */
function playing(ram: Uint8Array, stage: Stage): boolean {
  return ram[0x1100] === 0xff && word(ram, 0x2596) === 0 && readStage(ram, stage) !== null;
}

export function place(ram: Uint8Array): Place | null {
  const stage = blank();
  if (!playing(ram, stage)) return null;
  const at = word(ram, PLAYER + 2);
  return { stage: stage.number, x: s16(word(ram, at)), y: s16(word(ram, at + 4)) + BODY, screenX: word(ram, 0x11d2) };
}

const key = (stage: number): string => `stage ${stage}`;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const stage = blank();
  return artMapWatch({
    // The part above the status bar: the rows below it are never shown.
    areaSize: (_rom, ram) => (readStage(ram, stage) ? [mapEnd(stage) * 8, FIELD] : null),
    areaKey: (_rom, ram) => key(word(ram, 0x14c4)),
    inPlay: (m) => playing(m.ram, stage),
    // The ground alone: the background moves at speeds of its own.
    cell: (_rom, ram, _layer, x, y) => foreground(ram, stage, x, y),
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
      const shown = at && scene === built && built === key(at.stage) ? art : "";
      return { at, art: shown, stored: shown !== "" && stored === shown };
    },
  };
}
