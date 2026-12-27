// The whole track as a picture for the Race page, in the cartridge's own art, taken once when a race has come up; and what the page is given.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { status, type Status } from "./status.ts";
import { BLOCK, knownCartridge, type Place, RACING, type Road, road, TRACK, trackEntry, VEHICLE } from "./track.ts";

/** The colours the game means to show; fades and the pause work from them towards the chip's. */
const COLOURS = 0x8164;
/** Colours that blink are a step behind. */
const BLINKING = 8;

export const trackKey = (ram: Uint8Array): string => `track-${u16(ram, VEHICLE)}-${u16(ram, TRACK)}`;

/** The road of the track in work RAM, worked out once a track. */
class Roads {
  private key = -1;
  private found: Road | null = null;
  of(rom: Uint8Array, ram: Uint8Array): Road | null {
    const key = u16(ram, VEHICLE) * 256 + u16(ram, TRACK);
    if (key !== this.key || this.found === null) {
      this.key = key;
      this.found = road(rom, ram);
    }
    return this.found;
  }
}

/** The track is up and neither fading nor paused. */
export function up({ ram, vdp }: Genesis): boolean {
  if (ram[RACING] === 0) return false;
  let other = 0;
  for (let i = 0; i < 64; i++) if (vdp.cram[i] !== (u16(ram, COLOURS + i * 2) & 0xeee) && ++other > BLINKING) return false;
  return true;
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (!knownCartridge(machine.rom)) return { afterFrame() {}, reset() {} };
  const roads = new Roads();
  return artMapWatch({
    areaSize: (rom, ram) => {
      const found = ram[RACING] === 0 ? null : roads.of(rom, ram);
      return found && [found.width, found.height];
    },
    areaKey: (_, ram) => trackKey(ram),
    // The floor under a table moves on its own and is left dark.
    cell: (rom, ram, layer, x, y) => {
      const at = layer === 0 ? roads.of(rom, ram) : null;
      return at ? trackEntry(ram, at.x / 8 + x, at.y / 8 + y) : 0;
    },
    inPlay: up,
    settleSum: () => 0,
  })(machine, sink);
}

/** An arrow of the way round: its place on the picture and which way it points, in radians. */
export interface Arrow extends Place {
  turn: number;
}
/** Blocks from one arrow to the next. */
const APART = 4;

/** The way round as arrows, the first at the line where a lap begins; places on the picture. */
export function arrows({ way, x, y }: Road): Arrow[] {
  const found: Arrow[] = [];
  const n = way.length;
  for (let i = 0; i < n; i++) {
    // From the block before to the block after, where neither lies across a jump or a gap.
    const from = way[(i + n - 1) % n];
    const to = way[(i + 1) % n];
    if (i % APART !== 0 || (i > 0 && n - i < APART / 2)) continue;
    if (Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) > BLOCK * 2 || (to.x === from.x && to.y === from.y)) continue;
    found.push({ x: way[i].x - x, y: way[i].y - y, turn: Math.atan2(to.y - from.y, to.x - from.x) });
  }
  return found;
}

export interface View {
  game: Status | null;
  /** The track's picture, once there is one, and whether it is in the store. */
  key: string;
  stored: boolean;
  /** The picture's corner in the world. */
  at: Place | null;
  arrows: Arrow[];
}

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  const known = knownCartridge(rom);
  const roads = new Roads();
  let game: Status | null = null;
  let area = "";
  let key = "";
  let stored = "";
  let here = "";
  let at: Road | null = null;
  let way: Arrow[] = [];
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
      if (!ram) return;
      game = known ? status(ram, rom) : null;
      if (!game?.racing) return;
      const now = roads.of(rom, ram);
      if (now === at) return;
      at = now;
      here = trackKey(ram);
      way = now ? arrows(now) : [];
    },
    views: () => {
      const shown = game?.racing && at !== null && area === here;
      return {
        game,
        key: shown ? key : "",
        stored: key !== "" && stored === key,
        at: shown && at ? { x: at.x, y: at.y } : null,
        arrows: shown ? way : [],
      };
    },
  };
}
