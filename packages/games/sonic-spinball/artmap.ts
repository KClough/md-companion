// The whole table as a picture for the Map page, in the cartridge's own art, taken once when a table has come up.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { status, type Status } from "./status.ts";
import { HEIGHT, knownTables, MODE, TABLE, Table, TABLES } from "./table.ts";

/** The colours the game means to show; a fade works from them towards the chip's. */
const COLOURS = 0x41c4;
/** Colours that blink and glow are a step behind. */
const BLINKING = 8;

export const tableKey = (table: number): string => "table-" + table;

/** The table is up and no longer fading. */
function up({ ram, vdp }: Genesis): boolean {
  const mode = u16(ram, MODE);
  if ((mode !== 1 && mode !== 2) || u16(ram, TABLE) >= TABLES.length) return false;
  let other = 0;
  for (let i = 0; i < 64; i++) if (vdp.cram[i] !== (u16(ram, COLOURS + i * 2) & 0xeee) && ++other > BLINKING) return false;
  return true;
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const table = new Table(machine.rom);
  if (!knownTables(machine.rom)) return { afterFrame() {}, reset() {} };
  return artMapWatch({
    areaSize: (_, ram) => (table.open(u16(ram, TABLE)) ? [table.width, HEIGHT] : null),
    areaKey: (_, ram) => tableKey(u16(ram, TABLE)),
    cell: (_rom, _ram, layer, x, y) => table.entry(layer, x, y),
    // Showdown's sky moves on its own: here its foot stands at the table's foot.
    bgOffset: (ram) => [0, u16(ram, TABLE) === 3 ? -64 : 0],
    inPlay: up,
    settleSum: () => 0,
  })(machine, sink);
}

export interface View {
  game: Status | null;
  /** The table's picture, once there is one, and whether it is in the store. */
  key: string;
  stored: boolean;
}

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  const known = knownTables(rom);
  let game: Status | null = null;
  let area = "";
  let key = "";
  let stored = "";
  return {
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
      if (ram) game = known ? status(ram, rom) : null;
    },
    views: () => ({ game, key: game && area === tableKey(game.table) ? key : "", stored: key !== "" && stored === key }),
  };
}
