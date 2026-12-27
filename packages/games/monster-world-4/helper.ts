// The shop helper: in the black bar beside the stands, or in the picture's corner left of Exit, what the piece
// changes in a few words (the shared box: packages/games/shared/rowhelper.ts). For a player with one screen.

import type { PagePanel } from "../../companion-kit/src/pagepanels.ts";
import { shopHelperStyle } from "../phantasy-star-4/companion/shophelper.ts";
import { rowHelper } from "../shared/rowhelper.ts";
import type { Views } from "./panels.ts";

/** Of the wide box's width, so much is used at a trader's stands: Exit stands right of the corner. */
export const CORNER_SHARE = 0.57;

const helperPanel: PagePanel<Views> = {
  id: "shop-helper",
  title: "Shop helper",
  draw(root, { compare }, size) {
    if (!compare) return;
    const wide = root.dataset.form === "wide";
    if (wide && compare.kind !== "jar") root.style.width = `${size.width * CORNER_SHARE}px`;
    const key = `${root.dataset.form}|${compare.title}|${JSON.stringify(compare.brief)}`;
    if (root.querySelector<HTMLElement>(".ps4-helper")?.dataset.key === key) return;
    const box = document.createElement("div");
    box.className = "ps4-helper";
    box.dataset.key = key;
    const line = document.createElement("div");
    // Over the game's picture there is room for the change only: its own text window says the name.
    line.textContent = wide ? "" : compare.title;
    for (const note of compare.brief) {
      const part = document.createElement("span");
      part.className = `note ${note.dir > 0 ? "good" : note.dir < 0 ? "bad" : "worn"}`;
      part.textContent = note.dir ? `${note.dir > 0 ? "▲" : "▼"} ${note.text}` : note.text;
      line.appendChild(part);
    }
    box.appendChild(line);
    // The words are sentences here, not figures: they may take a second line.
    box.style.whiteSpace = "normal";
    root.replaceChildren(box);
  },
};

/** Shown only while the arrow is at something on offer. */
export const compareHelper = rowHelper<Views>({
  label: "Shop helper",
  hint: "What the piece at the arrow changes, beside it. Auto: only when the panels are not shown elsewhere.",
  letterMm: 4,
  place: ({ compare }) => (compare?.place && compare.brief.length ? compare.place : null),
  panel: helperPanel,
  style: shopHelperStyle,
});
