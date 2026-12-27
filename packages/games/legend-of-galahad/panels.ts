// What the pages show: the shop's figures, and the map of the part of the level the player is in.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artMapWatch,
  artPictureFromEvent,
  cramBrightnessSum,
  rememberArtPicture,
} from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { areaKey, entry, partAt, place, room, type Place, type Room } from "./map.ts";
import { knownLayout, level, LEVEL, PART, STILL } from "./memory.ts";
import { shopOf, type Shop } from "./shop.ts";

/** A level is being put up. */
const DRAWING = 0x0c2d;
export const underWay = (ram: Uint8Array): boolean => level(ram) > 0 && u16(ram, STILL) === 0;
export const inPlay = (ram: Uint8Array): boolean => underWay(ram) && ram[DRAWING] === 0;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  let at: Room | null = null;
  if (!knownLayout(machine.rom)) return { afterFrame() {}, reset() {} };
  return artMapWatch({
    areaSize: (_rom, ram) => {
      at = room(ram);
      return at && [(at[2] - at[0]) * 16, (at[3] - at[1]) * 16];
    },
    areaKey: (_rom, ram) => areaKey(ram),
    inPlay: (m) => inPlay(m.ram),
    // The display is off for the lines under the picture; the colours tell when it is dark.
    dark: () => false,
    // The ground wears the last of the four palettes. Two of the others change all the time.
    settleSum: (cram) => cramBrightnessSum(cram, 48),
    // The ground alone: the far view moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (_rom, ram, _layer, x, y) => {
      if (!at) return 0;
      const column = at[0] + (x >> 1);
      const row = at[1] + (y >> 1);
      return partAt(u16(ram, LEVEL), column, row) === (ram[PART] & 1) ? entry(ram, at[0] * 2 + x, at[1] * 2 + y) : 0;
    },
  })(machine, sink);
}

export interface View {
  shop: Shop | null;
  at: Place | null;
  /** The key of the picture of this part, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked where things are. */
  show: boolean;
}

/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "finds-shown";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  const known = knownLayout(rom);
  let shop: Shop | null = null;
  let at: Place | null = null;
  let built = "";
  let art = "";
  let stored = "";
  let scene = "";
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
      if (ram && known) {
        shop = shopOf(rom, ram);
        if (inPlay(ram)) at = place(ram);
        else if (!level(ram)) at = null;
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
      const key = at && (scene === built || !scene) && built === at.key ? art : "";
      return { shop, at, art: key, stored: key !== "" && stored === key, show };
    },
  };
}
