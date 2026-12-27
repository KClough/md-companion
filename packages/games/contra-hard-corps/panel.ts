// Contra: Hard Corps panels: draw the views from status.ts. Browser only.

import type { PagePanel, PagePanels, PanelLogic, PanelSetup, PanelSize } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { Sheet } from "../shared/sheet.ts";
import { drawHeroes, drawWays, drawWeapons } from "./pages.ts";
import type { Action, PlayerStatus, View } from "./status.ts";

const taps = new WeakMap<HTMLElement, (x: number, y: number) => void>();

/** A page that is one picture of plain pixels. `draw` gives what a tap at a place on it does. */
function picture(
  root: HTMLElement,
  view: unknown,
  size: PanelSize,
  draw: (s: Sheet, unit: number) => (x: number, y: number) => void,
): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
  if (w < 1 || h < 1) return;
  let canvas = root.querySelector<HTMLCanvasElement>("canvas.chc-page");
  if (!canvas) {
    const made = (canvas = el("canvas", "chc-page"));
    made.addEventListener("click", (e) => {
      const at = made.getBoundingClientRect();
      const now = globalThis.devicePixelRatio || 1;
      taps.get(made)?.((e.clientX - at.left) * now, (e.clientY - at.top) * now);
    });
    root.replaceChildren(made);
  }
  if (drewAlready(canvas, [view, dpr], size)) return;
  const sheet = new Sheet(w, h);
  taps.set(canvas, draw(sheet, size.mm * dpr));
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w / dpr}px`;
  canvas.style.height = `${h / dpr}px`;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h), 0, 0);
}

function note(root: HTMLElement, words: string): void {
  const box = el("div", "chc-status");
  box.append(el("div", "chc-note", words));
  root.replaceChildren(box);
}

const pages: PagePanel<View>[] = [
  {
    id: "weapons",
    title: "Weapons",
    draw(root, view, size, tools) {
      const v = view.pages?.weapons;
      if (!v) return note(root, view.scene === "other" ? view.note : "Out of lives.");
      picture(root, v, size, (s, unit) => {
        const rows = drawWeapons(s, v, unit);
        return (x, y) => {
          const row = rows.find(({ box: b }) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
          if (row) tools?.act({ weapon: row.slot } satisfies Action);
        };
      });
    },
  },
  {
    id: "heroes",
    title: "Heroes",
    draw(root, view, size) {
      if (!view.pages) return note(root, view.scene === "other" ? view.note : "");
      const chosen = view.pages.choosing ?? (view.scene === "play" && view.pages.weapons ? [view.pages.weapons.hero] : []);
      picture(root, chosen, size, (s, unit) => {
        drawHeroes(s, chosen, unit);
        return () => {};
      });
    },
  },
  {
    id: "ways",
    title: "Ways",
    draw(root, view, size, tools) {
      if (!view.pages) return note(root, view.scene === "other" ? view.note : "");
      const { way, ways } = view.pages;
      picture(root, [way, ways], size, (s, unit) => {
        const b = drawWays(s, way, ways, unit);
        return (x, y) => {
          if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) tools?.act({ ways: !ways } satisfies Action);
        };
      });
    },
  },
];

function card(p: PlayerStatus): HTMLElement {
  const box = el("section", `chc-player chc-p${p.player}`);
  const head = el("div", "chc-head");
  head.append(el("span", "chc-tag", `${p.player}P`), el("b", "chc-name", p.character));
  box.append(head);

  const lives = el("div", "chc-row", "Lives");
  lives.append(el("b", "", String(p.lives)));
  box.append(lives);

  const weapons = el("div", "chc-weapons");
  for (const w of p.weapons) {
    const chip = el("span", w.held ? "chc-chip held" : "chc-chip", w.box);
    if (w.held) chip.title = "In hand";
    weapons.append(chip);
  }
  const row = el("div", "chc-row chc-wrow", "Weapons");
  const bombs = el("div", "chc-row", "Bombs");
  const count = el("b", p.bombs.held ? "chc-chip held" : "", String(p.bombs.count));
  if (p.bombs.held) count.title = "In hand";
  bombs.append(count);
  box.append(row, weapons, bombs);
  return box;
}

export function panel(open: (setup: PanelSetup) => PanelLogic<View>): PagePanels<View> {
  return {
    oneScreenTabs: { top: true },
    open,
    panels: [
      {
        id: "status",
        title: "Status",
        draw(root, view, size) {
          let box = root.querySelector<HTMLElement>(".chc-status");
          if (!box) {
            box = el("div", "chc-status");
            root.replaceChildren(box);
          }
          if (drewAlready(box, view.scene === "play" ? [view.players, view.continues] : view.note, size)) return;
          if (view.scene !== "play") {
            box.replaceChildren(el("div", "chc-note", view.note));
            return;
          }
          const players = el("div", "chc-players");
          for (const p of view.players) players.append(card(p));
          const cont = el("div", "chc-row chc-cont", "Continues left");
          cont.append(el("b", "", String(view.continues)));
          box.replaceChildren(players, cont);
        },
      },
      ...pages,
    ],
    follow: ({ pages: p }) => (p?.choosing ? "heroes" : p?.weapons ? "weapons" : null),
    style:
      ".chc-page{display:block}.chc-status{overflow:auto;height:100%;font-size:calc(5.2 * var(--mm));line-height:1.5;font-variant-numeric:tabular-nums}" +
      ".chc-players{display:flex;flex-wrap:wrap;gap:calc(2 * var(--mm))}" +
      ".chc-player{flex:1 1 calc(60 * var(--mm));border:calc(0.6 * var(--mm)) solid currentColor;border-radius:calc(1.5 * var(--mm));padding:calc(1.5 * var(--mm)) calc(2.5 * var(--mm))}" +
      ".chc-p1{border-color:#e04040}.chc-p2{border-color:#4080ff}" +
      ".chc-head{display:flex;align-items:baseline;gap:.5em;font-size:calc(6 * var(--mm))}" +
      ".chc-tag{font-weight:bold}.chc-p1 .chc-tag{color:#ff6060}.chc-p2 .chc-tag{color:#70a0ff}" +
      ".chc-row{display:flex;justify-content:space-between;gap:1em}" +
      ".chc-weapons{display:flex;flex-wrap:wrap;gap:.4em}" +
      ".chc-chip{padding:0 .45em;border:.1em solid currentColor;border-radius:.3em;opacity:.7}" +
      ".chc-chip.held{opacity:1;font-weight:bold;background:#ffd040;color:#201000;border-color:#ffd040}" +
      ".chc-cont{margin-top:calc(2 * var(--mm))}.chc-note{opacity:.85}",
  };
}
