// The shop helper: beside the highlighted line of a shop's counter or of a list in the menus, the
// figures that change, or the answer in words (the shared box: packages/games/shared/rowhelper.ts).
// For a player with one screen.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { shopHelperStyle } from "../../phantasy-star-4/companion/shophelper.ts";
import { rowHelper } from "../../shared/rowhelper.ts";
import type { SovCompare } from "../compare.ts";
import type { SovViews } from "../panels.ts";
import { SOV_LOOK, SOV_TEXT } from "./panelstyle.ts";

/** The box's lines: a word, and what it gains (above nought) or loses. */
export function helperLines(v: SovCompare): { text: string; by: number }[] {
  const lines = v.brief.length && v.brief.some((b) => b.by) ? v.brief : [{ text: v.verdict, by: 0 }];
  return [...lines, ...(v.short ? [{ text: v.purse, by: 0 }] : [])];
}

const helperPanel: PagePanel<SovViews> = {
  id: "shop-helper",
  title: "Shop helper",
  draw(root, { compare }) {
    if (!compare) return;
    const lines = helperLines(compare);
    const key = `${root.dataset.form}|${JSON.stringify(lines)}`;
    if (root.querySelector<HTMLElement>(".ps4-helper")?.dataset.key === key) return;
    const box = document.createElement("div");
    box.className = "ps4-helper sov-helper";
    box.dataset.key = key;
    for (const { text, by } of lines) {
      const line = document.createElement("div");
      line.textContent = text;
      if (by) {
        const part = document.createElement("span");
        part.className = `note ${by > 0 ? "good" : "bad"}`;
        part.textContent = `${by > 0 ? "▲+" : "▼-"}${Math.abs(by)}`;
        line.append(" ", part);
      }
      box.appendChild(line);
    }
    root.replaceChildren(box);
  },
};

export const compareHelper = rowHelper<SovViews>({
  label: "Shop helper",
  hint: "What the selected thing changes, beside it. Auto: only when the panels are not shown elsewhere.",
  letterMm: SOV_TEXT.bodyMm,
  place: ({ compare }) => compare?.place ?? null,
  panel: SOV_LOOK.wrap(helperPanel),
  style: `${SOV_LOOK.css}${shopHelperStyle} .sov-helper { white-space: normal; }`,
});
