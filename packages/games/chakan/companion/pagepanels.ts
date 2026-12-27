import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { SPEED } from "../clock.ts";
import { clock, FLASKS, skulls, status } from "../status.ts";
import type { Flask, Status } from "../status.ts";
import { symbols } from "../symbols.ts";
import type { Sign } from "../symbols.ts";

export interface Views {
  game: Status | null;
  /** The game's own signs for the mixes, in its order; null for a cartridge they were not found in. */
  signs: Sign[] | null;
}

const css = `
.ck { --line:#3d5148; display:flex; flex-direction:column; gap:calc(1.2 * var(--mm)); height:100%; box-sizing:border-box; font-size:calc(5 * var(--mm)); line-height:1.1; color:#cdd6c4; }
.ck b { color:#fff; font-variant-numeric:tabular-nums; }
.ck .top { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.1em .8em; font-size:calc(5.6 * var(--mm)); padding:0 .3em; }
.ck .held { display:flex; align-items:center; gap:.3em; white-space:nowrap; }
.ck i { flex:none; display:inline-block; box-sizing:border-box; width:.8em; height:.86em; border-radius:38% 38% 50% 50%; box-shadow:0 0 0 1px #dfe8d8aa, inset 0 .16em 0 #0006; }
.ck i.blue { background:#4d7dff; } .ck i.green { background:#35b36b; } .ck i.red { background:#ea4438; } .ck i.clear { background:#eef4f6; }
.ck .mixes { flex:1; display:flex; flex-direction:column; min-height:0; }
.ck .mix { flex:1 0 auto; display:grid; grid-template-columns:calc(8.2 * var(--mm)) 2em 7.2em minmax(0,1fr) 1.6em; column-gap:.4em; align-items:center; border-top:1px solid #ffffff1c; padding:.05em .3em; }
.ck .mix:nth-child(4n+1) { border-top-color:var(--line); border-top-width:2px; }
.ck .mix canvas { justify-self:center; image-rendering:pixelated; }
.ck .mix .pair { display:flex; gap:.22em; }
.ck .mix .effect { font-size:.94em; }
.ck .mix .times { text-align:right; }
.ck .mix.cannot { color:#8b958a; } .ck .mix.cannot b { color:#a3ada0; } .ck .mix.cannot i, .ck .mix.cannot canvas { opacity:.5; }
.ck .mix.warn .effect { color:#ffb648; }
.ck .mix.picked { background:#5b3a12; }
.ck.narrow .mix { grid-template-columns:calc(8.2 * var(--mm)) 2em minmax(0,1fr) 1.6em; }
.ck.narrow .mix .effect { grid-column:3 / -1; grid-row:2; }
.ck h3 { margin:0; font-size:calc(6.2 * var(--mm)); color:#fff; padding:0 .2em; }
.ck .worlds { flex:1; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:calc(2 * var(--mm)); }
.ck.narrow .worlds { grid-template-columns:minmax(0,1fr); }
.ck .world { border:2px solid var(--line); border-radius:calc(1.4 * var(--mm)); padding:calc(2 * var(--mm)); display:flex; flex-direction:column; gap:.5em; background:#0f1816; font-size:calc(5.8 * var(--mm)); }
.ck .world.here { border-color:#e08a2c; background:#2c1f0e; }
.ck .world.done { color:#8b958a; }
.ck .line { display:flex; justify-content:space-between; gap:.5em; }
.ck .line.name { font-size:calc(7 * var(--mm)); }
.ck .sand { height:calc(1.8 * var(--mm)); border-radius:calc(.9 * var(--mm)); background:#26332e; overflow:hidden; }
.ck .sand span { display:block; height:100%; background:#d98b3a; }
.ck .sand.low span { background:#ea4438; }
`;

const flask = (kind: Flask): HTMLElement => el("i", kind);

function sign(of: Sign | undefined, size: PanelSize): HTMLElement {
  if (!of) return el("span");
  const canvas = el("canvas");
  canvas.width = of.width;
  canvas.height = of.height;
  const draw = canvas.getContext("2d");
  if (draw)
    for (let i = 0; i < of.pixels.length; i++) {
      if (of.pixels[i] === ".") continue;
      draw.fillStyle = of.pixels[i] === "o" ? "#ee7410" : "#59443a";
      draw.fillRect(i % of.width, Math.floor(i / of.width), 1, 1);
    }
  // Whole device pixels for each of the game's: signs are up to 32 across.
  const dpr = globalThis.devicePixelRatio || 1;
  const each = Math.max(1, Math.floor((8.2 * size.mm * dpr) / 32)) / dpr;
  canvas.style.width = of.width * each + "px";
  canvas.style.height = of.height * each + "px";
  return canvas;
}

