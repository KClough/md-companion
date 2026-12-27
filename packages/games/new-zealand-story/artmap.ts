// The whole maze as a picture for the Map page, in the cartridge's own art, taken once when a round has come up; and what the page is given.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { holdsMaze, knownCartridge, loadedRound, mazeEntry, mazeHeight, mazeWidth, shownAt, status, type Status } from "./level.ts";

export const roundKey = (round: number): string => "round-" + round;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (!knownCartridge(machine.rom)) return { afterFrame() {}, reset() {} };
  return artMapWatch({
    areaSize: (_, ram) => (loadedRound(ram) < 0 ? null : [mazeWidth(ram), mazeHeight(ram)]),
    areaKey: (_, ram) => roundKey(loadedRound(ram)),
    cell: (_rom, ram, layer, x, y) => (layer === 1 ? mazeEntry(ram, x, y) : 0),
    inPlay: (m) => (m.vdp.reg[1] & 0x40) !== 0 && holdsMaze(m, shownAt(m)),
  })(machine, sink);
}

export interface View {
  game: Status | null;
  /** The maze's picture, once there is one, and whether it is in the store. */
  key: string;
  stored: boolean;
  /** The player has asked for the hidden way and the letters. */
  secrets: boolean;
}

/** What the page's button asks for. */
export interface ShowSecrets {
  secrets: boolean;
}
/** The button as the player left it, one byte. */
export const SECRETS_KEY = "secrets-shown";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  const known = knownCartridge(rom);
  let game: Status | null = null;
  let area = "";
  let key = "";
  let stored = "";
  let secrets = false;
  let asked = false;
  void store
    .get(SECRETS_KEY)
    .then((bytes) => {
      if (!asked) secrets = bytes?.[0] === 1;
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const to = (action as Partial<ShowSecrets> | null)?.secrets;
      if (typeof to !== "boolean") return;
      asked = true;
      secrets = to;
      void store.set(SECRETS_KEY, Uint8Array.of(to ? 1 : 0)).catch(() => {});
    },
    take(_frame, ram, events) {
      for (const event of events) {
        const picture = artPictureFromEvent(event);
        if (!picture) continue;
        area = event.fields.areaKey;
        key = picture.key;
        rememberArtPicture(key, picture.bytes);
        const kept = key;
        store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            stored = kept;
          })
          .catch(() => {});
      }
      if (ram) game = known ? status(ram) : null;
    },
    views: () => {
      const shown = game !== null && area === roundKey(game.round);
      return { game, key: shown ? key : "", stored: shown && stored === key, secrets };
    },
  };
}
