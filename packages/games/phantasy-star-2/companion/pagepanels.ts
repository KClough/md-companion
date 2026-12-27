// Phantasy Star II's panels: the party and the map: a town, the field or a dungeon floor as the
// game-art picture (artmap.ts), with Phantasy Star IV's "Game art / Simple" and "Unexplored"
// buttons, kept in the game's own settings.json; the surface follows the game (the party in a
// battle). The page host feeds panels.ts (the floor is dungeon.ts's FloorBook, the same one the
// Node host uses for the page beside the game on the PC); the panels are Phantasy Star IV's, which
// draw any party rows and any area map. The floors seen are one JSON record, "explored.json", kept
// in the game's companion storage (so the Saves page carries it) and read again when the game page
// opens.

import type { PageContext, PageObserver, PagePanels, PagePanel, PanelDisplaySetting } from "../../../companion-kit/src/pagepanels.ts";
import { readStoreRecord, writeStoreRecord } from "../../../companion-kit/src/storekept.ts";
import { QUICK_MAP, STYLE, followScene, mapPanelOf, partyPanel } from "../../phantasy-star-4/companion/pagepanels.ts";
import { actOnMapSettings, readMapSettings } from "../../phantasy-star-4/artmap.ts";
import { enemyNamesReader, panelViews } from "../panels.ts";
import type { PanelViews } from "../panels.ts";
import { ART_STORE_KEY, artPictureFromEvent, pictureViewFromEvent, rememberArtPicture, screenRect } from "../../shared/artmap.ts";
import type { PictureView } from "../../shared/artmap.ts";
import type { ArtPanelView } from "../../phantasy-star-4/panels.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { PS2_PANEL_STYLE } from "./panelstyle.ts";

import { techniqueView } from "../techniques.ts";
import { cloneView, itemName, shopView, toolView } from "../shop.ts";
import { drawClone, drawShop, drawTools } from "./shop.ts";
import { MARK_STYLE, TECH_STYLE, techniquePanel, withFight } from "./techniques.ts";
import { Walk, shure, floorKey } from "../walk.ts";
import { withTrail, WALK_STYLE } from "./walk.ts";
import { PLAN_STYLE, guidePanel, withPlan } from "./plan.ts";
import { Atlas, Maze, atlasReads, dungeonOf, planView, treasureLeft } from "../atlas.ts";
import type { Aim, PlanView } from "../atlas.ts";
import { doorNeeds, friendsOf, goalOf, storyAim } from "../goals.ts";
import type { GuidePage, GuideView } from "../goals.ts";
import { fightView } from "../battle.ts";

let showGoal = false;
const guidance: PanelDisplaySetting = {
  key: "phantasy-star-2.guidance",
  label: "Guidance",
  normal: "off",
  choices: [
    { value: "off", label: "Off" },
    { value: "next", label: "Next goal" },
  ],
  hint: () => "Show the next story step above the map. Tap it for the full hint.",
  changed: (value) => {
    showGoal = value === "next";
  },
};

/** The name of the record of floors seen among the game's kept records. */
export const KEPT_NAME = "explored.json";

/** The dungeon plan's choices, kept: the whole floor or the near map, and the help on it. */
const PLAN_KEPT = "plan.json";

