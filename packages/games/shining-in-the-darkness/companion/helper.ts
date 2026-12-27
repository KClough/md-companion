// The shop helper: beside the highlighted piece of a shop's counter or the Equip page, who gains or
// loses what by it (the shared box: packages/games/shared/rowhelper.ts). For a player with one screen.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { shopHelperStyle } from "../../phantasy-star-4/companion/shophelper.ts";
import { rowHelper } from "../../shared/rowhelper.ts";
import type { BriefNote } from "../compare.ts";
import type { SitdViews } from "../panels.ts";
import { SITD_PANEL_STYLE, SITD_PANEL_TEXT } from "./panelstyle.ts";

/** A figure has an arrow; words stand by themselves in the arrow's colour. */
const briefText = ({ text, dir, word }: BriefNote): string => (word || !dir ? text : `${dir > 0 ? "▲" : "▼"}${text}`);

/** The wide box has room for 22 letters: what does not fit goes on to another line, each note whole. */
const HELPER_CSS = `
  .sitd-helper { white-space: normal; }
  .psc-beside[data-form="wide"] .sitd-helper .note { display: inline-block; white-space: nowrap; }
`;

const helperPanel: PagePanel<SitdViews> = {
  id: "shop-helper",
  title: "Shop helper",
  draw(root, { compare }) {
    if (!compare) return;
    const key = `${root.dataset.form}|${JSON.stringify(compare.brief)}`;
    if (root.querySelector<HTMLElement>(".ps4-helper")?.dataset.key === key) return;
    const box = document.createElement("div");
    box.className = "ps4-helper sitd-helper";
    box.dataset.key = key;
    for (const member of compare.brief) {
      const line = document.createElement("div");
      line.textContent = `${member.name} `;
      for (const note of member.notes.length ? member.notes : ([{ text: "same", dir: 0 }] satisfies BriefNote[])) {
        const part = document.createElement("span");
        part.className = `note ${note.dir > 0 ? "good" : note.dir < 0 ? "bad" : "worn"}`;
        part.textContent = briefText(note);
        line.append(part, " ");
      }
      box.appendChild(line);
    }
    root.replaceChildren(box);
  },
};

/** Shown only while a list is open on a piece someone here can use. */
export const compareHelper = rowHelper<SitdViews>({
  label: "Shop helper",
  hint: "What the selected piece changes, beside it. Auto: only when the panels are not shown elsewhere.",
  letterMm: SITD_PANEL_TEXT.bodyMm,
  place: ({ compare }) => (compare?.place && compare.brief.length ? compare.place : null),
  panel: SITD_PANEL_STYLE.wrap(helperPanel),
  style: SITD_PANEL_STYLE.css + shopHelperStyle + HELPER_CSS,
});
