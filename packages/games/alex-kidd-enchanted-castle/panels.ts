// What the second screen shows: the map of the stage in the game's own tiles with the player's place, and in a match of
// rock, paper, scissors the hand that wins, once the player has asked for it. Read from work RAM and the cartridge.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { sameCode } from "./code.ts";
import { match, type Match } from "./hands.ts";
import { CAMERA_Y, SCROLLS, Stage, word } from "./map.ts";
import { DOING } from "./wideview.ts";

const PLAYER_X = 0xd018;
const PLAYER_Y = 0xd014;
const CELLS = 8;

export interface Place {
  stage: number;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}

const inStage = (ram: Uint8Array): boolean => ((ram[DOING] >> 2) & 31) === 2;
const s16 = (v: number): number => (v << 16) >> 16;

export function place(ram: Uint8Array, stage: Stage): Place | null {
  if (!inStage(ram)) return null;
  stage.read();
  if (!stage.width) return null;
  const screenX = stage.from - word(ram, SCROLLS[0]);
  const screenY = word(ram, CAMERA_Y);
  return {
    stage: stage.number,
    x: s16(word(ram, PLAYER_X)) - 128 + screenX,
    y: s16(word(ram, PLAYER_Y)) - 128 + screenY,
    screenX,
    screenY,
  };
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const stage = new Stage(machine.ram, machine.rom);
  return artMapWatch({
    areaSize: () => {
      stage.read();
      // As far as the camera goes: one stage's plan has ground beyond that, which is never seen.
      return stage.width ? [stage.from - stage.to + 320, stage.height * CELLS] : null;
    },
    areaKey: () => "stage " + stage.number,
    inPlay: (m) => sameCode(m.rom) && inStage(m.ram) && (m.vdp.reg[1] & 0x40) !== 0,
    cell: (_rom, _ram, layer, x, y) => stage.entry(layer, x, y),
  })(machine, sink);
}

export interface Views {
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  match: Match | null;
  /** The player asked to be told the winning hand. */
  tell: boolean;
}

/** What the page's switch asks for. */
export interface SwitchTell {
  tell: boolean;
}
/** The switch as the player left it, one byte. */
export const TELL_KEY = "hands-tell";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<Views> {
  const known = sameCode(rom);
  let at: Place | null = null;
  let now: Match | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let tell = false;
  let asked = false;
  void store
    .get(TELL_KEY)
    .then((bytes) => {
      if (!asked) tell = bytes?.[0] === 1;
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const to = (action as Partial<SwitchTell> | null)?.tell;
      if (typeof to !== "boolean") return;
      asked = true;
      tell = to;
      void store.set(TELL_KEY, Uint8Array.of(to ? 1 : 0)).catch(() => {});
    },
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram && known) {
        at = place(ram, new Stage(ram, rom));
        now = match(rom, ram);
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
      const key = at && scene === built && built === "stage " + at.stage ? art : "";
      // The page is not told the hand at all until the player asks.
      return {
        at,
        art: key,
        stored: key !== "" && stored === key,
        match: now && (tell || now.shown ? now : { ...now, other: null }),
        tell,
      };
    },
  };
}
