// The Map and Next pages' logic: the hero's area as blocks of the game's own art, what of it has been seen, the ways
// out, and once asked for what lies hidden and where the story goes on. Read only.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import {
  ART_STORE_KEY,
  artMapWatch,
  artPictureFromEvent,
  type PictureView,
  pictureViewFromEvent,
  rememberArtPicture,
} from "../shared/artmap.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { Explored } from "../shared/explored.ts";
import { Keeper } from "../shared/keptmap.ts";
import {
  canon,
  cells,
  firstStep,
  flag,
  found,
  longAgo,
  look,
  onWorld,
  type Room,
  regionName,
  regionOf,
  roomNow,
  type Thing,
  tables,
  things,
  titleOf,
  type Way,
  ways,
  worldNames,
} from "./places.ts";
import { type Step, story } from "./story.ts";

/** One picture an area: all its blocks, 32 beside each other. The page puts them in the area's order. */
export const ATLAS_COLUMNS = 32;
export const watchBlocks: (machine: Genesis, sink: WatchFeed) => GameWatch = artMapWatch({
  areaSize: () => [512, 512],
  areaKey: (_rom, ram) => String(u16(ram, 0xfe76)),
  layoutStamp: (_rom, ram) => {
    let sum = u16(ram, 0xa518);
    for (let i = 0; i < 0x800; i += 2) sum = (sum * 31 + u16(ram, 0x2c04 + i)) >>> 0;
    return sum;
  },
  inPlay: (m) => roomNow(m.ram) !== null,
  // The ground alone, in its plain colours: what drifts over it stands at no fixed place.
  cell: (_rom, ram, _layer, x, y) => u16(ram, ((y >> 1) * ATLAS_COLUMNS + (x >> 1)) * 8 + ((y & 1) * 2 + (x & 1)) * 2) | 0x8000,
});

export interface MapView {
  title: string;
  /** The room's own number and corner: another one starts the view anew. */
  room: string;
  /** Blocks across and down, and what each shows (places.ts, cells). */
  columns: number;
  rows: number;
  cells: string;
  art: string;
  stored: boolean;
  hero: { x: number; y: number };
  /** The ways out already seen, and the one the story takes (`go`) seen or not. */
  ways: (Way & { go: boolean })[];
  /** What lies hidden here: how many, and once asked for where. */
  hidden: number;
  things: Thing[];
  /** The story's next place, when it is in this room. */
  goal: { x: number; y: number } | null;
  /** The two switches as the player left them. */
  showThings: boolean;
  showWay: boolean;
}
export interface NextView {
  show: boolean;
  now: { title: string; text: string; where: string } | null;
  beside: { title: string; text: string }[];
  at: number;
  of: number;
  apples: string;
  bags: string;
}
interface Asked {
  things: boolean;
  way: boolean;
}

const SEEN = "seen.json";
/** The land seen is kept for each hero, by the name's letters; the oldest goes first. */
const HEROES = 8;
/** Looks without an area (a door, a scene) before the map goes. */
const PATIENCE = 40;

const heroKey = (ram: Uint8Array): string => {
  let key = "";
  for (let i = 0; i < 8 && ram[0xfe4a + i] !== 0xff; i++) key += ram[0xfe4a + i].toString(16).padStart(2, "0");
  return key || "-";
};
const freshStart = (ram: Uint8Array): boolean => u16(ram, 0xfe76) === 6 && !flag(ram, 0) && !flag(ram, 1) && !flag(ram, 6);

