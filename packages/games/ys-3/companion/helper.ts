// The shop helper: beside the line under the game's cursor at a shop's list or on the Equipment page,
// what it changes in a few words (the shared box: packages/games/shared/rowhelper.ts). For one screen.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { shopHelperStyle } from "../../phantasy-star-4/companion/shophelper.ts";
import { el } from "../../shared/dom.ts";
import { rowHelper } from "../../shared/rowhelper.ts";
import type { YsViews } from "../companion.ts";
import { YS3_PANEL_STYLE, YS3_PANEL_TEXT } from "./panelstyle.ts";

const helperPanel: PagePanel<YsViews> = {
  id: "shop-helper",
  title: "Shop helper",
  draw(root, { compare }) {
    if (!compare) return;
    const key = `${root.dataset.form}|${JSON.stringify(compare.brief)}`;
    if (root.querySelector<HTMLElement>(".ps4-helper")?.dataset.key === key) return;
    const box = el("div", "ps4-helper ys-helper");
    box.dataset.key = key;
    for (const { name, notes } of compare.brief) {
      const row = el("div", "", `${name} `);
      for (const note of notes) {
        const part = el("span", `note ${note.dir > 0 ? "good" : note.dir < 0 ? "bad" : "worn"}`);
        part.textContent = note.dir ? `${note.dir > 0 ? "▲" : "▼"}${note.text}` : note.text;
        row.append(part, " ");
      }
      box.append(row);
    }
    root.replaceChildren(box);
  },
};

export const compareHelper = rowHelper<YsViews>({
  label: "Shop helper",
  hint: "What the selected piece changes, beside it. Auto: only when the panels are not shown elsewhere.",
  letterMm: YS3_PANEL_TEXT.bodyMm,
  place: ({ compare }) => (compare?.place && compare.brief.length ? compare.place : null),
  panel: YS3_PANEL_STYLE.wrap(helperPanel),
  style: `${YS3_PANEL_STYLE.css}${shopHelperStyle}
  .ys-helper { white-space: normal; }
  .ys-helper .note { display: inline-block; white-space: nowrap; }`,
});
