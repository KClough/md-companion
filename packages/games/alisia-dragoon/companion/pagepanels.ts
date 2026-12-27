import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { Caller } from "../caller.ts";
import { bars, status, STRENGTH } from "../status.ts";
import type { Beast, Status } from "../status.ts";

export interface Views {
  game: Status | null;
}

const css = `
.ad { display:flex; flex-direction:column; gap:calc(1.4 * var(--mm)); height:100%; box-sizing:border-box; font-size:calc(5 * var(--mm)); line-height:1.12; color:#f3ead2; }
.ad b { color:#fff; font-variant-numeric:tabular-nums; }
.ad .top { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.15em .9em; padding:0 .3em; }
.ad .top span { display:flex; align-items:center; gap:.35em; white-space:nowrap; }
.ad .find { display:flex; flex-wrap:wrap; gap:0 .6em; padding:.25em .5em; border-radius:calc(1 * var(--mm)); background:#7a4a08; font-size:calc(5.6 * var(--mm)); color:#fff; }
.ad .find.idle { background:#3a3346; }
.ad .beasts { flex:1; display:flex; flex-direction:column; gap:calc(1.4 * var(--mm)); min-height:0; }
.ad .beast { flex:1 0 auto; display:grid; grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) auto; gap:.15em .8em; align-items:center; margin:0; padding:.2em .5em; font:inherit; color:inherit; text-align:left; background:#141b3c; border:2px solid #4d5fae; border-radius:calc(1.2 * var(--mm)); }
.ad .beast.out { background:#4a2c08; border-color:#f0b63a; }
.ad .beast.fallen { background:#2a1218; border-color:#a03540; }
.ad .beast .name { font-size:calc(6 * var(--mm)); font-weight:bold; color:#fff; }
.ad .beast .state { justify-self:end; }
.ad .beast .meter { display:flex; align-items:center; gap:.4em; min-width:0; }
.ad .beast .meter i { flex:1; }
.ad .beast .level { grid-column:1 / 3; }
.ad .beast .power { min-width:calc(38 * var(--mm)); }
.ad .beast.fallen .state { grid-column:2 / -1; }
.ad i.life { display:flex; gap:.12em; min-width:calc(16 * var(--mm)); }
.ad i.life u { flex:1; max-width:1.5em; height:.62em; border-radius:.2em; background:#0009; box-shadow:0 0 0 1px #f3ead266; overflow:hidden; text-decoration:none; }
.ad i.life u::before { content:""; display:block; height:100%; width:calc(var(--n) * 25%); background:#ee6a4a; }
.ad .power i { height:.62em; border-radius:.2em; background:#0009; box-shadow:0 0 0 1px #f3ead266; overflow:hidden; }
.ad .power i::before { content:""; display:block; height:100%; width:calc(var(--n) * 1%); background:#f0b63a; }
.ad.narrow .beast { grid-template-columns:minmax(0,1fr) auto; }
.ad.narrow .beast .state { grid-column:2; grid-row:1; }
.ad.narrow .beast .meter, .ad.narrow .beast .level { grid-column:1 / -1; }
`;

function life(now: number, most: number): HTMLElement {
  const row = el("i", "life");
  for (let i = 0; i < most; i += 4) {
    const part = el("u");
    part.style.setProperty("--n", String(Math.max(0, Math.min(4, now - i))));
    row.append(part);
  }
  return row;
}

function card(beast: Beast, call: (() => void) | null): HTMLElement {
  const box = el("button", "beast" + (beast.out && !beast.fallen ? " out" : "") + (beast.fallen ? " fallen" : ""));
  box.type = "button";
  box.disabled = beast.fallen || !call;
  if (call) box.addEventListener("click", call);
  const state = el("span", "state", beast.fallen ? "Fallen: only a Revival brings it back" : beast.out ? "With you" : "Tap to call");
  box.append(el("span", "name", beast.name));
  if (beast.fallen) box.append(state);
  else {
    const health = el("span", "meter");
    health.append(life(beast.life, beast.most), el("b", "", `${bars(beast.life)} of ${bars(beast.most)}`));
    const level = el("span", "level");
    level.append(el("b", "", `Level ${beast.level}`), beast.next ? ` Next: ${beast.next}` : ` Its best: ${beast.does}`);
    const power = el("span", "meter power", "Strength");
    const bar = el("i");
    bar.style.setProperty("--n", String(Math.round((beast.strength * 100) / STRENGTH)));
    power.append(bar);
    box.append(health, state, level, power);
  }
  return box;
}

const beasts: PagePanel<Views> = {
  id: "beasts",
  title: "Beasts",
  draw(root, { game }, size, tools) {
    let box = root.querySelector<HTMLElement>(".ad");
    if (!box) {
      box = el("div", "ad");
      root.replaceChildren(box);
    }
    if (drewAlready(box, game, size)) return;
    box.classList.toggle("narrow", size.width / size.mm < 120);
    if (!game) {
      box.replaceChildren(el("div", "", "Start a game to see your four beasts."));
      return;
    }
    const top = el("div", "top");
    const you = el("span", "", "You");
    you.append(life(game.life, game.most), el("b", "", `${bars(game.life)} of ${bars(game.most)}`));
    const thunder = el("span", "", "Thunder");
    thunder.append(el("b", "", `level ${game.thunder}, harm ${game.harm}`));
    const again = el("span", "", "Continues");
    again.append(el("b", "", String(game.continues)));
    top.append(you, thunder, again);
    const parts: HTMLElement[] = [top];
    if (game.find) {
      const find = el("div", "find" + (game.find.idle ? " idle" : ""));
      find.append(el("b", "", game.find.name), el("span", "", game.find.effect));
      parts.push(find);
    }
    const list = el("div", "beasts");
    list.append(...game.beasts.map((beast, i) => card(beast, tools ? () => tools.act({ call: i }) : null)));
    box.replaceChildren(...parts, list);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open() {
    const caller = new Caller();
    let asked = -1;
    return {
      observe: (ram) => ({ game: status(ram) }),
      act(action) {
        const call = (action as { call?: unknown } | null)?.call;
        if (typeof call === "number") asked = call;
      },
      pad(ram) {
        if (asked >= 0) caller.ask(ram, asked);
        asked = -1;
        return caller.pad(ram);
      },
    };
  },
  style: css,
  panels: [beasts],
  quick: { panel: "beasts", key: "n", label: "Beasts" },
  follow: ({ game }) => (game ? "beasts" : null),
};
