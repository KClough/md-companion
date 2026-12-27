// What the Map page shows: the ground of the stage in the game's own tiles, the player's place, and, once asked for,
// what the stage wants next and what lies ready to be picked up. All of it is read from work RAM.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { HEIGHT, paused, place, type Place, sameCode, scenery, stageNumber, usedColumns } from "./stage.ts";
import { planeWord, showsStage } from "./wideview.ts";

/** A tile without a see-through pixel. */
function solid(vram: Uint8Array, tile: number): boolean {
  for (let i = tile * 32; i < tile * 32 + 32; i++) if (!(vram[i] & 15) || !(vram[i] >> 4)) return false;
  return true;
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const { rom, vdp } = machine;
  return artMapWatch({
    areaSize: (_rom, ram) => {
      const columns = sameCode(rom) && stageNumber(ram) >= 0 ? usedColumns(ram) : 0;
      return columns ? [columns * 8, HEIGHT] : null;
    },
    areaKey: (_rom, ram) => "stage " + stageNumber(ram),
    inPlay: (m) => sameCode(rom) && (vdp.reg[1] & 0x40) !== 0 && !paused(m.ram) && showsStage(m),
    // The far layer moves at half the speed. It stands behind the ground here as it does at the start of a stage, and
    // is left out where nobody could see it, which keeps the picture small.
    cell: (_rom, ram, layer, x, y) => {
      const near = scenery(ram, x, y);
      if (layer === 0) return near;
      const far = planeWord(machine, 1, x, y);
      return far & 0x8000 || !solid(vdp.vram, near & 0x7ff) ? far : 0;
    },
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked for the goal. */
  show: boolean;
}

/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "goal-shown";

export function observer(store: PanelStore): PageObserver<MapView> {
  let at: Place | null = null;
  let built = "";
  let scene = "";
  /** The map stays up through a pause: that is when it is looked at most. */
  let waiting = false;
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
      if (ram) {
        at = place(ram);
        waiting = paused(ram);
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
      const key = at && (scene === built || waiting) && built === "stage " + at.stage ? art : "";
      return { at: key ? at : null, art: key, stored: key !== "" && stored === key, show };
    },
  };
}
