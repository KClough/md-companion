// Jungle Strike's panels: Desert Strike's level overview and status
// (../../desert-strike/companion/pagepanels.ts), fed by the same observer as this game's Node host
// (host.ts) with Jungle Strike's status words and level facts, and the Weapons, Plan and Crew pages
// (../../desert-strike/companion/tacticspanels.ts) with this game's own tables (../tactics.ts).

import type { PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { showLine, strikePagePanels } from "../../desert-strike/companion/pagepanels.ts";
import { TACTICS_PANELS, withTactics } from "../../desert-strike/companion/tacticspanels.ts";
import type { StrikeViews } from "../../desert-strike/panels.ts";
import { JUNGLE_LEVEL } from "../module.ts";
import { JUNGLE_STATUS } from "../panels.ts";
import { JUNGLE_TACTICS } from "../tactics.ts";
import { JUNGLE_PANEL_STYLE } from "./panelstyle.ts";

export const pagePanels: PagePanels<StrikeViews> = {
  ...withTactics(
    strikePagePanels(JUNGLE_STATUS, JUNGLE_LEVEL, JUNGLE_PANEL_STYLE, { panels: TACTICS_PANELS, style: "" }),
    JUNGLE_TACTICS,
    showLine,
  ),
  oneScreenTabs: {},
};
