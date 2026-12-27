// Ecco: The Tides of Time's panels: the level map and Status (air and health as bars and the
// level's name, status.ts), shown while the map is (Ecco swimming in a level); both from
// shared/eccostatuspanel.ts, fed by the game module's watcher (map.ts) and work RAM. The Map panel
// is this game's own (mappanel.ts): the shared map, with the glyphs Ecco has met marked on it unless
// "Map marks" is Off (guide.ts keeps them, from what glyphs.ts reads on every frame). The Clues
// panel (cluespanel.ts) lists the messages the game has shown Ecco in the level, to read again.

import type { PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { eccoStatusPanels } from "../../shared/eccostatuspanel.ts";
import { TIDES_MAP } from "../map.ts";
import { statusOf } from "../status.ts";
import { openGuide } from "./guide.ts";
import type { TidesViews } from "./guide.ts";
import { CLUES_STYLE, cluesPanel } from "./cluespanel.ts";
import { MARKS_DISPLAY, MARKS_STYLE, tidesMap } from "./mappanel.ts";
import { TIDES_PANEL_STYLE } from "./panelstyle.ts";

const base = eccoStatusPanels(TIDES_MAP, statusOf, TIDES_PANEL_STYLE);

export const pagePanels: PagePanels<TidesViews> = {
  observe: async (context) => openGuide(await base.observe!(context), context.store, context.rom),
  style: `${base.style ?? ""}${MARKS_STYLE}${CLUES_STYLE}`,
  panels: [TIDES_PANEL_STYLE.wrap(tidesMap), ...base.panels.slice(1), TIDES_PANEL_STYLE.wrap(cluesPanel)],
  displaySettings: [...(base.displaySettings ?? []), MARKS_DISPLAY],
  dress: (p) => TIDES_PANEL_STYLE.wrap(p),
  oneScreenTabs: base.oneScreenTabs,
};
