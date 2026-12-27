import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { sameCode } from "../code.ts";
import { status, WEAPONS, type Status } from "../status.ts";

export interface Views {
  game: Status | null;
}

const css = `
.ml { display:flex; flex-direction:column; justify-content:center; gap:calc(4 * var(--mm)); height:100%; box-sizing:border-box; font-size:calc(6 * var(--mm)); line-height:1.15; color:#fff; }
.ml .held { display:flex; flex-direction:column; gap:calc(2 * var(--mm)); padding:calc(2.5 * var(--mm)); border:2px solid #f0c020; border-radius:calc(2 * var(--mm)); background:#101a4c; }
.ml .top { display:flex; flex-wrap:wrap; justify-content:space-between; gap:0 .6em; font-size:1.5em; font-weight:bold; }
.ml .top b { color:#ffd83a; font-variant-numeric:tabular-nums; }
.ml .bar { height:.8em; border-radius:.2em; background:#000; overflow:hidden; }
.ml .bar span { display:block; height:100%; background:#2fd45c; }
.ml .soon b { color:#ff8a5c; } .ml .soon .bar span { background:#ff6a3c; }
`;

const weapon: PagePanel<Views> = {
  id: "weapon",
  title: "Weapon",
  draw(root, { game }, size) {
    let box = root.querySelector<HTMLElement>(".ml");
    if (!box) {
      box = el("div", "ml");
      root.replaceChildren(box);
    }
    if (drewAlready(box, game, size)) return;
    if (!game) {
      box.replaceChildren(el("div", "", "Start a round to see your weapon and how long it lasts."));
      return;
    }
    box.replaceChildren(
      ...game.players.map((held, n) => {
        const part = el("div", "held" + (held?.weapon && held.seconds <= 3 ? " soon" : ""));
        if (game.players.length > 1) part.append(el("div", "", "Player " + (n + 1)));
        if (!held) {
          part.append(el("div", "top", "Out of the game"));
          return part;
        }
        const [name, what] = WEAPONS[held.weapon];
        const top = el("div", "top");
        top.append(el("span", "", name));
        if (held.weapon) top.append(el("b", "", held.seconds + " s"));
        const bar = el("div", "bar");
        const fill = el("span");
        fill.style.width = held.share + "%";
        bar.append(fill);
        part.append(top, bar, el("div", "", what));
        return part;
      }),
      el("div", "", "The same weapon again adds 10 seconds. Another one starts at 10."),
    );
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open({ rom }) {
    const known = rom !== null && sameCode(rom);
    return { observe: (ram) => ({ game: known ? status(ram) : null }) };
  },
  style: css,
  panels: [weapon],
  quick: { panel: "weapon", key: "n", label: "Weapon" },
  follow: ({ game }) => (game ? "weapon" : null),
};
