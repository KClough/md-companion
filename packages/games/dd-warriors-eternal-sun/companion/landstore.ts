// The bytes of the land's two pictures for a Map panel, wherever the panel is: on the game's own page
// they are in memory; a panel on another page (a second screen, a window of its own) reads them from
// the game's companion storage, where the game's page put them. No drawing here.

import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { LAND_STORE } from "../landart.ts";

/** The newest picture of each side of the castle's walls: its key, and the key whose bytes are in the storage now. */
export interface LandArt {
  castle?: string;
  valley?: string;
  kept?: { castle?: string; valley?: string };
}
export type Side = "castle" | "valley";

/** A picture's bytes and the key they were made under. */
export interface Found {
  key: string;
  bytes: Uint8Array;
}

export class LandPictures {
  private readonly got = new Map<Side, Found>();
  private readonly loading = new Set<string>();

  /**
   * One side's picture, or null while there is none here. The newest is given where it can be had;
   * while its bytes are still on their way into the storage (or never got there), the one before
   * stays: the one last shown, or the one the storage holds. When bytes have to be read from the
   * storage, `arrived` is called once they are in (to draw again).
   */
  find(side: Side, art: LandArt, store: PanelStore | null | undefined, arrived: () => void): Found | null {
    const key = art[side];
    if (!key) return null;
    const have = this.got.get(side);
    if (have?.key === key) return have;
    const inMemory = recallArtPicture(key);
    if (inMemory) {
      const found = { key, bytes: inMemory };
      this.got.set(side, found);
      return found;
    }
    // Another page than the game's: from the storage, whatever picture of this side the game's page
    // says is there now.
    const kept = art.kept?.[side];
    if (store && kept && kept !== have?.key && !this.loading.has(kept)) {
      this.loading.add(kept);
      void store
        .get(LAND_STORE[side])
        .then((bytes) => {
          this.loading.delete(kept);
          // A newer picture may have been written since the views were sent: theirs follow.
          if (!bytes || decodeArtMap(bytes)?.key !== kept) return;
          this.got.set(side, { key: kept, bytes });
          arrived();
        })
        .catch(() => void this.loading.delete(kept));
    }
    return have ?? null;
  }
}
