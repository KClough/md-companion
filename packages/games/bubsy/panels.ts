// What the Map page shows: the ground of the whole chapter in the game's own tiles, where Bubsy is on it, the yarn still
// to get and the way out. All of it is read from work RAM and video memory.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { CAMERA_X, CAMERA_Y, CHAPTER, Ground, sameCode } from "./map.ts";
import { asleep } from "./resting.ts";
import { BEGIN } from "./sprites.ts";

/** Bubsy's feet, in the chapter. */
const PLAYER_X = 0x00;
const PLAYER_Y = 0x04;
/** The things' turns come every frame of play; after more frames than this without one the chapter is over or paused. */
const LATE = 10;
/** Kinds of things: up to this one every kind is yarn; and the sign at the chapter's end. */
const YARN = 0x19;
const WAY_OUT = 0x1e;

export interface Place {
  chapter: number;
  /** The middle of Bubsy, and the console's picture, in pixels of the chapter. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  /** Places of the yarn still to get, across and down in turn, and of the way out. */
  yarn: number[];
  out: number[];
}

export function place(ram: Uint8Array): Place | null {
  if (u16(ram, 0x2a2e) === 0) return null;
  const yarn: number[] = [];
  const out: number[] = [];
  asleep(ram, 0, 0x7f00, (_at, x, y, type) => {
    const kind = type >> 8;
    if (kind <= YARN) yarn.push(x, y);
    else if (kind === WAY_OUT) out.push(x, y);
  });
  return {
    chapter: u16(ram, CHAPTER),
    x: u16(ram, PLAYER_X),
    y: s16(ram, PLAYER_Y) - 20,
    screenX: u16(ram, CAMERA_X),
    screenY: u16(ram, CAMERA_Y),
    yarn,
    out,
  };
}

const key = (chapter: number): string => "chapter " + chapter;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (!sameCode(machine.rom)) return { afterFrame() {}, reset() {} };
  const ground = new Ground(machine.ram, machine.rom);
  let turn = -LATE;
  machine.onExec(BEGIN, () => {
    turn = machine.frame;
  });
  return artMapWatch({
    areaSize: () => (ground.read() ? [ground.width * 8, ground.height * 8] : null),
    areaKey: (_rom, ram) => key(u16(ram, CHAPTER)),
    inPlay: (m) => Math.abs(m.frame - turn) < LATE,
    // The ground alone: what is behind it moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (_rom, _ram, _layer, x, y) => ground.entry(x, y),
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the chapter's picture, or "" while there is none. */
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
      const shown = at && scene === built && built === key(at.chapter) ? art : "";
      return { at, art: shown, stored: shown !== "" && stored === shown };
    },
  };
}
