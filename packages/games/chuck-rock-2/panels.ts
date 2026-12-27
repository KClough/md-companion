// What the Map page shows: the ground of the whole stage in the game's own tiles, and Chuck Junior's place on it. All
// of it is read from work RAM and video memory.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { EDGE, Layers, s16, word } from "./map.ts";
import { CAMERA_X, CAMERA_Y, sameCode } from "./sprites.ts";
import { DARK, FAR_SHIFT } from "./wideview.ts";

const WORLD = 0x048a;
const STAGE = 0x048c;
/** Chuck Junior, counted from the first corner of what the game keeps round the camera. */
const PLAYER_X = 0x0c94;
const PLAYER_Y = 0x0c98;
/** Not zero from the first stage's start until the title. */
const PLAYING = 0x0b74;
/** The first routine of every turn of the main loop ($2A00A): it runs in a stage and nowhere else. */
const TURN = 0x2a00a;
/** Turns can take several frames; after more than this the stage is over. */
const LATE = 10;

export interface Place {
  world: number;
  stage: number;
  /** The middle of Chuck Junior, and the console's picture, in pixels of the stage. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  /** The cave where the game shows only what is round Chuck Junior. */
  dark: boolean;
}

export function place(ram: Uint8Array): Place | null {
  if (word(ram, PLAYING) !== 1) return null;
  const [screenX, screenY] = [word(ram, CAMERA_X), s16(word(ram, CAMERA_Y))];
  return {
    world: word(ram, WORLD),
    stage: word(ram, STAGE),
    x: s16(word(ram, PLAYER_X)) + (screenX & ~15) - EDGE * 16 + 16,
    y: s16(word(ram, PLAYER_Y)) + (screenY & ~15) - EDGE * 16 + 16,
    screenX,
    screenY,
    dark: s16(word(ram, FAR_SHIFT)) === DARK,
  };
}

const key = (world: number, stage: number): string => `stage ${world}-${stage}`;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const layers = new Layers(machine.ram, machine.rom);
  let turn = -LATE;
  machine.onExec(TURN, () => {
    turn = machine.frame;
  });
  return artMapWatch({
    areaSize: () => (layers.measure() ? [layers.width, layers.height] : null),
    areaKey: (_rom, ram) => key(word(ram, WORLD), word(ram, STAGE)),
    inPlay: (m) => sameCode(m.rom) && word(m.ram, PLAYING) === 1 && Math.abs(m.frame - turn) < LATE,
    // The ground alone: what is behind it moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (_rom, _ram, _layer, x, y) => layers.ground(x, y),
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player asked for the map of the dark cave. */
  lit: boolean;
}

/** What the switch in the dark cave asks for. */
export interface SwitchLit {
  lit: boolean;
}
/** The switch as the player left it, one byte. */
export const LIT_KEY = "cave-lit";

export function observer(store: PanelStore): PageObserver<MapView> {
  let at: Place | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let lit = false;
  let asked = false;
  void store
    .get(LIT_KEY)
    .then((bytes) => {
      if (!asked) lit = bytes?.[0] === 1;
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const to = (action as Partial<SwitchLit> | null)?.lit;
      if (typeof to !== "boolean") return;
      asked = true;
      lit = to;
      void store.set(LIT_KEY, Uint8Array.of(to ? 1 : 0)).catch(() => {});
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
      const shown = at && scene === built && built === key(at.world, at.stage) ? art : "";
      return { at, art: shown, stored: shown !== "" && stored === shown, lit };
    },
  };
}
