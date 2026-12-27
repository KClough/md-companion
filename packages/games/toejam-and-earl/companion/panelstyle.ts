// ToeJam & Earl's panels in the game's own look (gamestyle.ts): the status bar's round yellow
// letters on its dark navy, framed by its purple band. The font has one case only, so every word is
// set in it as the status bar sets its words. Sentences and figures are plain letters (pages.ts): a line in the
// game's own is hard to read. Size 4 on the Duo's lower screen, the players' names Size 5.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { TOEJAM_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [],
  small: [],
  muted: [],
  buttons: [],
  accept: TOEJAM_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .tje {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.3}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:lowercase}
 ${on} .tje * {font-weight:normal}
 ${on} .tje .tje-title {font-family:system-ui,sans-serif;text-transform:none}
 ${on} .tje button {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-purple,var(--gs-text));border-radius:0}
 ${on} .tje button[aria-pressed="true"] {color:var(--gs-orange,var(--gs-text));border-color:var(--gs-orange,var(--gs-text))}
 ${on} .tje .snap-party {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-purple,var(--gs-text))}
 ${on} .tje .snap-party input {appearance:none;-webkit-appearance:none;margin:0;flex:none;width:1em;height:1em;display:grid;place-content:center;background:var(--gs-back);border:2px solid var(--gs-purple,var(--gs-text));border-radius:0}
 ${on} .tje .snap-party input:checked::before {content:"";width:0.5em;height:0.5em;background:var(--gs-text)}
 ${on} .tje .snap-party input:focus-visible {outline:2px solid var(--gs-text);outline-offset:2px}
 `,
};

export const look = panelStyle("toejam-and-earl", TOEJAM_STYLE, text);
