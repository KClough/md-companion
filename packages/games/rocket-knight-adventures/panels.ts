// What the second screen's pages are made from: the part being played as one picture, the pieces of the game's own
// status bar, and what facts.ts reads; and what a tap on the pages asks for.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artMapWatch,
  artPictureFromEvent,
  base64ToBytes,
  bytesToBase64,
  cramBrightnessSum,
  cramPaletteRgb,
  rememberArtPicture,
} from "../shared/artmap.ts";
import { u32 } from "../shared/bytes.ts";
import {
  belongs,
  type Guardian,
  type Hero,
  hero,
  inGame,
  type Place,
  place,
  position,
  RELEASES,
  releaseOf,
  type Thing,
  things,
  Watcher,
} from "./facts.ts";
import { Ground, word } from "./map.ts";

/** The status bar's letters, figures, hearts and rim: 64 tiles from this one on, in the first palette. */
export const BAR_TILE = 0x20;
const BAR_TILES = 64;
const BAR = "rocket_bar";
/** The bar stands on the window plane, four rows of it. */
const WINDOW_ROWS = 18;
const CALM = 30;
/** The 64 colours as the game keeps them: the chip holds other ones below a water line. */
const COLOURS = 0xf680;
/** Pointers to the blocks and the plan: other land, other pointers. */
const PLAN = 0xb1fa;

export interface Bar {
  tiles: Uint8Array;
  /** Red, green and blue of the 16 colours. */
  rgb: Uint8Array;
}
/** What the pages show only after a tap, each choice kept. */
export interface Shown {
  /** Lives, fruit, crystals and the ways on, on the map. */
  finds: boolean;
  /** How a guardian is beaten. */
  how: boolean;
}
export interface View {
  /** Which release this is, or -1 for a copy the pages do not know. */
  release: number;
  hero: Hero | null;
  place: Place | null;
  at: ReturnType<typeof position> | null;
  things: Thing[];
  guardians: Guardian[];
  art: string;
  stored: boolean;
  /** The bar's pieces as text, or "" before the game has shown them. */
  bar: string;
  shown: Shown;
}
const SHOWN_KEY = "rocket-shown.bin";

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const { ram, rom, vdp } = machine;
  const cram = new Uint16Array(64);
  const colours = (): void => {
    for (let i = 0; i < 64; i++) cram[i] = word(ram, COLOURS + i * 2);
  };
  // The same machine with the colours above the water, for the map.
  const dry = Object.create(machine, { vdp: { value: Object.create(vdp, { cram: { value: cram } }) } }) as Genesis;
  const known = releaseOf(rom) !== null;
  const ground = new Ground(ram, rom);
  let at: Place | null = null;
  let blank = 0;
  const map = artMapWatch({
    areaSize: () => (at ? [at.width, at.height] : null),
    areaKey: () => {
      at = known ? place(ram) : null;
      return at?.key ?? "";
    },
    layoutStamp: () => u32(ram, PLAN),
    inPlay: () => known && (vdp.reg[1] & 0x40) !== 0 && vdp.reg[WINDOW_ROWS] === 4 && place(ram) !== null && ground.read(),
    // Fire, lava and lamps go round in the later palettes; the first one, the bar's, fades with them.
    settleSum: (c) => cramBrightnessSum(c) - cramBrightnessSum(c, 16),
    prepare: () => {
      blank = blankTile(vdp.vram);
      return ground.read();
    },
    // The ground alone. Asked for both layers, one entry for both.
    cell(_rom, r, _layer, x, y) {
      if (!at) return blank;
      const [cx, cy] = [x + (at.left >> 3), y + (at.top >> 3)];
      return belongs(r, cx * 8, cy * 8) ? ground.entry(cx, cy) : blank;
    },
  })(dry, sink);
  let sent = false;
  let calm = 0;
  let light = -1;
  return {
    reset() {
      map.reset();
      sent = false;
    },
    afterFrame() {
      if (!known) return;
      colours();
      map.afterFrame();
      if (sent || !inGame(ram) || vdp.reg[WINDOW_ROWS] !== 4) return;
      const now = cramBrightnessSum(cram) - cramBrightnessSum(cram, 16);
      calm = now === light && now > 0 ? calm + 1 : 0;
      light = now;
      if (calm < CALM) return;
      sent = true;
      const tiles = vdp.vram.slice(BAR_TILE * 32, (BAR_TILE + BAR_TILES) * 32);
      sink.push(BAR, { tiles: bytesToBase64(tiles), rgb: bytesToBase64(cramPaletteRgb(cram).slice(0, 48)) });
    },
  };
}
/** The first tile with nothing in it, or the last tile when there is none. */
function blankTile(vram: Uint8Array): number {
  for (let t = 0; t < 0x7ff; t++) if (vram.subarray(t * 32, t * 32 + 32).every((b) => b === 0)) return t;
  return 0x7ff;
}
export function barOf(text: string): Bar | null {
  const [tiles, rgb] = text.split(",").map((t) => base64ToBytes(t));
  return tiles?.length === BAR_TILES * 32 && rgb?.length === 48 ? { tiles, rgb } : null;
}

export async function observer(store: PanelStore, rom: Uint8Array): Promise<PageObserver<View>> {
  const release = releaseOf(rom);
  const watcher = new Watcher();
  const kept = await store.get(SHOWN_KEY).catch(() => null);
  let view: View = {
    release: release ? RELEASES.indexOf(release) : -1,
    hero: null,
    place: null,
    at: null,
    things: [],
    guardians: [],
    art: "",
    stored: false,
    bar: "",
    shown: { finds: !!kept?.[0], how: !!kept?.[1] },
  };
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  return {
    act(action) {
      const a = action as Partial<Shown> | null;
      if (typeof a?.finds !== "boolean" && typeof a?.how !== "boolean") return;
      const shown = { finds: a.finds ?? view.shown.finds, how: a.how ?? view.shown.how };
      view = { ...view, shown };
      void store.set(SHOWN_KEY, Uint8Array.of(Number(shown.finds), Number(shown.how))).catch(() => {});
    },
    take(frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram && release) {
        const on = inGame(ram);
        const here = on ? place(ram) : null;
        const p = position(ram);
        view = {
          ...view,
          hero: on ? hero(ram) : null,
          place: here,
          at: here && { x: p.x - here.left, y: p.y - here.top, screenX: p.screenX - here.left, screenY: p.screenY - here.top },
          things: here ? things(ram, rom, release).map((t) => ({ ...t, x: t.x - here.left, y: t.y - here.top })) : [],
          guardians: watcher.look(ram, frame),
        };
      }
      for (const e of events) {
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key : "";
        if (e.kind === BAR) view = { ...view, bar: `${e.fields.tiles},${e.fields.rgb}` };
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
      const key = view.place && scene === built && built === view.place.key ? art : "";
      return { ...view, art: key, stored: key !== "" && stored === key };
    },
  };
}
