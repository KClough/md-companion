// Ecco Jr.'s panels: one, the Map (findmap.ts): what the level asks for and the level's map with
// the dolphin on it, shown while he swims in a level. Fed by the game module's watchers (map.ts for
// the level's picture, icons.ts for the task pictures) and work RAM (find.ts).

import type { PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { eccoPagePanels } from "../../shared/eccomappanel.ts";
import { JR_MAP } from "../map.ts";
import { JrObserver } from "./find.ts";
import type { JrViews } from "./find.ts";
import { FIND_STYLE, findMap } from "./findmap.ts";

const shared = eccoPagePanels(JR_MAP);

export const pagePanels: PagePanels<JrViews> = {
  observe: async () => new JrObserver(),
  style: `${shared.style ?? ""}${FIND_STYLE}`,
  panels: [findMap],
  // The task boxes go to the wide picture's top corners, and the squares stand at the foot.
  oneScreenTabs: {},
};
