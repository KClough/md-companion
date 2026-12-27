// "Second screen theme: Game / Standard" for Ys III (packages/games/shared/panelstyle.ts): its black
// boxes with their thin white edge and its own letters, on every panel.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { YS3_STYLE, ysLookFits } from "../gamestyle.ts";

// On the Duo's lower screen (1280 x 960, 8.13 device pixels a unit): body text at Size 4, names at Size 5.
export const YS3_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".ys-status > b", ".ys-page .head b"],
  muted: [".ys-status span"],
  buttons: [".ys-page .bar button"],
  accept: ysLookFits,
};
export const YS3_PANEL_STYLE = panelStyle("ys-3", YS3_STYLE, YS3_PANEL_TEXT);