export function journey({ rom, kept, keep, store }: PanelSetup) {
  const list = rom && tables(rom);
  const old = kept[SEEN];
  const heroes = new Map<string, string>(
    Array.isArray(old) ? old.filter((e): e is [string, string] => Array.isArray(e) && e.every((v) => typeof v === "string")) : [],
  );
  let hero = "";
  let seen = new Explored();
  let picture: PictureView | null = null;
  let built = "";
  let art = "";
  let stored = "";
  let misses = 0;
  /** False while the screen is black (gamestyle.ts, watch). */
  let lit = true;
  let shown: MapView | null = null;
  let edits = 0;
  const keeper = new Keeper(
    { keep: (value) => keep(SEEN, value) },
    () => edits,
    () => {
      heroes.delete(hero);
      heroes.set(hero, seen.encode());
      return [...heroes].slice(-HEROES);
    },
  );
  const take = (key: string): void => {
    if (key === hero) return;
    if (hero) heroes.set(hero, seen.encode());
    hero = key;
    seen = Explored.decode(heroes.get(key));
  };

  function mark(ram: Uint8Array, r: Room, step: Step | null): Pick<MapView, "goal"> & { go: number } {
    if (!step || !rom || !list) return { goal: null, go: -1 };
    if (r.area === 0) return { goal: onWorld(step.area), go: -1 };
    const here = regionOf(r.area);
    const aim = step.via && here !== regionOf(step.area) && here === regionOf(step.via.area) ? step.via : step;
    if (canon(aim.area) === canon(r.area)) {
      const [x, y] = [aim.x + 8 - r.x, aim.y + 8 - r.y];
      return { goal: x >= 0 && y >= 0 && x < r.width && y < r.height ? { x, y } : null, go: -1 };
    }
    // From today to long ago and back there is no door.
    const go = firstStep(rom, list, u16(ram, 0xfe76), aim.area);
    return { goal: null, go: go !== 0 && longAgo(aim.area) !== longAgo(r.area) ? -1 : go };
  }

  function mapOf(ram: Uint8Array, r: Room, step: Step | null, asked: Asked): MapView {
    const grid = seen.grid(canon(r.area));
    const has = (x: number, y: number): boolean => {
      const column = Math.min(r.columns - 1, (r.x + x) >> 4);
      const row = Math.min(r.rows - 1, (r.y + y) >> 4);
      return grid?.cells[row * r.columns + column] === 1;
    };
    const hidden = list ? things(rom!, ram, list, r) : [];
    const { goal, go } = mark(ram, r, step);
    const out = r.area === 0 ? worldNames(ram, grid) : list ? ways(rom!, ram, list, r).filter((w) => w.to === go || has(w.x, w.y)) : [];
    const key = built === String(u16(ram, 0xfe76)) ? art : "";
    return {
      title: titleOf(r.area),
      room: `${r.area}/${r.x}/${r.y}/${r.width}`,
      columns: r.width >> 4,
      rows: r.height >> 4,
      cells: key ? cells(ram, r, grid) : "",
      art: key,
      stored: key !== "" && stored === key,
      hero: { x: s16(ram, 0xac12) + 8 - r.x, y: s16(ram, 0xac16) + 8 - r.y },
      ways: out.map((w) => ({ ...w, go: r.area !== 0 && w.to === go })),
      hidden: hidden.length,
      things: asked.things ? hidden : [],
      goal,
      showThings: asked.things,
      showWay: asked.way,
    };
  }

  return {
    event(ev: HookEvent): void {
      if (ev.kind === "jump") shown = null;
      if (ev.kind === "panel_refresh" && "lit" in ev.fields) lit = ev.fields.lit === "1";
      picture = pictureViewFromEvent(ev) ?? picture;
      const made = artPictureFromEvent(ev);
      if (!made) return;
      built = ev.fields.areaKey;
      art = made.key;
      rememberArtPicture(art, made.bytes);
      void store
        ?.set(ART_STORE_KEY, made.bytes)
        .then(() => {
          if (art === made.key) stored = made.key;
        })
        .catch(() => {});
    },
    observe(ram: Uint8Array, menu: boolean, asked: Asked): { map: MapView | null; next: NextView | null } {
      const r = roomNow(ram);
      if (!r) {
        // A door, a scene or the menu: the last map stays up for them.
        if (!menu && ++misses > PATIENCE) shown = null;
      } else if (lit) {
        // On a black screen the camera of the next area still stands at its corner, land the hero has not seen:
        // nothing is marked, and the last map stays up.
        misses = 0;
        take(heroKey(ram));
        if (freshStart(ram) && seen.count()) {
          seen.clear();
          edits++;
        }
        if (look(ram, r, seen, picture)) edits++;
        keeper.tick();
        shown = mapOf(ram, r, asked.way ? story(ram).now : null, asked);
      }
      if (!shown) return { map: null, next: null };
      const s = story(ram);
      const has = found(ram);
      const next: NextView = {
        show: asked.way,
        now: asked.way && s.now ? { title: s.now.title, text: s.now.text, where: regionName(s.now.area) } : null,
        beside: asked.way ? s.beside.map(({ title, text }) => ({ title, text })) : [],
        at: s.at,
        of: s.of,
        apples: `${has.apples} of ${has.allApples}`,
        bags: `${has.bags} of ${has.allBags}`,
      };
      return { map: { ...shown, showThings: asked.things, showWay: asked.way }, next };
    },
  };
}
