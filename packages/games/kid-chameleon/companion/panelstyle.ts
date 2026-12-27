import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { kidStyle } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".kidStats strong", ".kidLevels strong"],
  muted: [],
  buttons: [],
  accept: (look) => look.back === "#000000",
  extraCss: (on, surface) => `
 ${on},${on} button,${surface} .pp-nav,${surface} .pp-nav button,${surface} .pp-tabs button {text-transform:uppercase}
 ${on} .kidStats, ${on} .kidLevels, ${on} .kidMap,${surface} .pp-nav button,${surface} .pp-tabs button {font-size:var(--gs-body);line-height:1.3}
 ${on} .kidStats .kidKey,${on} .kidCell.here,${on} .kidBadge {color:#000}
 ${on} .kidBadge.arrive {color:#ffe25b;text-transform:none}
 `,
};
export const look = panelStyle("kid-chameleon", kidStyle, text);