/** What the plan needs beside the views: the dungeon being walked, the floor looked at, the chest asked for. */
class Plans {
  whole = true;
  ways = false;
  guide: GuidePage | null = null;
  private show: number | null = null;
  private chest: number | null = null;
  private maze: Maze | null = null;
  private at = -1;
  private readonly atlas: Atlas | null;
  constructor(rom: Uint8Array | null, kept: unknown) {
    this.atlas = atlasReads(rom) ? new Atlas(rom) : null;
    if (kept && typeof kept === "object") {
      const k = kept as { whole?: unknown; ways?: unknown; guide?: unknown };
      this.act({ guide: k.guide });
      this.whole = k.whole !== false;
      this.ways = k.ways === true;
    }
  }
  /** True when a kept choice changed. */
  act(a: { whole?: unknown; ways?: unknown; show?: unknown; chest?: unknown; guide?: unknown }): boolean {
    if (a.show === null || typeof a.show === "number") this.show = a.show;
    if (a.chest === null || typeof a.chest === "number") this.chest = a.chest;
    const kept = () => `${this.whole}${this.ways}${this.guide}`;
    const before = kept();
    if (a.guide === null || a.guide === "next" || a.guide === "friends" || a.guide === "treasure") this.guide = a.guide;
    if (typeof a.whole === "boolean") this.whole = a.whole;
    if (typeof a.ways === "boolean") this.ways = a.ways;
    return before !== kept();
  }
  /** The Guide page's words: only those of the page asked for. */
  hints(ram: Uint8Array): GuideView {
    const name = (id: number) => (this.atlas ? itemName(this.atlas.rom, id) : "");
    if (this.guide === "next") return { page: "next", next: goalOf(ram) };
    if (this.guide === "friends") return { page: "friends", friends: friendsOf(ram, name) };
    if (this.guide === "treasure" && this.atlas) return { page: "treasure", treasure: treasureLeft(this.atlas, ram, name) };
    return { page: null };
  }
  has(map: number): boolean {
    return this.atlas !== null && map !== 0x12 && dungeonOf(map) !== null;
  }
  view(v: PanelViews, ram: Uint8Array, seen: (map: number, width: number, height: number) => string): PlanView | undefined {
    const { area, spot } = v;
    if (!this.atlas || !spot?.party || !this.has(area.map)) return undefined;
    if (!this.maze?.maps.includes(area.map)) {
      this.maze = new Maze(this.atlas, area.map);
      this.chest = null;
    }
    // Another floor walked onto: the page is back with the party.
    if (area.map !== this.at) this.show = null;
    this.at = area.map;
    const maze = this.maze;
    const show = this.show !== null && maze.maps.includes(this.show) ? this.show : area.map;
    let aim: Aim | null = null;
    if (this.ways) {
      const wanted = this.chest;
      for (const m of wanted === null ? [] : maze.maps) {
        const c = maze.floor(m).chests.find((q) => q.id === wanted);
        if (c && !(ram[0xc780 + c.id] & 0x7f))
          aim = {
            what: c.item ? itemName(this.atlas.rom, c.item) : c.meseta ? `${c.meseta} MST` : "Empty chest",
            at: { map: m, x: c.x, y: c.y },
          };
      }
      aim ??= storyAim(ram, maze.maps);
      if (!aim) {
        // Nothing left for the story here: the way out.
        for (const m of maze.maps) {
          const out = maze.signs.get(m)!.find((s) => dungeonOf(m) && !maze.maps.includes(s.to.map));
          if (out && !aim) aim = { what: "Way out", at: { map: m, x: out.x, y: out.y } };
        }
      }
    }
    return planView(maze, {
      show,
      here: { map: area.map, x: (spot.party.x - 8) >> 4, y: (spot.party.y - 8) >> 4 },
      facing: { 270: 4, 90: 0, 180: 12, 0: 8 }[spot.party.angle] ?? 4,
      ways: this.ways,
      seen,
      ram,
      aim,
      itemName: (id) => itemName(this.atlas!.rom, id),
      needs: doorNeeds,
    });
  }
}

