// The before-and-after card under the Map panel: the thing under the hand at a shop's counter, or a
// thing just found, with what it changes for each of the party. Browser only; what it says is worked
// out in ../compare.ts.

import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import type { Card, CardRow } from "../compare.ts";

export const cardCss = `
.wotes.wotecard{height:auto;overflow:visible;border-top:2px solid var(--gs-wood,#ffdc83);padding:.3em 0 0}
.wotecard .top{display:flex;justify-content:space-between;gap:1em;flex-wrap:wrap}
.wotecard .rows{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:1.2em;margin:.2em 0}
.wotecard .rows.wide{grid-template-columns:minmax(0,1fr)}
.wotecard .row{display:flex;justify-content:space-between;align-items:baseline;gap:.2em .8em;flex-wrap:wrap}
.wotecard .figs{display:flex;gap:.1em 1.2em;flex-wrap:wrap;justify-content:flex-end;margin-left:auto}
.wotecard .fig{white-space:nowrap}
.wotecard .up{color:var(--gs-green,#67c19f)}
.wotecard .down{color:#fc886a}
.wotecard .none{opacity:.62}
.wotecard em{display:inline-block;width:0;height:0;margin-left:.3em;border-left:.32em solid transparent;border-right:.32em solid transparent}
.wotecard .up em{border-bottom:.6em solid currentColor}
.wotecard .down em{border-top:.6em solid currentColor}
`;

/** The words above the item: where the card comes from. */
export function cardPlace(card: Card): string {
  return card.kind === "found" ? "Found" : card.kind === "sell" ? (card.place ? `${card.place}: selling` : "Selling") : card.place;
}

/** One figure as it is written: "AC 8 > 6". */
export const figureText = (f: CardRow["figures"][number]): string => `${f.label} ${f.now} > ${f.after}`;

/** Letters a row needs: its name, what stands at its right, and room for the mark. */
const rowLetters = (r: CardRow): number => r.name.length + (r.note || r.figures.map(figureText).join("  ")).length + 2;
/** One row a line when any row is too long for half the panel (21 letters at the panel's size); else two side by side. */
export const wideRows = (card: Card): boolean => card.rows.length < 2 || card.rows.some((r) => rowLetters(r) > 21);

export interface CardBlock {
  kind: "place" | "item" | "answer" | "rows" | "more";
  text: string;
}
/** The card from top to bottom: the answer stands above the rows, so that a short column shows it without scrolling. */
export function cardBlocks(card: Card): CardBlock[] {
  return [
    { kind: "place", text: cardPlace(card) },
    { kind: "item", text: card.item },
    { kind: "answer", text: card.lines[0] ?? "" },
    { kind: "rows", text: "" },
    ...card.lines.slice(1).map((text) => ({ kind: "more" as const, text })),
  ];
}

function rowOf(r: CardRow): HTMLElement {
  const row = el("div", "row");
  row.append(el("span", "who", r.name));
  const figs = el("span", "figs");
  if (r.note) figs.append(el("span", "fig none", r.note));
  for (const f of r.figures) {
    const fig = el("span", `fig ${f.better === null ? "" : f.better ? "up" : "down"}`, figureText(f));
    if (f.better !== null) {
      const mark = el("em");
      mark.setAttribute("aria-label", f.better ? "better" : "worse");
      fig.append(mark);
    }
    figs.append(fig);
  }
  row.append(figs);
  return row;
}

/**
 * Draws the card as the panel's second part, under `above`, or takes it away when there is none.
 * Gives the height it takes, so that what is above can be fitted into the rest.
 */
export function drawCard(root: HTMLElement, above: HTMLElement, card: Card | null, size: PanelSize): number {
  let host = root.querySelector<HTMLElement>(":scope > .wotecard");
  if (!card) {
    host?.remove();
    above.style.height = "";
    return 0;
  }
  if (!host) root.append((host = el("div", "wotes wotecard")));
  const key = JSON.stringify([card, size.width, size.mm]);
  if (host.dataset.drawn !== key) {
    host.dataset.drawn = key;
    const rows = el("div", `rows${wideRows(card) ? " wide" : ""}`);
    rows.append(...card.rows.map(rowOf));
    host.replaceChildren(
      ...cardBlocks(card).map((b) => {
        if (b.kind === "rows") return rows;
        if (b.kind === "answer" || b.kind === "more") return el("small", b.kind, b.text);
        const line = el("div", "top");
        if (b.kind === "place") {
          line.append(el("small", "", b.text));
          if (card.gold !== null) line.append(el("small", "", `Party gold ${card.gold}`));
        } else {
          line.append(el("b", "", b.text));
          if (card.price !== null) line.append(el("span", "", `${card.price} gold`));
        }
        return line;
      }),
    );
  }
  // Never more than two thirds of the panel: the map keeps a third, and a longer card scrolls.
  const most = Math.floor((size.height * 2) / 3);
  host.style.maxHeight = `${most}px`;
  host.style.overflow = "auto";
  const height = Math.min(most, Math.ceil(host.getBoundingClientRect?.().height ?? 0));
  above.style.height = `${Math.max(0, size.height - height)}px`;
  return height;
}
