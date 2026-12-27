import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".cv h3", ".cv b"],
  muted: [],
  buttons: [],
  extraCss: (on, surface) => `
    ${on}, ${surface} .pp-nav, ${surface} .pp-tabs { text-transform:uppercase; }
    ${on} :is(.cv, .cv-map, .cv-words, .cv-empty, .compare-table) { color:var(--gs-text); font-family:var(--gs-font),system-ui,sans-serif; text-transform:uppercase; }
    ${on} :is(.cv-line, .cv-words, .cv-empty, .cv-tap) { font-size:var(--gs-body); font-weight:normal; }
    ${on} .cv-tap { color:var(--gs-text); background:var(--gs-back); border:2px solid var(--gs-metal); border-radius:0; text-transform:inherit; }
    ${on} .cv-tap[aria-pressed=true] { color:#5dff8a; border-color:#5dff8a; }
    ${on} .cv h3 { color:var(--gs-metal); }
    ${on} .cv .meter { --fill:var(--gs-life); --empty:var(--gs-light); }
    @media (min-width: 1400px) and (min-height: 850px) {
      #psc-companion ${on} .cv, #psc-companion ${on} .cv * { font-size:max(var(--gs-body), calc(3 * var(--gs-step))); }
      #psc-companion ${on} .cv b, #psc-companion ${on} .cv h3 { font-size:max(var(--gs-head), calc(4 * var(--gs-step))); }
    }
    ${surface} .pp-nav button, ${surface} .pp-tabs button { font-size:var(--gs-body); }
  `,
};
export const look = panelStyle("castlevania-bloodlines", STYLE, text);