/** The PageObserver the page host feeds: every delivery observed in order, the views as the last one left them. */
export async function observeCompanion(context: PageContext): Promise<PageObserver<PanelViews>> {
  const walk = new Walk();
  const observe = panelViews(
    {
      kept: await readStoreRecord(context.store, KEPT_NAME),
      keep: (value) => writeStoreRecord(context.store, KEPT_NAME, value),
      now: () => context.now(),
    },
    context.rom,
  );
  const foeName = enemyNamesReader(context.rom);
  const plans = new Plans(context.rom, await readStoreRecord(context.store, PLAN_KEPT));
  let views: PanelViews = observe(new Uint8Array(0x10000));
  let settings = await readMapSettings(context.store);
  // The latest snapshot is looked at when views are asked for (a few times a second), not at every delivery.
  let latest: { ram: Uint8Array; frame: number } | null = null;
  let looked: Uint8Array | null = null;
  // The game-art picture of the town or field last built (artmap.ts), kept for the panel's window as Phantasy Star IV's is.
  let built: { key: string; areaKey: string; width: number; height: number } | null = null;
  let storedKey = "";
  let pictureView: PictureView | null = null;
  let gameStyle: GameStyleView | null = null;
  return {
    take(frame, ram, events) {
      for (const ev of events) {
        if (ev.kind === "jump") {
          walk.reset();
          latest = null;
          looked = null;
          views = observe(new Uint8Array(0x10000));
          built = null;
          storedKey = "";
        }
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        pictureView = pictureViewFromEvent(ev) ?? pictureView;
        const pic = artPictureFromEvent(ev);
        if (!pic) continue;
        const key = pic.key;
        built = { key, areaKey: ev.fields.areaKey ?? "", width: pic.width, height: pic.height };
        rememberArtPicture(key, pic.bytes);
        const map = Number(ev.fields.areaKey?.split(":")[1]);
        if (shure(map)) void context.store.set(floorKey(map), pic.bytes).catch(() => {});
        void context.store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (built?.key === key) storedKey = key;
          })
          .catch(() => {});
      }
      if (ram) {
        walk.take(frame, ram);
        latest = { ram, frame };
      }
    },
    views() {
      if (latest && latest.ram !== looked) {
        looked = latest.ram;
        views = observe(latest.ram, latest.frame, pictureView);
        const technique = techniqueView(latest.ram, context.rom, views.party, foeName);
        const shop = shopView(latest.ram, context.rom);
        const tools = toolView(latest.ram, context.rom);
        const clone = cloneView(latest.ram, context.rom);
        const fight = views.scene === "battle" ? fightView(latest.ram, context.rom, views.party, foeName) : null;
        if (tools) views.tools = tools;
        if (clone) views.clone = clone;
        if (fight) views.fight = fight;
        if (technique) views.technique = technique;
        if (shop) views.shop = shop;
      }
      const { area, spot } = views;
      const { goal, ...rest } = views;
      const hinted = latest && views.party.length ? { guide: plans.hints(latest.ram) } : {};
      const showing = { ...(showGoal && goal ? views : rest), ...hinted };
      if (!spot) return { ...showing, gameStyle };
      const matches = built !== null && built.areaKey === `ps2:${area.map}:${area.width}x${area.height}`;
      const art: ArtPanelView =
        matches && built
          ? {
              on: true,
              key: built.key,
              width: built.width,
              height: built.height,
              storeKey: ART_STORE_KEY,
              storeReady: storedKey === built.key,
              party: spot.party,
              screen: screenRect(spot.screen.x, spot.screen.y, pictureView),
              chests: views.chests ?? [],
              places: [],
            }
          : {
              on: false,
              key: "",
              width: 0,
              height: 0,
              storeKey: ART_STORE_KEY,
              storeReady: false,
              party: null,
              screen: null,
              chests: [],
              places: [],
            };
      // A place whose picture is not built yet says "Loading", as Phantasy Star IV's map does.
      const journey = art.on && views.scene === "walking" ? walk.view(area.map, art.key, area.cells, views.chests ?? []) : undefined;
      const maze = plans.has(area.map) && latest;
      const plan = maze && plans.whole ? plans.view(views, latest!.ram, observe.seen) : undefined;
      return {
        ...showing,
        ...(plan ? { plan } : maze && !plans.whole ? { near: true } : {}),
        ...(journey ? { journey } : {}),
        art,
        loading: !matches,
        gameStyle,
        mapStyle: settings.mapStyle,
        unexplored: settings.unexplored,
      };
    },
    act(action) {
      const plan = (action as { plan?: object } | null)?.plan;
      if (plan && plans.act(plan))
        void writeStoreRecord(context.store, PLAN_KEPT, { whole: plans.whole, ways: plans.ways, guide: plans.guide });
      settings = actOnMapSettings(settings, action, context.store);
    },
    close: () => observe.flush(),
  };
}

const map = withPlan(withTrail(mapPanelOf("phantasy-star-2")));
const tech = PS2_PANEL_STYLE.wrap(techniquePanel);
const storePanel: PagePanel<PanelViews> = {
  id: "shop",
  title: "Shop",
  draw(root, v, size) {
    if (v.tools) drawTools(root, v.tools, size);
    else if (v.clone) drawClone(root, v.clone, size);
    else drawShop(root, v.shop ?? null, size);
  },
};
const shop = PS2_PANEL_STYLE.wrap(storePanel);

export const pagePanels: PagePanels<PanelViews> = {
  oneScreenTabs: {},
  observe: observeCompanion,
  style: STYLE + MARK_STYLE + TECH_STYLE + WALK_STYLE + PLAN_STYLE + PS2_PANEL_STYLE.css,
  temporary: (v) => (v.technique ? tech : v.shop || v.tools || v.clone ? shop : null),
  follow: followScene,
  quick: QUICK_MAP,
  panels: [PS2_PANEL_STYLE.wrap(map), PS2_PANEL_STYLE.wrap(withFight(partyPanel)), PS2_PANEL_STYLE.wrap(guidePanel)],
  displaySettings: [PS2_PANEL_STYLE.display, guidance],
  dress: (p) => PS2_PANEL_STYLE.wrap(p),
};
