// Buck Rogers' panels in the game's own look (gamestyle.ts): the message boxes' capitals in their
// blue frame, on the boxes' black. Colours as the game uses them: its ordinary yellow for text, the
// white of its headings for ours, the green of a name for the team's names and the hit bars, its red
// for a member who is down.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { BUCK_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".buck h3", ".buck .fig"],
  // Only the narrow column beside the map has smaller letters.
  small: [".buck.map .sub", ".buck.map .fact", ".buck.map button"],
  muted: [],
  buttons: [".buck button"],
  // The font is capitals only, so every word is drawn in capitals, the tab row's too.
  extraCss: (on, surface) => `
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${on} .buck {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.3}
 ${on} .buck h3 {color:var(--gs-heading,var(--gs-text));font-weight:400}
 ${on} .buck.team h3 {color:var(--gs-name,var(--gs-text))}
 ${on} .buck li b {color:var(--gs-heading,var(--gs-text));font-weight:400}
 ${on} .buck section {border-bottom:2px solid var(--gs-frame,var(--gs-text))}
 ${on} .buck .on {color:var(--gs-heading,var(--gs-text))}
 ${on} .buck .good {color:var(--gs-name,var(--gs-text))}
 ${on} .buck .warn {color:var(--gs-warning,#ff9a8a)}
 ${on} .buck .bar {background:#1c1c1c}
 ${on} .buck .bar i {background:var(--gs-name,var(--gs-text))}
 ${on} .buck .hurt .bar i {background:var(--gs-text)}
 ${on} .buck .bad .bar i {background:var(--gs-warning,#e06a5a)}
 ${on} .buck .bad .state {color:var(--gs-warning,#ff9a8a)}
 `,
};

export const look = panelStyle("buck-rogers", BUCK_STYLE, text);
