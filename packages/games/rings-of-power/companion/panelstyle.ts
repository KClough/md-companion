// Rings of Power's panels in the game's own look (gamestyle.ts): the side menu's small capitals in
// the white of its marked row on the dark brown of its palette, headings in its yellow, and its
// dusty rose stone for lines and outlines. A marked row or button is the menu's own white bar with
// dark letters. The menu draws no boxes, so buttons have a plain outline.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { ROP_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".rop .head"],
  // Nothing smaller than the body: on a handheld's second screen a Size under it is too small to read.
  small: [],
  muted: [],
  // Its 1 is narrow: close in every line.
  digitColumns: [],
  buttons: [],
  backAccent: "bark",
  accept: ROP_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .rop {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.3;gap:calc(var(--gs-step) * 1.5)}
 ${on} .rop b {color:var(--gs-text)}
 ${on} .rop .head {color:var(--gs-yellow,var(--gs-text))}
 ${on} .rop .stock {border-bottom:2px solid var(--gs-stone,var(--gs-text))}
 ${on} .rop .row:not(.learn), ${on} .rop .taught {border-bottom:2px solid var(--gs-stone,var(--gs-text))}
 ${on} .rop .meter {background:var(--gs-back);outline:2px solid var(--gs-stone,var(--gs-text))}
 ${on} .rop .fill {background:var(--gs-red,var(--gs-text))}
 ${on} .rop .power .fill {background:var(--gs-yellow,var(--gs-text))}
 ${on} .rop button {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-stone,var(--gs-text));border-radius:0}
 ${on} .rop .row.on, ${on} .rop .row.on *, ${on} .rop button[aria-pressed=true] {background:var(--gs-text);color:var(--gs-back)}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button {font-size:var(--gs-body);border:2px solid var(--gs-stone,var(--gs-text));border-image:none}
 `,
};

export const look = panelStyle("rings-of-power", ROP_STYLE, text);
