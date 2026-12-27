// The shop helper: beside the highlighted piece of a shop's list or the equip page, who gains or loses
// what by it (the shared box: packages/games/shared/rowhelper.ts). For a player with one screen.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { shopHelperStyle } from "../../phantasy-star-4/companion/shophelper.ts";
import { rowHelper } from "../../shared/rowhelper.ts";
import type { CompareView } from "../compare.ts";
import type { PanelViews } from "../panels.ts";
import { PS3_PANEL_STYLE, PS3_PANEL_TEXT } from "./panelstyle.ts";

type Brief = CompareView["brief"][number]["notes"][number];
export const briefText = (note: Brief): string => (note.dir ? `${note.dir > 0 ? "▲" : "▼"}${note.text}` : note.text);

/** The wide box has room for 22 letters: a member's figures go on to another line, each whole. */
export const HELPER_CSS = `
  .ps3-helper { white-space: normal; }
  .ps3-helper .note { display: inline-block; white-space: nowrap; }
  .psc-beside[data-form="wide"] .ps3-helper div { margin-left: 1em; text-indent: -1em; }
  .psc-beside[data-form="wide"] .ps3-helper .note { text-indent: 0; }
`;

const helperPanel: PagePanel<PanelViews> = {
  id: "shop-helper",
  title: "Shop helper",
  draw(root, { compare }) {
    if (!compare) return;
    const key = `${root.dataset.form}|${JSON.stringify(compare.brief)}`;
    if (root.querySelector<HTMLElement>(".ps4-helper")?.dataset.key === key) return;
    const box = document.createElement("div");
    box.className = "ps4-helper ps3-helper";
    box.dataset.key = key;
    for (const member of compare.brief) {
      const line = document.createElement("div");
      line.textContent = `${member.name} `;
      for (const note of member.notes.length ? member.notes : [{ text: "same", dir: 0 }]) {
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

/** Shown only while a list is open on a piece someone here can wear. */
export const compareHelper = rowHelper<PanelViews>({
  label: "Shop helper",
  hint: "What the selected piece changes, beside it. Auto: only when the panels are not shown elsewhere.",
  letterMm: PS3_PANEL_TEXT.bodyMm,
  place: ({ compare }) => (compare?.place && compare.brief.length ? compare.place : null),
  panel: PS3_PANEL_STYLE.wrap(helperPanel),
  style: PS3_PANEL_STYLE.css + shopHelperStyle + HELPER_CSS,
});
