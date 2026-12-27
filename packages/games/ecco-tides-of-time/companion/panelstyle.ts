// "Second screen theme: Game / Standard" for Ecco: The Tides of Time (packages/games/shared/panelstyle.ts):
// reuses Ecco the Dolphin's panel text rules and Duo sizes with Ecco 2's font and ocean palette, and
// adds the Map panel's own button and key (companion/mappanel.ts) in the same ocean-blue borders and the
// Clues panel's lines and its button (companion/cluespanel.ts) in the game's capitals.

import { ECCO_PANEL_TEXT } from "../../ecco-the-dolphin/companion/panelstyle.ts";
import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { TIDES_STYLE } from "../gamestyle.ts";

export const TIDES_PANEL_TEXT: PanelStyleText = {
  ...ECCO_PANEL_TEXT,
  small: [...(ECCO_PANEL_TEXT.small ?? []), ".eccomap.tides .key", ".eccomap.tides .key *", ".eccomap.tides .foot button"],
  extraCss: (on, surface) => `${ECCO_PANEL_TEXT.extraCss?.(on, surface) ?? ""}
  ${on} .eccomap.tides button, ${on} .eccoclues .kept button { background: var(--gs-deep); border: 2px solid var(--gs-border); border-radius: 0; color: var(--gs-text); font-size: var(--gs-body); line-height: 1.25; }
  ${on} .eccomap.tides .foot button { font-size: var(--gs-small); line-height: 1; }
  ${on} .eccomap.tides .key { color: var(--gs-text); }
  ${on} .eccoclues { text-transform: uppercase; color: var(--gs-text); line-height: 1.25; gap: calc(var(--mm) * 4); }
  ${on} .eccoclues .note { color: var(--gs-muted); }
  ${on} .eccoclues .kept { color: var(--gs-muted); border-top-color: var(--gs-border); }`,
};
export const TIDES_PANEL_STYLE = panelStyle("ecco-tides-of-time", TIDES_STYLE, TIDES_PANEL_TEXT);
