// Sword of Vermilion's companion logic, for the page host (companion/pagepanels.ts): work RAM in,
// the automap and party out. The squares the hero has seen are kept between sessions as
// "seen.json" (cell numbers only, shared/explored.ts): one record for this copy of the app, not one
// per save slot. Pure apart from `keep`.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { asBox } from "./gamestyle.ts";
import { Explored } from "../shared/explored.ts";
import { readAtlas } from "./atlas.ts";
import { GainWatch, compareView, fightView } from "./compare.ts";
import { Land, OFF, QUIET, landView, markSeen, playing, readMap, readParty, travel } from "./panels.ts";
import type { Guide, SovViews } from "./panels.ts";
import { storyView } from "./story.ts";
import { readWorld } from "./world.ts";
import type { World } from "./world.ts";

export const SEEN_FILE = "seen.json";
/** What the player asked to be told (Guide), kept for this copy of the app. */
export const GUIDE_FILE = "guide.json";

const guideOf = (kept: unknown): Guide => {
  const k = (kept && typeof kept === "object" ? kept : {}) as Partial<Guide>;
  return { how: k.how === true, signs: k.signs === true, towns: k.towns === true };
};

/** The world, or null when this ROM's tables are not where the (UE) copy has them. */
export function worldOf(rom: Uint8Array | null): World | null {
  if (!rom) return null;
  const world = readWorld(rom);
  return [...world.items, ...world.spells, ...world.equipment].some((n) => n.startsWith("#")) ? null : world;
}

export function openCompanion(setup: PanelSetup): PanelLogic<SovViews> {
  const world = worldOf(setup.rom);
  const kept = setup.kept[SEEN_FILE];
  const seen = Explored.decode(typeof kept === "string" ? kept : null);
  const atlas = world && setup.rom ? readAtlas(setup.rom, world) : null;
  const land = new Land();
  let guide = guideOf(setup.kept[GUIDE_FILE] ?? QUIET);
  let gameStyle: GameStyleView | null = null;
  const gains = new GainWatch();
  return {
    event(ev) {
      // A rewind or a loaded position: what was seen before is not play that led here.
      if (ev.kind === "jump") gains.clear();
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    act(action) {
      if (!action || typeof action !== "object") return;
      if ("levelSeen" in action) gains.levelSeen();
      if ("guide" in action) {
        guide = guideOf({ ...guide, ...(action.guide as Partial<Guide>) });
        setup.keep(GUIDE_FILE, guide);
      }
    },
    observe(ram, frame) {
      if (!world || !atlas) return OFF;
      if (markSeen(ram, seen) > 0) setup.keep(SEEN_FILE, seen.encode());
      const story = playing(ram) ? storyView(ram) : undefined;
      const map = readMap(ram, world, seen, guide, atlas, land, story?.at);
      const party = readParty(ram, world);
      // Looked at whatever else shows, so that the bag and the level before a gain are always known.
      const gain = gains.look(frame, ram, setup.rom);
      const compare = compareView(ram, setup.rom) ?? gain;
      const way = travel(ram, map, party);
      const fight = fightView(ram, setup.rom, atlas);
      return {
        on: map.on || party.on,
        map,
        party,
        // The first towns have hints of their own; after them the story's next aim stands there.
        travel: way.place && !way.hint && story ? { ...way, hint: `${story.aim}.` } : way,
        guide,
        ...(story ? { story, land: landView(ram, land.read(ram, world, seen), guide, story.at) } : {}),
        ...(fight ? { fight } : {}),
        ...(gameStyle ? { gameStyle } : {}),
        ...(compare ? { compare, ...(gameStyle ? { passingStyle: asBox(gameStyle) } : {}) } : {}),
      };
    },
  };
}
