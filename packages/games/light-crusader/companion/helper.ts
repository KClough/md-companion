// The shop helper: beside the piece under the menu's cursor, or clear of the game's own window at a
// counter, what the choice changes in a few words (the shared box: packages/games/shared/rowhelper.ts).
// For a player with one screen.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { shopHelperStyle } from "../../phantasy-star-4/companion/shophelper.ts";
import { el } from "../../shared/dom.ts";
import { rowHelper } from "../../shared/rowhelper.ts";
import type { LcViews } from "../panels.ts";
import { LC_PANEL_STYLE, LC_PANEL_TEXT } from "./panelstyle.ts";

const helperPanel: PagePanel<LcViews> = {
  id: "shop-helper",
  title: "Shop helper",
  draw(root, { compare }) {
    if (!compare) return;
    const key = `${root.dataset.form}|${JSON.stringify(compare.brief)}`;
    if (root.querySelector<HTMLElement>(".ps4-helper")?.dataset.key === key) return;
    const box = el("div", "ps4-helper lc-helper");
    box.dataset.key = key;
    for (const { name, notes } of compare.brief) {
      const line = el("div", "", `${name} `);
      for (const note of notes) {
        const part = el("span", `note ${note.dir > 0 ? "good" : note.dir < 0 ? "bad" : "worn"}`);
        part.textContent = note.dir ? `${note.dir > 0 ? "▲" : "▼"}${note.text}` : note.text;
        line.append(part, " ");
      }
      box.append(line);
    }
    root.replaceChildren(box);
  },
};

export const compareHelper = rowHelper<LcViews>({
  label: "Shop helper",
  hint: "What the thing chosen changes, beside it. Auto: only when the panels are not shown elsewhere.",
  letterMm: LC_PANEL_TEXT.bodyMm,
  place: ({ compare }) => (compare?.place && compare.brief.length ? compare.place : null),
  panel: LC_PANEL_STYLE.wrap(helperPanel),
  style: `${LC_PANEL_STYLE.css}${shopHelperStyle}
  .lc-helper { white-space: normal; }
  .lc-helper .note { display: inline-block; white-space: nowrap; }`,
});
