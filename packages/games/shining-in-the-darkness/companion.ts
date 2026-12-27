// Shining in the Darkness companion logic, shared by the Node host beside the game on the PC
// (host.ts) and the page host (companion/pagepanels.ts). Work RAM in, views out. The views hold only what
// the player has found or asked for (options.ts, and the taps in `Guide`): what is left out here never
// reaches a page. The squares walked are the game's own bitmap at $FF1900, so they follow game saves,
// saved states and rewind; what the party has faced is met.ts. Pure apart from what is kept.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { GainWatch, compareView } from "./compare.ts";
import { aroundView, fightView, spellsView } from "./battle.ts";
import { goalSpots, storyView, toldStory } from "./goals.ts";
import { backWay, goalWay, leftBehind, marksOf, ordersView } from "./labyrinth.ts";
import { Met } from "./met.ts";
import { choices, keepLayout, layoutRecord, startFrom } from "./options.ts";
import { QUIET, readAutomap, readParty } from "./panels.ts";
import type { Guide, SitdViews } from "./panels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

export const SETTINGS_FILE = "settings.json";
export const GUIDE_FILE = "guide.json";

/** Only what is known, and only a plain yes: anything else stays put away. */
export function keptGuide(value: unknown, before: Guide = QUIET): Guide {
  const v = (value ?? {}) as Partial<Record<keyof Guide, unknown>>;
  const out = { ...before };
  for (const key of Object.keys(QUIET) as (keyof Guide)[]) if (typeof v[key] === "boolean") out[key] = v[key];
  return out;
}

export function openCompanion(setup: PanelSetup): PanelLogic<SitdViews> {
  const earlier = setup.kept[GUIDE_FILE];
  startFrom(setup.kept[SETTINGS_FILE], earlier);
  // Who kept "how" open in an earlier version had the goal with it.
  let guide = keptGuide(earlier, { ...QUIET, goal: (earlier as { how?: unknown } | null | undefined)?.how === true });
  const met = new Met();
  let gameStyle: GameStyleView | null = null;
  const gains = new GainWatch();
  return {
    event(ev) {
      // A rewind or a loaded position: what was seen before is not play that led here.
      if (ev.kind === "jump") {
        gains.clear();
        met.forget();
      }
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe(ram, frame) {
      const automap = readAutomap(ram, choices, met.look(ram));
      const party = readParty(ram);
      // Looked at whatever else shows, so that the bag and the levels before a gain are always known.
      const gain = gains.look(frame, ram, setup.rom);
      const compare = compareView(ram, setup.rom) ?? gain;
      const { rom } = setup;
      const fight = fightView(ram, rom);
      const orders = rom && party.on ? ordersView(ram, rom, party.gold) : null;
      const lettered = choices.names || choices.walls || choices.chests === "what";
      const back = guide.back && !fight ? backWay(ram) : null;
      return {
        on: automap.on || party.on,
        automap,
        party: guide.goal ? party : { ...party, goal: "" },
        unexplored: automap.unexplored,
        mapView: choices.view,
        ...(gameStyle ? { gameStyle } : {}),
        ...(compare ? { compare } : {}),
        guide,
        fight,
        around: fight ? null : aroundView(ram, rom),
        casters: party.on ? spellsView(ram, rom) : null,
        story: party.on ? toldStory(storyView(ram, guide.missed ? leftBehind(ram, rom) : []), guide) : null,
        orders: orders && !guide.ores ? { ...orders, left: null } : orders,
        ...(lettered && automap.on && !fight ? { marks: marksOf(ram, rom, choices) } : {}),
        ...(choices.way && automap.on && !fight ? { way: goalWay(ram, rom, goalSpots(ram), choices.walls) } : {}),
        ...(back ? { back } : {}),
      };
    },
    act(action) {
      const a = action as { unexplored?: unknown; guide?: unknown } | null;
      if (a?.guide) {
        guide = keptGuide(a.guide, guide);
        // What an earlier version kept there stays: the menu's rows begin with it (options.ts).
        setup.keep(GUIDE_FILE, { ...(earlier as object | null | undefined), ...guide });
      }
      if (a?.unexplored !== "shown" && a?.unexplored !== "hidden") return;
      keepLayout(a.unexplored === "shown");
      setup.keep(SETTINGS_FILE, layoutRecord(choices.layout));
    },
  };
}
