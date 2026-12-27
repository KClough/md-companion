// Phantasy Star III's party and map panels, drawn by the same panels as Phantasy Star IV's (the views
// have the same shape). The map is the game-art picture of the map walked (artmap.ts); Simple draws
// the explored record instead. That record also veils the art when Unexplored is Hidden, so what was
// seen is kept whatever the style.
// The page host (pagehost.ts) hands this observer the frame number and work RAM every few frames and
// asks for views a few times a second. The record is one JSON record, "explored.json", in the game's
// companion storage (IndexedDB; the app's own storage on Android). host.ts runs the same logic in
// Node and keeps the record as a file.
//
// The record is read when the page opens, written at most once every WRITE_EVERY_MS while it changes,
// and at once when the page closes (PageObserver.close, called on pagehide).
//
// Rewind, state loads and power cycles keep the record: a rewind is most often a retry of a battle or
// a wrong turn, and forgetting the ground walked would only make the map less use. The first snapshot
// after a jump in time marks nothing, as the camera and map may be mid-change.

import type { PageContext, PageObserver, PagePanels, PanelSetup } from "../../../companion-kit/src/pagepanels.ts";
import { QUICK_MAP, STYLE, followScene, mapPanelOf } from "../../phantasy-star-4/companion/pagepanels.ts";
import { actOnMapSettings, readMapSettings } from "../../phantasy-star-4/artmap.ts";
import type { ArtPanelView, ChestDetail } from "../../phantasy-star-4/panels.ts";
import { ART_STORE_KEY, artPictureFromEvent, pictureViewFromEvent, rememberArtPicture, screenRect } from "../../shared/artmap.ts";
import type { PictureView } from "../../shared/artmap.ts";
import { inFreePlay, ps3AreaKey } from "../artmap.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { readStoreRecord, writeStoreRecord } from "../../../companion-kit/src/storekept.ts";
import { chestsOf, enemiesView, ExploredMap, inBattle, partyView, SCENE, sceneOf, spotOf } from "../panels.ts";
import type { PanelViews, Spot } from "../panels.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { compareView, LevelWatch } from "../compare.ts";
import { comparePanel } from "./compare.ts";
import { compareHelper } from "./helper.ts";
import { atShop, SHOP_LOOK } from "../gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { PS3_PANEL_STYLE, PS3_PANEL_TEXT } from "./panelstyle.ts";
import { isJapanese } from "../japanese.ts";
import { goalOf } from "../goals.ts";
import { battleView } from "../battle.ts";
import { familyView, worldOf, worldsView } from "../generations.ts";
import { askedFrom, familyPanel, ps3PartyPanel, STORY_STYLE, worldsPanel } from "./storypanels.ts";

export const KEPT_NAME = "explored.json";
/** What the player asked to be shown on the Family and Worlds pages. */
const ASKED_NAME = "story.json";
/** A change is written no more often than this (and the first change at once). */
export const WRITE_EVERY_MS = 3000;
/** A step forward of more frames than this between deliveries is a state from later on, not play. */
export const JUMP_FRAMES = 120;

/** The companion's logic: deliveries in (frame and work RAM), views out, the record kept and taken back. */
export interface Ps3Companion {
  /** One delivery's frame number: a jump in it is not taken as a steady map. */
  frame(frame: number): void;
  observe(ram: Uint8Array): PanelViews;
  /** The player tapped the table of a level gained away. */
  levelSeen(): void;
  /** Time jumped (a rewind, a state loaded): what was seen before is not play that led here. */
  jumped(): void;
  /** Writes the record now if anything is not yet kept (the game page is closing). */
  close(): void;
  /** The record now (for tests). */
  map: ExploredMap;
}

/** The logic, from what was kept and a way to keep it (the page host's PanelSetup, the Node host's files, or a stand-in). */
export function openCompanion(
  setup: Pick<PanelSetup, "kept" | "keep"> & { rom?: Uint8Array | null },
  now: () => number = () => Date.now(),
): Ps3Companion {
  const rom = setup.rom ?? null;
  const japanese = isJapanese(rom);
  const map = new ExploredMap();
  map.restore(setup.kept[KEPT_NAME]);
  map.dirty = false;
  const levels = new LevelWatch();
  // The world the party was last seen in: a menu, a shop's counter and a battle have none of their own.
  let world = -1;
  let writtenAt = -Infinity;
  let last = -1;
  const write = () => {
    writtenAt = now();
    setup.keep(KEPT_NAME, map.keep());
  };
  const jumped = () => {
    map.jumped();
    levels.clear();
    world = -1;
  };
  return {
    map,
    levelSeen: () => levels.dismiss(),
    jumped,
    frame(frame) {
      // A jump in time either way (more than a few deliveries forward, or any step back): the record
      // stays, only the next snapshot is not trusted to be steady.
      if (last >= 0 && (frame < last || frame - last > JUMP_FRAMES)) jumped();
      last = frame;
    },
    observe(ram) {
      map.take(ram);
      if (map.dirty && now() - writtenAt >= WRITE_EVERY_MS) write();
      // The levels are looked at whatever else shows, so the figures before one are always known.
      const level = levels.look(last, ram, rom);
      const compare = compareView(ram, rom) ?? level;
      const seen = rom ? worldOf(rom, word(ram, SCENE)) : -1;
      if (seen >= 0) world = seen;
      const fighting = inBattle(ram);
      const [family, worlds, fight] = [familyView(ram, rom), worldsView(ram, rom, world), fighting && battleView(ram, rom)];
      return {
        ...(family ? { family } : {}),
        ...(worlds ? { worlds } : {}),
        ...(fight ? { fight } : {}),
        ...(compare ? { compare } : {}),
        party: partyView(ram, japanese),
        area: map.area(),
        scene: sceneOf(ram),
        ...(fighting ? { enemies: enemiesView(ram, rom) } : { goal: goalOf(ram) }),
      };
    },
    close() {
      if (map.dirty) write();
    },
  };
}

