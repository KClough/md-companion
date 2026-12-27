// Aladdin's panels in the game's own look (gamestyle.ts): its gold capitals on black. The game
// draws no boxes, so tabs and buttons are outlined in the ramp's darkest gold. Names and headings are
// in the game's letters; sentences and figures in the plain ones, at the same Sizes.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { ALADDIN_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".al h3", ".al .lamp"],
  muted: [],
  buttons: [],
  accept: ALADDIN_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .al {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.35}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-bronze,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-text)}
 ${on} .al h3 {font-weight:normal;line-height:1.35}
 ${on} .al .lamp {line-height:1.35}
 ${on} .al .lamp i {color:var(--gs-bronze,var(--gs-text));font-size:inherit}
 ${on} .al .rows {row-gap:calc(var(--mm) * 1.2);align-items:baseline}
 ${on} .al .rows span, ${on} .al .note {color:var(--gs-sand,var(--gs-text))}
 ${on} .al .rows b {font-size:var(--gs-large);line-height:1.35;color:var(--gs-text)}
 ${on} .al .rows b.bad {color:#e08a8a}
 ${on} .al .al-tap, ${on} .al .al-key span, ${on} .al p, ${on} .al-top span {font-size:var(--gs-body);line-height:1.2}
 ${on} .al p, ${on} .al .note, ${on} .al .huge, ${on} .al-top span, ${on} .al .al-key span, ${on} .al-foes .tip, ${on} .al-foes b, ${on} .al-shop b, ${on} .al .rows b {font-family:system-ui,sans-serif;text-transform:none}
 ${on} .al .al-tap {font-family:inherit;border-color:var(--gs-bronze,var(--gs-text))}
 ${on} .al .al-tap[aria-pressed="true"] {border-color:#5dff8a}
 ${on} .al-foes, ${on} .al-shop {font-size:var(--gs-body);line-height:1.2;align-items:center}
 ${on} .al-foes b {font-size:var(--gs-large);font-weight:normal}
 ${on} .al-shop span {color:var(--gs-sand,var(--gs-text))}
 ${on} .al-shop b {font-weight:normal}
 ${on} .al-page .huge {font-size:calc(var(--gs-body)*3);line-height:1}
 `,
};

export const look = panelStyle("aladdin", ALADDIN_STYLE, text);
