// Herzog Zwei's panels in the game's own look (Display: "Second screen theme"), from the facts in
// ../gamestyle.ts. The order menu is cyan capitals with a blue edge on black, its prices in yellow,
// inside the radar's bevelled box: the panels are that black and cyan, figures and costs in the
// game's yellow. The two sides' colours and the low marks keep theirs (meaning). The font has
// capitals only, so the panels and the tab row are drawn in capitals.
// Sizes: body, figures, buttons and tab names 4, headings 5, the map's key 4.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { HZ_STYLE } from "../gamestyle.ts";

export const HZ_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".hz-status th"],
  muted: [],
  // Its 1 is narrow: close in every line; the Buy tables ask for the digits that stand under each other (buypanel.ts).
  digitColumns: [],
  buttons: [".hz button", ".hz-status button"],
  extraCss: (on, surface) => `
  ${on} .hz, ${on} .hz button, ${on} .hz-buy, ${on} .hz-status, ${on} .hz-status button, ${on} .kit, ${on} .kit button, ${surface} .pp-nav, ${surface} .pp-nav button { text-transform: uppercase; }
  ${on} .hz-status td { color: var(--gs-figure); }
  ${on} .hz button.lit, ${on} .hz-status button.lit { color: var(--gs-figure); }
  ${on} .hz-status td:first-child { color: var(--gs-text); }
  ${on} .hz-status .low { color: #ff9b3d; }
  ${on} .hz-status th.you { color: #ff4040; }
  ${on} .hz-status th.cpu { color: #4fc3ff; }
  ${surface} .pp-tabs button, ${surface} .pp-nav button { font-size: var(--gs-body); }`,
};
export const HZ_PANEL_STYLE = panelStyle("herzog-zwei", HZ_STYLE, HZ_PANEL_TEXT);
