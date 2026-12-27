import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { PanelViews } from "../panels.ts";
import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { bar, esc, hpClass, paint, rootOf } from "../../phantasy-star-4/companion/look.ts";
import { MARKS } from "../../shared/comparetable.ts";
import type { Blow, Fight, Hit } from "../battle.ts";

/** A mark the game's letters lack, drawn on their dots: a box cut to its shape, in the text's colour. */
const cut = (name: "%" | "to") => {
  const { width, rows } = MARKS[name];
  const dots = rows.flatMap((bits, y) => Array.from({ length: width }, (_, x) => (bits & (0x80 >> x) ? `M${x} ${y}h1v1h-1z` : "")));
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${rows.length}' shape-rendering='crispEdges'><path d='${dots.join("")}'/></svg>`;
  return `display: inline-block; width: ${width / 10}em; height: ${rows.length / 10}em; margin-left: 0.1em; background-color: currentColor; mask: url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, "%27").replace(/[()]/g, "")}") 0 0 / 100% 100% no-repeat;`;
};
export const MARK_STYLE = `
.ps2-pc { ${cut("%")} }
.ps2-to { ${cut("to")} }
`;
export const PER_CENT = '<i class="ps2-pc"></i>';
export const TO = '<i class="ps2-to"></i>';

export const FIGHT_STYLE = `
.ps2-fight .foes { display: grid; gap: calc(var(--u) * 1.2); flex: none; }
.ps2-fight .foes > .box { padding: calc(var(--u) * 0.8) calc(var(--u) * 1.2); }
.ps2-fight .hps { display: flex; gap: calc(var(--u) * 0.6); }
.ps2-fight .hps .bar { flex: 1 1 0; min-width: 0; }
.ps2-fight .hps .gone { opacity: 0.4; }
.ps2-fight .side { flex: 1; min-height: 0; overflow: hidden auto; display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.ps2-fight .one { padding: calc(var(--u) * 0.4) calc(var(--u) * 1.2); flex: none; }
.ps2-fight .one .head { display: grid; grid-template-columns: 5em minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--u) * 1.5); align-items: center; }
.ps2-fight .one .does { display: grid; gap: calc(var(--u) * 1.2); }
.ps2-fight .sure { color: var(--green); }
.ps2-fight .tech { color: #9fe6ff; }
`;
const range = (low: number, high: number) => (low === high ? String(low) : `${low}-${high}`);
const figure = (h: Hit, ends: boolean, more = "") =>
  `<span class="${ends ? "sure" : ""}">${range(h.low, h.high)}${more}${h.chance < 100 ? ` ${h.chance}${PER_CENT}` : ""}${ends ? " KO" : ""}</span>`;

const reaches = (h: Blow) => (h.all ? " all" : h.shots > 1 ? ` x${h.shots}` : "");

/** The Party panel in a battle: each group of foes and what it does, each member and what they would take from it. */
export function drawFight(host: HTMLElement, f: Fight, size: PanelSize): void {
  const root = rootOf(host, "ps2-fight", size, FIGHT_STYLE);
  // One column a group, for the foes and for what each member would do to them.
  const across = `style="grid-template-columns: repeat(${size.width / size.mm < 90 ? 1 : f.groups.length}, minmax(0, 1fr))"`;
  const foes = f.groups.map((g) => {
    const short = g.foes.length > 2;
    const bars = g.foes
      .map((x) => (x.hp ? bar(x.hp, x.max, hpClass(x.hp, x.max), short ? String(x.hp) : `${x.hp}/${x.max}`) : bar(0, x.max, "gone", "-")))
      .join("");
    const other = g.other ? `${esc(g.other.what)}${g.other.often >= 100 ? "" : ` ${g.other.often}${PER_CENT}`}` : "";
    return `<div class="box"><div class="gold cut">${esc(g.name)}</div><div class="hps">${bars}</div><div>${esc(g.kind)}</div><div>${
      g.other?.often === 100 ? "" : `Hits ${range(g.blow.low, g.blow.high)}`
    }</div>${other ? `<div class="red">${other[0].toUpperCase() + other.slice(1)}</div>` : ""}</div>`;
  });
  const party = f.party.map((m) => {
    const does = m.blows.map((b, i) => {
      const t = m.best[i];
      const h = b.hit;
      const blow = !h ? "No weapon" : h.stuns ? `Paralyses ${h.chance}${PER_CENT}` : figure(h, b.ends, reaches(h));
      return `<div>${m.hp ? `<div>${blow}</div>${t ? `<div class="tech">${esc(t.name)} ${figure(t.hit, t.ends, t.all ? " all" : "")}</div>` : ""}` : ""}</div>`;
    });
    return `<div class="box one"><div class="head"><span class="cut">${esc(m.name)}</span>${bar(m.hp, m.hpMax, hpClass(m.hp, m.hpMax), `${m.hp}/${m.hpMax}`)}${bar(m.tp, m.tpMax, "tp", `${m.tp} TP`)}</div>${
      m.state ? `<div class="red">${esc(m.state[0].toUpperCase() + m.state.slice(1))}</div>` : ""
    }${m.hp ? `<div class="does" ${across}>${does.join("")}</div>` : ""}</div>`;
  });
  paint(root, `<div class="foes" ${across}>${foes.join("")}</div><div class="side scroll">${party.join("")}</div>`);
}

