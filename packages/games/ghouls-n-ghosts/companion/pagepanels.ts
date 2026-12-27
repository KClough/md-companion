import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { observer, type Secret, type Tell, type Views } from "../panels.ts";
import { CANNON, WEAPONS, type Find } from "../status.ts";
import { journey } from "./journeypanel.ts";
import { look } from "./panelstyle.ts";

const css = `
.gg { display:flex; flex-direction:column; gap:calc(1.6 * var(--mm)); min-height:100%; box-sizing:border-box; padding:calc(1.2 * var(--mm)); font-size:calc(5 * var(--mm)); line-height:1.15; color:#f4ecd8; }
.gg b { color:#ffd75a; }
.gg .top { display:flex; flex-wrap:wrap; justify-content:space-between; gap:0 1em; font-size:calc(6 * var(--mm)); }
.gg table { flex:1; width:100%; border-collapse:collapse; }
.gg th { font-weight:normal; text-align:left; color:#f0a060; }
.gg td, .gg th { padding:.05em .4em; }
.gg .n { text-align:center; white-space:nowrap; font-weight:bold; font-variant-numeric:tabular-nums; }
.gg tr.held { background:#7a1c14; color:#fff; }
.gg tr.held td:first-child { font-weight:bold; }
.gg .ask { flex:none; display:flex; flex-wrap:wrap; gap:calc(1.6 * var(--mm)); }
.gg .tell { flex:1 1 calc(60 * var(--mm)); margin:0; padding:.3em .5em; font:inherit; color:inherit; text-align:left; background:#16243f; border:2px solid #6f8fd0; border-radius:calc(1.4 * var(--mm)); }
.gg .tell .big { font-size:calc(6 * var(--mm)); font-weight:bold; }
.gg .tell span { display:block; }
.gg .tell.off { text-align:center; font-weight:bold; }
.gg.journey { align-items:center; justify-content:center; padding:0; text-align:center; }
.gg.journey canvas { display:block; image-rendering:pixelated; }
`;

export const ARMOUR = ["No armour", "No armour", "Armour", "Gold armour"];
const FINDS: Record<Find, string> = {
  magician: "the magician",
  armour: "armour",
  "gold armour": "gold armour",
  weapon: "a weapon",
  cannon: "the Psycho Cannon",
};

/** What the page says of the chest and the pot: the answer in large letters, and a line or two under it. */
export function chestWords({ chest, pot }: NonNullable<Views["chests"]>): { big: string; lines: string[] } {
  const after = "Next pot: " + pot + ".";
  if (!chest) return { big: "No chest near", lines: [after] };
  const lines: string[] = [];
  if (chest.find === "magician") lines.push("Leave it shut, or jump clear of his spell.");
  else if (chest.find === "weapon") lines.push("Which one is chance, most often " + chest.likely.join(" or ") + ".");
  else lines.push("Decided as you open it, by the armour you wear then.");
  return { big: (chest.here ? "This chest: " : "Next chest: ") + FINDS[chest.find], lines: [...lines, after] };
}

export const LAST = {
  big: "Last fight: hold the Psycho Cannon",
  lines: ["In the second round, open a weapon chest in gold armour. Keep the cannon to the end."],
};

function secret(which: Secret, ask: string, said: { big: string; lines: string[] } | null, tools?: PanelTools): HTMLElement {
  const box = el("button", "tell" + (said ? "" : " off"), said ? undefined : ask);
  box.type = "button";
  if (said) box.append(el("span", "big", said.big), ...said.lines.map((line) => el("span", "", line)));
  box.addEventListener("click", () => tools?.act({ secret: which, tell: !said } satisfies Tell));
  return box;
}

const arms: PagePanel<Views> = {
  id: "arms",
  title: "Weapons",
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".gg:not(.journey)");
    if (!box) {
      box = el("div", "gg");
      root.replaceChildren(box);
    }
    if (drewAlready(box, views, size)) return;
    const { game, chests, last } = views;
    if (!game) {
      box.replaceChildren(el("div", "", "Weapon details appear here during play."));
      return;
    }
    const top = el("div", "top");
    top.append(el("b", "", ARMOUR[game.armour]), el("span", "", "Time " + game.time));
    const table = el("table");
    const head = el("tr");
    head.append(el("th", "", "Weapon"), el("th", "n", "Harm"), el("th", "n", "At once"), el("th"));
    table.append(head);
    WEAPONS.forEach((weapon, i) => {
      // The strongest one is part of the answer about the last fight.
      if (i === CANNON && game.weapon !== CANNON && !last) return;
      const row = el("tr", i === game.weapon ? "held" : "");
      row.append(el("td", "", weapon.name), el("td", "n", weapon.harm), el("td", "n", String(weapon.most)), el("td", "", weapon.does));
      table.append(row);
    });
    const ask = el("div", "ask");
    ask.append(
      secret("chests", "Show what the next chest holds", chests && chestWords(chests), tools),
      secret("last", "Show what the last fight asks for", last ? LAST : null, tools),
    );
    box.replaceChildren(top, table, ask);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css + look.css,
  panels: [look.wrap(journey), look.wrap(arms)],
  dress: (panel) => look.wrap(panel),
  displaySettings: [look.display],
  quick: { panel: "arms", key: "n", label: "Weapons" },
};
