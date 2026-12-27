import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { RACER_STYLE } from "../gamestyle.ts";

// On the Duo's lower screen (8.13 device pixels a unit): words at Size 4, headings at Size 5. The letters are capitals only.
export const RACER_TEXT: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [],
  muted: [],
  buttons: [],
  extraCss: (on, surface) =>
    `${on}, ${on} canvas, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}`,
};
export const look = panelStyle("rock-n-roll-racing", RACER_STYLE, RACER_TEXT);
