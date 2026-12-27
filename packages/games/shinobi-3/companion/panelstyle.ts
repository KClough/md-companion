import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { styleFacts } from "../gamestyle.ts";

/**
 * The game's letters slant: at reading distance its 8 passes for a 9, its 4 for a G and its B for an 8. The figures are
 * left out of the font, so that they come from the app's plain letters wherever they stand.
 */
export const letters = {
  charOf(code: number): string {
    const char = styleFacts.charOf(code);
    return char >= "0" && char <= "9" ? "" : char;
  },
};

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".shi strong", ".shi b"],
  muted: [],
  buttons: [],
  extraCss: (on, surface) => `
 ${on} .shi {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;}
 ${on} .shi strong {color:var(--gs-text);}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase;}
 ${surface} .pp-tabs button, ${surface} .pp-nav button {font-size:var(--gs-body);}
 ${on} .shi .say, ${on} .shi .say *, ${on} .shi .harm span.n {font-family:system-ui,sans-serif;text-transform:none;}
 ${on} .shi .n, ${on} .shi b, ${on} .shi strong, ${on} .shi h3, ${on} .shi .bar span, ${on} .shi .say em, ${on} .shi .signs i {font-weight:bold;}
 ${on} .shi .harm span {line-height:calc(1.12 * var(--gs-head));}
 ${on} .shi .harm span.n {font-size:var(--gs-head);}
 `,
};
export const look = panelStyle("shinobi-iii", letters, text);