function frame(root: HTMLElement, view: unknown, size: PanelSize): HTMLElement | null {
  let box = root.querySelector<HTMLElement>(".ck");
  if (!box) {
    box = el("div", "ck");
    root.replaceChildren(box);
  }
  if (drewAlready(box, view, size)) return null;
  box.classList.toggle("narrow", size.width / size.mm < 125);
  box.replaceChildren();
  return box;
}

const potions: PagePanel<Views> = {
  id: "potions",
  title: "Potions",
  draw(root, { game, signs }, size) {
    const box = frame(root, game, size);
    if (!box) return;
    if (!game) {
      box.append(el("div", "", "Start a game to see what your potions make."));
      return;
    }
    const top = el("div", "top");
    FLASKS.forEach((kind, i) => {
      const held = el("span", "held");
      held.append(flask(kind), el("b", "", String(game.flasks[i])));
      top.append(held);
    });
    const energy = el("span", "held", "Energy");
    energy.append(el("b", "", `${skulls(game.energy)} of 6`));
    top.append(energy);
    if (game.time !== null) {
      const time = el("span", "held", "Time left");
      time.append(el("b", "", clock(game.time)));
      top.append(time);
    }
    const list = el("div", "mixes");
    game.mixes.forEach((mix, i) => {
      const can = mix.times > 0 && mix.usable;
      const line = el("div", "mix" + (can ? "" : " cannot") + (mix.warn ? " warn" : "") + (mix.picked ? " picked" : ""));
      const pair = el("span", "pair");
      pair.append(flask(mix.takes[0]), flask(mix.takes[1]));
      line.append(sign(signs?.[i], size), pair, el("b", "", mix.name), el("span", "effect", mix.effect));
      line.append(el("b", "times", mix.times ? "×" + mix.times : "–"));
      list.append(line);
    });
    box.append(top, list);
  },
};

const worlds: PagePanel<Views> = {
  id: "worlds",
  title: "Worlds",
  draw(root, { game }, size) {
    const box = frame(root, game && { plane: game.plane, worlds: game.worlds }, size);
    if (!box) return;
    if (!game) {
      box.append(el("div", "", "Start a game to see how far each world is."));
      return;
    }
    if (game.plane > 1) {
      box.append(el("h3", "", "Every world is done"));
      return;
    }
    box.append(el("h3", "", game.plane === 0 ? "First plane" : "Second plane"));
    // Two by two as their doors lie round the portal place ($93FE4).
    const grid = el("div", "worlds");
    for (const w of game.worlds) {
      const card = el("div", "world" + (w.here ? " here" : "") + (w.done === 3 ? " done" : ""));
      const head = el("div", "line name");
      head.append(el("b", "", w.name), el("b", "", w.done === 3 ? "Done" : `${w.done} of 3`));
      card.append(head);
      if (w.done < 3) {
        const time = el("div", "line");
        time.append(el("span", "", "Time left"), el("b", "", clock(w.time)));
        const sand = el("div", w.sand < 0.2 ? "sand low" : "sand");
        const fill = el("span");
        fill.style.width = Math.round(w.sand * 100) + "%";
        sand.append(fill);
        card.append(time, sand);
      }
      if (game.plane === 0) {
        const weapon = el("div", "line");
        weapon.append(el("span", "", w.weapon), el("b", "", w.held ? "Held" : "Not found"));
        card.append(weapon);
      }
      if (w.marked) {
        const mark = el("div", "line");
        mark.append(el("span", "", "Marked spot"), el("b", "", "Kept"));
        card.append(mark);
      }
      grid.append(card);
    }
    box.append(grid);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open({ rom }) {
    let hz: 50 | 60 = 60;
    const signs = symbols(rom);
    return {
      event(ev) {
        if (ev.kind === SPEED) hz = ev.fields.hz === "50" ? 50 : 60;
      },
      observe: (ram) => ({ game: status(ram, hz), signs }),
    };
  },
  style: css,
  panels: [potions, worlds],
  quick: { panel: "potions", key: "n", label: "Potions" },
  follow: ({ game }) => (!game ? null : game.mixing || !game.hub ? "potions" : "worlds"),
};
