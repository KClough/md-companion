// Shining Force's companion logic, for the page host (companion/pagepanels.ts): work RAM in, the
// Force's members and coins out, with the item, class and spell tables read from the ROM once.
// Map pictures arrive masked. The marker follows the leader independently. The watcher also says which
// menu the game is in (a shop's list, the priest) and sends a battlefield's ground. One choice is
// kept: whether the player asked to see what is hidden.

import type { PanelLogic, PanelSetup, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { BATTLE_GROUND, BATTLE_UNITS, TOWN_MAP } from "./townmap.ts";
import {
  areaKey,
  CURRENT_SHOP,
  CURSOR_POSITION,
  fieldLayout,
  LAND_FIX,
  MAP_SPRITE_POSITION,
  MENU_AT,
  readShop,
  readTables,
  readViews,
} from "./panels.ts";
import type { SfViews } from "./panels.ts";
import { promotions, shopStock } from "./facts.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import { KeptPart, SentOnce, firstKey } from "../shared/sentonce.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

/** What a page asks of this logic: show or cover what is hidden. */
export interface ShowSecrets {
  secrets: boolean;
}
const KEPT = "pages.json";

/**
 * The game's pictures in base64: the town as far as it is seen, the battlefield's ground, the units. Sent only when
 * new (shared/sentonce.ts).
 */
export interface Pictures {
  key: number;
  town: string;
  ground: string;
  units: string;
}
/** The pictures last received on this page, shared by all its panels. */
const picturesKept = new KeptPart<Pictures>();
/** The views with their pictures filled in; without `town`, `ground` and `sprites` until the pictures arrive. */
export function withPictures(v: SfViews, tools: PanelTools | undefined): SfViews {
  if (!v.pictures) return v;
  const got = picturesKept.of(v.pictures, tools);
  const { pictures: _, town, ground, sprites, ...rest } = v;
  if (!got) return rest;
  return {
    ...rest,
    ...(town ? { town: { ...town, art: got.town } } : {}),
    ...(ground ? { ground: { ...ground, art: got.ground } } : {}),
    ...(sprites !== undefined ? { sprites: got.units } : {}),
  };
}

export function openCompanion(setup: PanelSetup): PanelLogic<SfViews> {
  let key = "";
  let pictures: Pictures = { key: firstKey(), town: "", ground: "", units: "" };
  const once = new SentOnce<Pictures>();
  const change = (to: Partial<Pictures>) => {
    pictures = { ...pictures, ...to, key: pictures.key + 1 };
  };
  const tables = readTables(setup.rom);
  // The window look the watcher sends (gamestyle.ts), sent with every view, for the Game theme.
  let gameStyle: GameStyleView | null = null;
  // Whether the Land effect Tweak is on, from the watcher (module.ts), for the damage forecast.
  let landFixed = false;
  let menu = "";
  let ground: SfViews["ground"] = null;
  let secrets = (setup.kept[KEPT] as ShowSecrets | undefined)?.secrets === true;
  return {
    event(ev) {
      if (ev.kind === "jump" || ev.kind === "campaign") {
        key = "";
        ground = null;
        change({ town: "", ground: "", units: "" });
      }
      if (ev.kind === TOWN_MAP) {
        key = ev.fields.key;
        change({ town: bytesToBase64(ev.data) });
      }
      if (ev.kind === BATTLE_GROUND) {
        ground = ev.fields.key ? { key: ev.fields.key, art: "" } : null;
        change({ ground: ground ? bytesToBase64(ev.data) : "" });
      }
      if (ev.kind === BATTLE_UNITS) change({ units: bytesToBase64(ev.data) });
      if (ev.kind === LAND_FIX) landFixed = ev.fields.on === "1";
      if (ev.kind === MENU_AT) menu = ev.fields.at;
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    act(action) {
      if (once.asked(action)) return;
      const asked = action as Partial<ShowSecrets> | null;
      if (typeof asked?.secrets !== "boolean") return;
      secrets = asked.secrets;
      setup.keep(KEPT, { secrets } satisfies ShowSecrets);
    },
    observe: (ram) => {
      const views = readViews(ram, tables, landFixed, tables ? setup.rom : null);
      if (views.on) {
        views.secrets = secrets;
        if (tables && setup.rom) {
          views.promotions = promotions(setup.rom, ram, views.members);
          views.shop = menu === "list" || menu === "shop" ? readShop(ram, shopStock(setup.rom, ram[CURRENT_SHOP]), menu === "list") : null;
          views.priest = menu === "priest";
        }
        if (views.field && ground) views.ground = ground;
        if (views.field && pictures.units) views.sprites = "";
      }
      if (views.on && !views.field && key === String(areaKey(ram)) && pictures.town) {
        const pos = fieldLayout(ram) ? CURSOR_POSITION : MAP_SPRITE_POSITION;
        views.town = { key, art: "", x: ram[pos], y: ram[pos + 1] };
      }
      if (views.town || views.ground || views.sprites !== undefined) views.pictures = once.part(pictures);
      return gameStyle ? { ...views, gameStyle } : views;
    },
  };
}
