// What the Map page shows: the ground of the stage in the game's own tiles, the player's place, and, once asked for,
// the hostages who are left and what each gives. All of it is read from work RAM and the cartridge.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artMapWatch,
  artPictureFromEvent,
  cramBrightnessSum,
  rememberArtPicture,
} from "../shared/artmap.ts";
import { Layer, s16, stageEnds, stageNumber, stageRows, word } from "./map.ts";
import { LIST, OVER } from "./resting.ts";
import { sameCode } from "./sprites.ts";

const PLAYER_X = 0x1360;
const PLAYER_Y = 0x1362;
const CAMERA_X = 0x1f84;
const CAMERA_Y = 0x1f86;
const PAGE = 224;
/** Kinds in the stage's list: a hostage, the one who makes the weapon stronger, and a life nobody can see. */
const HOSTAGE = 0x58;
const POWER = 0x59;
const LIFE = 0x75;
/** What a hostage gives, by round, stage and the hostage's own number; then what each of those is worth. */
const GIVES = 0x9c26;
const WORTH = ["500 points", "1,000 points", "2,000 points", "4,000 points", "8,000 points", "8,000 points", "1 UP", "2 UP"];

export interface Captive {
  x: number;
  y: number;
  gives: string;
}

/** The stage's part of the plan in pixels: between its ends, without the rows of filling above and under it. */
export interface Room {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function room(rom: Uint8Array, ram: Uint8Array): Room | null {
  const stage = stageNumber(ram);
  if (stage < 0 || !sameCode(rom)) return null;
  const ground = new Layer(rom, ram, 0);
  ground.read();
  if (!ground.width || !ground.height) return null;
  const [left, right] = stageEnds(rom, stage);
  const rows = stageRows(rom, stage);
  return { left, top: rows[0] * PAGE, width: right - left, height: (rows[1] - rows[0]) * PAGE };
}

export interface Place {
  /** Eight to a round, counted from 0. */
  stage: number;
  /** All in pixels of the picture of the stage. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  /** Hostages still to be freed. */
  captives: Captive[];
  /** Lives nobody can see, still there. */
  lives: Captive[];
}

export function place(rom: Uint8Array, ram: Uint8Array): Place | null {
  const r = room(rom, ram);
  if (!r) return null;
  const stage = stageNumber(ram);
  const at = (a: number): number => s16(word(ram, a));
  // Things count their height from another line than the plan does; the camera has both.
  const ground = new Layer(rom, ram, 0);
  ground.read();
  const down = ground.y - at(CAMERA_Y) - r.top;
  const captives: Captive[] = [];
  const lives: Captive[] = [];
  for (let i = 0, e = LIST; i < 64 && word(ram, e) !== 0xffff; i++, e += 8) {
    const kind = ram[e + 2];
    if (ram[e] & OVER || (kind !== HOSTAGE && kind !== POWER && kind !== LIFE)) continue;
    const own = (ram[e + 3] >> 4) & 7;
    const gives = kind === POWER ? "Power up" : WORTH[(kind === LIFE ? own : rom[GIVES + (stage >> 3) * 16 + (stage & 7) * 8 + own]) & 7];
    (kind === LIFE ? lives : captives).push({ x: at(e + 4) - r.left, y: at(e + 6) + down, gives });
  }
  const near = (a: Captive, b: Captive): number => a.x - b.x;
  return {
    stage,
    x: at(PLAYER_X) - r.left,
    y: at(PLAYER_Y) + down,
    screenX: at(CAMERA_X) - r.left,
    screenY: at(CAMERA_Y) + down,
    captives: captives.sort(near),
    lives: lives.sort(near),
  };
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const ground = new Layer(machine.rom, machine.ram, 0);
  let at: Room | null = null;
  return artMapWatch({
    areaSize: (rom, ram) => {
      ground.read();
      at = room(rom, ram);
      return at && [at.width, at.height];
    },
    areaKey: (_rom, ram) => "stage " + stageNumber(ram),
    inPlay: (m) => sameCode(m.rom) && (m.ram[0xcb0] & 3) === 3 && (m.vdp.reg[1] & 0x40) !== 0 && stageNumber(m.ram) >= 0,
    // Flames and water go round in the other three palettes all the time; the first fades in with them.
    settleSum: (cram) => cramBrightnessSum(cram) - cramBrightnessSum(cram, 16),
    // The ground alone: what is behind it moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (_rom, _ram, _layer, x, y) => (at ? ground.entry(x + at.left / 8, y + at.top / 8) : 0),
  })(machine, sink);
}

export interface MapView {
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked where the hostages are. */
  show: boolean;
}

/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "hostages-shown";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<MapView> {
  let at: Place | null = null;
  let scene = "";
  let built = "";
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
      if (ram) at = place(rom, ram);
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
      return { at, art: key, stored: key !== "" && stored === key, show };
    },
  };
}
