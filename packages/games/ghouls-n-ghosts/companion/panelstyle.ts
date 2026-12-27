import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { GHOULS_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".gg .top > b", ".gg .tell .big"],
  muted: [],
  buttons: [".gg .tell"],
  waitForLetters: true,
  // The game has capitals only.
  extraCss: (on, surface) => `
 ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-title, ${surface} .pp-list button {text-transform:uppercase}
 ${on} .gg {text-transform:uppercase;color:var(--gs-text);line-height:1.35}
 ${on} .gg b, ${on} .gg th, ${on} .gg .n {color:var(--gs-white)}
 ${on} .gg tr.held {background:var(--gs-red)}
 ${on} .gg tr.held td {color:var(--gs-white)}
 `,
};
export const look = panelStyle("ghouls-n-ghosts", GHOULS_STYLE, text);
