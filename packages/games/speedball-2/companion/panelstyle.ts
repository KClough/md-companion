// Speedball 2's pages in the game's own look (Display: "Second screen theme"), from ../gamestyle.ts. On
// the Duo's second screen every word is Size 4 and headings are Size 5; nothing is grey.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { SPEEDBALL_STYLE } from "../gamestyle.ts";

export const SPEEDBALL_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".sb2 h3"],
  muted: [],
  buttons: [".sb2 button"],
};
export const SPEEDBALL_PANEL_STYLE = panelStyle("speedball-2", SPEEDBALL_STYLE, SPEEDBALL_PANEL_TEXT);
