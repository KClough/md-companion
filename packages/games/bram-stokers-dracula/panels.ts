// What the two pages show. Map: the stage in the game's own art, the player's place and, once asked for, what to do next
// and where. Weapons: what is in hand, what is left of it, and what each weapon does. All of it from work RAM and the
// cartridge; nothing is written.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { type Arms, arms, feared, ground, guardianUp, inPlay, opened, part, type Place, place, sameCode, stageNumber } from "./stage.ts";
import { type Pictures, pictures } from "./weapons.ts";
import { showsStage } from "./wideview.ts";

const areaKey = (ram: Uint8Array): string => `stage ${stageNumber(ram)}, ${opened(ram)}`;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  return artMapWatch({
    areaSize: (_rom, ram) => {
      const stage = stageNumber(ram);
      if (stage < 0) return null;
      const { width, height } = part(stage);
      return [width, height];
    },
    areaKey: (_rom, ram) => areaKey(ram),
    // A door that opened: another picture without a dark screen between them.
    layoutStamp: (_rom, ram) => stageNumber(ram) * 4 + opened(ram),
    inPlay: (m) => sameCode(m.rom) && inPlay(m.ram) && showsStage(m),
    // The ground alone: what is behind it repeats and moves at a speed of its own. One entry for both planes.
    cell: (rom, ram, _layer, x, y) => {
      const { left, top } = part(stageNumber(ram));
      return ground(rom, ram, x + left / 8, y + top / 8);
    },
  })(machine, sink);
}

export interface Views {
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked for the way. */
  show: boolean;
  arms: Arms | null;
  /** The weapon the guardian fears most, or 0. */
  feared: number;
  guardian: boolean;
  pictures: Pictures | null;
}
/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "way-shown";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<Views> {
  const known = sameCode(rom);
  const view: Views = {
    at: null,
    art: "",
    stored: false,
    show: false,
    arms: null,
    feared: 0,
    guardian: false,
    pictures: known ? pictures(rom) : null,
  };
  let key = "";
  let built = "";
  let art = "";
  let stored = "";
  let playing = false;
  let asked = false;
  void store
    .get(SHOW_KEY)
    .then((bytes) => {
      if (!asked) view.show = bytes?.[0] === 1;
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const to = (action as Partial<SwitchShow> | null)?.show;
      if (typeof to !== "boolean") return;
      asked = true;
      view.show = to;
      void store.set(SHOW_KEY, Uint8Array.of(to ? 1 : 0)).catch(() => {});
    },
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      for (const e of events) {
        if (e.kind === ART_SCENE_EVENT) playing = e.fields.on === "1";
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
      if (!ram || !known) return;
      key = areaKey(ram);
      view.at = place(rom, ram);
      view.arms = arms(rom, ram);
      view.feared = feared(rom, ram);
      view.guardian = guardianUp(ram);
    },
    views() {
      const shown = view.at && playing && built === key ? art : "";
      const up = playing && view.at !== null;
      return {
        ...view,
        at: up ? view.at : null,
        arms: up ? view.arms : null,
        guardian: up && view.guardian,
        art: shown,
        stored: shown !== "" && stored === shown,
      };
    },
  };
}