/** The Party panel with the battle's figures in it, where the cartridge's tables are the ones known. */
export function withFight(base: PagePanel<PanelViews>): PagePanel<PanelViews> {
  return {
    ...base,
    draw(root, v, size, tools) {
      if (v.fight) drawFight(root, v.fight, size);
      else base.draw(root, v, size, tools);
    },
  };
}

export const TECH_STYLE = `
.ps2-tech{display:grid;align-content:start;gap:calc(var(--mm)*3);overflow:auto;height:100%;font-size:calc(var(--mm)*4.4);line-height:1.4;overflow-wrap:anywhere}
.ps2-tech .spell,.ps2-tech .patient{display:flex;align-items:center;justify-content:space-between;gap:var(--mm);flex-wrap:wrap}
.ps2-tech .spell{font-size:1.2em;color:#ffdc72}
.ps2-tech .price{padding-block:calc(var(--mm)*2);border-block:2px solid currentColor}
.ps2-tech .gain{color:#80ffce}
.ps2-tech .warning{color:#ffbb8a}
`;
export const techniquePanel: PagePanel<PanelViews> = {
  id: "technique",
  title: "Technique",
  draw(root, { technique: t }, size) {
    if (!t) {
      root.replaceChildren();
      return;
    }
    const box = root.querySelector<HTMLElement>(".ps2-tech") ?? el("div", "ps2-tech");
    if (drewAlready(box, t, size)) return;
    const title = el("div", "spell");
    title.append(el("span", "", t.name), el("span", "", t.cost + " TP"));
    const cost = el("div", "price");
    cost.append(
      el("div", "", t.caster + "  " + t.tp + " TP"),
      t.casts ? el("div", "", t.tp - t.cost + " TP left after one use") : el("div", "warning", "Need " + (t.cost - t.tp) + " more TP"),
    );
    if (t.casts > 1) cost.append(el("div", "", t.casts + " casts available"));
    box.replaceChildren(title, el("div", t.danger ? "warning" : "", t.effect), cost);
    for (const { name, most, reach } of t.reach) {
      const row = el("div", "patient");
      const h = reach.hit;
      const does = el("span", !h ? "warning" : reach.ends ? "gain" : "");
      if (h) does.innerHTML = reach.text ? `Ends it ${h.chance}${PER_CENT}` : figure(h, reach.ends);
      else does.textContent = "No effect";
      row.append(el("span", "", `${name}  ${most} HP`), does);
      box.append(row);
    }
    for (const a of t.targets) {
      const row = el("div", "patient");
      row.append(
        el("span", "", a.name + "  " + a.hp + "/" + a.max),
        el("span", a.result.startsWith("+") || a.result === "Cure poison" ? "gain" : "", a.result),
      );
      box.append(row);
    }
    if (box.parentElement !== root) root.replaceChildren(box);
  },
};
