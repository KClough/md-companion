// What the second screen's pages are made from, and what a tap on them asks for.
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
import { Chooser } from "./buttons.ts";
import { counts, nearby, type Near } from "./dinosaurs.ts";
import { place, type Place } from "./level.ts";
import { Layer } from "./map.ts";
import { MapArt } from "./mapart.ts";
import { BARS, BAR, CHOSEN, DIFFICULTY, ENERGY, inLevel, LEVEL, RAPTOR, RECORD, RECORDING, sameCode, u16, u32 } from "./memory.ts";
import { packPictures, pictures } from "./pictures.ts";

export interface Weapons {
  /** From 1; 0 with nothing in hand. */
  chosen: number;
  /** The one a tap asked for that is not in hand yet, or 0. */
  wanted: number;
  counts: number[];
  near: (Near | null)[];
}
export interface RaptorView {
  /** What is left of 96. */
  energy: number;
  difficulty: number;
}
export interface View {
  place: Place | null;
  weapons: Weapons | null;
  raptor: RaptorView | null;
  /** The key of the level's picture, or "" while there is none, and whether the store has it. */
  art: string;
  stored: boolean;
  /** The game's pictures are in the store. */
  pictures: boolean;
  /** The player asked for the supplies and the way out. */
  supplies: boolean;
  ways: boolean;
}

export type Action = { weapon: number } | { show: "supplies" | "ways"; on: boolean };

export const PICTURES_KEY = "pictures.bin";
/** The buttons as the player left them: bit 0 the supplies, bit 1 the ways out. */
export const SHOWN_KEY = "map-shown";

const areaKey = (ram: Uint8Array): string => `level ${ram[LEVEL]}`;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const near = new Layer(machine.ram, 0);
  const far = new Layer(machine.ram, 1);
  const art = new MapArt(machine);
  return artMapWatch({
    areaSize: (_rom, ram) => {
      near.read();
      return inLevel(ram) && near.width ? [near.width * 8, near.height * 8] : null;
    },
    areaKey: (_rom, ram) => areaKey(ram),
    layoutStamp: (_rom, ram) => u32(ram, RECORD),
    inPlay: (m) => sameCode(m.rom) && inLevel(m.ram) && (m.vdp.reg[1] & 0x40) !== 0,
    // Lava and water go round in the last two palettes; the first two fade in with them.
    settleSum: (cram) => cramBrightnessSum(cram) - cramBrightnessSum(cram, 32),
    prepare() {
      art.prepare(far);
      return true;
    },
    // The near layer alone. Asked for both, one entry for both.
    cell: (_rom, _ram, _layer, x, y) => art.cell(near, x, y),
  })(art.machine, sink);
}

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  const known = sameCode(rom);
  const chooser = new Chooser();
  let view: View = { place: null, weapons: null, raptor: null, art: "", stored: false, pictures: false, supplies: false, ways: false };
  let live: Uint8Array | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let asked = false;
  if (known) {
    const bytes = packPictures(pictures(rom));
    rememberArtPicture(PICTURES_KEY, bytes);
    void store
      .set(PICTURES_KEY, bytes)
      .then(() => {
        view = { ...view, pictures: true };
      })
      .catch(() => {});
  }
  void store
    .get(SHOWN_KEY)
    .then((bytes) => {
      if (!asked && bytes) view = { ...view, supplies: (bytes[0] & 1) !== 0, ways: (bytes[0] & 2) !== 0 };
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const a = action as Partial<{ weapon: number; show: string; on: boolean }> | null;
      if (typeof a?.weapon === "number") {
        if (live) chooser.ask(live, a.weapon);
        return;
      }
      if ((a?.show !== "supplies" && a?.show !== "ways") || typeof a.on !== "boolean") return;
      asked = true;
      view = { ...view, [a.show]: a.on };
      void store.set(SHOWN_KEY, Uint8Array.of((view.supplies ? 1 : 0) | (view.ways ? 2 : 0))).catch(() => {});
    },
    pad(ram: Uint8Array) {
      return known ? chooser.press(ram) : 0;
    },
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram) {
        live = ram;
        const on = known && inLevel(ram);
        const raptor = ram[RAPTOR] !== 0;
        view = {
          ...view,
          place: on ? place(rom, ram) : null,
          weapons:
            on && !raptor && !ram[RECORDING]
              ? { chosen: u16(ram, CHOSEN), wanted: chooser.wanted, counts: counts(ram), near: nearby(ram) }
              : null,
          raptor: on && raptor ? { energy: energy(ram), difficulty: Math.min(2, u16(ram, DIFFICULTY)) } : null,
        };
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
            stored = picture.key;
          })
          .catch(() => {});
      }
    },
    views() {
      const key = view.place && scene === built && built === `level ${view.place.level}` ? art : "";
      return { ...view, art: key, stored: key !== "" && stored === key };
    },
  };
}

/** Three bars of 32 at most. */
export function energy(ram: Uint8Array): number {
  const bars = u16(ram, BARS);
  return bars < 1 || bars > 3 ? 0 : (bars - 1) * BAR + Math.min(BAR, u16(ram, ENERGY));
}
