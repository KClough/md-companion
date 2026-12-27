// Aerobiz's panels in the game's own look (Display: "Second screen theme"), from ../gamestyle.ts: the
// message window's white letters and white line, on its palette's darkest blue. On the Duo's second
// screen every word is Size 4 and names and headings Size 5; nothing is grey.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { AEROBIZ_STYLE } from "../gamestyle.ts";

export const AEROBIZ_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".abiz h3"],
  muted: [],
  buttons: [".abiz button"],
  backAccent: "night",
};
export const AEROBIZ_PANEL_STYLE = panelStyle("aerobiz", AEROBIZ_STYLE, AEROBIZ_PANEL_TEXT);