/** The PageObserver the page host feeds: every delivery's frame, the latest snapshot looked at when views are asked for. */
export async function observeCompanion(context: PageContext): Promise<PageObserver<PanelViews>> {
  const logic = openCompanion(
    {
      rom: context.rom,
      // A record that does not read as JSON is left out.
      kept: await readStoreRecord(context.store, KEPT_NAME).then((v) => (v === null ? {} : { [KEPT_NAME]: v })),
      keep: (name, value) => writeStoreRecord(context.store, name, value),
    },
    () => context.now(),
  );
  let ram: Uint8Array | null = null;
  let looked: Uint8Array | null = null;
  let views: PanelViews = { party: [], area: logic.map.area() };
  let gameStyle: GameStyleView | null = null;
  // A shop's own windows, worn while the party is at one.
  let shopStyle: GameStyleView | null = null;
  let settings = await readMapSettings(context.store);
  let asked = askedFrom(await readStoreRecord(context.store, ASKED_NAME));
  // The picture last built (artmap.ts), kept for the panel's own window as Phantasy Star IV's is.
  let built: { key: string; areaKey: string; width: number; height: number } | null = null;
  let storedKey = "";
  let pictureView: PictureView | null = null;
  // The party and the screen while walking; through a battle or a menu the last one stays.
  let spot: Spot | null = null;
  // The chests, read in free play only (while a map loads the table may still hold the last map's).
  let chests: ChestDetail[] = [];
  return {
    take(frame, snapshot, events) {
      for (const ev of events) {
        if (ev.kind === "jump") logic.jumped();
        // A fade's black window is no look to go back to.
        const read = gameStyleFromEvent(ev);
        const look = read && lookFits(read, PS3_PANEL_TEXT) ? read : null;
        if (look && ev.fields.at === SHOP_LOOK) shopStyle = look;
        else gameStyle = look ?? gameStyle;
        pictureView = pictureViewFromEvent(ev) ?? pictureView;
        const pic = artPictureFromEvent(ev);
        if (!pic) continue;
        const key = pic.key;
        built = { key, areaKey: ev.fields.areaKey ?? "", width: pic.width, height: pic.height };
        rememberArtPicture(key, pic.bytes);
        void context.store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (built?.key === key) storedKey = key;
          })
          .catch(() => {});
      }
      if (!snapshot) return;
      logic.frame(frame);
      ram = snapshot;
    },
    views() {
      if (ram && ram !== looked) {
        looked = ram;
        views = logic.observe(ram);
        if (views.scene === "walking") spot = spotOf(ram) ?? spot;
        if (inFreePlay(ram)) chests = chestsOf(ram, isJapanese(context.rom));
      }
      const { area } = views;
      const matches = built !== null && area.on && built.areaKey === ps3AreaKey(area.map, area.width >> 2, area.height >> 2);
      const art: ArtPanelView = {
        on: matches,
        key: matches ? built!.key : "",
        width: matches ? built!.width : 0,
        height: matches ? built!.height : 0,
        storeKey: ART_STORE_KEY,
        storeReady: matches && storedKey === built!.key,
        party: matches ? (spot?.party ?? null) : null,
        screen: matches && spot ? screenRect(spot.screen.x, spot.screen.y, pictureView) : null,
        chests: matches ? chests : [],
        places: [],
      };
      return {
        ...views,
        gameStyle,
        passingStyle: looked && atShop(looked) ? shopStyle : null,
        art,
        mapStyle: settings.mapStyle,
        unexplored: settings.unexplored,
        asked,
        loading: area.on && !matches,
      };
    },
    act(action) {
      if (action && typeof action === "object" && "levelSeen" in action) {
        logic.levelSeen();
        // The page asks for the views again at once: they must not hold the table still.
        views = { ...views, compare: undefined };
        return;
      }
      if (action && typeof action === "object" && "story" in action) {
        asked = askedFrom(action.story, asked);
        writeStoreRecord(context.store, ASKED_NAME, asked);
        return;
      }
      settings = actOnMapSettings(settings, action, context.store);
    },
    close: () => logic.close(),
  };
}

const compare = PS3_PANEL_STYLE.wrap(comparePanel);

export const pagePanels: PagePanels<PanelViews> = {
  oneScreenTabs: {},
  // At a counter, on the equip page, at a chest just opened, at a level gained: the comparison comes forward.
  temporary: (views) => (views.compare ? compare : null),
  // On one screen: a small box beside the highlighted piece.
  beside: compareHelper,
  observe: observeCompanion,
  style: STYLE + STORY_STYLE + PS3_PANEL_STYLE.css,
  // The question whom to marry brings the family forward.
  follow: (views) => (views.family?.choice?.asked ? "family" : followScene(views)),
  // The map over the game at one key (N) or the Map button, as Phantasy Star IV's.
  quick: QUICK_MAP,
  panels: [
    PS3_PANEL_STYLE.wrap(mapPanelOf("phantasy-star-3")),
    PS3_PANEL_STYLE.wrap(ps3PartyPanel),
    PS3_PANEL_STYLE.wrap(familyPanel),
    PS3_PANEL_STYLE.wrap(worldsPanel),
  ],
  displaySettings: [PS3_PANEL_STYLE.display],
  dress: (p) => PS3_PANEL_STYLE.wrap(p),
};
