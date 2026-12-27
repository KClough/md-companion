// What the pages show: the whole part of the stage as one picture in the game's own art, drawn from the
// level map the game keeps in work RAM (wideview.ts), the hero and the console's screen on it, what
// lies about (parts.ts), and the heroes beside each other when one is to be chosen (heroes.ts).
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { s16 } from "../shared/bytes.ts";
import type { CompareTable } from "../shared/comparetable.ts";
import { isDark } from "../shared/fog.ts";
import { type GameStyleView, gameStyleFromEvent } from "../shared/gamestyle.ts";
import { type Choice, choice, compare, inStage } from "./heroes.ts";
import { type Guardian, guardians, type Mark, marks } from "./parts.ts";
import { RAM, sceneName, xmenView, type XMenView } from "./status.ts";
import { contradictions, mapBlocks, mapEntry, stagePlane } from "./wideview.ts";

const CAMERA_X = (0x200 - 0x348e) & 0xffff;
const CAMERA_Y = (0x200 - 0x3490) & 0xffff;

/** The hero and the console's screen on the part's map, in its pixels. */
export interface Whereabouts {
  stage: string;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}
/** What the pages show only once asked, kept. */
export interface Shown {
  marks: boolean;
}
const SHOWN_KEY = "x-men-2-shown.bin";

export interface PanelView {
  status: XMenView;
  at: Whereabouts | null;
  /** The key of the part's picture, "" while there is none, and whether it is in the store. */
  art: string;
  stored: boolean;
  marks: Mark[];
  guardians: Guardian[];
  shown: Shown;
  /** The hero the pages speak of: under the cursor at the choice, else the one in play or last seen. */
  hero: Choice | null;
  compare: CompareTable | null;
  wants: string | null;
  gameStyle: GameStyleView | null;
}

/** The plane the part's ground is on; the shaft no wider than the screen has it on the front one. */
const ground = (ram: Uint8Array) => Math.max(0, stagePlane(ram));

/**
 * What the map waits to stand still: a number that goes up when 16 colours or more on three of the four
 * palette lines change in one frame, as in a fade. The lamps, the snow, the factory's alarm and Apocalypse's
 * room change fewer, again and again, and are let pass.
 */
function fadeSteps(): (cram: Uint16Array) => number {
  let before = new Uint16Array(64);
  let steps = 0;
  return (cram) => {
    const moved = [...cram.keys()].filter((i) => cram[i] !== before[i]);
    before = cram.slice();
    if (moved.length >= 16 && new Set(moved.map((i) => i >> 4)).size >= 3) steps++;
    return steps;
  };
}

export function watch(m: Genesis, feed: WatchFeed): GameWatch {
  return artMapWatch(
    {
      areaSize(_rom, ram) {
        const size = mapBlocks(ram, ground(ram));
        return size && [size[0] * 32, size[1] * 32];
      },
      areaKey: (_rom, ram) => sceneName(ram),
      inPlay: (machine) => xmenView(machine.ram).on,
      settleSum: fadeSteps(),
      // The dark start of a fade, and a frame whose map is not the one on the screen, wait.
      prepare: (machine) =>
        machine.vdp.cram.some((c) => (c & 14) >= 10 || (c & 224) >= 160 || (c & 3584) >= 2560) &&
        contradictions(machine, ground(machine.ram)) === 0,
      cell: (rom, ram, _layer, x, y) => Math.max(0, mapEntry(rom, ram, ground(ram), x, y)),
      dark: isDark,
    },
    { rowsPerFrame: 8 },
  )(m, feed);
}

/** Frames of a new part in which the map comes forward after a choice. */
const TO_MAP = 300;

export async function observer(store: PanelStore, rom: Uint8Array): Promise<PageObserver<PanelView>> {
  let status = xmenView(new Uint8Array(0x10000));
  let at: Whereabouts | null = null;
  let lying: Mark[] = [];
  let foes: Guardian[] = [];
  let hero: Choice | null = null;
  let choosing = false;
  /** After a choice: the frame the part began, or -1 until it does. */
  let began = Number.NEGATIVE_INFINITY;
  let now = 0;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let gameStyle: GameStyleView | null = null;
  const kept = await store.get(SHOWN_KEY).catch(() => null);
  let shown: Shown = { marks: !!kept?.[0] };
  return {
    act(action) {
      const asked = action as Partial<Shown> | null;
      if (typeof asked?.marks !== "boolean") return;
      shown = { marks: asked.marks };
      void store.set(SHOWN_KEY, Uint8Array.of(Number(shown.marks))).catch(() => {});
    },
    take(frame, ram, events) {
      if (ram) {
        now = frame;
        status = xmenView(ram);
        lying = marks(ram, rom);
        foes = guardians(ram);
        const asked = status.on ? null : choice(ram);
        choosing = asked !== null;
        hero = asked ?? inStage(ram, status) ?? hero;
        if (choosing) began = -1;
        else if (began === -1 && status.on) began = frame;
        const p = RAM.player1;
        at = status.on
          ? {
              stage: status.stage,
              x: (s16(ram, p + 0x4e) + s16(ram, p + 0x52)) >> 1,
              y: (s16(ram, p + 0x4c) + s16(ram, p + 0x50)) >> 1,
              screenX: s16(ram, CAMERA_X),
              screenY: s16(ram, CAMERA_Y),
            }
          : null;
      }
      for (const e of events) {
        gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key! : "";
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        built = e.fields.areaKey!;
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
      const key = at && scene === at.stage && built === scene ? art : "";
      const fresh = began >= 0 && now >= began && now - began < TO_MAP && status.on;
      return {
        status,
        at,
        art: key,
        stored: !!key && stored === key,
        marks: lying,
        guardians: foes,
        shown,
        hero,
        compare: hero && compare(hero),
        wants: choosing ? "heroes" : fresh ? "map" : null,
        gameStyle,
      };
    },
  };
}
